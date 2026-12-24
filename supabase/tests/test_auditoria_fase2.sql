-- Regresiones de la auditoría de la fase 2 (PR #3): recordatorios, medianoche, comisiones e
-- idempotencia. Datos ficticios.
begin;

insert into auth.users (id, email) values ('00000000-0000-4000-8000-0000000000a1', 'admin@ejemplo.test');
insert into public.app_admins (user_id) values ('00000000-0000-4000-8000-0000000000a1');
insert into public.branches (id, code, name) values ('10000000-0000-4000-8000-000000000001', 'CENTRO', 'Centro QA');
insert into public.staff_members (id, full_name, is_technician) values
  ('20000000-0000-4000-8000-000000000001', 'Técnica Uno QA', true),
  ('20000000-0000-4000-8000-000000000002', 'Técnica Nocturna QA', true);
insert into public.services (id, name, duration_minutes) values ('30000000-0000-4000-8000-000000000001', 'Podología QA', 60);
insert into public.service_staff (service_id, staff_id) values
  ('30000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001'),
  ('30000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000002');
-- Técnica Uno: todos los días 00:00–23:59:59 (para que la hora actual siempre esté en jornada).
insert into public.staff_schedules (staff_id, branch_id, weekday, start_time, end_time)
  select '20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', d, '00:00', '23:59:59'
    from generate_series(1, 7) d;
-- Técnica Nocturna: 08:00–17:00 con descanso 12:00–13:00 de lunes a sábado; domingo 20:00–23:59:59.
insert into public.staff_schedules (staff_id, branch_id, weekday, start_time, end_time, break_start, break_end)
  select '20000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001', d, '08:00', '17:00', '12:00', '13:00'
    from generate_series(1, 6) d;
insert into public.staff_schedules (staff_id, branch_id, weekday, start_time, end_time)
values ('20000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001', 7, '20:00', '23:59:59');
insert into public.patients (id, full_name) values
  ('40000000-0000-4000-8000-000000000001', 'Paciente Uno QA'),
  ('40000000-0000-4000-8000-000000000002', 'Paciente Dos QA');

create function pg_temp.at_local(p_day date, p_time time) returns timestamptz
language sql stable as $$ select (p_day + p_time) at time zone 'America/Managua' $$;
create function pg_temp.next_dow(p_isodow int) returns date
language sql stable as $$
  select d::date from generate_series(public.clinic_today() + 7, public.clinic_today() + 14, interval '1 day') d
   where extract(isodow from d) = p_isodow limit 1 $$;
create function pg_temp.reminders(p_id uuid) returns text
language sql stable as $$
  select coalesce(string_agg(offset_minutes || ':' || status, ',' order by for_starts_at, offset_minutes desc), '')
    from public.appointment_reminders where appointment_id = p_id $$;
grant execute on function pg_temp.at_local(date, time), pg_temp.next_dow(int), pg_temp.reminders(uuid) to authenticated;

create temp table _ids (name text primary key, id uuid);
grant all on _ids to authenticated;

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000a1';

-- ───────────────────────────── Hallazgo 1: recordatorios
do $$
declare
  v_id uuid;
  v_ver integer;
  -- Hora fija de la clínica (a 34–58 h): «ahora + 30 h» cruzaba la medianoche según la hora de ejecución.
  v_start timestamptz := ((now() at time zone 'America/Managua')::date + 2 + time '10:00') at time zone 'America/Managua';
begin
  v_id := public.schedule_appointment('40000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000001',
    '20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', v_start);
  insert into _ids values ('r1', v_id);
  assert pg_temp.reminders(v_id) = '1440:pendiente,120:pendiente', 'alta: ' || pg_temp.reminders(v_id);
end $$;

-- Simula el paso del tiempo: el recordatorio de 24 h ya venció sin atenderse.
reset role;
update public.appointment_reminders set due_at = now() - interval '10 minutes'
 where appointment_id = (select id from _ids where name = 'r1') and offset_minutes = 1440;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000a1';

do $$
declare
  v_id uuid := (select id from _ids where name = 'r1');
  v_ver integer;
  v_start timestamptz;
  v_msg text;
begin
  -- Confirmar después del vencimiento: el pendiente vencido sigue pendiente (no se anula).
  v_ver := public.set_appointment_status(v_id, 1, 'confirmada');
  assert pg_temp.reminders(v_id) = '1440:pendiente,120:pendiente', 'confirmar tras vencer: ' || pg_temp.reminders(v_id);

  -- Enviado y luego otra actualización de estado/horario igual: no vuelve a quedar pendiente ni se duplica.
  perform public.set_reminder_status(
    (select id from public.appointment_reminders where appointment_id = v_id and offset_minutes = 1440), 'enviado', 'whatsapp');
  begin
    perform public.set_reminder_status(
      (select id from public.appointment_reminders where appointment_id = v_id and offset_minutes = 1440), 'enviado', 'whatsapp');
    raise exception 'debió rechazar marcar dos veces';
  exception when raise_exception then
    get stacked diagnostics v_msg = message_text;
    assert v_msg not like 'debió%', v_msg;
  end;

  -- Reprogramación real: los pendientes de la hora anterior se anulan, el enviado se conserva y
  -- se generan los de la nueva hora.
  v_start := (select starts_at from public.appointments where id = v_id);
  v_ver := public.reschedule_appointment(v_id, v_ver, v_start + interval '2 days',
    '20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 60, 'Cambio');
  assert pg_temp.reminders(v_id) = '1440:enviado,120:anulado,1440:pendiente,120:pendiente',
    'reprogramar: ' || pg_temp.reminders(v_id);
  -- Confirmar después de marcar enviado (nueva hora): nada cambia.
  perform public.set_reminder_status(
    (select id from public.appointment_reminders where appointment_id = v_id and status = 'pendiente' and offset_minutes = 1440),
    'enviado', 'llamada');
  v_ver := public.set_appointment_status(v_id, v_ver, 'confirmada');
  assert pg_temp.reminders(v_id) = '1440:enviado,120:anulado,1440:enviado,120:pendiente',
    'confirmar tras enviar: ' || pg_temp.reminders(v_id);
  -- Volver a la hora original: el anulado se reactiva y el enviado no se repite.
  v_ver := public.reschedule_appointment(v_id, v_ver, v_start,
    '20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 60, 'Vuelve');
  assert pg_temp.reminders(v_id) = '1440:enviado,120:pendiente,1440:enviado,120:anulado',
    'ida y vuelta: ' || pg_temp.reminders(v_id);
  assert (select count(*) from public.appointment_reminders where appointment_id = v_id) = 4, 'sin duplicados';

  -- Cancelación: solo se anulan los pendientes; los enviados quedan en el historial.
  v_ver := public.set_appointment_status(v_id, v_ver, 'cancelada', 'Prueba');
  assert pg_temp.reminders(v_id) = '1440:enviado,120:anulado,1440:enviado,120:anulado',
    'cancelar: ' || pg_temp.reminders(v_id);
end $$;

-- Configuración: desactivar anula los pendientes futuros; activar los regenera; cambiar las
-- anticipaciones anula las retiradas y crea las nuevas. Los enviados no se tocan.
do $$
declare
  v_id uuid;
begin
  v_id := public.schedule_appointment('40000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000001',
    '20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001',
    ((now() at time zone 'America/Managua')::date + 5 + time '10:00') at time zone 'America/Managua');
  perform public.set_reminder_status(
    (select id from public.appointment_reminders where appointment_id = v_id and offset_minutes = 1440), 'descartado');
  update public.reminder_settings set enabled = false where id = 1;
  assert pg_temp.reminders(v_id) = '1440:descartado,120:anulado', 'desactivar: ' || pg_temp.reminders(v_id);
  update public.reminder_settings set enabled = true where id = 1;
  assert pg_temp.reminders(v_id) = '1440:descartado,120:pendiente', 'activar: ' || pg_temp.reminders(v_id);
  update public.reminder_settings set offsets_minutes = '{2880,120}' where id = 1;
  assert pg_temp.reminders(v_id) = '2880:pendiente,1440:descartado,120:pendiente', 'anticipaciones: ' || pg_temp.reminders(v_id);
  update public.reminder_settings set offsets_minutes = '{1440,120}' where id = 1;
  assert pg_temp.reminders(v_id) = '2880:anulado,1440:descartado,120:pendiente', 'retirada: ' || pg_temp.reminders(v_id);
end $$;

-- ───────────────────────────── Hallazgo 3: citas que terminan a medianoche
do $$
declare
  v_mon date := pg_temp.next_dow(1);
  v_sun date := pg_temp.next_dow(7);
  v_codes text[];
begin
  -- 16:00 → 00:00 del día siguiente con jornada hasta las 17:00: fuera de jornada.
  select array_agg(code) into v_codes from public.appointment_issues(
    '20000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001',
    '30000000-0000-4000-8000-000000000001', null, pg_temp.at_local(v_mon, '16:00'), pg_temp.at_local(v_mon + 1, '00:00'));
  assert 'fuera_horario' = any (v_codes), 'medianoche fuera de jornada: ' || coalesce(v_codes::text, '{}');
  -- 11:30 → 12:30 cruza el descanso; 16:00 → 17:00 es válido.
  select array_agg(code) into v_codes from public.appointment_issues(
    '20000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001',
    '30000000-0000-4000-8000-000000000001', null, pg_temp.at_local(v_mon, '11:30'), pg_temp.at_local(v_mon, '12:30'));
  assert v_codes = array['descanso'], 'descanso: ' || coalesce(v_codes::text, '{}');
  assert not exists (select 1 from public.appointment_issues(
    '20000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001',
    '30000000-0000-4000-8000-000000000001', null, pg_temp.at_local(v_mon, '16:00'), pg_temp.at_local(v_mon, '17:00'))),
    'fin de jornada exacto';
  -- Jornada que termina a medianoche (23:59:59): 23:00 → 00:00 queda dentro.
  assert not exists (select 1 from public.appointment_issues(
    '20000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001',
    '30000000-0000-4000-8000-000000000001', null, pg_temp.at_local(v_sun, '23:00'), pg_temp.at_local(v_sun + 1, '00:00'))),
    'jornada hasta medianoche';
  -- Después de medianoche no se admite (cruza de día).
  select array_agg(code) into v_codes from public.appointment_issues(
    '20000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001',
    '30000000-0000-4000-8000-000000000001', null, pg_temp.at_local(v_sun, '23:30'), pg_temp.at_local(v_sun + 1, '00:30'));
  assert 'mismo_dia' = any (v_codes), 'cruce de día: ' || coalesce(v_codes::text, '{}');
end $$;

-- ───────────────────────────── Hallazgo 7: idempotencia con contenido
do $$
declare
  v_id uuid;
  v_again uuid;
  v_ver integer;
  v_at timestamptz := pg_temp.at_local(pg_temp.next_dow(2), '09:00');
  v_msg text;
  v_hint text;
begin
  v_id := public.schedule_appointment('40000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000001',
    '20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', v_at, 30, 'telefono', null, false,
    '50000000-0000-4000-8000-0000000000aa');
  -- Mismo identificador y contenido: misma cita, también después de reprogramarla.
  v_ver := public.reschedule_appointment(v_id, 1, v_at + interval '1 hour',
    '20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 30, null);
  v_again := public.schedule_appointment('40000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000001',
    '20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', v_at, 30, 'telefono', null, false,
    '50000000-0000-4000-8000-0000000000aa');
  assert v_again = v_id, 'mismo contenido, misma cita';
  -- Mismo identificador con otro contenido: rechazo explícito.
  begin
    perform public.schedule_appointment('40000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000001',
      '20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', v_at, 30, 'telefono', null, false,
      '50000000-0000-4000-8000-0000000000aa');
    raise exception 'debió rechazar otro paciente con el mismo identificador';
  exception when raise_exception then
    get stacked diagnostics v_msg = message_text, v_hint = pg_exception_hint;
    assert v_hint = 'agenda_solicitud_distinta', v_msg;
  end;
  begin
    perform public.schedule_appointment('40000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000001',
      '20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', v_at, 45, 'telefono', null, false,
      '50000000-0000-4000-8000-0000000000aa');
    raise exception 'debió rechazar otra duración con el mismo identificador';
  exception when raise_exception then
    get stacked diagnostics v_hint = pg_exception_hint;
    assert v_hint = 'agenda_solicitud_distinta', 'duración distinta';
  end;
  assert (select count(*) from public.appointments where client_request_id = '50000000-0000-4000-8000-0000000000aa') = 1,
    'una sola cita por identificador';
end $$;

-- Reauditoría: la huella incluye canal, notas, sobreturno y la intención de usar la duración del
-- servicio (null) frente a una duración explícita, aunque coincidan en minutos.
do $$
declare
  v_at timestamptz := pg_temp.at_local(pg_temp.next_dow(3), '10:00');
  v_req uuid := '50000000-0000-4000-8000-0000000000bb';
  v_id uuid;
  v_hint text;
  v_case record;
begin
  -- Duración null = la del servicio (60 min).
  v_id := public.schedule_appointment('40000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000001',
    '20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', v_at, null, 'whatsapp',
    'Nota QA', true, v_req);
  -- Mismo contenido (las notas se normalizan igual que al guardar): misma cita.
  assert public.schedule_appointment('40000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000001',
    '20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', v_at, null, 'whatsapp',
    '  Nota QA ', true, v_req) = v_id, 'misma huella con notas normalizadas';
  for v_case in
    select * from (values
      ('duración explícita igual a la del servicio', 60, 'whatsapp', 'Nota QA', true),
      ('canal distinto', null, 'telefono', 'Nota QA', true),
      ('notas distintas', null, 'whatsapp', 'Otra nota', true),
      ('sin notas', null, 'whatsapp', null, true),
      ('sin sobreturno', null, 'whatsapp', 'Nota QA', false)
    ) as t(label, duration, channel, notes, force)
  loop
    begin
      perform public.schedule_appointment('40000000-0000-4000-8000-000000000001',
        '30000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001',
        '10000000-0000-4000-8000-000000000001', v_at, v_case.duration, v_case.channel, v_case.notes, v_case.force, v_req);
      raise exception 'debió rechazar: %', v_case.label;
    exception when raise_exception then
      get stacked diagnostics v_hint = pg_exception_hint;
      assert v_hint = 'agenda_solicitud_distinta', v_case.label;
    end;
  end loop;
  assert (select count(*) from public.appointments where client_request_id = v_req) = 1, 'una sola cita';
  assert (select details ? 'request' from public.appointment_events where appointment_id = v_id and event = 'creada'),
    'la huella se guarda en el evento de creación';
end $$;

-- ───────────────────────────── Hallazgo 4: comisiones por vigencia y alcance
reset role;
select set_config('app.importing', 'on', true);
insert into public.commission_rules (id, name, applies_to, rate, staff_id, valid_from, is_active, source_key) values
  -- Reglas precargadas (carga inicial): la general y la de equipo inactiva.
  ('70000000-0000-4000-8000-000000000001', 'Productos general QA', 'producto', 0.10, null, public.clinic_today() - 30, true, 'rule:p'),
  ('70000000-0000-4000-8000-000000000002', 'Equipo QA', 'equipo', 0.04, null, public.clinic_today() - 30, false, 'rule:e'),
  ('70000000-0000-4000-8000-000000000003', 'Productos Técnica Uno QA', 'producto', 0.20,
   '20000000-0000-4000-8000-000000000001', public.clinic_today() - 30, true, null);
select set_config('app.importing', 'off', true);
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000a1';

do $$
declare
  v_mid uuid;
  v_future uuid;
  v_hint text;
  v_msg text;
  t date := public.clinic_today();
begin
  -- Alta directa del mismo alcance y período: rechazada.
  begin
    insert into public.commission_rules (name, applies_to, rate, valid_from) values ('Duplicada QA', 'producto', 0.3, t);
    raise exception 'debió rechazar regla superpuesta';
  exception when raise_exception then
    get stacked diagnostics v_hint = pg_exception_hint, v_msg = message_text;
    assert v_hint = 'comision_superpuesta', v_msg;
  end;
  -- Otro alcance (empleado distinto) no choca.
  insert into public.commission_rules (name, applies_to, rate, staff_id, valid_from)
  values ('Productos Técnica Nocturna QA', 'producto', 0.15, '20000000-0000-4000-8000-000000000002', t);

  -- Vigencias futuras e intermedia: v1 (vigente) → v3 desde t+20 → v2 desde t+10 se intercala.
  v_future := public.new_commission_rule_version('70000000-0000-4000-8000-000000000001', t + 20, 0.12, 'Futura');
  assert (select valid_to from public.commission_rules where id = '70000000-0000-4000-8000-000000000001') = t + 19, 'cierre v1';
  assert (select valid_to from public.commission_rules where id = v_future) is null, 'v3 abierta';
  v_mid := public.new_commission_rule_version('70000000-0000-4000-8000-000000000001', t + 10, 0.11, 'Intermedia');
  assert (select (valid_from, valid_to) from public.commission_rules where id = v_mid) = (t + 10, t + 19), 'intermedia acotada';
  assert (select valid_to from public.commission_rules where id = '70000000-0000-4000-8000-000000000001') = t + 9, 'v1 recortada';
  -- Una versión que alcanzaría a la sucesora: rechazada.
  begin
    perform public.new_commission_rule_version('70000000-0000-4000-8000-000000000001', t + 25, 0.13);
    raise exception 'debió rechazar versión posterior a una cerrada';
  exception when raise_exception then
    get stacked diagnostics v_msg = message_text;
    assert v_msg not like 'debió%', v_msg;
  end;
  begin
    perform public.new_commission_rule_version(v_mid, t + 20, 0.13);
    raise exception 'debió rechazar versión sobre la sucesora';
  exception when raise_exception then
    get stacked diagnostics v_msg = message_text;
    assert v_msg not like 'debió%', v_msg;
  end;

  -- Sin ambigüedad por fecha: exactamente una regla general de productos en cada día.
  assert (select count(*) from generate_series(t, t + 30, interval '1 day') d
           where (select count(*) from public.commission_rules r
                   where r.is_active and r.applies_to = 'producto' and r.staff_id is null
                     and d::date between r.valid_from and coalesce(r.valid_to, 'infinity'::date)) <> 1) = 0,
    'una regla por día';

  -- Precedencia: la del empleado sobre la general.
  assert (public.effective_commission_rule('producto', '20000000-0000-4000-8000-000000000001', null, null, t)).rate = 0.20,
    'regla del empleado';
  assert (public.effective_commission_rule('producto', '20000000-0000-4000-8000-000000000003', null, null, t + 15)).rate = 0.11,
    'general intermedia';

  -- Regla de equipo inactiva: no estorba; se edita y activa si no hay otra activa del mismo alcance.
  insert into public.commission_rules (name, applies_to, rate, valid_from, valid_to)
  values ('Equipo temporal QA', 'equipo', 0.03, t, t + 5);
  begin
    update public.commission_rules set is_active = true where id = '70000000-0000-4000-8000-000000000002';
    raise exception 'debió rechazar activar equipo superpuesta';
  exception when raise_exception then
    get stacked diagnostics v_hint = pg_exception_hint;
    assert v_hint = 'comision_superpuesta', 'activar superpuesta';
  end;
  -- Editar nombre o notas de una regla activa no revalida ni falla.
  update public.commission_rules set notes = 'Revisada' where id = '70000000-0000-4000-8000-000000000003';
end $$;

-- La carga inicial autorizada conserva su comportamiento (no se valida ni se modifica).
reset role;
select set_config('app.importing', 'on', true);
insert into public.commission_rules (name, applies_to, rate, valid_from, source_key)
values ('Carga QA', 'producto', 0.10, public.clinic_today() - 60, 'rule:carga-qa');
select set_config('app.importing', 'off', true);

-- Reauditoría: ACL explícitas de las funciones de la fase 2 (sin depender de privilegios predeterminados).
do $$
declare
  f text;
begin
  -- Internas: ni anon ni authenticated.
  foreach f in array array[
    'public.patients_before_write()', 'public.sync_appointment_reminders()',
    'public._ensure_appointment_reminders(uuid)', 'public.resync_reminders_on_settings()',
    'public._schedule_end(timestamp, time)',
    'public._assert_appointment_available(uuid, uuid, uuid, uuid, timestamptz, timestamptz, uuid, boolean)',
    'public._appointment_request_fingerprint(uuid, uuid, uuid, uuid, timestamptz, integer, text, text, boolean)',
    'public._appointment_for_request(uuid, jsonb)', 'public._lock_appointment(uuid, integer)',
    'public.guard_effective_history()', 'public.guard_commission_history()', 'public.guard_commission_overlap()',
    'public._commission_scope(text, uuid, uuid, uuid)'] loop
    assert not has_function_privilege('anon', f, 'execute'), 'anon ejecuta ' || f;
    assert not has_function_privilege('authenticated', f, 'execute'), 'authenticated ejecuta ' || f;
  end loop;
  -- Expuestas: authenticated sí, anon no.
  foreach f in array array[
    'public.appointment_issues(uuid, uuid, uuid, uuid, timestamptz, timestamptz, uuid)',
    'public.schedule_appointment(uuid, uuid, uuid, uuid, timestamptz, integer, text, text, boolean, uuid)',
    'public.reschedule_appointment(uuid, integer, timestamptz, uuid, uuid, integer, text, boolean)',
    'public.set_appointment_status(uuid, integer, text, text)',
    'public.update_appointment_details(uuid, integer, text, text)', 'public.set_reminder_status(uuid, text, text)',
    'public.effective_commission_rule(text, uuid, uuid, uuid, date)',
    'public.new_commission_rule_version(uuid, date, numeric, text)',
    'public.save_item(uuid, boolean, jsonb, numeric, date)', 'public.set_service_staff(uuid, uuid[])',
    'public.save_service(uuid, boolean, jsonb, uuid[], numeric, date)', 'public.save_staff(uuid, boolean, jsonb, jsonb)'] loop
    assert not has_function_privilege('anon', f, 'execute'), 'anon ejecuta ' || f;
    assert has_function_privilege('authenticated', f, 'execute'), 'authenticated no ejecuta ' || f;
  end loop;
  -- La regla efectiva se resuelve con los permisos del usuario (RLS), no como definer.
  assert not (select prosecdef from pg_proc where oid = 'public.effective_commission_rule(text, uuid, uuid, uuid, date)'::regprocedure),
    'effective_commission_rule debe ser SECURITY INVOKER';
end $$;

-- Un usuario autenticado que no es administrador no obtiene reglas por la función (RLS).
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000ff';
do $$
begin
  assert (public.effective_commission_rule('servicio', null, '30000000-0000-4000-8000-000000000001', null,
          public.clinic_today() + 400)).id is null, 'no administrador no debe leer reglas';
  assert (select count(*) from public.commission_rules) = 0, 'no administrador no ve reglas';
end $$;
reset role;

rollback;
