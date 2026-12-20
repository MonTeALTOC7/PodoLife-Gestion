-- Fase 2: pacientes, disponibilidad, citas, estados, historial, recordatorios y permisos. Datos ficticios.
begin;

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000000a1', 'admin@ejemplo.test'),
  ('00000000-0000-4000-8000-0000000000b2', 'otro@ejemplo.test');
insert into public.app_admins (user_id) values ('00000000-0000-4000-8000-0000000000a1');

-- Catálogo ficticio mínimo.
insert into public.branches (id, code, name) values
  ('10000000-0000-4000-8000-000000000001', 'CENTRO', 'Sucursal Centro QA'),
  ('10000000-0000-4000-8000-000000000002', 'NORTE', 'Sucursal Norte QA');
insert into public.staff_members (id, full_name, is_technician) values
  ('20000000-0000-4000-8000-000000000001', 'Técnica Uno QA', true),
  ('20000000-0000-4000-8000-000000000002', 'Técnica Dos QA', true),
  ('20000000-0000-4000-8000-000000000003', 'Recepción QA', false);
insert into public.services (id, name, duration_minutes) values
  ('30000000-0000-4000-8000-000000000001', 'Podología QA', 60),
  ('30000000-0000-4000-8000-000000000002', 'Sin duración QA', null);
insert into public.service_staff (service_id, staff_id) values
  ('30000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001'),
  ('30000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000001');
-- Técnica Uno: Centro todos los días 08:00–17:00 con descanso 12:00–13:00.
insert into public.staff_schedules (staff_id, branch_id, weekday, start_time, end_time, break_start, break_end)
  select '20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', d, '08:00', '17:00', '12:00', '13:00'
    from generate_series(1, 7) d;

-- Jornadas solapadas del mismo técnico y día: rechazadas.
do $$ begin
  insert into public.staff_schedules (staff_id, branch_id, weekday, start_time, end_time)
  values ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000002', 1, '16:00', '19:00');
  raise exception 'debió rechazar jornada solapada';
exception when exclusion_violation then null;
end $$;
do $$ begin
  insert into public.staff_schedules (staff_id, branch_id, weekday, start_time, end_time, break_start, break_end)
  values ('20000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001', 1, '08:00', '12:00', '11:00', '13:00');
  raise exception 'debió rechazar descanso fuera de la jornada';
exception when check_violation then null;
end $$;

-- Utilidad: instante local de la clínica dentro de 7 días.
create function pg_temp.at_local(p_days integer, p_time time) returns timestamptz
language sql stable as $$ select ((public.clinic_today() + p_days) + p_time) at time zone 'America/Managua' $$;
grant execute on function pg_temp.at_local(integer, time) to authenticated;

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000a1';

-- Pacientes: alta, código, normalización y búsqueda sin acentos.
insert into public.patients (id, full_name, phone, national_id)
values ('40000000-0000-4000-8000-000000000001', '  María   José Pérez ', '8888-1234', '001-010190-0001a');
insert into public.patients (id, full_name) values ('40000000-0000-4000-8000-000000000002', 'Paciente Dos QA');
do $$ begin
  assert (select full_name from public.patients where id = '40000000-0000-4000-8000-000000000001') = 'María José Pérez', 'nombre normalizado';
  assert (select code from public.patients where id = '40000000-0000-4000-8000-000000000001') ~ '^P-\d{6}$', 'código';
  assert (select national_id from public.patients where id = '40000000-0000-4000-8000-000000000001') = '001-010190-0001A', 'cédula';
  assert exists (select 1 from public.patients where search_text like '%' || public.normalize_search('maria perez') || '%')
    or exists (select 1 from public.patients where search_text like '%maria jose perez%'), 'búsqueda sin acentos';
  assert exists (select 1 from public.patients where search_text like '%88881234%'), 'búsqueda por dígitos del teléfono';
  begin
    insert into public.patients (full_name, national_id) values ('Duplicado QA', '001-010190-0001A');
    raise exception 'debió rechazar cédula duplicada';
  exception when unique_violation then null;
  end;
  begin
    insert into public.patients (full_name, birth_date) values ('Futuro QA', public.clinic_today() + 1);
    raise exception 'debió rechazar nacimiento futuro';
  exception when check_violation then null;
  end;
end $$;

-- Las citas no se escriben directamente: solo mediante funciones.
do $$ begin
  insert into public.appointments (branch_id, staff_id, patient_id, service_id, starts_at, ends_at)
  values ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001',
          '40000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000001',
          pg_temp.at_local(7, '09:00'), pg_temp.at_local(7, '10:00'));
  raise exception 'debió rechazar escritura directa';
exception when insufficient_privilege then null;
end $$;

create temp table _ids (name text primary key, id uuid);

do $$
declare
  v_id uuid;
  v_again uuid;
  v_ver integer;
  v_msg text;
begin
  -- Disponibilidad: dentro de la jornada, sin problemas.
  assert not exists (select 1 from public.appointment_issues(
    '20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001',
    '30000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000001',
    pg_temp.at_local(7, '09:00'), pg_temp.at_local(7, '10:00'))), 'horario libre';

  -- Alta idempotente: el mismo identificador de solicitud devuelve la misma cita.
  v_id := public.schedule_appointment('40000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000001',
    '20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', pg_temp.at_local(7, '09:00'),
    null, 'telefono', 'Primera visita', false, '50000000-0000-4000-8000-000000000001');
  v_again := public.schedule_appointment('40000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000001',
    '20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', pg_temp.at_local(7, '09:00'),
    null, 'telefono', 'Primera visita', false, '50000000-0000-4000-8000-000000000001');
  assert v_id = v_again, 'reintento idempotente';
  assert (select count(*) from public.appointments) = 1, 'una sola cita';
  assert (select ends_at - starts_at from public.appointments where id = v_id) = interval '60 minutes', 'duración del servicio';
  insert into _ids values ('a1', v_id);

  -- Recordatorios: 24 h y 2 h antes, pendientes.
  assert (select count(*) from public.appointment_reminders where appointment_id = v_id and status = 'pendiente') = 2,
    'recordatorios creados';

  -- Solapamiento del mismo técnico: bloqueado (también 09:30–10:30).
  begin
    perform public.schedule_appointment('40000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000001',
      '20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', pg_temp.at_local(7, '09:30'));
    raise exception 'debió rechazar solapamiento';
  exception when raise_exception then
    get stacked diagnostics v_msg = message_text;
    assert v_msg like '%ya tiene una cita%', v_msg;
  end;
  -- Intervalo contiguo (10:00–11:00): permitido.
  v_again := public.schedule_appointment('40000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000001',
    '20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', pg_temp.at_local(7, '10:00'));
  insert into _ids values ('a2', v_again);

  -- Descanso y fuera de jornada: requieren confirmación; con confirmación quedan como sobreturno.
  begin
    perform public.schedule_appointment('40000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000001',
      '20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', pg_temp.at_local(7, '12:00'));
    raise exception 'debió pedir confirmación por descanso';
  exception when raise_exception then
    get stacked diagnostics v_msg = message_text;
    assert v_msg like '%descanso%', v_msg;
  end;
  v_again := public.schedule_appointment('40000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000001',
    '20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', pg_temp.at_local(7, '17:00'),
    null, 'presencial', null, true);
  assert (select outside_schedule from public.appointments where id = v_again), 'sobreturno marcado';

  -- Técnico no habilitado, persona no técnica, servicio sin duración, pasado, otra sucursal.
  begin
    perform public.schedule_appointment('40000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000001',
      '20000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001', pg_temp.at_local(7, '09:00'), null, null, null, true);
    raise exception 'debió rechazar técnico no habilitado';
  exception when raise_exception then
    get stacked diagnostics v_msg = message_text;
    assert v_msg like '%no está habilitado%', v_msg;
  end;
  begin
    perform public.schedule_appointment('40000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000002',
      '20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', pg_temp.at_local(8, '09:00'));
    raise exception 'debió exigir duración';
  exception when raise_exception then
    get stacked diagnostics v_msg = message_text;
    assert v_msg like '%duración%', v_msg;
  end;
  begin
    perform public.schedule_appointment('40000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000001',
      '20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', now() - interval '2 days');
    raise exception 'debió rechazar fecha pasada';
  exception when raise_exception then
    get stacked diagnostics v_msg = message_text;
    assert v_msg not like 'debió%', v_msg;
  end;
  begin
    perform public.schedule_appointment('40000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000001',
      '20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000002', pg_temp.at_local(8, '09:00'), null, null, null, true);
    raise exception 'debió rechazar otra sucursal';
  exception when raise_exception then
    get stacked diagnostics v_msg = message_text;
    assert v_msg like '%otra sucursal%', v_msg;
  end;

  -- Ausencia del técnico: bloquea aunque se confirme.
  insert into public.staff_time_off (staff_id, starts_at, ends_at, kind)
  values ('20000000-0000-4000-8000-000000000001', pg_temp.at_local(9, '00:00'), pg_temp.at_local(10, '00:00'), 'vacaciones');
  begin
    perform public.schedule_appointment('40000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000001',
      '20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', pg_temp.at_local(9, '09:00'), null, null, null, true);
    raise exception 'debió rechazar por ausencia';
  exception when raise_exception then
    get stacked diagnostics v_msg = message_text;
    assert v_msg like '%ausencia%', v_msg;
  end;

  -- Estados y versión (concurrencia optimista).
  v_ver := public.set_appointment_status(v_id, 1, 'confirmada');
  assert v_ver = 2, 'versión 2';
  begin
    perform public.set_appointment_status(v_id, 1, 'cancelada', 'Versión vieja');
    raise exception 'debió rechazar versión vieja';
  exception when raise_exception then
    get stacked diagnostics v_msg = message_text;
    assert v_msg like '%otro dispositivo%', v_msg;
  end;
  begin
    perform public.set_appointment_status(v_id, 2, 'finalizada');
    raise exception 'debió rechazar confirmada → finalizada';
  exception when raise_exception then
    get stacked diagnostics v_msg = message_text;
    assert v_msg not like 'debió%', v_msg;
  end;
  begin
    perform public.set_appointment_status(v_id, 2, 'en_atencion');
    raise exception 'debió rechazar iniciar antes del día';
  exception when raise_exception then
    get stacked diagnostics v_msg = message_text;
    assert v_msg not like 'debió%', v_msg;
  end;
  begin
    perform public.set_appointment_status(v_id, 2, 'no_asistio');
    raise exception 'debió rechazar inasistencia antes de la hora';
  exception when raise_exception then
    get stacked diagnostics v_msg = message_text;
    assert v_msg not like 'debió%', v_msg;
  end;
  begin
    perform public.set_appointment_status(v_id, 2, 'cancelada', '  ');
    raise exception 'debió exigir motivo';
  exception when raise_exception then
    get stacked diagnostics v_msg = message_text;
    assert v_msg not like 'debió%', v_msg;
  end;

  -- Reprogramar: libera el horario anterior, vuelve a «programada» y recalcula recordatorios.
  v_ver := public.reschedule_appointment(v_id, 2, pg_temp.at_local(8, '14:00'),
    '20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 45, 'Pedido del paciente');
  assert v_ver = 3, 'versión 3';
  assert (select status from public.appointments where id = v_id) = 'programada', 'vuelve a programada';
  assert (select ends_at - starts_at from public.appointments where id = v_id) = interval '45 minutes', 'nueva duración';
  assert (select count(*) from public.appointment_reminders
           where appointment_id = v_id and status = 'pendiente' and for_starts_at = pg_temp.at_local(8, '14:00')) = 2,
    'recordatorios recalculados';
  perform public.schedule_appointment('40000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000001',
    '20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', pg_temp.at_local(7, '09:00'));

  -- Recordatorio enviado manualmente: no se repite.
  perform public.set_reminder_status(
    (select id from public.appointment_reminders where appointment_id = v_id and status = 'pendiente' order by offset_minutes desc limit 1),
    'enviado', 'whatsapp');
  assert (select count(*) from public.appointment_reminders where appointment_id = v_id and status = 'enviado') = 1, 'enviado';

  -- Cancelar con motivo: libera el horario y anula recordatorios pendientes.
  v_ver := public.set_appointment_status(v_id, 3, 'cancelada', 'Paciente viaja');
  assert (select count(*) from public.appointment_reminders where appointment_id = v_id and status = 'pendiente') = 0,
    'pendientes anulados';
  begin
    perform public.reschedule_appointment(v_id, v_ver, pg_temp.at_local(8, '15:00'),
      '20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 60, 'x');
    raise exception 'debió rechazar reprogramar cancelada';
  exception when raise_exception then
    get stacked diagnostics v_msg = message_text;
    assert v_msg not like 'debió%', v_msg;
  end;
  perform public.schedule_appointment('40000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000001',
    '20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', pg_temp.at_local(8, '14:00'));

  -- Historial completo.
  assert (select array_agg(event order by id) from public.appointment_events where appointment_id = v_id)
         = array['creada', 'confirmada', 'reprogramada', 'cancelada'], 'historial';
  assert (select reason from public.appointment_events where appointment_id = v_id and event = 'cancelada') = 'Paciente viaja',
    'motivo registrado';
end $$;

-- El historial no se modifica.
do $$ begin
  update public.appointment_events set reason = 'x';
  raise exception 'debió rechazar modificar historial';
exception when insufficient_privilege then null;
end $$;

-- Inicio y fin de atención el día de la cita (con una cita de hoy creada por service_role).
reset role;
insert into public.appointments (id, branch_id, staff_id, patient_id, service_id, starts_at, ends_at)
values ('60000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001',
        '20000000-0000-4000-8000-000000000002', '40000000-0000-4000-8000-000000000002',
        '30000000-0000-4000-8000-000000000001', now() - interval '5 minutes', now() + interval '55 minutes');
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000a1';
do $$
declare v integer; v_msg text;
begin
  v := public.set_appointment_status('60000000-0000-4000-8000-000000000001', 1, 'en_atencion');
  v := public.set_appointment_status('60000000-0000-4000-8000-000000000001', v, 'finalizada');
  assert (select started_at is not null and finished_at is not null from public.appointments
           where id = '60000000-0000-4000-8000-000000000001'), 'marcas de tiempo';
  begin
    perform public.set_appointment_status('60000000-0000-4000-8000-000000000001', v, 'cancelada', 'x');
    raise exception 'debió rechazar cancelar finalizada';
  exception when raise_exception then
    get stacked diagnostics v_msg = message_text;
    assert v_msg not like 'debió%', v_msg;
  end;
end $$;

-- Un usuario autenticado sin autorización no ve ni agenda.
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000b2';
do $$ begin
  assert (select count(*) from public.patients) = 0, 'no ve pacientes';
  assert (select count(*) from public.appointments) = 0, 'no ve citas';
  begin
    perform public.schedule_appointment('40000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000001',
      '20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', now() + interval '20 days');
    raise exception 'debió rechazar a quien no es administrador';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

set local role anon;
do $$ begin
  perform 1 from public.patients;
  raise exception 'anon no debería leer pacientes';
exception when insufficient_privilege then null;
end $$;
reset role;

rollback;
