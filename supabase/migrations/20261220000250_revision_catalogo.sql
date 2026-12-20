-- Podo Life Gestión — Fase 1: campos pendientes de revisión de la carga inicial.
--
-- La carga inicial no inventa valores. Cuando la fuente no trae un dato (precio, tarifa,
-- duración, salario) o lo trae contradictorio (dos precios distintos), el registro se crea
-- igual y el campo queda señalado aquí para que el administrador lo complete en la app.
-- La señal se resuelve sola al guardar el valor, o manualmente («confirmado»/«descartado»).

create table public.catalog_review_flags (
  id          uuid primary key default gen_random_uuid(),
  source_key  text not null unique check (source_key ~ '^[a-z]+:[a-z0-9-]{1,80}$'),
  entity      text not null check (entity in ('item', 'service', 'staff', 'commission', 'general')),
  entity_key  text check (entity_key is null or entity_key ~ '^[a-z]+:[a-z0-9-]{1,85}$'),
  field       text not null check (field ~ '^[a-z_]{2,40}$'),
  reason      text not null check (reason in ('ausente', 'conflicto', 'variable', 'inferido', 'observado')),
  message     text not null check (length(message) between 1 and 500),
  observed    jsonb not null default '[]'::jsonb check (jsonb_typeof(observed) = 'array'),
  resolved_at timestamptz,
  resolved_by uuid references auth.users (id) on delete set null,
  resolution  text check (resolution in ('valor', 'confirmado', 'descartado')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint catalog_review_flags_resolution check ((resolved_at is null) = (resolution is null))
);

create index catalog_review_flags_open_idx on public.catalog_review_flags (entity, entity_key) where resolved_at is null;

create trigger catalog_review_flags_updated_at before update on public.catalog_review_flags
  for each row execute function public.set_updated_at();

comment on table public.catalog_review_flags is
  'Campos de catálogo pendientes de completar o confirmar tras la carga inicial. Sin datos de pacientes.';

-- ---------------------------------------------------------------------------
-- Resolución automática al guardar un valor desde la aplicación.
-- No actúa durante la carga inicial (app.importing = on): solo una edición del
-- administrador resuelve una señal.
-- ---------------------------------------------------------------------------
create or replace function public.resolve_review_flags(p_entity_key text, p_fields text[])
returns void
language sql
security definer
set search_path = ''
as $$
  update public.catalog_review_flags
     set resolved_at = now(), resolved_by = auth.uid(), resolution = 'valor'
   where resolved_at is null
     and p_entity_key is not null
     and entity_key = p_entity_key
     and field = any (p_fields);
$$;

create or replace function public.review_flags_on_edit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_key text;
begin
  if coalesce(current_setting('app.importing', true), '') = 'on' then
    return new;
  end if;

  case tg_table_name
    when 'item_prices' then
      select source_key into v_key from public.items where id = new.item_id;
      perform public.resolve_review_flags(v_key, array['sale_price']);
    when 'service_prices' then
      select source_key into v_key from public.services where id = new.service_id;
      perform public.resolve_review_flags(v_key, array['price']);
    when 'services' then
      if new.duration_minutes is not null then
        perform public.resolve_review_flags(new.source_key, array['duration_minutes']);
      end if;
    when 'staff_compensation' then
      if new.monthly_base_salary is not null then
        select source_key into v_key from public.staff_members where id = new.staff_id;
        perform public.resolve_review_flags(v_key, array['monthly_base_salary']);
      end if;
    when 'staff_members' then
      if tg_op = 'UPDATE' and new.is_technician is distinct from old.is_technician then
        perform public.resolve_review_flags(new.source_key, array['is_technician']);
      end if;
    when 'commission_rules' then
      perform public.resolve_review_flags(new.source_key, array['rate']);
      if new.applies_to = 'servicio' and new.service_id is not null then
        select 'rule:servicio-' || substr(source_key, 5) into v_key from public.services where id = new.service_id;
      else
        v_key := 'rule:' || new.applies_to;
      end if;
      perform public.resolve_review_flags(v_key, array['rate']);
      -- Una propuesta inactiva (p. ej. comisión de equipo) se da por revisada al activarla.
      if new.is_active and (tg_op = 'INSERT' or old.is_active is distinct from new.is_active) then
        perform public.resolve_review_flags(new.source_key, array['activation']);
        perform public.resolve_review_flags(v_key, array['activation']);
      end if;
  end case;
  return new;
end;
$$;

do $$
declare
  t text;
begin
  foreach t in array array[
    'item_prices', 'service_prices', 'services', 'staff_compensation', 'staff_members', 'commission_rules'
  ] loop
    execute format(
      'create trigger %1$I_review_flags after insert or update on public.%1$I '
      'for each row execute function public.review_flags_on_edit()', t);
  end loop;
end;
$$;
