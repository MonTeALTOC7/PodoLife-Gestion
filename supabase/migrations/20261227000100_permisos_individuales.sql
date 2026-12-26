-- =============================================================================
-- Podo Life Gestión — Permisos individuales por usuario.
--
-- 1. Los tres perfiles siguen siendo las plantillas (role_permissions). Para un usuario de Recepción
--    o Técnico se guardan solo las diferencias respecto de su plantilla.
-- 2. La base de datos decide: has_permission() combina plantilla y diferencias, y todas las políticas
--    y funciones operativas pasan a exigir el permiso correspondiente.
-- 3. El perfil Administrador siempre tiene acceso completo y es el único que administra usuarios:
--    nadie puede quedarse sin administrador ni ascender por medio de permisos sueltos.
-- 4. Corrige el reporte de existencias: a quien no lee los movimientos le mostraba los artículos ya
--    contados como «sin conteo».
--
-- Compatibilidad: no modifica ni elimina filas existentes, no cambia lo que cada perfil puede hacer
-- hoy ni la firma de las funciones que usan la aplicación publicada y «admin-usuarios».
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Reglas de cada permiso.
-- ---------------------------------------------------------------------------
create table public.permission_rules (
  permission   text primary key,
  -- Falso: lo decide solo el perfil (acceso básico y administración de usuarios).
  customizable boolean not null default true,
  -- Permisos sin los cuales este no funciona.
  requires     text[] not null default '{}'
);
comment on table public.permission_rules is
  'Permisos existentes: cuáles se pueden ajustar por usuario y de cuáles dependen.';

insert into public.permission_rules (permission, customizable, requires) values
  ('catalog.read', false, '{}'),
  ('clinic.read', false, '{}'),
  ('users.manage', false, '{}'),
  ('agenda.read', true, '{}'),
  ('records.all', true, '{}'),
  ('agenda.write', true, '{agenda.read,patients.read,records.all}'),
  ('agenda.attend', true, '{agenda.read}'),
  ('patients.read', true, '{}'),
  ('patients.write', true, '{patients.read,records.all}'),
  ('clinical.read', true, '{patients.read}'),
  ('clinical.write', true, '{clinical.read}'),
  ('sales.read', true, '{patients.read,records.all}'),
  ('sales.write', true, '{sales.read,inventory.read,cash.read}'),
  ('sales.void', true, '{sales.read}'),
  ('inventory.read', true, '{}'),
  ('inventory.write', true, '{inventory.read}'),
  ('cash.read', true, '{}'),
  ('cash.operate', true, '{cash.read}'),
  ('cash.authorize', true, '{cash.read}'),
  ('finance.read', true, '{sales.read,inventory.read,cash.read}'),
  ('finance.write', true, '{finance.read}'),
  ('payroll.read', true, '{records.all}'),
  ('payroll.write', true, '{payroll.read}'),
  ('catalog.write', true, '{records.all}'),
  ('settings.write', true, '{}');

-- Planilla e inventario tenían un solo permiso de escritura junto con gastos: se separan para poder
-- delegar uno sin el otro. Solo el administrador los tiene de entrada, igual que hasta ahora.
insert into public.role_permissions (role, permission) values
  ('administrador', 'inventory.write'), ('administrador', 'payroll.write');
alter table public.role_permissions
  add constraint role_permissions_known foreign key (permission) references public.permission_rules (permission);

-- ---------------------------------------------------------------------------
-- Diferencias por usuario y su historial.
-- ---------------------------------------------------------------------------
create table public.app_user_permissions (
  user_id    uuid not null references public.app_users (user_id) on delete cascade,
  permission text not null references public.permission_rules (permission),
  granted    boolean not null,
  primary key (user_id, permission),
  constraint app_user_permissions_fixed check (permission not in ('users.manage', 'catalog.read', 'clinic.read'))
);
comment on table public.app_user_permissions is
  'Diferencias respecto de la plantilla del perfil: concedido (true) o retirado (false). Solo la escribe set_app_user_permissions().';

create table public.app_user_permission_log (
  id          bigint generated always as identity primary key,
  user_id     uuid not null,
  role        text not null,
  -- «personalizado», «plantilla» (se restableció) o «cambio_perfil» (el perfil nuevo empieza limpio).
  event       text not null check (event in ('personalizado', 'plantilla', 'cambio_perfil')),
  permissions text[] not null,
  actor       uuid default auth.uid(),
  at          timestamptz not null default now()
);
comment on table public.app_user_permission_log is 'Historial inmutable de cambios de permisos: quién, cuándo y resultado.';
create index app_user_permission_log_user on public.app_user_permission_log (user_id, id desc);
create trigger app_user_permission_log_immutable before update or delete on public.app_user_permission_log
  for each row execute function public.forbid_change();

alter table public.permission_rules enable row level security;
alter table public.app_user_permissions enable row level security;
alter table public.app_user_permission_log enable row level security;
revoke all on public.permission_rules, public.app_user_permissions, public.app_user_permission_log from anon, authenticated;
grant select on public.permission_rules, public.app_user_permissions, public.app_user_permission_log to authenticated;
grant all on public.permission_rules, public.app_user_permissions, public.app_user_permission_log to service_role;
create policy permission_rules_select on public.permission_rules for select to authenticated using (true);
create policy app_user_permissions_select on public.app_user_permissions for select to authenticated
  using (user_id = (select auth.uid()) or (select public.has_permission('users.manage')));
create policy app_user_permission_log_select on public.app_user_permission_log for select to authenticated
  using ((select public.has_permission('users.manage')));

-- ---------------------------------------------------------------------------
-- Permisos efectivos.
-- ---------------------------------------------------------------------------
-- Plantilla del perfil más las diferencias del usuario. El administrador nunca tiene diferencias.
create or replace function public._configured_permissions(p_user_id uuid, p_role text)
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(x.permission order by x.permission), '{}'::text[]) from (
    select rp.permission from public.role_permissions rp
     where rp.role = p_role
       and (p_role = 'administrador' or not exists (
             select 1 from public.app_user_permissions o
              where o.user_id = p_user_id and o.permission = rp.permission and not o.granted))
    union
    select o.permission from public.app_user_permissions o
     where o.user_id = p_user_id and o.granted and p_role in ('recepcion', 'tecnico')
  ) x
$$;

create or replace function public.has_permission(p_permission text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    p_permission = any (public._configured_permissions((select auth.uid()), public.current_app_role())), false)
$$;

create or replace function public.my_access()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'user_id', (select auth.uid()),
    'role', public.current_app_role(),
    'display_name', public._user_label((select auth.uid())),
    'staff_id', public.my_staff_id(),
    'customized', public.current_app_role() in ('recepcion', 'tecnico')
                  and exists (select 1 from public.app_user_permissions o where o.user_id = (select auth.uid())),
    'permissions', to_jsonb(public._configured_permissions((select auth.uid()), public.current_app_role())))
$$;

create or replace function public.list_app_users()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.has_permission('users.manage') then
    raise exception 'Su usuario no tiene permiso para esta operación.' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(x order by x ->> 'role', x ->> 'display_name') from (
      select jsonb_build_object('user_id', a.user_id, 'email', u.email, 'role', 'administrador',
               'display_name', coalesce(a.display_name, 'Administrador'), 'is_active', true, 'staff_id', null,
               'protected', true, 'customized', false,
               'permissions', to_jsonb(public._configured_permissions(a.user_id, 'administrador'))) as x
        from public.app_admins a join auth.users u on u.id = a.user_id
      union all
      select jsonb_build_object('user_id', p.user_id, 'email', u.email, 'role', p.role, 'display_name', p.display_name,
               'is_active', p.is_active, 'staff_id', p.staff_id, 'protected', false,
               'customized', p.role <> 'administrador'
                             and exists (select 1 from public.app_user_permissions o where o.user_id = p.user_id),
               'permissions', to_jsonb(public._configured_permissions(p.user_id, p.role)),
               'permissions_changed_at', l.at, 'permissions_changed_by', public._user_label(l.actor))
        from public.app_users p join auth.users u on u.id = p.user_id
        left join lateral (select g.at, g.actor from public.app_user_permission_log g
                            where g.user_id = p.user_id order by g.id desc limit 1) l on true
    ) s), '[]'::jsonb);
end;
$$;

-- Define los permisos de un usuario: recibe el conjunto completo que debe tener, o null para volver a
-- la plantilla de su perfil. Guarda solo las diferencias.
create or replace function public.set_app_user_permissions(p_user_id uuid, p_permissions text[] default null)
returns text[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.app_users;
  v_template text[];
  v_before text[];
  v_after text[];
  v_bad text;
begin
  if not public.has_permission('users.manage') then
    raise exception 'Su usuario no tiene permiso para esta operación.' using errcode = '42501';
  end if;
  if exists (select 1 from public.app_admins where user_id = p_user_id) then
    raise exception 'La cuenta administradora no se modifica desde la aplicación.' using errcode = 'P0001';
  end if;
  if p_user_id = auth.uid() then
    raise exception 'No puede cambiar sus propios permisos.' using errcode = 'P0001';
  end if;
  select * into v from public.app_users where user_id = p_user_id for update;
  if v.user_id is null then
    raise exception 'No se encontró el usuario.' using errcode = 'P0002';
  end if;
  if v.role = 'administrador' then
    raise exception 'El perfil Administrador siempre tiene acceso completo. Para dar un acceso parcial, asigne Recepción o Técnico y ajuste sus permisos.'
      using errcode = 'P0001', hint = 'perfil_completo';
  end if;

  v_template := public._configured_permissions(null, v.role);
  v_before := public._configured_permissions(v.user_id, v.role);
  if p_permissions is null then
    v_after := v_template;
  else
    select coalesce(array_agg(distinct p order by p), '{}') into v_after from unnest(p_permissions) p;
  end if;

  select p into v_bad from unnest(v_after) p
   where p is null or not exists (select 1 from public.permission_rules r where r.permission = p) limit 1;
  if found then
    raise exception 'Permiso no válido.' using errcode = 'P0001', hint = 'permiso_desconocido';
  end if;
  -- El acceso básico y la administración de usuarios los decide el perfil.
  select r.permission into v_bad from public.permission_rules r
   where not r.customizable and (r.permission = any (v_after)) <> (r.permission = any (v_template)) limit 1;
  if found then
    raise exception 'Ese permiso depende del perfil y no se ajusta por usuario.'
      using errcode = 'P0001', hint = 'permiso_fijo';
  end if;
  -- Sin «ver todo», el acceso se limita a la ficha de personal vinculada: hace falta tener una.
  if not 'records.all' = any (v_after) and v.staff_id is null then
    raise exception 'Este usuario no está vinculado a una ficha de personal: necesita ver todas las citas y pacientes.'
      using errcode = 'P0001', hint = 'ficha_requerida';
  end if;
  select r.permission into v_bad from public.permission_rules r
   where r.permission = any (v_after) and not r.requires <@ v_after order by r.permission limit 1;
  if found then
    raise exception 'La combinación está incompleta: falta un permiso del que depende otro.'
      using errcode = 'P0001', hint = 'dependencia', detail = v_bad;
  end if;

  if v_after = v_before then
    return v_after;
  end if;
  delete from public.app_user_permissions where user_id = v.user_id;
  insert into public.app_user_permissions (user_id, permission, granted)
  select v.user_id, p, true from unnest(v_after) p where not p = any (v_template)
  union all
  select v.user_id, p, false from unnest(v_template) p where not p = any (v_after);
  update public.app_users set updated_at = now() where user_id = v.user_id;
  insert into public.app_user_permission_log (user_id, role, event, permissions)
  values (v.user_id, v.role, case when v_after = v_template then 'plantilla' else 'personalizado' end, v_after);
  return v_after;
end;
$$;

-- Al cambiar de perfil se empieza de la plantilla nueva: los ajustes anteriores no se arrastran.
create or replace function public.reset_permissions_on_role_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.app_user_permissions where user_id = new.user_id;
  if found then
    insert into public.app_user_permission_log (user_id, role, event, permissions)
    values (new.user_id, new.role, 'cambio_perfil', public._configured_permissions(new.user_id, new.role));
  end if;
  return null;
end;
$$;
create trigger app_users_role_change after update of role on public.app_users
  for each row when (old.role is distinct from new.role)
  execute function public.reset_permissions_on_role_change();

revoke execute on function public._configured_permissions(uuid, text),
  public.reset_permissions_on_role_change() from public, anon, authenticated;
revoke execute on function public.set_app_user_permissions(uuid, text[]) from public, anon;
grant execute on function public.set_app_user_permissions(uuid, text[]) to authenticated;

-- Cierre con diferencia: la separación de funciones cuenta a todas las personas que pueden autorizar.
create or replace function public._active_admins()
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer
    from (select a.user_id from public.app_admins a
          union
          select u.user_id from public.app_users u
           where u.is_active and 'cash.authorize' = any (public._configured_permissions(u.user_id, u.role))) x
    join auth.users au on au.id = x.user_id
   where au.deleted_at is null and (au.banned_until is null or au.banned_until <= now())
$$;

-- ---------------------------------------------------------------------------
-- Funciones que exigían «ser administrador»: ahora exigen el permiso de la operación.
-- ---------------------------------------------------------------------------
-- El registro de inventario pasa a función interna: lo usan la pantalla de inventario (con su permiso)
-- y las compras (con el suyo).
alter function public.post_inventory_document(uuid, text, uuid, jsonb, uuid, text, text, text, text)
  rename to _post_inventory_document;
revoke execute on function public._post_inventory_document(uuid, text, uuid, jsonb, uuid, text, text, text, text)
  from public, anon, authenticated;

do $$
declare
  v_map constant jsonb := jsonb_build_object(
    'record_purchase', 'finance.write', 'record_purchase_payment', 'finance.write', 'void_purchase', 'finance.write',
    'record_expense', 'finance.write', 'void_expense', 'finance.write', 'create_expense_obligation', 'finance.write',
    'pay_expense_obligation', 'finance.write', 'void_expense_obligation', 'finance.write', 'save_supplier', 'finance.write',
    'approve_payroll', 'payroll.write', 'void_payroll', 'payroll.write', 'record_payroll_payment', 'payroll.write',
    'record_advance', 'payroll.write', 'void_advance', 'payroll.write', 'save_attendance', 'payroll.write',
    'new_commission_rule_version', 'payroll.write', 'attendance_sheet', 'payroll.read');
  k text;
  v_oid oid;
  v_def text;
begin
  for k in select jsonb_object_keys(v_map) loop
    -- «strict»: falla si la función no existe o tiene más de una versión.
    select p.oid into strict v_oid from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = k;
    v_def := pg_get_functiondef(v_oid);
    if (length(v_def) - length(replace(v_def, 'not public.is_admin()', ''))) / length('not public.is_admin()') <> 1 then
      raise exception 'No se pudo aplicar el permiso en %', k;
    end if;
    v_def := replace(v_def, 'not public.is_admin()', format('not public.has_permission(%L)', v_map ->> k));
    if k in ('record_purchase', 'void_purchase') then
      if strpos(v_def, 'public.post_inventory_document(') = 0 then
        raise exception 'No se encontró el registro de inventario en %', k;
      end if;
      v_def := replace(v_def, 'public.post_inventory_document(', 'public._post_inventory_document(');
    end if;
    execute v_def;
  end loop;

  select p.oid into strict v_oid from pg_proc p
   where p.pronamespace = 'public'::regnamespace and p.proname = '_post_inventory_document';
  v_def := pg_get_functiondef(v_oid);
  if strpos(v_def, 'not public.is_admin()') = 0 then
    raise exception 'No se pudo aplicar el permiso en el registro de inventario';
  end if;
  execute replace(v_def, 'not public.is_admin()',
    'not (public.has_permission(''inventory.write'') or public.has_permission(''finance.write''))');

  -- Quien autoriza un cierre puede ser una persona con ese permiso, no solo un administrador.
  v_def := pg_get_functiondef('public.authorize_cash_exception_close(uuid, text, boolean)'::regprocedure);
  v_def := replace(v_def, 'Solo un administrador puede autorizar un cierre con diferencia.',
                          'Su usuario no puede autorizar un cierre con diferencia.');
  v_def := replace(v_def, 'hay más de un administrador activo: debe autorizar uno que no haya contado.',
                          'hay otra persona que puede autorizar: debe hacerlo alguien que no haya contado.');
  execute v_def;
end;
$$;

create or replace function public.post_inventory_document(
  p_request_id uuid,
  p_kind text,
  p_warehouse_id uuid,
  p_lines jsonb,
  p_target_warehouse_id uuid default null,
  p_subtype text default null,
  p_reason text default null,
  p_reference text default null,
  p_notes text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.has_permission('inventory.write') then
    raise exception 'Su usuario no tiene permiso para esta operación.' using errcode = '42501';
  end if;
  return public._post_inventory_document(p_request_id, p_kind, p_warehouse_id, p_lines, p_target_warehouse_id,
                                         p_subtype, p_reason, p_reference, p_notes);
end;
$$;
revoke execute on function public.post_inventory_document(uuid, text, uuid, jsonb, uuid, text, text, text, text)
  from public, anon;
grant execute on function public.post_inventory_document(uuid, text, uuid, jsonb, uuid, text, text, text, text)
  to authenticated;

-- ---------------------------------------------------------------------------
-- Existencias: «contado» no depende de poder leer los movimientos.
-- ---------------------------------------------------------------------------
create or replace function public._item_counted(p_item_id uuid, p_warehouse_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.has_permission('inventory.read') and exists (
    select 1 from public.inventory_movements m where m.item_id = p_item_id and m.warehouse_id = p_warehouse_id)
$$;
revoke execute on function public._item_counted(uuid, uuid) from public, anon;
grant execute on function public._item_counted(uuid, uuid) to authenticated;

do $$
declare
  v_old constant text :=
    'exists (select 1 from public.inventory_movements m where m.item_id = i.id and m.warehouse_id = w.id)';
  v_def text := pg_get_functiondef('public.report_stock(uuid, uuid)'::regprocedure);
begin
  if strpos(v_def, v_old) = 0 then
    raise exception 'No se pudo corregir el reporte de existencias';
  end if;
  execute replace(v_def, v_old, 'public._item_counted(i.id, w.id)');
end;
$$;

-- ---------------------------------------------------------------------------
-- RLS por permiso. Se suman a las del administrador, que no cambian.
-- ---------------------------------------------------------------------------
do $$
declare
  r record;
begin
  -- Lectura.
  for r in select * from (values
      ('expenses', 'finance.read'), ('purchases', 'finance.read'), ('purchase_lines', 'finance.read'),
      ('purchase_payments', 'finance.read'), ('suppliers', 'finance.read'),
      ('inventory_documents', 'finance.read'), ('inventory_movements', 'finance.read'),
      ('payroll_runs', 'payroll.read'), ('payroll_lines', 'payroll.read'), ('payroll_payments', 'payroll.read'),
      ('payroll_advances', 'payroll.read'), ('payroll_advance_deductions', 'payroll.read'),
      ('staff_attendance', 'payroll.read'), ('staff_compensation', 'payroll.read'), ('commission_rules', 'payroll.read'),
      ('reminder_settings', 'settings.write'), ('import_runs', 'settings.write')) v(t, p) loop
    execute format('create policy %1$I_perm_select on public.%1$I for select to authenticated '
                   'using ((select public.has_permission(%2$L)))', r.t, r.p);
  end loop;
  -- Escritura completa.
  for r in select * from (values
      ('services', 'catalog.write'), ('service_categories', 'catalog.write'), ('service_prices', 'catalog.write'),
      ('service_staff', 'catalog.write'), ('items', 'catalog.write'), ('item_prices', 'catalog.write'),
      ('staff_members', 'payroll.write'), ('staff_schedules', 'payroll.write'), ('staff_time_off', 'payroll.write'),
      ('staff_compensation', 'payroll.write'), ('commission_rules', 'payroll.write'),
      ('branches', 'settings.write'), ('warehouses', 'settings.write'), ('payment_methods', 'settings.write')) v(t, p) loop
    execute format('create policy %1$I_perm_write on public.%1$I for all to authenticated '
                   'using ((select public.has_permission(%2$L))) with check ((select public.has_permission(%2$L)))', r.t, r.p);
  end loop;
  -- Solo actualización.
  for r in select * from (values ('clinic_settings'), ('reminder_settings')) v(t) loop
    execute format('create policy %1$I_perm_update on public.%1$I for update to authenticated '
                   'using ((select public.has_permission(''settings.write''))) '
                   'with check ((select public.has_permission(''settings.write'')))', r.t);
  end loop;
end;
$$;

create policy commission_entries_perm_select on public.commission_entries for select to authenticated
  using ((select public.has_permission('finance.read')) or (select public.has_permission('payroll.read')));

-- Datos por completar: los de personal y comisiones pueden mostrar salarios, así que siguen a la planilla.
create policy catalog_review_flags_perm_select on public.catalog_review_flags for select to authenticated
  using (case when entity in ('item', 'service')
              then (select public.has_permission('catalog.write')) or (select public.has_permission('settings.write'))
              else (select public.has_permission('payroll.read')) end);
create policy catalog_review_flags_perm_update on public.catalog_review_flags for update to authenticated
  using (case when entity in ('item', 'service')
              then (select public.has_permission('catalog.write')) or (select public.has_permission('settings.write'))
              else (select public.has_permission('payroll.write')) end)
  with check (case when entity in ('item', 'service')
              then (select public.has_permission('catalog.write')) or (select public.has_permission('settings.write'))
              else (select public.has_permission('payroll.write')) end);
