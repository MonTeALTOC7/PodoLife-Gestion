-- Podo Life Gestión — Fase 1: fundación.
-- Administrador único, configuración de la clínica, sucursales, almacenes y medios de pago.
-- Moneda NIO (numeric) y zona horaria America/Managua. Sin datos operativos.

set check_function_bodies = off;

-- Utilidad: mantener updated_at.
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Administradores autorizados. Solo el proceso de configuración privado
-- (service_role) puede insertar filas; el cliente solo consulta la suya.
-- ---------------------------------------------------------------------------
create table public.app_admins (
  user_id      uuid primary key references auth.users (id) on delete cascade,
  display_name text check (display_name is null or length(trim(display_name)) between 1 and 120),
  created_at   timestamptz not null default now()
);

comment on table public.app_admins is
  'Usuarios con acceso operativo. Se gestiona solo desde el proceso de configuración privado.';

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.app_admins a where a.user_id = (select auth.uid())
  );
$$;

comment on function public.is_admin() is
  'Verdadero si el usuario autenticado está registrado como administrador.';

-- ---------------------------------------------------------------------------
-- Configuración general (fila única).
-- ---------------------------------------------------------------------------
create table public.clinic_settings (
  id             smallint primary key default 1 check (id = 1),
  trade_name     text not null default 'Podo Life Clínica Podológica'
                   check (length(trim(trade_name)) between 1 and 120),
  legal_name     text check (legal_name is null or length(trim(legal_name)) between 1 and 160),
  tax_id         text check (tax_id is null or length(trim(tax_id)) between 1 and 40),
  phone          text check (phone is null or length(trim(phone)) between 1 and 40),
  email          text check (email is null or email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  address        text check (address is null or length(trim(address)) between 1 and 300),
  receipt_footer text check (receipt_footer is null or length(receipt_footer) <= 500),
  currency_code  char(3) not null default 'NIO' check (currency_code = 'NIO'),
  time_zone      text not null default 'America/Managua' check (time_zone = 'America/Managua'),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  updated_by     uuid default auth.uid()
);

insert into public.clinic_settings (id) values (1);

create trigger clinic_settings_updated_at
  before update on public.clinic_settings
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Sucursales y almacenes configurables.
-- ---------------------------------------------------------------------------
create table public.branches (
  id         uuid primary key default gen_random_uuid(),
  code       text not null unique check (code ~ '^[A-Z0-9][A-Z0-9-]{1,19}$'),
  name       text not null check (length(trim(name)) between 1 and 120),
  address    text check (address is null or length(trim(address)) between 1 and 300),
  phone      text check (phone is null or length(trim(phone)) between 1 and 40),
  is_active  boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger branches_updated_at
  before update on public.branches
  for each row execute function public.set_updated_at();

create table public.warehouses (
  id         uuid primary key default gen_random_uuid(),
  branch_id  uuid not null references public.branches (id) on delete restrict,
  code       text not null unique check (code ~ '^[A-Z0-9][A-Z0-9-]{1,19}$'),
  name       text not null check (length(trim(name)) between 1 and 120),
  purpose    text not null default 'general' check (purpose in ('venta', 'clinico', 'general')),
  is_active  boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index warehouses_branch_id_idx on public.warehouses (branch_id);

create trigger warehouses_updated_at
  before update on public.warehouses
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Medios de pago.
-- ---------------------------------------------------------------------------
create table public.payment_methods (
  id                 uuid primary key default gen_random_uuid(),
  code               text not null unique check (code ~ '^[A-Z0-9][A-Z0-9-]{1,19}$'),
  name               text not null check (length(trim(name)) between 1 and 80),
  kind               text not null check (kind in ('efectivo', 'tarjeta', 'transferencia', 'billetera', 'otro')),
  requires_reference boolean not null default false,
  sort_order         integer not null default 0,
  is_active          boolean not null default true,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

create trigger payment_methods_updated_at
  before update on public.payment_methods
  for each row execute function public.set_updated_at();
