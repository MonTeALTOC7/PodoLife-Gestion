-- Permisos individuales: plantillas intactas, diferencias por usuario aplicadas por la base de datos,
-- sin ascensos ni combinaciones a medias. Datos ficticios.
begin;

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000000a1', 'admin@ejemplo.test'),
  ('00000000-0000-4000-8000-0000000000b2', 'admin2@ejemplo.test'),
  ('00000000-0000-4000-8000-0000000000c3', 'recepcion@ejemplo.test'),
  ('00000000-0000-4000-8000-0000000000c4', 'recepcion2@ejemplo.test'),
  ('00000000-0000-4000-8000-0000000000d4', 'tecnico@ejemplo.test');
insert into public.app_admins (user_id, display_name) values ('00000000-0000-4000-8000-0000000000a1', 'Administradora');
select set_config('app.importing', 'on', true);
insert into public.branches (id, code, name) values ('91000000-0000-4000-8000-000000000001', 'QA-PI', 'Permisos QA');
insert into public.warehouses (id, branch_id, code, name) values
  ('92000000-0000-4000-8000-000000000001', '91000000-0000-4000-8000-000000000001', 'QA-PI-A', 'Almacén PI');
insert into public.payment_methods (id, code, name, kind) values
  ('93000000-0000-4000-8000-000000000002', 'QA-PI-TR', 'Transferencia PI', 'transferencia');
insert into public.staff_members (id, full_name, is_technician) values
  ('94000000-0000-4000-8000-000000000001', 'Técnica PI', true),
  ('94000000-0000-4000-8000-000000000002', 'Otra técnica PI', true);
insert into public.staff_compensation (staff_id, valid_from, monthly_base_salary, salary_day_divisor) values
  ('94000000-0000-4000-8000-000000000001', public.clinic_today() - 400, 9000, 30);
insert into public.patients (id, full_name) values ('96000000-0000-4000-8000-000000000001', 'Paciente PI');
insert into public.items (id, name, kind, unit_code) values
  ('97000000-0000-4000-8000-000000000001', 'Insumo PI', 'suministro', (select code from public.units order by code limit 1));
insert into public.catalog_review_flags (source_key, entity, entity_key, field, reason, message) values
  ('flag:qa-pi-1', 'staff', 'staff:qa', 'monthly_base_salary', 'ausente', 'Salario por validar'),
  ('flag:qa-pi-2', 'item', 'item:qa', 'sale_price', 'ausente', 'Precio por validar');
select set_config('app.importing', 'off', true);
insert into public.app_users (user_id, role, display_name, staff_id) values
  ('00000000-0000-4000-8000-0000000000b2', 'administrador', 'Segunda administradora', null),
  ('00000000-0000-4000-8000-0000000000c3', 'recepcion', 'Recepción PI', null),
  ('00000000-0000-4000-8000-0000000000c4', 'recepcion', 'Otra recepción PI', null),
  ('00000000-0000-4000-8000-0000000000d4', 'tecnico', 'Técnico PI', '94000000-0000-4000-8000-000000000001');

-- ───────────── Reglas de fondo: todo permiso ofrecido tiene efecto real y no queda nada atado a «ser administrador».
do $$
declare
  v text;
begin
  select string_agg(r.permission, ', ') into v from public.permission_rules r
   where not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace
                       and p.prosrc like '%has_permission(''' || r.permission || ''')%')
     and not exists (select 1 from pg_policies p where p.schemaname = 'public'
                       and coalesce(p.qual, '') || coalesce(p.with_check, '') like '%has_permission(''' || r.permission || '''::text)%');
  assert v is null, 'permisos sin efecto en la base: ' || v;
  select string_agg(p.proname, ', ') into v from pg_proc p
   where p.pronamespace = 'public'::regnamespace and p.prosrc like '%is_admin()%';
  assert v is null, 'funciones que siguen exigiendo ser administrador: ' || v;
  select string_agg(p.tablename, ', ') into v from pg_policies p
   where p.schemaname = 'public' and coalesce(p.qual, '') like '%is_admin()%'
     and p.tablename <> 'document_counters'
     and not exists (select 1 from pg_policies q where q.schemaname = 'public' and q.tablename = p.tablename
                       and coalesce(q.qual, '') like '%has_permission(%');
  assert v is null, 'tablas legibles solo por el administrador: ' || v;
  -- Las dependencias son permisos existentes y cada plantilla las cumple.
  assert not exists (select 1 from public.permission_rules r, unnest(r.requires) d
                      where not exists (select 1 from public.permission_rules x where x.permission = d));
  select string_agg(rp.role || ':' || rp.permission, ', ') into v
    from public.role_permissions rp join public.permission_rules r using (permission)
   where not r.requires <@ (select array_agg(t.permission) from public.role_permissions t where t.role = rp.role);
  assert v is null, 'plantillas incompletas: ' || v;
  assert (select count(*) from public.role_permissions where role = 'administrador')
       = (select count(*) from public.permission_rules), 'el administrador tiene todos los permisos';
  assert (select array_agg(permission order by permission) from public.role_permissions where role = 'recepcion')
    = array['agenda.attend','agenda.read','agenda.write','cash.operate','cash.read','catalog.read','clinic.read',
            'inventory.read','patients.read','patients.write','records.all','sales.read','sales.write'], 'recepción no cambió';
  assert (select array_agg(permission order by permission) from public.role_permissions where role = 'tecnico')
    = array['agenda.attend','agenda.read','catalog.read','clinic.read','clinical.read','clinical.write','patients.read'],
    'técnico no cambió';
end $$;

create temporary table ids (k text primary key, v uuid) on commit drop;
grant all on ids to authenticated;
set local role authenticated;

-- ───────────── Nadie escribe las tablas directamente ni se ajusta a sí mismo.
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000c3';
do $$
begin
  begin insert into public.app_user_permissions values (auth.uid(), 'finance.read', true); raise exception 'autoasignación';
  exception when insufficient_privilege then null; end;
  begin insert into public.role_permissions values ('recepcion', 'finance.read'); raise exception 'plantilla';
  exception when insufficient_privilege then null; end;
  begin update public.permission_rules set customizable = true; raise exception 'reglas';
  exception when insufficient_privilege then null; end;
  begin perform public.set_app_user_permissions(auth.uid(), array['finance.read']); raise exception 'sin permiso';
  exception when insufficient_privilege then null; end;
  begin perform public._configured_permissions(auth.uid(), 'administrador'); raise exception 'función interna';
  exception when insufficient_privilege then null; end;
  begin perform public._post_inventory_document(gen_random_uuid(), 'entrada', gen_random_uuid(), '[]'); raise exception 'inventario interno';
  exception when insufficient_privilege then null; end;
  assert not (public.my_access() ->> 'customized')::boolean and jsonb_array_length(public.my_access() -> 'permissions') = 13;
end $$;

-- ───────────── Validaciones al definir permisos.
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000a1';
do $$
declare
  c3 constant uuid := '00000000-0000-4000-8000-0000000000c3';
  base text[];
  v_hint text;
  t record;
begin
  select array_agg(permission) into base from public.role_permissions where role = 'recepcion';
  for t in select * from (values
      (base || 'users.manage'::text, 'permiso_fijo'),
      (array_remove(base, 'catalog.read'), 'permiso_fijo'),
      ('{}'::text[], 'permiso_fijo'),
      (base || 'todo'::text, 'permiso_desconocido'),
      (base || null::text, 'permiso_desconocido'),
      (array_remove(base, 'records.all'), 'ficha_requerida'),
      (array_remove(base, 'cash.read'), 'dependencia'),
      (base || 'finance.write'::text, 'dependencia'),
      (base || 'payroll.write'::text, 'dependencia'),
      (base || 'clinical.write'::text, 'dependencia')) x(perms, hint) loop
    v_hint := null;
    begin
      perform public.set_app_user_permissions(c3, t.perms);
    exception when raise_exception then get stacked diagnostics v_hint = pg_exception_hint;
    end;
    assert v_hint = t.hint, format('se esperaba %s y llegó %s', t.hint, coalesce(v_hint, 'aceptado'));
  end loop;
  begin perform public.set_app_user_permissions(auth.uid(), base); raise exception using errcode = 'P0002', message = 'cuenta original';
  exception when raise_exception then null; end;
  begin perform public.set_app_user_permissions('00000000-0000-4000-8000-0000000000b2', base);
    raise exception using errcode = 'P0002', message = 'administrador recortado';
  exception when raise_exception then get stacked diagnostics v_hint = pg_exception_hint; assert v_hint = 'perfil_completo'; end;
  assert not exists (select 1 from public.app_user_permissions) and not exists (select 1 from public.app_user_permission_log),
    'los intentos rechazados no dejan rastro ni cambios';
end $$;

-- ───────────── Conceder: gastos y compras, sin planilla ni ajustes de inventario.
do $$
declare
  base text[];
  v text[];
  u jsonb;
begin
  select array_agg(permission) into base from public.role_permissions where role = 'recepcion';
  v := public.set_app_user_permissions('00000000-0000-4000-8000-0000000000c3', base || array['finance.read', 'finance.write', 'finance.write']);
  assert cardinality(v) = 15;
  assert (select count(*) from public.app_user_permissions) = 2, 'solo se guardan las diferencias';
  select x into u from jsonb_array_elements(public.list_app_users()) x where x ->> 'user_id' = '00000000-0000-4000-8000-0000000000c3';
  assert (u ->> 'customized')::boolean and u ->> 'permissions_changed_by' = 'Administradora' and jsonb_array_length(u -> 'permissions') = 15;
  select x into u from jsonb_array_elements(public.list_app_users()) x where x ->> 'user_id' = '00000000-0000-4000-8000-0000000000c4';
  assert not (u ->> 'customized')::boolean, 'las demás personas del mismo perfil no cambian';
  -- Guardar lo mismo no agrega historial.
  perform public.set_app_user_permissions('00000000-0000-4000-8000-0000000000c3', v);
  assert (select count(*) from public.app_user_permission_log) = 1;
end $$;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000c3';
do $$
declare
  v_buy uuid;
  v_n integer;
begin
  assert (public.my_access() ->> 'customized')::boolean and public.my_access() -> 'permissions' ? 'finance.write';
  perform public.record_expense(gen_random_uuid(), jsonb_build_object('branch_id', '91000000-0000-4000-8000-000000000001',
    'category', 'Limpieza', 'description', 'Gasto PI', 'amount', '120.00',
    'payment_method_id', '93000000-0000-4000-8000-000000000002', 'reference', 'TR-1'));
  assert (select count(*) from public.expenses) = 1, 'registra y consulta gastos';
  -- La compra mueve el inventario aunque no pueda hacer ajustes sueltos.
  insert into ids values ('proveedor', public.save_supplier(null, 'Proveedor PI'));
  v_buy := public.record_purchase(gen_random_uuid(), jsonb_build_object(
    'supplier_id', (select v from ids where k = 'proveedor'), 'warehouse_id', '92000000-0000-4000-8000-000000000001',
    'lines', jsonb_build_array(jsonb_build_object('item_id', '97000000-0000-4000-8000-000000000001', 'quantity', '5', 'unit_cost', '10'))));
  assert (select quantity from public.stock_balances where item_id = '97000000-0000-4000-8000-000000000001') = 5;
  assert (select count(*) from public.report_purchases_expenses(public.clinic_today(), public.clinic_today())) is not null;
  perform public.report_management(public.clinic_today(), public.clinic_today());
  begin perform public.post_inventory_document(gen_random_uuid(), 'entrada', '92000000-0000-4000-8000-000000000001',
      '[{"item_id":"97000000-0000-4000-8000-000000000001","quantity":1}]'); raise exception 'ajuste suelto';
  exception when insufficient_privilege then null; end;
  perform public.void_purchase(v_buy, 'Anulación de prueba PI');
  -- Lo no concedido sigue cerrado.
  assert (select count(*) from public.staff_compensation) = 0 and (select count(*) from public.payroll_runs) = 0
     and (select count(*) from public.staff_attendance) = 0 and (select count(*) from public.catalog_review_flags) = 0;
  begin perform public.approve_payroll(gen_random_uuid(), '{}'::jsonb); raise exception 'planilla';
  exception when insufficient_privilege then null; end;
  begin perform public.record_advance(gen_random_uuid(), '{}'::jsonb); raise exception 'adelanto';
  exception when insufficient_privilege then null; end;
  begin perform public.save_attendance('94000000-0000-4000-8000-000000000001', public.clinic_today(), 'trabajado'); raise exception 'asistencia';
  exception when insufficient_privilege then null; end;
  begin perform public.list_app_users(); raise exception 'usuarios';
  exception when insufficient_privilege then null; end;
  begin perform public.assign_app_user('recepcion@ejemplo.test', 'administrador', 'Ascenso'); raise exception 'ascenso';
  exception when insufficient_privilege then null; end;
  update public.clinic_settings set trade_name = 'X'; get diagnostics v_n = row_count; assert v_n = 0, 'configuración';
  update public.items set name = 'X'; get diagnostics v_n = row_count; assert v_n = 0, 'catálogo';
  assert (select count(*) from public.app_user_permissions) = 2 and (select count(*) from public.app_user_permission_log) = 0,
    've sus ajustes, no el historial';
end $$;
-- Otra persona de recepción no recibió nada.
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000c4';
do $$
begin
  assert not public.has_permission('finance.read') and (select count(*) from public.expenses) = 0
     and (select count(*) from public.app_user_permissions) = 0;
end $$;

-- ───────────── Existencias: recepción ve como contado lo contado, sin leer movimientos ni documentos.
do $$
begin
  assert (select counted from public.report_stock() where item_id = '97000000-0000-4000-8000-000000000001'), 'contado para recepción';
  assert (select count(*) from public.inventory_movements) = 0 and (select count(*) from public.inventory_documents) = 0;
end $$;

-- ───────────── Conceder uno a uno el resto: catálogo, configuración, planilla, inventario.
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000a1';
select public.set_app_user_permissions('00000000-0000-4000-8000-0000000000c4',
  (select array_agg(permission) from public.role_permissions where role = 'recepcion') || array['catalog.write', 'inventory.write']) is not null as ok \gset
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000c4';
do $$
declare
  v_n integer;
begin
  update public.items set name = 'Insumo PI renombrado' where id = '97000000-0000-4000-8000-000000000001';
  get diagnostics v_n = row_count; assert v_n = 1, 'edita catálogo';
  insert into public.services (name, duration_minutes) values ('Servicio PI', 30);
  perform public.post_inventory_document(gen_random_uuid(), 'entrada', '92000000-0000-4000-8000-000000000001',
    '[{"item_id":"97000000-0000-4000-8000-000000000001","quantity":3}]');
  assert (select array_agg(entity) from public.catalog_review_flags) = array['item'], 'pendientes de catálogo, nunca de salarios';
  update public.staff_members set full_name = 'X'; get diagnostics v_n = row_count; assert v_n = 0, 'personal';
  update public.payment_methods set name = 'X'; get diagnostics v_n = row_count; assert v_n = 0, 'medios de pago';
  begin perform public.record_expense(gen_random_uuid(), '{}'::jsonb); raise exception 'gasto';
  exception when insufficient_privilege then null; end;
end $$;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000a1';
select public.set_app_user_permissions('00000000-0000-4000-8000-0000000000c4',
  (select array_agg(permission) from public.role_permissions where role = 'recepcion') || array['settings.write', 'payroll.read']) is not null as ok \gset
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000c4';
do $$
declare
  v_n integer;
begin
  update public.clinic_settings set trade_name = 'Clínica PI'; get diagnostics v_n = row_count; assert v_n = 1, 'configura la clínica';
  update public.items set name = 'X'; get diagnostics v_n = row_count; assert v_n = 0, 'el permiso retirado deja de regir de inmediato';
  assert (select count(*) from public.staff_compensation) = 1, 'consulta salarios';
  perform public.payroll_preview(public.clinic_today() - 14, public.clinic_today());
  perform public.attendance_sheet(public.clinic_today() - 14, public.clinic_today());
  update public.staff_compensation set monthly_base_salary = 1; get diagnostics v_n = row_count; assert v_n = 0, 'consultar no es modificar';
  begin perform public.save_attendance('94000000-0000-4000-8000-000000000001', public.clinic_today(), 'trabajado'); raise exception 'asistencia';
  exception when insufficient_privilege then null; end;
end $$;

-- ───────────── Retirar: recepción sin caja ni cobros.
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000a1';
select public.set_app_user_permissions('00000000-0000-4000-8000-0000000000c4',
  array['catalog.read','clinic.read','agenda.read','agenda.write','agenda.attend','patients.read','patients.write','records.all']) is not null as ok \gset
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000c4';
do $$
begin
  assert (select count(*) from public.patients) = 1 and (select count(*) from public.payment_methods) = 1;
  assert (select count(*) from public.sales) = 0 and (select count(*) from public.stock_balances) = 0;
  begin perform public.open_cash_session('91000000-0000-4000-8000-000000000001', 0); raise exception 'caja';
  exception when insufficient_privilege then null; end;
  begin perform public.confirm_sale(gen_random_uuid(), '{}'::jsonb); raise exception 'venta';
  exception when insufficient_privilege then null; end;
  begin perform public.report_stock(); raise exception 'existencias';
  exception when insufficient_privilege then null; end;
end $$;

-- ───────────── Técnico: registra consumo de insumos y sigue limitado a su ficha.
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000a1';
select public.set_app_user_permissions('00000000-0000-4000-8000-0000000000d4',
  (select array_agg(permission) from public.role_permissions where role = 'tecnico') || array['inventory.read', 'inventory.write']) is not null as ok \gset
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000d4';
do $$
begin
  perform public.post_inventory_document(gen_random_uuid(), 'consumo', '92000000-0000-4000-8000-000000000001',
    '[{"item_id":"97000000-0000-4000-8000-000000000001","quantity":1}]', p_reason => 'Atención de prueba');
  assert (select count(*) from public.patients) = 0 and (select count(*) from public.staff_members) = 1, 'solo lo propio';
end $$;

-- ───────────── Autorizar cierres: la separación de funciones incluye a quien recibió el permiso.
reset role;
do $$ begin assert public._active_admins() = 2, 'dos administradores'; end $$;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000a1';
select public.set_app_user_permissions('00000000-0000-4000-8000-0000000000c3',
  (select array_agg(permission) from public.role_permissions where role = 'recepcion') || array['cash.authorize']) is not null as ok \gset
reset role;
do $$ begin assert public._active_admins() = 3, 'cuenta a quien puede autorizar'; end $$;
set local role authenticated;

-- ───────────── Desactivar corta todo; reactivar con el mismo perfil conserva los ajustes; cambiar de perfil los reinicia.
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000a1';
select public.set_app_user_active('00000000-0000-4000-8000-0000000000c3', false);
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000c3';
do $$ begin
  assert not public.has_permission('cash.authorize') and not public.has_permission('catalog.read')
     and jsonb_array_length(public.my_access() -> 'permissions') = 0, 'desactivado sin ningún permiso, ni los concedidos';
end $$;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000a1';
do $$
declare
  c3 constant uuid := '00000000-0000-4000-8000-0000000000c3';
begin
  perform public.assign_app_user('recepcion@ejemplo.test', 'recepcion', 'Recepción PI, nuevo nombre');
  assert (select count(*) from public.app_user_permissions where user_id = c3) = 1, 'cambiar el nombre conserva los ajustes';
  perform public.assign_app_user('recepcion@ejemplo.test', 'administrador', 'Recepción PI');
  assert (select count(*) from public.app_user_permissions where user_id = c3) = 0, 'el perfil nuevo empieza limpio';
  assert (select event from public.app_user_permission_log where user_id = c3 order by id desc limit 1) = 'cambio_perfil';
  perform public.assign_app_user('recepcion@ejemplo.test', 'recepcion', 'Recepción PI');
  -- Restablecer la plantilla.
  perform public.set_app_user_permissions('00000000-0000-4000-8000-0000000000d4', null);
  assert (select count(*) from public.app_user_permissions where user_id = '00000000-0000-4000-8000-0000000000d4') = 0;
  assert (select event from public.app_user_permission_log order by id desc limit 1) = 'plantilla';
end $$;

-- ───────────── El historial no se altera, ni siquiera desde el servidor.
reset role;
do $$
begin
  begin update public.app_user_permission_log set event = 'plantilla'; raise exception 'historial editable';
  exception when insufficient_privilege or object_not_in_prerequisite_state then null;
            when raise_exception then assert sqlerrm <> 'historial editable', sqlerrm; end;
  assert has_function_privilege('authenticated', 'public.set_app_user_permissions(uuid, text[])', 'execute')
     and not has_function_privilege('anon', 'public.set_app_user_permissions(uuid, text[])', 'execute');
  assert not has_function_privilege('anon', 'public.post_inventory_document(uuid, text, uuid, jsonb, uuid, text, text, text, text)', 'execute')
     and not has_function_privilege('anon', 'public._item_counted(uuid, uuid)', 'execute');
end $$;

rollback;
