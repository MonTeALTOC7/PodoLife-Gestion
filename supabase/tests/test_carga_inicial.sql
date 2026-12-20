-- Pruebas de la carga inicial idempotente con datos ficticios.
begin;

insert into auth.users (id, email) values ('00000000-0000-4000-8000-000000000001', 'admin@ejemplo.test');
insert into public.app_admins (user_id) values ('00000000-0000-4000-8000-000000000001');

create temp table _payload as select jsonb_build_object(
  'source_name', 'fuente-ficticia.xlsx',
  'source_checksum', repeat('a', 64),
  'service_categories', jsonb_build_array(
    jsonb_build_object('source_key', 'cat:qa-a', 'name', 'Categoría QA A', 'sort_order', 1)),
  'services', jsonb_build_array(
    jsonb_build_object('source_key', 'srv:qa-1', 'category_key', 'cat:qa-a', 'name', 'Servicio QA 1'),
    jsonb_build_object('source_key', 'srv:qa-2', 'category_key', 'cat:qa-a', 'name', 'Servicio QA 2', 'duration_minutes', 45)),
  'service_prices', jsonb_build_array(
    jsonb_build_object('source_key', 'sp:qa-2', 'service_key', 'srv:qa-2', 'valid_from', '2026-06-15', 'price', 100)),
  'items', jsonb_build_array(
    jsonb_build_object('source_key', 'item:qa-p', 'name', 'Producto QA', 'kind', 'producto'),
    jsonb_build_object('source_key', 'item:qa-s', 'name', 'Suministro QA', 'kind', 'suministro', 'unit_code', 'caja')),
  'item_prices', jsonb_build_array(
    jsonb_build_object('source_key', 'ip:qa-p', 'item_key', 'item:qa-p', 'valid_from', '2026-06-15', 'sale_price', 50)),
  'staff_members', jsonb_build_array(
    jsonb_build_object('source_key', 'staff:qa-1', 'full_name', 'Persona QA', 'is_technician', true)),
  'staff_compensation', jsonb_build_array(
    jsonb_build_object('source_key', 'comp:qa-1', 'staff_key', 'staff:qa-1', 'valid_from', '2026-06-15',
                       'monthly_base_salary', null, 'salary_day_divisor', 30)),
  'commission_rules', jsonb_build_array(
    jsonb_build_object('source_key', 'rule:qa-prod', 'name', 'Regla QA producto', 'applies_to', 'producto',
                       'rate', 0.1, 'valid_from', '2026-06-15'))
) as p;
grant select on _payload to service_role, authenticated;

-- Primera carga.
set local role service_role;
do $$
declare
  r jsonb;
begin
  r := public.admin_import_catalog((select p from _payload));
  assert (r #>> '{services,inserted}')::int = 2, 'servicios insertados: ' || r::text;
  assert (r #>> '{items,inserted}')::int = 2, 'artículos insertados';
  assert (r #>> '{commission_rules,inserted}')::int = 1, 'reglas insertadas';
  assert (select count(*) from public.import_runs) = 1, 'registro de carga';
  assert not (select user_edited from public.services where source_key = 'srv:qa-1'), 'la carga no marca edición';
  assert (select monthly_base_salary is null from public.staff_compensation where source_key = 'comp:qa-1'),
    'base salarial faltante queda pendiente';

  -- Repetir la misma carga no cambia nada.
  r := public.admin_import_catalog((select p from _payload));
  assert (r #>> '{services,inserted}')::int = 0 and (r #>> '{services,updated}')::int = 0, 'idempotencia: ' || r::text;
  assert (select count(*) from public.services) = 2, 'sin duplicados';
end $$;
reset role;

-- El administrador edita un servicio y desactiva un artículo.
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
update public.services set name = 'Servicio QA 1 (editado)' where source_key = 'srv:qa-1';
update public.items set is_active = false where source_key = 'item:qa-s';
reset role;

-- Nueva carga con cambios de origen: no restaura valores sobre ediciones.
set local role service_role;
do $$
declare
  r jsonb;
  p jsonb := (select p from _payload);
begin
  p := jsonb_set(p, '{services,0,name}', '"Servicio QA 1 (fuente)"');
  p := jsonb_set(p, '{services,1,name}', '"Servicio QA 2 (fuente)"');
  p := jsonb_set(p, '{items,1,name}', '"Suministro QA (fuente)"');
  r := public.admin_import_catalog(p);
  assert (r #>> '{services,kept_user_edits}')::int = 1, 'edición conservada: ' || r::text;
  assert (r #>> '{services,updated}')::int = 1, 'servicio no editado actualizado';
  assert (select name from public.services where source_key = 'srv:qa-1') = 'Servicio QA 1 (editado)', 'nombre editado intacto';
  assert (select name from public.services where source_key = 'srv:qa-2') = 'Servicio QA 2 (fuente)', 'nombre actualizado';
  assert (select name from public.items where source_key = 'item:qa-s') = 'Suministro QA', 'artículo desactivado no se toca';
  assert not (select is_active from public.items where source_key = 'item:qa-s'), 'sigue desactivado';
end $$;

-- Una referencia inexistente aborta toda la carga.
do $$
declare
  before_count int := (select count(*) from public.services);
begin
  begin
    perform public.admin_import_catalog(jsonb_build_object(
      'source_name', 'x', 'source_checksum', repeat('b', 64),
      'services', jsonb_build_array(jsonb_build_object('source_key', 'srv:nuevo', 'name', 'Nuevo')),
      'service_prices', jsonb_build_array(jsonb_build_object('source_key', 'sp:x', 'service_key', 'srv:no-existe',
                                                              'valid_from', '2026-06-15', 'price', 1))));
    raise exception 'debió fallar por referencia inexistente';
  exception when foreign_key_violation then null;
  end;
  assert (select count(*) from public.services) = before_count, 'nada aplicado tras error';
end $$;

-- Carga sin checksum: rechazada.
do $$
begin
  begin
    perform public.admin_import_catalog('{"source_name":"x"}'::jsonb);
    raise exception 'debió exigir checksum';
  exception when invalid_parameter_value then null;
  end;
end $$;
reset role;

rollback;
