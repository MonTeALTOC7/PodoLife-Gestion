-- Podo Life Gestión — Fase 1: sincronización entre dispositivos.
--
-- La aplicación es online-first: Supabase es la única fuente de datos. Para que un cambio
-- hecho en un dispositivo (p. ej. la PC de recepción) aparezca en otro (tablet) sin recargar,
-- las tablas de configuración y catálogos se publican en Supabase Realtime. Realtime aplica
-- las mismas políticas RLS: solo el administrador recibe los eventos.

do $$
declare
  t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    raise notice 'Publicación supabase_realtime inexistente (entorno sin Realtime): se omite.';
    return;
  end if;
  foreach t in array array[
    'clinic_settings', 'branches', 'warehouses', 'payment_methods',
    'staff_members', 'staff_compensation', 'service_categories', 'services', 'service_prices',
    'items', 'item_prices', 'commission_rules', 'catalog_review_flags', 'import_runs'
  ] loop
    if not exists (
      select 1 from pg_publication_tables
       where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end;
$$;
