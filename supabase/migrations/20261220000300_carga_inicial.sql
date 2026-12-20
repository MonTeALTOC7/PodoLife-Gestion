-- Podo Life Gestión — Fase 1: función de carga inicial idempotente.
--
-- Uso exclusivo del proceso de configuración privado (service_role). Recibe un
-- documento JSON normalizado (ver scripts/import/README.md), inserta los
-- registros nuevos por `source_key` y actualiza los existentes solo cuando el
-- administrador no los ha editado. Todo ocurre en una sola transacción: si una
-- referencia no existe o una restricción falla, no se aplica nada.

create or replace function public.admin_import_catalog(payload jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_summary  jsonb := '{}'::jsonb;
  v_received integer;
  v_kept     integer;
  v_ins      integer;
  v_upd      integer;
  v_missing  text;
begin
  if payload is null or jsonb_typeof(payload) <> 'object' then
    raise exception 'La carga debe ser un objeto JSON.' using errcode = 'invalid_parameter_value';
  end if;
  if coalesce(payload->>'source_name', '') = '' or coalesce(payload->>'source_checksum', '') !~ '^[a-f0-9]{64}$' then
    raise exception 'La carga requiere source_name y source_checksum (SHA-256).' using errcode = 'invalid_parameter_value';
  end if;

  perform set_config('app.importing', 'on', true);
  drop table if exists _src_cat, _src_srv, _src_sprice, _src_item, _src_iprice, _src_staff, _src_comp, _src_rule, _src_flag;

  -- Categorías de servicio -------------------------------------------------
  create temp table _src_cat on commit drop as
    select * from jsonb_to_recordset(coalesce(payload->'service_categories', '[]'::jsonb))
      as x(source_key text, name text, sort_order integer);
  select count(*) into v_received from _src_cat;
  select count(*) into v_kept from _src_cat s join public.service_categories t using (source_key) where t.user_edited;
  with up as (
    insert into public.service_categories as t (source_key, name, sort_order)
    select source_key, trim(name), coalesce(sort_order, 0) from _src_cat
    on conflict (source_key) do update
      set name = excluded.name, sort_order = excluded.sort_order
      where not t.user_edited
        and (t.name, t.sort_order) is distinct from (excluded.name, excluded.sort_order)
    returning (xmax = 0) as inserted
  )
  select count(*) filter (where inserted), count(*) filter (where not inserted) into v_ins, v_upd from up;
  v_summary := v_summary || jsonb_build_object('service_categories',
    jsonb_build_object('received', v_received, 'inserted', v_ins, 'updated', v_upd, 'kept_user_edits', v_kept));

  -- Servicios ---------------------------------------------------------------
  create temp table _src_srv on commit drop as
    select * from jsonb_to_recordset(coalesce(payload->'services', '[]'::jsonb))
      as x(source_key text, category_key text, name text, description text, duration_minutes integer);
  select string_agg(distinct s.category_key, ', ') into v_missing
    from _src_srv s
    where s.category_key is not null
      and not exists (select 1 from public.service_categories c where c.source_key = s.category_key);
  if v_missing is not null then
    raise exception 'Categorías de servicio inexistentes: %', v_missing using errcode = 'foreign_key_violation';
  end if;
  select count(*) into v_received from _src_srv;
  select count(*) into v_kept from _src_srv s join public.services t using (source_key) where t.user_edited;
  with up as (
    insert into public.services as t (source_key, category_id, name, description, duration_minutes)
    select s.source_key, c.id, trim(s.name), s.description, s.duration_minutes
      from _src_srv s left join public.service_categories c on c.source_key = s.category_key
    on conflict (source_key) do update
      set category_id = excluded.category_id, name = excluded.name,
          description = excluded.description, duration_minutes = excluded.duration_minutes
      where not t.user_edited
        and (t.category_id, t.name, t.description, t.duration_minutes)
            is distinct from (excluded.category_id, excluded.name, excluded.description, excluded.duration_minutes)
    returning (xmax = 0) as inserted
  )
  select count(*) filter (where inserted), count(*) filter (where not inserted) into v_ins, v_upd from up;
  v_summary := v_summary || jsonb_build_object('services',
    jsonb_build_object('received', v_received, 'inserted', v_ins, 'updated', v_upd, 'kept_user_edits', v_kept));

  -- Tarifas de servicio -------------------------------------------------------
  create temp table _src_sprice on commit drop as
    select * from jsonb_to_recordset(coalesce(payload->'service_prices', '[]'::jsonb))
      as x(source_key text, service_key text, valid_from date, price numeric, notes text);
  select string_agg(distinct s.service_key, ', ') into v_missing
    from _src_sprice s
    where not exists (select 1 from public.services v where v.source_key = s.service_key);
  if v_missing is not null then
    raise exception 'Servicios inexistentes en tarifas: %', v_missing using errcode = 'foreign_key_violation';
  end if;
  select count(*) into v_received from _src_sprice;
  select count(*) into v_kept from _src_sprice s join public.service_prices t using (source_key) where t.user_edited;
  with up as (
    insert into public.service_prices as t (source_key, service_id, valid_from, price, notes)
    select s.source_key, v.id, s.valid_from, s.price, s.notes
      from _src_sprice s join public.services v on v.source_key = s.service_key
    on conflict (source_key) do update
      set service_id = excluded.service_id, valid_from = excluded.valid_from,
          price = excluded.price, notes = excluded.notes
      where not t.user_edited
        and (t.service_id, t.valid_from, t.price, t.notes)
            is distinct from (excluded.service_id, excluded.valid_from, excluded.price, excluded.notes)
    returning (xmax = 0) as inserted
  )
  select count(*) filter (where inserted), count(*) filter (where not inserted) into v_ins, v_upd from up;
  v_summary := v_summary || jsonb_build_object('service_prices',
    jsonb_build_object('received', v_received, 'inserted', v_ins, 'updated', v_upd, 'kept_user_edits', v_kept));

  -- Artículos ----------------------------------------------------------------
  create temp table _src_item on commit drop as
    select * from jsonb_to_recordset(coalesce(payload->'items', '[]'::jsonb))
      as x(source_key text, sku text, name text, kind text, unit_code text, min_stock numeric);
  select count(*) into v_received from _src_item;
  select count(*) into v_kept from _src_item s join public.items t using (source_key) where t.user_edited;
  with up as (
    insert into public.items as t (source_key, sku, name, kind, unit_code, min_stock)
    select source_key, sku, trim(name), kind, coalesce(unit_code, 'unidad'), min_stock from _src_item
    on conflict (source_key) do update
      set sku = excluded.sku, name = excluded.name, kind = excluded.kind,
          unit_code = excluded.unit_code, min_stock = excluded.min_stock
      where not t.user_edited
        and (t.sku, t.name, t.kind, t.unit_code, t.min_stock)
            is distinct from (excluded.sku, excluded.name, excluded.kind, excluded.unit_code, excluded.min_stock)
    returning (xmax = 0) as inserted
  )
  select count(*) filter (where inserted), count(*) filter (where not inserted) into v_ins, v_upd from up;
  v_summary := v_summary || jsonb_build_object('items',
    jsonb_build_object('received', v_received, 'inserted', v_ins, 'updated', v_upd, 'kept_user_edits', v_kept));

  -- Precios de producto --------------------------------------------------------
  create temp table _src_iprice on commit drop as
    select * from jsonb_to_recordset(coalesce(payload->'item_prices', '[]'::jsonb))
      as x(source_key text, item_key text, valid_from date, sale_price numeric, notes text);
  select string_agg(distinct s.item_key, ', ') into v_missing
    from _src_iprice s
    where not exists (select 1 from public.items i where i.source_key = s.item_key);
  if v_missing is not null then
    raise exception 'Artículos inexistentes en precios: %', v_missing using errcode = 'foreign_key_violation';
  end if;
  select count(*) into v_received from _src_iprice;
  select count(*) into v_kept from _src_iprice s join public.item_prices t using (source_key) where t.user_edited;
  with up as (
    insert into public.item_prices as t (source_key, item_id, valid_from, sale_price, notes)
    select s.source_key, i.id, s.valid_from, s.sale_price, s.notes
      from _src_iprice s join public.items i on i.source_key = s.item_key
    on conflict (source_key) do update
      set item_id = excluded.item_id, valid_from = excluded.valid_from,
          sale_price = excluded.sale_price, notes = excluded.notes
      where not t.user_edited
        and (t.item_id, t.valid_from, t.sale_price, t.notes)
            is distinct from (excluded.item_id, excluded.valid_from, excluded.sale_price, excluded.notes)
    returning (xmax = 0) as inserted
  )
  select count(*) filter (where inserted), count(*) filter (where not inserted) into v_ins, v_upd from up;
  v_summary := v_summary || jsonb_build_object('item_prices',
    jsonb_build_object('received', v_received, 'inserted', v_ins, 'updated', v_upd, 'kept_user_edits', v_kept));

  -- Personal --------------------------------------------------------------------
  create temp table _src_staff on commit drop as
    select * from jsonb_to_recordset(coalesce(payload->'staff_members', '[]'::jsonb))
      as x(source_key text, full_name text, role_title text, is_technician boolean);
  select count(*) into v_received from _src_staff;
  select count(*) into v_kept from _src_staff s join public.staff_members t using (source_key) where t.user_edited;
  with up as (
    insert into public.staff_members as t (source_key, full_name, role_title, is_technician)
    select source_key, trim(full_name), role_title, coalesce(is_technician, false) from _src_staff
    on conflict (source_key) do update
      set full_name = excluded.full_name, role_title = excluded.role_title, is_technician = excluded.is_technician
      where not t.user_edited
        and (t.full_name, t.role_title, t.is_technician)
            is distinct from (excluded.full_name, excluded.role_title, excluded.is_technician)
    returning (xmax = 0) as inserted
  )
  select count(*) filter (where inserted), count(*) filter (where not inserted) into v_ins, v_upd from up;
  v_summary := v_summary || jsonb_build_object('staff_members',
    jsonb_build_object('received', v_received, 'inserted', v_ins, 'updated', v_upd, 'kept_user_edits', v_kept));

  -- Compensación ------------------------------------------------------------------
  create temp table _src_comp on commit drop as
    select * from jsonb_to_recordset(coalesce(payload->'staff_compensation', '[]'::jsonb))
      as x(source_key text, staff_key text, valid_from date, monthly_base_salary numeric,
           salary_day_divisor smallint, notes text);
  select string_agg(distinct s.staff_key, ', ') into v_missing
    from _src_comp s
    where not exists (select 1 from public.staff_members m where m.source_key = s.staff_key);
  if v_missing is not null then
    raise exception 'Personal inexistente en compensación: %', v_missing using errcode = 'foreign_key_violation';
  end if;
  select count(*) into v_received from _src_comp;
  select count(*) into v_kept from _src_comp s join public.staff_compensation t using (source_key) where t.user_edited;
  with up as (
    insert into public.staff_compensation as t
      (source_key, staff_id, valid_from, monthly_base_salary, salary_day_divisor, notes)
    select s.source_key, m.id, s.valid_from, s.monthly_base_salary, s.salary_day_divisor, s.notes
      from _src_comp s join public.staff_members m on m.source_key = s.staff_key
    on conflict (source_key) do update
      set staff_id = excluded.staff_id, valid_from = excluded.valid_from,
          monthly_base_salary = excluded.monthly_base_salary,
          salary_day_divisor = excluded.salary_day_divisor, notes = excluded.notes
      where not t.user_edited
        and (t.staff_id, t.valid_from, t.monthly_base_salary, t.salary_day_divisor, t.notes)
            is distinct from (excluded.staff_id, excluded.valid_from, excluded.monthly_base_salary,
                              excluded.salary_day_divisor, excluded.notes)
    returning (xmax = 0) as inserted
  )
  select count(*) filter (where inserted), count(*) filter (where not inserted) into v_ins, v_upd from up;
  v_summary := v_summary || jsonb_build_object('staff_compensation',
    jsonb_build_object('received', v_received, 'inserted', v_ins, 'updated', v_upd, 'kept_user_edits', v_kept));

  -- Reglas de comisión ---------------------------------------------------------------
  create temp table _src_rule on commit drop as
    select * from jsonb_to_recordset(coalesce(payload->'commission_rules', '[]'::jsonb))
      as x(source_key text, name text, applies_to text, rate numeric, service_key text, item_key text,
           staff_key text, valid_from date, valid_to date, notes text, is_active boolean);
  select string_agg(distinct coalesce(s.service_key, s.item_key, s.staff_key), ', ') into v_missing
    from _src_rule s
    where (s.service_key is not null and not exists (select 1 from public.services v where v.source_key = s.service_key))
       or (s.item_key is not null and not exists (select 1 from public.items i where i.source_key = s.item_key))
       or (s.staff_key is not null and not exists (select 1 from public.staff_members m where m.source_key = s.staff_key));
  if v_missing is not null then
    raise exception 'Referencias inexistentes en reglas de comisión: %', v_missing using errcode = 'foreign_key_violation';
  end if;
  select count(*) into v_received from _src_rule;
  select count(*) into v_kept from _src_rule s join public.commission_rules t using (source_key) where t.user_edited;
  with up as (
    insert into public.commission_rules as t
      (source_key, name, applies_to, rate, service_id, item_id, staff_id, valid_from, valid_to, notes, is_active)
    -- Una regla propuesta por la fuente pero sin base confirmada llega con is_active = false.
    select s.source_key, trim(s.name), s.applies_to, s.rate, v.id, i.id, m.id, s.valid_from, s.valid_to, s.notes,
           coalesce(s.is_active, true)
      from _src_rule s
      left join public.services v on v.source_key = s.service_key
      left join public.items i on i.source_key = s.item_key
      left join public.staff_members m on m.source_key = s.staff_key
    on conflict (source_key) do update
      set name = excluded.name, applies_to = excluded.applies_to, rate = excluded.rate,
          service_id = excluded.service_id, item_id = excluded.item_id, staff_id = excluded.staff_id,
          valid_from = excluded.valid_from, valid_to = excluded.valid_to, notes = excluded.notes,
          is_active = excluded.is_active
      where not t.user_edited
        and (t.name, t.applies_to, t.rate, t.service_id, t.item_id, t.staff_id, t.valid_from, t.valid_to, t.notes,
             t.is_active)
            is distinct from (excluded.name, excluded.applies_to, excluded.rate, excluded.service_id,
                              excluded.item_id, excluded.staff_id, excluded.valid_from, excluded.valid_to, excluded.notes,
                              excluded.is_active)
    returning (xmax = 0) as inserted
  )
  select count(*) filter (where inserted), count(*) filter (where not inserted) into v_ins, v_upd from up;
  v_summary := v_summary || jsonb_build_object('commission_rules',
    jsonb_build_object('received', v_received, 'inserted', v_ins, 'updated', v_upd, 'kept_user_edits', v_kept));

  -- Campos pendientes de revisión --------------------------------------------------------
  -- Una señal ya resuelta por el administrador no se reabre ni se modifica.
  create temp table _src_flag on commit drop as
    select * from jsonb_to_recordset(coalesce(payload->'review_flags', '[]'::jsonb))
      as x(source_key text, entity text, entity_key text, field text, reason text, message text, observed jsonb);
  select count(*) into v_received from _src_flag;
  select count(*) into v_kept from _src_flag s join public.catalog_review_flags t using (source_key)
    where t.resolved_at is not null;
  with up as (
    insert into public.catalog_review_flags as t (source_key, entity, entity_key, field, reason, message, observed)
    select source_key, entity, entity_key, field, reason, message, coalesce(observed, '[]'::jsonb) from _src_flag
    on conflict (source_key) do update
      set entity = excluded.entity, entity_key = excluded.entity_key, field = excluded.field,
          reason = excluded.reason, message = excluded.message, observed = excluded.observed
      where t.resolved_at is null
        and (t.entity, t.entity_key, t.field, t.reason, t.message, t.observed)
            is distinct from (excluded.entity, excluded.entity_key, excluded.field, excluded.reason,
                              excluded.message, excluded.observed)
    returning (xmax = 0) as inserted
  )
  select count(*) filter (where inserted), count(*) filter (where not inserted) into v_ins, v_upd from up;
  v_summary := v_summary || jsonb_build_object('review_flags',
    jsonb_build_object('received', v_received, 'inserted', v_ins, 'updated', v_upd, 'kept_user_edits', v_kept));

  insert into public.import_runs (source_name, source_checksum, summary)
  values (payload->>'source_name', payload->>'source_checksum', v_summary);

  perform set_config('app.importing', 'off', true);
  return v_summary;
end;
$$;

comment on function public.admin_import_catalog(jsonb) is
  'Carga inicial idempotente de catálogos. Solo service_role. No sobrescribe ediciones del administrador.';
