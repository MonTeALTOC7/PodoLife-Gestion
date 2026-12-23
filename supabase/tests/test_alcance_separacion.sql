-- Alcance del técnico, integridad de las notas clínicas, separación de funciones en caja, gestión de
-- perfiles y firma anterior del cierre. Datos ficticios.
begin;

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000000a1', 'admin@ejemplo.test'),
  ('00000000-0000-4000-8000-0000000000a2', 'segunda@ejemplo.test'),
  ('00000000-0000-4000-8000-0000000000c3', 'recepcion@ejemplo.test'),
  ('00000000-0000-4000-8000-0000000000d4', 'tecnica.uno@ejemplo.test'),
  ('00000000-0000-4000-8000-0000000000d5', 'tecnico.dos@ejemplo.test');
insert into public.app_admins (user_id, display_name) values ('00000000-0000-4000-8000-0000000000a1', 'Administradora');

select set_config('app.importing', 'on', true);
insert into public.branches (id, code, name) values ('a1000000-0000-4000-8000-000000000001', 'QA-AL', 'Alcance QA');
insert into public.staff_members (id, full_name, is_technician) values
  ('a4000000-0000-4000-8000-000000000001', 'Técnica Uno', true),
  ('a4000000-0000-4000-8000-000000000002', 'Técnico Dos', true),
  ('a4000000-0000-4000-8000-000000000003', 'Persona sin atención', false);
insert into public.services (id, name, duration_minutes) values ('a5000000-0000-4000-8000-000000000001', 'Servicio AL', 45);
insert into public.patients (id, full_name) values
  ('a6000000-0000-4000-8000-000000000001', 'Paciente de Uno'),
  ('a6000000-0000-4000-8000-000000000002', 'Paciente de Dos'),
  ('a6000000-0000-4000-8000-000000000003', 'Paciente con cita cancelada');
insert into public.appointments (id, branch_id, staff_id, patient_id, service_id, starts_at, ends_at, status) values
  ('a7000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001', 'a4000000-0000-4000-8000-000000000001',
   'a6000000-0000-4000-8000-000000000001', 'a5000000-0000-4000-8000-000000000001', now() + interval '1 day', now() + interval '1 day 45 minutes', 'programada'),
  ('a7000000-0000-4000-8000-000000000002', 'a1000000-0000-4000-8000-000000000001', 'a4000000-0000-4000-8000-000000000002',
   'a6000000-0000-4000-8000-000000000002', 'a5000000-0000-4000-8000-000000000001', now() + interval '2 days', now() + interval '2 days 45 minutes', 'programada'),
  ('a7000000-0000-4000-8000-000000000003', 'a1000000-0000-4000-8000-000000000001', 'a4000000-0000-4000-8000-000000000001',
   'a6000000-0000-4000-8000-000000000003', 'a5000000-0000-4000-8000-000000000001', now() + interval '3 days', now() + interval '3 days 45 minutes', 'cancelada');
select set_config('app.importing', 'off', true);

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000a1';

-- ───────────── Perfiles: solo administrador; el técnico exige ficha de técnico activo.
do $$
declare
  v_hint text;
begin
  begin perform public.assign_app_user('tecnica.uno@ejemplo.test', 'tecnico', 'Uno');
    raise exception 'técnico sin ficha';
  exception when raise_exception then get stacked diagnostics v_hint = pg_exception_hint;
    assert v_hint = 'personal_requerido', coalesce(v_hint, 'sin ficha'); end;
  begin perform public.assign_app_user('tecnica.uno@ejemplo.test', 'tecnico', 'Uno', 'a4000000-0000-4000-8000-000000000003');
    raise exception 'ficha que no atiende';
  exception when raise_exception then get stacked diagnostics v_hint = pg_exception_hint;
    assert v_hint = 'personal_requerido', coalesce(v_hint, 'no técnico'); end;
  perform public.assign_app_user('tecnica.uno@ejemplo.test', 'tecnico', 'Técnica Uno', 'a4000000-0000-4000-8000-000000000001');
  perform public.assign_app_user('tecnico.dos@ejemplo.test', 'tecnico', 'Técnico Dos', 'a4000000-0000-4000-8000-000000000002');
  perform public.assign_app_user('recepcion@ejemplo.test', 'recepcion', 'Recepción');
  begin perform public.assign_app_user('admin@ejemplo.test', 'recepcion', 'Degradar'); raise exception 'protegida';
  exception when raise_exception then assert sqlerrm like '%administradora no se modifica%', sqlerrm; end;
  begin perform public.set_app_user_active('00000000-0000-4000-8000-0000000000a1', false); raise exception 'protegida';
  exception when raise_exception then assert sqlerrm like '%administradora no se modifica%', sqlerrm; end;
end $$;

-- ───────────── Técnica Uno: solo su ficha, sus citas, sus pacientes (las canceladas no asignan).
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000d4';
do $$
declare
  v_n integer;
  v_hint text;
  v_note public.patient_visit_notes;
begin
  assert public.my_access() ->> 'staff_id' = 'a4000000-0000-4000-8000-000000000001';
  assert (select array_agg(full_name order by full_name) from public.patients) = array['Paciente de Uno'], 'sus pacientes';
  assert (select count(*) from public.appointments) = 2, 'solo sus citas (incluida la cancelada)';
  assert (select count(*) from public.staff_members) = 1, 'solo su ficha';
  assert not exists (select 1 from public.appointment_events e join public.appointments a on a.id = e.appointment_id
                      where a.staff_id <> 'a4000000-0000-4000-8000-000000000001');
  begin perform public.set_appointment_status('a7000000-0000-4000-8000-000000000002', null, 'confirmada', null);
    raise exception 'cita ajena';
  exception when sqlstate 'P0002' then null; end;
  begin perform public.appointment_issues(null, null, null, null, now(), now(), null); raise exception 'disponibilidad';
  exception when insufficient_privilege then null; end;
  update public.patients set phone = '8888 1111';
  get diagnostics v_n = row_count;
  assert v_n = 0, 'no edita pacientes';

  -- Notas: la cita vinculada debe ser del paciente (y suya).
  begin
    insert into public.patient_visit_notes (patient_id, appointment_id, kind, body)
    values ('a6000000-0000-4000-8000-000000000001', 'a7000000-0000-4000-8000-000000000002', 'observacion', 'Cita de otro paciente');
    raise exception 'cita cruzada';
  exception when raise_exception then get stacked diagnostics v_hint = pg_exception_hint;
    assert v_hint = 'cita_de_otro_paciente', coalesce(v_hint, sqlerrm); end;
  begin
    insert into public.patient_visit_notes (patient_id, kind, body)
    values ('a6000000-0000-4000-8000-000000000002', 'observacion', 'Paciente ajeno');
    raise exception 'paciente ajeno';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.patient_visit_notes (patient_id, kind, body, author_id)
    values ('a6000000-0000-4000-8000-000000000001', 'observacion', 'Suplantar autor', '00000000-0000-4000-8000-0000000000a1');
    raise exception 'autor elegido por el cliente';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.patient_visit_notes (patient_id, kind, body, created_at)
    values ('a6000000-0000-4000-8000-000000000001', 'observacion', 'Fecha antigua', '2020-01-01');
    raise exception 'fecha elegida por el cliente';
  exception when insufficient_privilege then null; end;
  insert into public.patient_visit_notes (patient_id, appointment_id, kind, body)
  values ('a6000000-0000-4000-8000-000000000001', 'a7000000-0000-4000-8000-000000000001', 'observacion', 'Nota válida')
  returning * into v_note;
  assert v_note.author_id = '00000000-0000-4000-8000-0000000000d4' and v_note.created_at = now()
     and v_note.author_name = 'Técnica Uno', 'autor y fecha del servidor';
end $$;

-- El disparador también corrige a quien pueda saltarse los permisos de columna (service_role o dueño).
reset role;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000a1';
do $$
declare
  v_note public.patient_visit_notes;
  v_hint text;
begin
  insert into public.patient_visit_notes (patient_id, kind, body, author_id, author_name, created_at)
  values ('a6000000-0000-4000-8000-000000000002', 'seguimiento', 'Intento de fechar atrás',
          '00000000-0000-4000-8000-0000000000d4', 'Otra persona', '2020-01-01') returning * into v_note;
  assert v_note.author_id = '00000000-0000-4000-8000-0000000000a1' and v_note.created_at = now()
     and v_note.author_name = 'Administradora', 'el servidor reemplaza autor y fecha';
  begin
    update public.appointments set patient_id = 'a6000000-0000-4000-8000-000000000002'
     where id = 'a7000000-0000-4000-8000-000000000001';
    raise exception 'cita con notas cambiada de paciente';
  exception when raise_exception then assert sqlerrm like '%notas clínicas%', sqlerrm; end;
end $$;

-- ───────────── Separación: quien cuenta no autoriza si hay otro administrador.
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000a1';
do $$
declare
  v_cash uuid;
  v_hint text;
begin
  perform public.assign_app_user('segunda@ejemplo.test', 'administrador', 'Segunda administradora');
  v_cash := public.open_cash_session('a1000000-0000-4000-8000-000000000001', 100);
  perform set_config('test.cash', v_cash::text, true);
  perform public.submit_cash_count(gen_random_uuid(), v_cash, 90);
  perform public.submit_cash_count(gen_random_uuid(), v_cash, 90, null, 'Faltante sin comprobante de retiro');
  assert public.cash_session_detail(v_cash) ->> 'authorization_mode' = 'requiere_otro';
  begin perform public.authorize_cash_exception_close(v_cash, 'Me autorizo con un motivo suficientemente largo', true);
    raise exception 'autorizó su propio arqueo habiendo otro administrador';
  exception when raise_exception then get stacked diagnostics v_hint = pg_exception_hint;
    assert v_hint = 'separacion_funciones', coalesce(v_hint, sqlerrm); end;
end $$;

-- La segunda administradora (perfil asignado desde la app) tiene acceso completo y sí autoriza.
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000a2';
do $$
declare
  v_cash uuid := current_setting('test.cash')::uuid;
begin
  assert public.is_admin() and public.has_permission('users.manage');
  assert (select count(*) from public.staff_members) >= 3, 'lee todo el personal';
  assert public.cash_session_detail(v_cash) ->> 'authorization_mode' = 'independiente';
  perform public.authorize_cash_exception_close(v_cash, 'Revisado por una segunda persona');
  assert (select status = 'cerrada' and not self_authorized from public.cash_sessions where id = v_cash);
  begin perform public.set_app_user_active('00000000-0000-4000-8000-0000000000a2', false); raise exception 'propia';
  exception when raise_exception then assert sqlerrm like '%propia cuenta%', sqlerrm; end;
end $$;

-- ───────────── Con varios administradores, quien contó no autoriza aunque todos hayan contado.
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000a1';
do $$
declare
  v_cash uuid;
begin
  v_cash := public.open_cash_session('a1000000-0000-4000-8000-000000000001', 100);
  perform set_config('test.cash2', v_cash::text, true);
  perform public.submit_cash_count(gen_random_uuid(), v_cash, 90);
end $$;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000a2';
select public.submit_cash_count(gen_random_uuid(), current_setting('test.cash2')::uuid, 90, null,
                                'Faltante confirmado por la segunda administradora');
do $$
declare
  v_cash uuid := current_setting('test.cash2')::uuid;
  v_who text;
  v_hint text;
begin
  foreach v_who in array array['00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000a2'] loop
    perform set_config('request.jwt.claim.sub', v_who, true);
    assert public.cash_session_detail(v_cash) ->> 'authorization_mode' = 'requiere_otro', v_who;
    begin perform public.authorize_cash_exception_close(v_cash, 'Todos contamos; motivo suficientemente largo', true);
      raise exception 'autoautorización con varios administradores';
    exception when raise_exception then get stacked diagnostics v_hint = pg_exception_hint;
      assert v_hint = 'separacion_funciones', coalesce(v_hint, sqlerrm); end;
  end loop;
end $$;

-- Una cuenta administradora bloqueada no cuenta como activa: queda una sola y rige el procedimiento excepcional.
reset role;
update auth.users set banned_until = now() + interval '1 day' where id = '00000000-0000-4000-8000-0000000000a2';
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000a1';
do $$
begin
  assert public.cash_session_detail(current_setting('test.cash2')::uuid) ->> 'authorization_mode' = 'unico_administrador';
end $$;
reset role;
update auth.users set banned_until = null where id = '00000000-0000-4000-8000-0000000000a2';
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000a1';
do $$
declare
  v_cash uuid := current_setting('test.cash2')::uuid;
begin
  -- Desactivada desde la aplicación, tampoco cuenta.
  perform public.set_app_user_active('00000000-0000-4000-8000-0000000000a2', false);
  perform public.authorize_cash_exception_close(v_cash, 'Único administrador activo; verificado con recepción', true);
  assert (select status = 'cerrada' and self_authorized from public.cash_sessions where id = v_cash);
end $$;

-- ───────────── Desactivar corta el acceso en la siguiente consulta.
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000a1';
select public.set_app_user_active('00000000-0000-4000-8000-0000000000d4', false);
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000d4';
do $$
begin
  assert public.current_app_role() is null and public.my_staff_id() is null;
  assert (select count(*) from public.patients) = 0 and (select count(*) from public.appointments) = 0
     and (select count(*) from public.patient_visit_notes) = 0;
end $$;

-- ───────────── La aplicación anterior (cierre con efectivo contado) no cierra ninguna caja.
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000a1';
do $$
declare
  v_cash uuid;
  v_hint text;
begin
  v_cash := public.open_cash_session('a1000000-0000-4000-8000-000000000001', 100);
  begin perform public.close_cash_session(v_cash, 100, 'Desde la versión anterior'); raise exception 'cerró';
  exception when raise_exception then get stacked diagnostics v_hint = pg_exception_hint;
    assert v_hint = 'version_desactualizada', coalesce(v_hint, sqlerrm); end;
  assert (select status from public.cash_sessions where id = v_cash) = 'abierta';
  assert (select count(*) from public.cash_flows where session_id = v_cash) = 0, 'la vista anterior sigue legible';
end $$;

rollback;
