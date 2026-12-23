-- Entorno mínimo compatible con Supabase para probar las migraciones en un
-- PostgreSQL local. NO se aplica al proyecto cloud: Supabase ya provee estos objetos.
create role anon nologin noinherit;
create role authenticated nologin noinherit;
create role service_role nologin noinherit bypassrls;

create schema auth;
create schema extensions;
grant usage on schema extensions to anon, authenticated, service_role;
grant usage on schema auth to anon, authenticated, service_role;
grant usage on schema public to anon, authenticated, service_role;

create table auth.users (
  id    uuid primary key default gen_random_uuid(),
  email text unique,
  banned_until timestamptz,
  deleted_at timestamptz
);

-- Igual que en Supabase: el sujeto del JWT se expone como request.jwt.claims.
create function auth.uid() returns uuid
language sql stable
as $$
  select nullif(
    coalesce(
      current_setting('request.jwt.claim.sub', true),
      (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
    ), ''
  )::uuid;
$$;
grant execute on function auth.uid() to anon, authenticated, service_role;
