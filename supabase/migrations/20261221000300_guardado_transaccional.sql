-- =============================================================================
-- Podo Life Gestión — Fase 2 (auditoría, hallazgo 5): guardado transaccional de catálogos.
--
-- Un artículo con su precio, un servicio con su precio y técnicos habilitados, y un empleado con
-- su base salarial se guardan en UNA transacción: si cualquier parte falla, no queda un registro
-- parcial. El identificador de un registro nuevo lo genera el cliente y se conserva entre
-- reintentos: repetir la misma solicitud actualiza el registro ya creado en lugar de duplicarlo.
--
-- Las funciones se ejecutan con los permisos del usuario (security invoker): siguen aplicando RLS,
-- los disparadores de vigencias, señales de revisión y marcas de edición de las fases anteriores.
-- =============================================================================

-- Inserta (p_create) o actualiza la fila `p_id` de `p_table` con los campos presentes en `p_fields`.
-- Semántica del identificador de borrador (documentada a propósito; NO es una huella inmutable):
--   * un reintento de alta con el mismo identificador se convierte en actualización: con el mismo
--     contenido el resultado es idéntico y todas las llamadas devuelven el mismo id;
--   * si el mismo borrador se guarda con contenido distinto (el usuario corrigió el formulario antes
--     de que llegara la respuesta), gana el último guardado, como en cualquier edición;
--   * editar (p_create = false) un registro inexistente sigue fallando con P0002.
create or replace function public._upsert_catalog_row(p_table text, p_id uuid, p_create boolean, p_fields jsonb)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_exists boolean;
  v_cols text;
  v_sets text;
begin
  if p_table not in ('items', 'services', 'staff_members') then
    raise exception 'Tabla no permitida: %', p_table using errcode = '22023';
  end if;
  if p_id is null then
    raise exception 'Falta el identificador del registro.' using errcode = '22023';
  end if;
  -- Serializa por tabla e identificador hasta el fin de la transacción: dos guardados simultáneos
  -- del mismo registro (p. ej., un reintento en paralelo del mismo alta) se ejecutan uno tras otro,
  -- y el segundo ve la fila del primero y la actualiza en vez de fallar o duplicarla.
  perform pg_advisory_xact_lock(hashtextextended('catalogo:' || p_table || ':' || p_id::text, 0));
  execute format('select exists (select 1 from public.%I where id = $1)', p_table) into v_exists using p_id;
  if not v_exists and not p_create then
    raise exception 'No se encontró el registro solicitado.' using errcode = 'P0002';
  end if;
  if v_exists then
    select string_agg(format('%I = r.%I', k, k), ', ') into v_sets from jsonb_object_keys(p_fields) k;
    if v_sets is not null then
      execute format(
        'update public.%1$I t set %2$s from jsonb_populate_record(null::public.%1$I, $1) r where t.id = $2',
        p_table, v_sets) using p_fields, p_id;
    end if;
  else
    select string_agg(format('%I', k), ', ') into v_cols from jsonb_object_keys(p_fields) k;
    execute format(
      'insert into public.%1$I (id, %2$s) select $2, %2$s from jsonb_populate_record(null::public.%1$I, $1)',
      p_table, v_cols) using p_fields, p_id;
  end if;
end;
$$;

-- Artículo y, opcionalmente, su precio de venta con vigencia.
create or replace function public.save_item(
  p_id uuid, p_create boolean, p_fields jsonb, p_price numeric default null, p_valid_from date default null
)
returns uuid
language plpgsql
set search_path = ''
as $$
begin
  perform public._upsert_catalog_row('items', p_id, p_create, p_fields - 'id');
  if p_price is not null then
    insert into public.item_prices (item_id, valid_from, sale_price)
    values (p_id, coalesce(p_valid_from, public.clinic_today()), p_price)
    on conflict (item_id, valid_from) do update set sale_price = excluded.sale_price;
  end if;
  return p_id;
end;
$$;

-- Técnicos habilitados de un servicio: reemplazo atómico del conjunto.
create or replace function public.set_service_staff(p_service_id uuid, p_staff_ids uuid[])
returns void
language plpgsql
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('catalogo:services:' || p_service_id::text, 0));
  delete from public.service_staff
   where service_id = p_service_id and staff_id <> all (coalesce(p_staff_ids, '{}'));
  insert into public.service_staff (service_id, staff_id)
  select p_service_id, s from unnest(coalesce(p_staff_ids, '{}')) s
  on conflict (service_id, staff_id) do nothing;
end;
$$;

-- Servicio, técnicos habilitados (null = sin cambios) y precio con vigencia (null = sin cambios).
create or replace function public.save_service(
  p_id uuid, p_create boolean, p_fields jsonb, p_staff_ids uuid[] default null,
  p_price numeric default null, p_valid_from date default null
)
returns uuid
language plpgsql
set search_path = ''
as $$
begin
  perform public._upsert_catalog_row('services', p_id, p_create, p_fields - 'id');
  if p_staff_ids is not null then
    perform public.set_service_staff(p_id, p_staff_ids);
  end if;
  if p_price is not null then
    insert into public.service_prices (service_id, valid_from, price)
    values (p_id, coalesce(p_valid_from, public.clinic_today()), p_price)
    on conflict (service_id, valid_from) do update set price = excluded.price;
  end if;
  return p_id;
end;
$$;

-- Empleado y, opcionalmente, su base salarial con vigencia.
create or replace function public.save_staff(
  p_id uuid, p_create boolean, p_fields jsonb, p_compensation jsonb default null
)
returns uuid
language plpgsql
set search_path = ''
as $$
begin
  perform public._upsert_catalog_row('staff_members', p_id, p_create, p_fields - 'id');
  if p_compensation is not null then
    insert into public.staff_compensation (staff_id, valid_from, monthly_base_salary, salary_day_divisor)
    values (p_id,
            coalesce((p_compensation->>'valid_from')::date, public.clinic_today()),
            (p_compensation->>'monthly_base_salary')::numeric,
            (p_compensation->>'salary_day_divisor')::smallint)
    on conflict (staff_id, valid_from) do update
      set monthly_base_salary = excluded.monthly_base_salary,
          salary_day_divisor = excluded.salary_day_divisor;
  end if;
  return p_id;
end;
$$;

revoke execute on function public._upsert_catalog_row(text, uuid, boolean, jsonb) from public, anon;
revoke execute on function public.save_item(uuid, boolean, jsonb, numeric, date) from public, anon;
revoke execute on function public.set_service_staff(uuid, uuid[]) from public, anon;
revoke execute on function public.save_service(uuid, boolean, jsonb, uuid[], numeric, date) from public, anon;
revoke execute on function public.save_staff(uuid, boolean, jsonb, jsonb) from public, anon;
grant execute on function public._upsert_catalog_row(text, uuid, boolean, jsonb) to authenticated;
grant execute on function public.save_item(uuid, boolean, jsonb, numeric, date) to authenticated;
grant execute on function public.set_service_staff(uuid, uuid[]) to authenticated;
grant execute on function public.save_service(uuid, boolean, jsonb, uuid[], numeric, date) to authenticated;
grant execute on function public.save_staff(uuid, boolean, jsonb, jsonb) to authenticated;
