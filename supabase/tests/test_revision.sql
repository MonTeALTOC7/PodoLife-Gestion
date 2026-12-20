-- Campos pendientes de revisión: creación por la carga, permisos y resolución automática.
begin;

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000000a1', 'admin@ejemplo.test'),
  ('00000000-0000-4000-8000-0000000000b2', 'otro@ejemplo.test');
insert into public.app_admins (user_id) values ('00000000-0000-4000-8000-0000000000a1');

create temp table _payload as select jsonb_build_object(
  'source_name', 'fuente-ficticia.xlsx',
  'source_checksum', repeat('b', 64),
  'services', jsonb_build_array(jsonb_build_object('source_key', 'srv:qa-podo', 'name', 'Podología QA')),
  'items', jsonb_build_array(
    jsonb_build_object('source_key', 'item:qa-sebo', 'name', 'Crema QA', 'kind', 'producto'),
    jsonb_build_object('source_key', 'item:qa-talco', 'name', 'Talco QA', 'kind', 'producto')),
  'item_prices', jsonb_build_array(
    jsonb_build_object('source_key', 'iprice:qa-talco', 'item_key', 'item:qa-talco', 'valid_from', '2026-06-15', 'sale_price', 150)),
  'staff_members', jsonb_build_array(
    jsonb_build_object('source_key', 'staff:qa-1', 'full_name', 'Persona QA', 'is_technician', false)),
  'staff_compensation', jsonb_build_array(
    jsonb_build_object('source_key', 'comp:qa-1', 'staff_key', 'staff:qa-1', 'valid_from', '2026-06-15',
                       'monthly_base_salary', null, 'salary_day_divisor', 30)),
  'commission_rules', jsonb_build_array(
    jsonb_build_object('source_key', 'rule:equipo', 'name', 'Comisión de equipo QA', 'applies_to', 'equipo',
                       'rate', 0.04, 'valid_from', '2026-06-15', 'is_active', false,
                       'notes', 'Propuesta de la fuente. Inactiva hasta confirmar la base de cálculo.')),
  'review_flags', jsonb_build_array(
    jsonb_build_object('source_key', 'review:item-qa-sebo-sale-price', 'entity', 'item', 'entity_key', 'item:qa-sebo',
      'field', 'sale_price', 'reason', 'conflicto', 'message', 'Precios contradictorios (300 / 920).', 'observed', '[300, 920]'::jsonb),
    jsonb_build_object('source_key', 'review:srv-qa-podo-price', 'entity', 'service', 'entity_key', 'srv:qa-podo',
      'field', 'price', 'reason', 'observado', 'message', 'Tarifa pendiente.', 'observed', '[420, 580]'::jsonb),
    jsonb_build_object('source_key', 'review:srv-qa-podo-duration-minutes', 'entity', 'service', 'entity_key', 'srv:qa-podo',
      'field', 'duration_minutes', 'reason', 'ausente', 'message', 'Duración pendiente.', 'observed', '[]'::jsonb),
    jsonb_build_object('source_key', 'review:staff-qa-1-monthly-base-salary', 'entity', 'staff', 'entity_key', 'staff:qa-1',
      'field', 'monthly_base_salary', 'reason', 'ausente', 'message', 'Base salarial pendiente.', 'observed', '[]'::jsonb),
    jsonb_build_object('source_key', 'review:staff-qa-1-is-technician', 'entity', 'staff', 'entity_key', 'staff:qa-1',
      'field', 'is_technician', 'reason', 'inferido', 'message', 'Confirmar si atiende.', 'observed', '[]'::jsonb),
    jsonb_build_object('source_key', 'review:rule-servicio-rate', 'entity', 'commission', 'entity_key', 'rule:servicio',
      'field', 'rate', 'reason', 'variable', 'message', 'Comisiones de servicios variables.', 'observed', '[0.4, 0.5]'::jsonb),
    jsonb_build_object('source_key', 'review:general-fuente-salary-day-divisor', 'entity', 'general', 'entity_key', null,
      'field', 'salary_day_divisor', 'reason', 'ausente', 'message', 'Divisor no verificado.', 'observed', '[]'::jsonb),
    jsonb_build_object('source_key', 'review:rule-equipo-activation', 'entity', 'commission', 'entity_key', 'rule:equipo',
      'field', 'activation', 'reason', 'observado', 'message', 'Propuesta inactiva: confirmar base.', 'observed', '[0.04]'::jsonb))
) as p;
grant select on _payload to service_role, authenticated;

set local role service_role;
do $$
declare
  r jsonb;
begin
  r := public.admin_import_catalog((select p from _payload));
  assert (r #>> '{review_flags,inserted}')::int = 8, 'señales creadas: ' || r::text;
  -- La carga no resuelve señales aunque inserte precios, salarios o reglas.
  assert (select count(*) from public.catalog_review_flags where resolved_at is null) = 8, 'todas abiertas';
  -- La propuesta de la fuente llega inactiva.
  assert not (select is_active from public.commission_rules where source_key = 'rule:equipo'), 'equipo inactiva';
end $$;
reset role;

-- Sin sesión o sin ser administrador no se ven señales.
set local role anon;
do $$
begin
  perform 1 from public.catalog_review_flags;
  raise exception 'anon no debería leer catalog_review_flags';
exception when insufficient_privilege then null;
end $$;
reset role;

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000b2';
do $$ begin
  assert (select count(*) from public.catalog_review_flags) = 0, 'un usuario sin autorización no ve señales';
end $$;
reset role;

-- El administrador ve las señales y no puede crearlas, borrarlas ni reescribir su contenido.
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000a1';
do $$
begin
  assert (select count(*) from public.catalog_review_flags) = 8, 'el administrador ve las señales';
  begin
    insert into public.catalog_review_flags (source_key, entity, field, reason, message)
    values ('review:x', 'general', 'otro', 'ausente', 'x');
    raise exception 'no debería poder insertar';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from public.catalog_review_flags;
    raise exception 'no debería poder borrar';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.catalog_review_flags set message = 'cambiado';
    raise exception 'no debería poder reescribir el mensaje';
  exception when insufficient_privilege then null;
  end;
end $$;

-- Guardar los valores pendientes resuelve las señales correspondientes.
insert into public.item_prices (item_id, valid_from, sale_price)
  select id, public.clinic_today(), 920 from public.items where source_key = 'item:qa-sebo';
insert into public.service_prices (service_id, valid_from, price)
  select id, public.clinic_today(), 580 from public.services where source_key = 'srv:qa-podo';
update public.services set duration_minutes = 45 where source_key = 'srv:qa-podo';
-- El salario se corrige con una nueva vigencia desde hoy (la vigencia anterior es historial).
insert into public.staff_compensation (staff_id, valid_from, monthly_base_salary, salary_day_divisor)
  select staff_id, public.clinic_today(), 8000, 30 from public.staff_compensation where source_key = 'comp:qa-1';
insert into public.commission_rules (name, applies_to, rate, valid_from)
  values ('Comisión servicios QA', 'servicio', 0.4, public.clinic_today());
-- Editar la nota de la propuesta no la confirma; activarla sí.
update public.commission_rules set notes = 'Revisada' where source_key = 'rule:equipo';
do $$ begin
  assert (select resolved_at is null from public.catalog_review_flags where source_key = 'review:rule-equipo-activation'),
    'editar sin activar no resuelve la activación';
end $$;
update public.commission_rules set is_active = true where source_key = 'rule:equipo';
-- Cambiar un nombre no confirma la marca de técnico; cambiar la marca sí.
update public.staff_members set full_name = 'Persona QA editada' where source_key = 'staff:qa-1';
do $$ begin
  assert (select resolved_at is null from public.catalog_review_flags where source_key = 'review:staff-qa-1-is-technician'),
    'renombrar no resuelve la marca de técnico';
end $$;
update public.staff_members set is_technician = true where source_key = 'staff:qa-1';
-- Confirmación manual de una señal general.
update public.catalog_review_flags
   set resolved_at = now(), resolved_by = auth.uid(), resolution = 'confirmado'
 where source_key = 'review:general-fuente-salary-day-divisor';

do $$
begin
  assert (select count(*) from public.catalog_review_flags where resolved_at is null) = 0,
    'pendientes: ' || (select string_agg(source_key, ', ') from public.catalog_review_flags where resolved_at is null);
  assert (select bool_and(resolution = 'valor') from public.catalog_review_flags
           where source_key <> 'review:general-fuente-salary-day-divisor'), 'resueltas por valor';
  assert (select bool_and(resolved_by = '00000000-0000-4000-8000-0000000000a1') from public.catalog_review_flags),
    'quién resolvió queda registrado';
end $$;
reset role;

-- Repetir la carga no reabre ni modifica señales resueltas, ni toca los valores del administrador.
set local role service_role;
do $$
declare
  r jsonb;
begin
  r := public.admin_import_catalog((select p from _payload));
  assert (r #>> '{review_flags,kept_user_edits}')::int = 8, 'señales resueltas conservadas: ' || r::text;
  assert (r #>> '{review_flags,updated}')::int = 0, 'sin cambios: ' || r::text;
  assert (select count(*) from public.catalog_review_flags where resolved_at is null) = 0, 'no se reabren';
  assert (select c.monthly_base_salary from public.staff_compensation c
           join public.staff_members m on m.id = c.staff_id
          where m.source_key = 'staff:qa-1' and c.valid_from = public.clinic_today()) = 8000,
    'salario del administrador intacto';
  assert (select full_name from public.staff_members where source_key = 'staff:qa-1') = 'Persona QA editada',
    'nombre editado intacto';
  assert (select count(*) from public.item_prices) = 2, 'sin precios duplicados';
  assert (select is_active from public.commission_rules where source_key = 'rule:equipo'),
    'la recarga no desactiva la regla que activó el administrador';
end $$;
reset role;

rollback;
