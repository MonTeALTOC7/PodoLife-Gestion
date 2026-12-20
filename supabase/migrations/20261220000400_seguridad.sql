-- Podo Life Gestión — Fase 1: RLS y privilegios explícitos.
-- El proyecto tiene desactivada la concesión automática de permisos: cada tabla
-- declara aquí sus GRANT. Sin acceso anónimo a datos. El administrador
-- autenticado (public.app_admins) es el único acceso operativo.

-- Funciones: nadie las ejecuta salvo concesión explícita.
revoke execute on function public.set_updated_at() from public;
revoke execute on function public.mark_user_edited() from public;
revoke execute on function public.ensure_item_is_product() from public;
revoke execute on function public.is_admin() from public;
revoke execute on function public.admin_import_catalog(jsonb) from public;
revoke execute on function public.resolve_review_flags(text, text[]) from public;
revoke execute on function public.review_flags_on_edit() from public;

grant execute on function public.is_admin() to authenticated;
grant execute on function public.admin_import_catalog(jsonb) to service_role;

-- Administradores: cada usuario puede ver únicamente su propia fila.
alter table public.app_admins enable row level security;
revoke all on public.app_admins from anon, authenticated;
grant select on public.app_admins to authenticated;
grant all on public.app_admins to service_role;
create policy app_admins_select_self on public.app_admins
  for select to authenticated
  using (user_id = (select auth.uid()));

-- Configuración: lectura y actualización (fila única, sin alta ni baja).
alter table public.clinic_settings enable row level security;
revoke all on public.clinic_settings from anon, authenticated;
grant select, update on public.clinic_settings to authenticated;
grant all on public.clinic_settings to service_role;
create policy clinic_settings_admin_select on public.clinic_settings
  for select to authenticated using ((select public.is_admin()));
create policy clinic_settings_admin_update on public.clinic_settings
  for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

-- Vocabulario de unidades y registro de cargas: solo lectura desde la app.
do $$
declare
  t text;
begin
  foreach t in array array['units', 'import_runs'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format(
      'create policy %1$I_admin_select on public.%1$I for select to authenticated using ((select public.is_admin()))', t);
  end loop;
end;
$$;

-- Tablas administrables: CRUD completo para el administrador.
-- La eliminación queda limitada por las claves foráneas (on delete restrict).
do $$
declare
  t text;
begin
  foreach t in array array[
    'branches', 'warehouses', 'payment_methods',
    'staff_members', 'staff_compensation', 'service_categories', 'services',
    'service_prices', 'items', 'item_prices', 'commission_rules'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format(
      'create policy %1$I_admin_all on public.%1$I for all to authenticated '
      'using ((select public.is_admin())) with check ((select public.is_admin()))', t);
  end loop;
end;
$$;

-- Campos pendientes de la carga inicial: el administrador los consulta y solo puede
-- marcarlos como resueltos. Altas y bajas únicamente por la carga inicial (service_role).
alter table public.catalog_review_flags enable row level security;
revoke all on public.catalog_review_flags from anon, authenticated;
grant select on public.catalog_review_flags to authenticated;
grant update (resolved_at, resolved_by, resolution) on public.catalog_review_flags to authenticated;
grant all on public.catalog_review_flags to service_role;
create policy catalog_review_flags_admin_select on public.catalog_review_flags
  for select to authenticated using ((select public.is_admin()));
create policy catalog_review_flags_admin_update on public.catalog_review_flags
  for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
