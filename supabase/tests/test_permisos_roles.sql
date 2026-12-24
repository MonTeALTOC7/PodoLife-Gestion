-- Perfiles y permisos aplicados por RLS y por las funciones. Datos ficticios.
begin;

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000000a1', 'admin@ejemplo.test'),
  ('00000000-0000-4000-8000-0000000000c3', 'recepcion@ejemplo.test'),
  ('00000000-0000-4000-8000-0000000000d4', 'tecnico@ejemplo.test'),
  ('00000000-0000-4000-8000-0000000000e5', 'sinperfil@ejemplo.test'),
  ('00000000-0000-4000-8000-0000000000f6', 'nuevo@ejemplo.test');
insert into public.app_admins (user_id, display_name) values ('00000000-0000-4000-8000-0000000000a1', 'Administradora');
select set_config('app.importing', 'on', true);
insert into public.branches (id, code, name) values ('91000000-0000-4000-8000-000000000001', 'QA-PM', 'Permisos QA');
insert into public.payment_methods (id, code, name, kind) values
  ('93000000-0000-4000-8000-000000000001', 'QA-PM-EF', 'Efectivo PM', 'efectivo');
insert into public.staff_members (id, full_name, is_technician) values
  ('94000000-0000-4000-8000-000000000001', 'Técnica PM', true);
insert into public.staff_compensation (staff_id, valid_from, monthly_base_salary, salary_day_divisor) values
  ('94000000-0000-4000-8000-000000000001', public.clinic_today() - 400, 9000, 30);
insert into public.services (id, name, duration_minutes) values ('95000000-0000-4000-8000-000000000001', 'Servicio PM', 45);
insert into public.patients (id, full_name) values ('96000000-0000-4000-8000-000000000001', 'Paciente PM');
insert into public.service_staff (service_id, staff_id) values ('95000000-0000-4000-8000-000000000001', '94000000-0000-4000-8000-000000000001');
select set_config('app.importing', 'off', true);
insert into public.app_users (user_id, role, display_name, staff_id) values
  ('00000000-0000-4000-8000-0000000000c3', 'recepcion', 'Recepción QA', null),
  ('00000000-0000-4000-8000-0000000000d4', 'tecnico', 'Técnico QA', '94000000-0000-4000-8000-000000000001');

create temporary table ids (k text primary key, v uuid) on commit drop;
grant all on ids to authenticated;
set local role authenticated;

-- ───────────── Matriz efectiva por perfil.
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000a1';
do $$
begin
  assert public.current_app_role() = 'administrador';
  assert public.has_permission('cash.authorize') and public.has_permission('users.manage') and public.has_permission('payroll.read');
  assert (public.my_access() ->> 'role') = 'administrador';
  assert (select count(*) from public.staff_compensation) = 1, 'admin ve salarios';
end $$;

set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000c3';
do $$
declare
  v_n integer;
begin
  assert public.current_app_role() = 'recepcion';
  assert public.has_permission('cash.operate') and public.has_permission('sales.write') and public.has_permission('agenda.write');
  assert not public.has_permission('cash.authorize') and not public.has_permission('clinical.read')
     and not public.has_permission('finance.read') and not public.has_permission('payroll.read')
     and not public.has_permission('users.manage') and not public.has_permission('settings.write'), 'recepción sin permisos críticos';
  -- Lecturas permitidas.
  assert (select count(*) from public.patients) = 1 and (select count(*) from public.branches) = 1;
  assert (select count(*) from public.clinic_settings) = 1, 'datos de la clínica para encabezados';
  -- Lecturas negadas: salarios, gastos, compras, planilla, comisiones, notas clínicas, alertas, usuarios.
  assert (select count(*) from public.staff_compensation) = 0, 'recepción no ve salarios';
  assert (select count(*) from public.commission_rules) = 0 and (select count(*) from public.payroll_runs) = 0
     and (select count(*) from public.expenses) = 0 and (select count(*) from public.purchases) = 0
     and (select count(*) from public.suppliers) = 0 and (select count(*) from public.payroll_advances) = 0, 'finanzas ocultas';
  assert (select count(*) from public.patient_visit_notes) = 0, 'sin expediente clínico';
  assert (select count(*) from public.app_users) = 1, 'solo su propia fila de usuario';
  -- Escrituras directas negadas.
  update public.clinic_settings set trade_name = 'X';
  get diagnostics v_n = row_count;
  assert v_n = 0, 'recepción no edita la configuración';
  begin
    insert into public.services (name, duration_minutes) values ('No', 30);
    raise exception 'recepción no edita catálogos';
  exception when insufficient_privilege then null;
  end;
  -- Pacientes: sí puede registrar y editar (no eliminar).
  insert into public.patients (full_name) values ('Paciente nuevo PM');
  update public.patients set phone = '8888 0000' where full_name = 'Paciente nuevo PM';
  delete from public.patients where full_name = 'Paciente nuevo PM';
  get diagnostics v_n = row_count;
  assert v_n = 0, 'recepción no elimina pacientes';
  -- Funciones administrativas negadas.
  begin perform public.payroll_preview(public.clinic_today() - 14, public.clinic_today()); raise exception 'planilla';
  exception when insufficient_privilege then null; end;
  begin perform public.record_expense(gen_random_uuid(), '{}'::jsonb); raise exception 'gasto';
  exception when insufficient_privilege then null; end;
  begin perform public.save_supplier(null, 'Proveedor X'); raise exception 'proveedor';
  exception when insufficient_privilege then null; end;
  begin perform public.list_app_users(); raise exception 'usuarios';
  exception when insufficient_privilege then null; end;
  begin perform public.assign_app_user('nuevo@ejemplo.test', 'tecnico', 'Nuevo'); raise exception 'asignar';
  exception when insufficient_privilege then null; end;
  begin perform public.void_sale(gen_random_uuid(), 'Intento de anulación sin permiso'); raise exception 'anular venta';
  exception when insufficient_privilege then null; end;
  -- Agenda: sí.
  perform public.schedule_appointment('96000000-0000-4000-8000-000000000001',
    '95000000-0000-4000-8000-000000000001', '94000000-0000-4000-8000-000000000001',
    '91000000-0000-4000-8000-000000000001', ((now() at time zone 'America/Managua')::date + 2 + time '10:00') at time zone 'America/Managua', null, 'presencial', null, true, gen_random_uuid());
end $$;

set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000d4';
do $$
declare
  v_app uuid;
begin
  assert public.current_app_role() = 'tecnico';
  assert public.has_permission('clinical.write') and public.has_permission('agenda.attend')
     and not public.has_permission('cash.read') and not public.has_permission('sales.read')
     and not public.has_permission('agenda.write') and not public.has_permission('patients.write'), 'permisos del técnico';
  assert (select count(*) from public.patients) = 1 and (select count(*) from public.appointments) = 1, 'técnico ve solo su agenda y sus pacientes';
  assert (select count(*) from public.sales) = 0 and (select count(*) from public.cash_sessions) = 0
     and (select count(*) from public.staff_compensation) = 0 and (select count(*) from public.expenses) = 0, 'sin ventas, caja ni salarios';
  begin perform public.open_cash_session('91000000-0000-4000-8000-000000000001', 0); raise exception 'caja';
  exception when insufficient_privilege then null; end;
  begin perform public.confirm_sale(gen_random_uuid(), '{}'::jsonb); raise exception 'venta';
  exception when insufficient_privilege then null; end;
  begin perform public.submit_cash_count(gen_random_uuid(), gen_random_uuid(), 1); raise exception 'conteo';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.patients (full_name) values ('No debe poder');
    raise exception 'técnico no registra pacientes';
  exception when insufficient_privilege then null; end;
  begin perform public.schedule_appointment('96000000-0000-4000-8000-000000000001',
    '95000000-0000-4000-8000-000000000001', '94000000-0000-4000-8000-000000000001',
    '91000000-0000-4000-8000-000000000001', now() + interval '3 days', null, 'presencial', null, true, gen_random_uuid());
    raise exception 'técnico no agenda';
  exception when insufficient_privilege then null; end;
  -- Cambia el estado de una atención (agenda.attend) y registra notas clínicas.
  select id into v_app from public.appointments limit 1;
  perform public.set_appointment_status(v_app, (select version from public.appointments where id = v_app), 'confirmada', null);
  insert into public.patient_visit_notes (patient_id, appointment_id, kind, body, follow_up_on)
  values ('96000000-0000-4000-8000-000000000001', v_app, 'observacion', 'Hallux valgus leve, sin dolor', null);
  insert into public.patient_visit_notes (patient_id, kind, body, follow_up_on)
  values ('96000000-0000-4000-8000-000000000001', 'recomendacion', 'Calzado amplio; control en 30 días', public.clinic_today() + 30);
  assert (select count(*) from public.patient_visit_notes) = 2 and (select author_name from public.patient_visit_notes limit 1) = 'Técnico QA';
  begin
    insert into public.patient_visit_notes (patient_id, kind, body, author_id)
    values ('96000000-0000-4000-8000-000000000001', 'observacion', 'Suplantar autor', '00000000-0000-4000-8000-0000000000a1');
    raise exception 'no se firma a nombre de otro';
  exception when insufficient_privilege then null; when others then if sqlstate = 'P0001' then raise; end if; end;
  begin
    update public.patient_visit_notes set body = 'Editada en silencio';
    raise exception 'notas inmutables';
  exception when insufficient_privilege then null; end;
end $$;

-- Recepción no lee las notas clínicas; el administrador sí.
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000c3';
do $$ begin assert (select count(*) from public.patient_visit_notes) = 0, 'recepción no lee notas clínicas'; end $$;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000a1';
do $$ begin assert (select count(*) from public.patient_visit_notes) = 2, 'administrador lee notas clínicas'; end $$;

-- Usuario autenticado sin perfil: sin acceso a nada.
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000e5';
do $$
begin
  assert public.current_app_role() is null and not public.has_permission('catalog.read');
  assert (select count(*) from public.patients) = 0 and (select count(*) from public.branches) = 0
     and (select count(*) from public.clinic_settings) = 0 and (select count(*) from public.appointments) = 0;
  assert jsonb_array_length(public.my_access() -> 'permissions') = 0;
  begin perform public.open_cash_session('91000000-0000-4000-8000-000000000001', 0); raise exception 'caja';
  exception when insufficient_privilege then null; end;
end $$;

-- ───────────── Administración de usuarios (solo administrador; sin tocar la cuenta administradora).
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000a1';
do $$
declare
  v_hint text;
begin
  perform public.assign_app_user('NUEVO@ejemplo.test', 'recepcion', 'Nuevo usuario');
  assert (select role from public.app_users where user_id = '00000000-0000-4000-8000-0000000000f6') = 'recepcion';
  assert jsonb_array_length(public.list_app_users()) = 4, 'lista: administrador + 3 usuarios';
  begin perform public.assign_app_user('a@no-existe.test', 'recepcion', 'X'); raise exception 'inexistente';
  exception when raise_exception then
    get stacked diagnostics v_hint = pg_exception_hint;
    assert v_hint = 'usuario_inexistente', 'sin registro público: ' || coalesce(v_hint, '');
  end;
  begin perform public.assign_app_user('admin@ejemplo.test', 'tecnico', 'Degradar'); raise exception 'admin intacto';
  exception when raise_exception then null; end;
  begin perform public.assign_app_user('nuevo@ejemplo.test', 'superusuario', 'Ascender'); raise exception 'perfil inventado';
  exception when raise_exception then assert sqlerrm like 'Perfil no válido%', sqlerrm; end;
  begin perform public.set_app_user_active('00000000-0000-4000-8000-0000000000a1', false); raise exception 'admin intacto';
  exception when raise_exception then null; end;
  perform public.set_app_user_active('00000000-0000-4000-8000-0000000000f6', false);
  assert (select is_active from public.app_users where user_id = '00000000-0000-4000-8000-0000000000f6') = false;
  assert (select count(*) from public.app_admins) = 1 and public.current_app_role() = 'administrador';
end $$;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000f6';
do $$ begin assert public.current_app_role() is null, 'usuario desactivado sin acceso'; end $$;

-- Usuario anónimo: sin acceso a datos ni funciones.
reset role;
set local role anon;
do $$
begin
  begin perform count(*) from public.patients; raise exception 'anon lee pacientes';
  exception when insufficient_privilege then null; end;
  begin perform public.has_permission('catalog.read'); raise exception 'anon ejecuta';
  exception when insufficient_privilege then null; end;
  begin perform public.submit_cash_count(gen_random_uuid(), gen_random_uuid(), 1); raise exception 'anon';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- Ninguna tabla nueva sin RLS; las funciones internas no se ejecutan desde la API.
do $$
declare
  f text;
begin
  assert not exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
                      where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity), 'todas las tablas con RLS';
  foreach f in array array['public._user_label(uuid)', 'public._check_denominations(jsonb, numeric)'] loop
    assert not has_function_privilege('authenticated', f, 'execute') and not has_function_privilege('anon', f, 'execute'), f;
  end loop;
  foreach f in array array['public.submit_cash_count(uuid, uuid, numeric, jsonb, text)', 'public.my_access()',
                           'public.authorize_cash_exception_close(uuid, text, boolean)'] loop
    assert has_function_privilege('authenticated', f, 'execute') and not has_function_privilege('anon', f, 'execute'), f;
  end loop;
end $$;

rollback;
