-- Podo Life Gestión — Fase 1: catálogos base y trazabilidad de la carga inicial.
-- Personal, compensación, servicios, tarifas versionadas, artículos (producto
-- comercial vs. suministro clínico), precios y reglas de comisión parametrizadas.
-- Ningún porcentaje, tarifa o existencia se fija aquí: los valores llegan por la
-- carga inicial autorizada o por edición del administrador.
--
-- Columnas de procedencia en las tablas importables:
--   source_key  identificador estable asignado por el importador (null = creado en la app).
--   user_edited se marca automáticamente cuando el registro se modifica fuera del
--               importador; a partir de ese momento el importador nunca lo sobrescribe.

-- ---------------------------------------------------------------------------
-- Marca de edición de usuario.
-- El importador ejecuta `set_config('app.importing', 'on', true)` dentro de su
-- transacción; cualquier otra actualización marca la fila como editada.
-- ---------------------------------------------------------------------------
create or replace function public.mark_user_edited()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if coalesce(current_setting('app.importing', true), '') <> 'on' then
    new.user_edited := true;
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Unidades de medida (vocabulario genérico, no datos del negocio).
-- ---------------------------------------------------------------------------
create table public.units (
  code       text primary key check (code ~ '^[a-z][a-z0-9_]{0,19}$'),
  name       text not null check (length(trim(name)) between 1 and 40),
  is_active  boolean not null default true,
  created_at timestamptz not null default now()
);

insert into public.units (code, name) values
  ('unidad', 'Unidad'),
  ('par', 'Par'),
  ('caja', 'Caja'),
  ('paquete', 'Paquete'),
  ('frasco', 'Frasco'),
  ('rollo', 'Rollo'),
  ('litro', 'Litro'),
  ('mililitro', 'Mililitro'),
  ('gramo', 'Gramo');

-- ---------------------------------------------------------------------------
-- Personal.
-- ---------------------------------------------------------------------------
create table public.staff_members (
  id               uuid primary key default gen_random_uuid(),
  source_key       text unique,
  full_name        text not null check (length(trim(full_name)) between 1 and 160),
  role_title       text check (role_title is null or length(trim(role_title)) between 1 and 80),
  is_technician    boolean not null default false,
  phone            text check (phone is null or length(trim(phone)) between 1 and 40),
  hire_date        date,
  termination_date date,
  is_active        boolean not null default true,
  user_edited      boolean not null default false,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint staff_dates_order check (termination_date is null or hire_date is null or termination_date >= hire_date)
);

create table public.staff_compensation (
  id                  uuid primary key default gen_random_uuid(),
  source_key          text unique,
  staff_id            uuid not null references public.staff_members (id) on delete restrict,
  valid_from          date not null,
  monthly_base_salary numeric(12, 2) check (monthly_base_salary is null or monthly_base_salary >= 0),
  salary_day_divisor  smallint not null check (salary_day_divisor between 1 and 31),
  notes               text check (notes is null or length(notes) <= 500),
  user_edited         boolean not null default false,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (staff_id, valid_from)
);

comment on column public.staff_compensation.monthly_base_salary is
  'Null cuando la fuente no indica base salarial: queda pendiente de validación.';

-- ---------------------------------------------------------------------------
-- Servicios y tarifas versionadas.
-- ---------------------------------------------------------------------------
create table public.service_categories (
  id          uuid primary key default gen_random_uuid(),
  source_key  text unique,
  name        text not null unique check (length(trim(name)) between 1 and 80),
  sort_order  integer not null default 0,
  is_active   boolean not null default true,
  user_edited boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table public.services (
  id               uuid primary key default gen_random_uuid(),
  source_key       text unique,
  category_id      uuid references public.service_categories (id) on delete restrict,
  name             text not null check (length(trim(name)) between 1 and 120),
  description      text check (description is null or length(description) <= 1000),
  duration_minutes integer check (duration_minutes is null or duration_minutes between 5 and 600),
  is_active        boolean not null default true,
  user_edited      boolean not null default false,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

create index services_category_id_idx on public.services (category_id);

comment on column public.services.duration_minutes is
  'Null = duración pendiente de definir; la agenda la exigirá en la fase 2.';

create table public.service_prices (
  id          uuid primary key default gen_random_uuid(),
  source_key  text unique,
  service_id  uuid not null references public.services (id) on delete restrict,
  valid_from  date not null,
  price       numeric(12, 2) not null check (price >= 0),
  notes       text check (notes is null or length(notes) <= 500),
  user_edited boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (service_id, valid_from)
);

-- ---------------------------------------------------------------------------
-- Artículos: producto comercial (se vende) o suministro clínico (se consume).
-- ---------------------------------------------------------------------------
create table public.items (
  id          uuid primary key default gen_random_uuid(),
  source_key  text unique,
  sku         text unique check (sku is null or sku ~ '^[A-Z0-9][A-Z0-9._-]{1,39}$'),
  name        text not null check (length(trim(name)) between 1 and 120),
  kind        text not null check (kind in ('producto', 'suministro')),
  unit_code   text not null default 'unidad' references public.units (code) on delete restrict,
  min_stock   numeric(12, 3) check (min_stock is null or min_stock >= 0),
  tracks_lots boolean not null default false,
  is_active   boolean not null default true,
  user_edited boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index items_kind_idx on public.items (kind);

create table public.item_prices (
  id          uuid primary key default gen_random_uuid(),
  source_key  text unique,
  item_id     uuid not null references public.items (id) on delete restrict,
  valid_from  date not null,
  sale_price  numeric(12, 2) not null check (sale_price >= 0),
  notes       text check (notes is null or length(notes) <= 500),
  user_edited boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (item_id, valid_from)
);

-- Solo los productos comerciales tienen precio de venta.
create or replace function public.ensure_item_is_product()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (select 1 from public.items i where i.id = new.item_id and i.kind = 'producto') then
    raise exception 'Solo los productos comerciales tienen precio de venta (artículo %).', new.item_id
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger item_prices_product_only
  before insert or update of item_id on public.item_prices
  for each row execute function public.ensure_item_is_product();

-- ---------------------------------------------------------------------------
-- Reglas de comisión (porcentaje expresado como fracción 0–1).
-- ---------------------------------------------------------------------------
create table public.commission_rules (
  id          uuid primary key default gen_random_uuid(),
  source_key  text unique,
  name        text not null check (length(trim(name)) between 1 and 120),
  applies_to  text not null check (applies_to in ('servicio', 'producto', 'equipo')),
  rate        numeric(7, 6) not null check (rate >= 0 and rate <= 1),
  service_id  uuid references public.services (id) on delete restrict,
  item_id     uuid references public.items (id) on delete restrict,
  staff_id    uuid references public.staff_members (id) on delete restrict,
  valid_from  date not null,
  valid_to    date,
  notes       text check (notes is null or length(notes) <= 500),
  is_active   boolean not null default true,
  user_edited boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint commission_rules_period check (valid_to is null or valid_to >= valid_from),
  constraint commission_rules_target check (
    (applies_to = 'servicio' and item_id is null)
    or (applies_to = 'producto' and service_id is null)
    or (applies_to = 'equipo' and service_id is null and item_id is null)
  )
);

comment on table public.commission_rules is
  'Reglas de comisión parametrizadas. Validar excepciones y normativa laboral antes de automatizar la planilla.';

-- ---------------------------------------------------------------------------
-- Registro de ejecuciones de la carga inicial (trazabilidad).
-- ---------------------------------------------------------------------------
create table public.import_runs (
  id              uuid primary key default gen_random_uuid(),
  source_name     text not null check (length(trim(source_name)) between 1 and 200),
  source_checksum text not null check (source_checksum ~ '^[a-f0-9]{64}$'),
  summary         jsonb not null default '{}'::jsonb,
  created_at      timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Disparadores comunes.
-- ---------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array[
    'staff_members', 'staff_compensation', 'service_categories', 'services',
    'service_prices', 'items', 'item_prices', 'commission_rules'
  ] loop
    execute format(
      'create trigger %1$I_updated_at before update on public.%1$I for each row execute function public.set_updated_at()', t);
    execute format(
      'create trigger %1$I_user_edited before update on public.%1$I for each row execute function public.mark_user_edited()', t);
  end loop;
end;
$$;
