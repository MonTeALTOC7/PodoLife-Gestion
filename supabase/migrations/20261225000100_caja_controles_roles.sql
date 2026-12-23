-- =============================================================================
-- Podo Life Gestión — Refinamiento operativo y controles administrativos.
--
-- 1. Caja con controles críticos en el backend: el cierre normal solo es posible si el efectivo
--    contado cuadra; una diferencia exige reconteo, justificación y un cierre excepcional
--    autorizado por un administrador (la diferencia real se conserva). Alertas persistentes y
--    bitácora inmutable.
-- 2. Usuarios y permisos: tres perfiles (administrador, recepción/caja, técnico) con una matriz de
--    permisos aplicada por RLS y por las funciones. La cuenta administradora (app_admins) no se toca.
-- 3. Notas clínicas del paciente (observaciones, seguimiento, recomendaciones), solo con permiso.
--
-- 4. El técnico queda limitado a su ficha de personal, sus citas y sus pacientes asignados.
--
-- Compatibilidad: no modifica ni elimina filas existentes. Solo agrega columnas opcionales, tablas
-- y funciones, y reemplaza close_cash_session. La firma anterior (que permitía cerrar con
-- diferencia) queda como aviso para que las aplicaciones abiertas con la versión anterior pidan
-- actualizarse: nunca cierra una caja.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Usuarios, perfiles y permisos.
-- ---------------------------------------------------------------------------
create table public.app_users (
  user_id      uuid primary key references auth.users (id) on delete cascade,
  role         text not null check (role in ('administrador', 'recepcion', 'tecnico')),
  display_name text not null check (length(trim(display_name)) between 1 and 120),
  staff_id     uuid references public.staff_members (id) on delete restrict,
  is_active    boolean not null default true,
  created_by   uuid default auth.uid() references auth.users (id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint app_users_technician_link check (role <> 'tecnico' or staff_id is not null)
);
comment on table public.app_users is
  'Usuarios operativos adicionales. La cuenta administradora original vive en app_admins y no se administra aquí.';

create table public.role_permissions (
  role       text not null check (role in ('administrador', 'recepcion', 'tecnico')),
  permission text not null,
  primary key (role, permission)
);

insert into public.role_permissions (role, permission)
select 'administrador', p from unnest(array[
  'catalog.read', 'catalog.write', 'clinic.read', 'settings.write', 'users.manage',
  'agenda.read', 'agenda.write', 'agenda.attend', 'patients.read', 'patients.write',
  'clinical.read', 'clinical.write', 'sales.read', 'sales.write', 'sales.void', 'inventory.read',
  'cash.read', 'cash.operate', 'cash.authorize', 'finance.read', 'finance.write', 'payroll.read', 'records.all'
]) p
union all
select 'recepcion', p from unnest(array[
  'catalog.read', 'clinic.read', 'agenda.read', 'agenda.write', 'agenda.attend', 'patients.read', 'patients.write',
  'sales.read', 'sales.write', 'inventory.read', 'cash.read', 'cash.operate', 'records.all'
]) p
union all
select 'tecnico', p from unnest(array[
  'catalog.read', 'clinic.read', 'agenda.read', 'agenda.attend', 'patients.read', 'clinical.read', 'clinical.write'
]) p;

-- Perfil efectivo del usuario autenticado. La cuenta administradora original siempre es «administrador».
create or replace function public.current_app_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when exists (select 1 from public.app_admins a where a.user_id = (select auth.uid())) then 'administrador'
    else (select u.role from public.app_users u where u.user_id = (select auth.uid()) and u.is_active)
  end
$$;

create or replace function public.has_permission(p_permission text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.role_permissions rp
     where rp.role = public.current_app_role() and rp.permission = p_permission
  )
$$;

-- Un perfil «administrador» asignado desde la aplicación tiene el mismo acceso que la cuenta
-- original en las políticas y funciones existentes (que usan is_admin).
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(public.current_app_role() = 'administrador', false)
$$;

-- Ficha de personal vinculada a la sesión (solo usuarios activos).
create or replace function public.my_staff_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select u.staff_id from public.app_users u where u.user_id = (select auth.uid()) and u.is_active
$$;

-- Paciente asignado al técnico: tiene con él al menos una cita que no esté cancelada.
create or replace function public.is_assigned_patient(p_patient_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.appointments a
     where a.patient_id = p_patient_id and a.staff_id = public.my_staff_id() and a.status <> 'cancelada'
  )
$$;

-- Nombre visible de un usuario para el rastro de auditoría (sin exponer correos).
create or replace function public._user_label(p_user_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select a.display_name from public.app_admins a where a.user_id = p_user_id),
    (select u.display_name from public.app_users u where u.user_id = p_user_id),
    case when p_user_id is null then null else 'Usuario' end)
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
    'permissions', coalesce((select jsonb_agg(rp.permission order by rp.permission) from public.role_permissions rp
                              where rp.role = public.current_app_role()), '[]'::jsonb))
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
               'protected', true) as x
        from public.app_admins a join auth.users u on u.id = a.user_id
      union all
      select jsonb_build_object('user_id', p.user_id, 'email', u.email, 'role', p.role, 'display_name', p.display_name,
               'is_active', p.is_active, 'staff_id', p.staff_id, 'protected', false)
        from public.app_users p join auth.users u on u.id = p.user_id
    ) s), '[]'::jsonb);
end;
$$;

-- Asigna o cambia el perfil de una cuenta que ya existe en Supabase Auth. Las cuentas nuevas las
-- crea la función Edge «admin-usuarios» (la clave de servicio nunca llega al navegador).
create or replace function public.assign_app_user(
  p_email text, p_role text, p_display_name text, p_staff_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid;
  v_staff uuid;
begin
  if not public.has_permission('users.manage') then
    raise exception 'Su usuario no tiene permiso para esta operación.' using errcode = '42501';
  end if;
  if p_role is null or p_role not in ('administrador', 'recepcion', 'tecnico') then
    raise exception 'Perfil no válido.' using errcode = 'P0001';
  end if;
  if length(coalesce(trim(p_display_name), '')) = 0 then
    raise exception 'Escriba el nombre del usuario.' using errcode = 'P0001';
  end if;
  if p_role = 'tecnico' then
    select id into v_staff from public.staff_members where id = p_staff_id and is_active and is_technician;
    if v_staff is null then
      raise exception 'Vincule el usuario técnico con su ficha de personal (técnico activo).'
        using errcode = 'P0001', hint = 'personal_requerido';
    end if;
  end if;
  select id into v_user from auth.users where lower(email) = lower(trim(p_email));
  if v_user is null then
    raise exception 'No existe una cuenta con ese correo.' using errcode = 'P0001', hint = 'usuario_inexistente';
  end if;
  if exists (select 1 from public.app_admins where user_id = v_user) then
    raise exception 'La cuenta administradora no se modifica desde la aplicación.' using errcode = 'P0001';
  end if;
  if v_user = auth.uid() then
    raise exception 'No puede cambiar su propio perfil: pídalo a otro administrador.' using errcode = 'P0001';
  end if;
  insert into public.app_users (user_id, role, display_name, staff_id)
  values (v_user, p_role, trim(p_display_name), v_staff)
  on conflict (user_id) do update
     set role = excluded.role, display_name = excluded.display_name, staff_id = excluded.staff_id,
         is_active = true, updated_at = now();
  return v_user;
end;
$$;

create or replace function public.set_app_user_active(p_user_id uuid, p_active boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.has_permission('users.manage') then
    raise exception 'Su usuario no tiene permiso para esta operación.' using errcode = '42501';
  end if;
  if exists (select 1 from public.app_admins where user_id = p_user_id) then
    raise exception 'La cuenta administradora no se modifica desde la aplicación.' using errcode = 'P0001';
  end if;
  if p_user_id = auth.uid() then
    raise exception 'No puede desactivar su propia cuenta.' using errcode = 'P0001';
  end if;
  update public.app_users set is_active = coalesce(p_active, false), updated_at = now() where user_id = p_user_id;
  if not found then
    raise exception 'No se encontró el usuario.' using errcode = 'P0002';
  end if;
end;
$$;

alter table public.app_users enable row level security;
alter table public.role_permissions enable row level security;
revoke all on public.app_users, public.role_permissions from anon, authenticated;
grant select on public.app_users, public.role_permissions to authenticated;
grant all on public.app_users, public.role_permissions to service_role;
create policy app_users_select on public.app_users for select to authenticated
  using (user_id = (select auth.uid()) or (select public.has_permission('users.manage')));
create policy role_permissions_select on public.role_permissions for select to authenticated using (true);

-- ---------------------------------------------------------------------------
-- RLS por permiso (se suman a las políticas del administrador, que no cambian).
-- ---------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array['branches', 'warehouses', 'payment_methods', 'service_categories', 'services',
    'service_prices', 'items', 'item_prices', 'units', 'service_staff'] loop
    execute format(
      'create policy %1$I_perm_select on public.%1$I for select to authenticated '
      'using ((select public.has_permission(''catalog.read'')))', t);
  end loop;
  foreach t in array array['sales', 'sale_lines', 'sale_payments'] loop
    execute format(
      'create policy %1$I_perm_select on public.%1$I for select to authenticated '
      'using ((select public.has_permission(''sales.read'')))', t);
  end loop;
  foreach t in array array['stock_lots', 'stock_balances', 'stock_lot_balances'] loop
    execute format(
      'create policy %1$I_perm_select on public.%1$I for select to authenticated '
      'using ((select public.has_permission(''inventory.read'')))', t);
  end loop;
  foreach t in array array['cash_sessions', 'cash_movements'] loop
    execute format(
      'create policy %1$I_perm_select on public.%1$I for select to authenticated '
      'using ((select public.has_permission(''cash.read'')))', t);
  end loop;
end;
$$;

create policy clinic_settings_perm_select on public.clinic_settings for select to authenticated
  using ((select public.has_permission('clinic.read')));
create policy patients_perm_select on public.patients for select to authenticated
  using ((select public.has_permission('patients.read'))
         and ((select public.has_permission('records.all')) or public.is_assigned_patient(id)));

-- Personal y citas: sin «records.all» (técnico) solo lo vinculado a su propia ficha.
create policy staff_members_perm_select on public.staff_members for select to authenticated
  using ((select public.has_permission('catalog.read'))
         and ((select public.has_permission('records.all')) or id = (select public.my_staff_id())));
create policy staff_schedules_perm_select on public.staff_schedules for select to authenticated
  using ((select public.has_permission('catalog.read'))
         and ((select public.has_permission('records.all')) or staff_id = (select public.my_staff_id())));
create policy staff_time_off_perm_select on public.staff_time_off for select to authenticated
  using ((select public.has_permission('catalog.read'))
         and ((select public.has_permission('records.all')) or staff_id = (select public.my_staff_id())));
create policy appointments_perm_select on public.appointments for select to authenticated
  using ((select public.has_permission('agenda.read'))
         and ((select public.has_permission('records.all')) or staff_id = (select public.my_staff_id())));
-- La subconsulta respeta la política de appointments.
create policy appointment_events_perm_select on public.appointment_events for select to authenticated
  using ((select public.has_permission('agenda.read'))
         and exists (select 1 from public.appointments a where a.id = appointment_id));
create policy appointment_reminders_perm_select on public.appointment_reminders for select to authenticated
  using ((select public.has_permission('agenda.read'))
         and exists (select 1 from public.appointments a where a.id = appointment_id));
create policy patients_perm_insert on public.patients for insert to authenticated
  with check ((select public.has_permission('patients.write')));
create policy patients_perm_update on public.patients for update to authenticated
  using ((select public.has_permission('patients.write'))) with check ((select public.has_permission('patients.write')));

-- Flujos de caja: con permiso de caja se consultan mediante cash_session_flows(). La vista
-- cash_flows conserva su permiso: es security_invoker (cada quien ve solo lo que ya puede leer) y
-- las aplicaciones abiertas con la versión anterior la siguen usando durante la transición.

create or replace function public.cash_session_flows(p_session_id uuid)
returns table (source text, reference text, at timestamptz, payment_method_id uuid, amount numeric)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.has_permission('cash.read') then
    raise exception 'Su usuario no tiene permiso para esta operación.' using errcode = '42501';
  end if;
  return query
    select f.source, f.reference, f.at, f.payment_method_id, f.amount
      from public.cash_flows f where f.session_id = p_session_id order by f.at;
end;
$$;

-- ---------------------------------------------------------------------------
-- Funciones operativas existentes: del permiso «administrador» al permiso específico.
-- Se reescribe solo la comprobación inicial; el resto de cada cuerpo queda idéntico.
-- ---------------------------------------------------------------------------
do $$
declare
  r record;
  v_def text;
  v_new text;
  v_pos integer;
  v_map jsonb := jsonb_build_object(
    'schedule_appointment', 'agenda.write', 'reschedule_appointment', 'agenda.write',
    'update_appointment_details', 'agenda.write', 'set_reminder_status', 'agenda.write',
    'set_appointment_status', 'agenda.attend', 'appointment_issues', 'agenda.write',
    'confirm_sale', 'sales.write', 'void_sale', 'sales.void');
  k text;
begin
  for k in select jsonb_object_keys(v_map) loop
    for r in select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public' and p.proname = k loop
      v_def := pg_get_functiondef(r.oid);
      v_new := replace(v_def, 'not public.is_admin()', format('not public.has_permission(%L)', v_map ->> k));
      if v_new = v_def then
        -- La comprobación vive en _lock_appointment (compartida): la función propia exige su permiso aquí.
        v_pos := strpos(v_def, chr(10) || 'begin' || chr(10));
        if v_pos > 0 then
          v_new := substr(v_def, 1, v_pos + 5) || format(
            '  if not public.has_permission(%L) then raise exception ''Su usuario no tiene permiso para esta operación.'' using errcode = ''42501''; end if;',
            v_map ->> k) || chr(10) || substr(v_def, v_pos + 6);
        end if;
        if v_new = v_def then
          raise exception 'No se pudo aplicar la comprobación de permiso en %', k;
        end if;
      end if;
      execute v_new;
    end loop;
  end loop;
end;
$$;

-- Bloqueo de una cita para modificarla: permiso y, para el técnico, que la cita sea suya.
create or replace function public._lock_appointment(p_id uuid, p_expected_version integer)
returns public.appointments
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.appointments;
begin
  if not public.has_permission('agenda.attend') then
    raise exception 'Su usuario no tiene permiso para esta operación.' using errcode = '42501';
  end if;
  select * into v from public.appointments where id = p_id for update;
  if v.id is null
     or not (public.has_permission('records.all') or v.staff_id is not distinct from public.my_staff_id()) then
    raise exception 'No se encontró la cita.' using errcode = 'P0002';
  end if;
  if p_expected_version is not null and v.version <> p_expected_version then
    raise exception 'La cita fue modificada en otro dispositivo. Se actualizó la agenda; revise y vuelva a intentar.'
      using errcode = 'P0001', hint = 'agenda_version';
  end if;
  return v;
end;
$$;

-- Reportes y vista previa de planilla: funciones SQL que dependían solo de RLS. Se les agrega la
-- comprobación explícita del permiso (consulta financiera) sin cambiar su consulta ni sus resultados.
do $$
declare
  r record;
  v_def text;
  v_open integer;
  v_close integer;
  v_body text;
  v_head text;
  v_check text;
  v_map jsonb := jsonb_build_object(
    'report_sales', 'finance.read', 'report_commissions', 'finance.read', 'report_purchases_expenses', 'finance.read',
    'report_movements', 'finance.read', 'report_kardex', 'finance.read', 'report_rotation', 'finance.read',
    'report_stock', 'inventory.read', 'payroll_preview', 'payroll.read');
  k text;
begin
  for k in select jsonb_object_keys(v_map) loop
    for r in select p.oid, pg_get_function_result(p.oid) as res from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public' and p.proname = k loop
      v_def := pg_get_functiondef(r.oid);
      v_open := strpos(v_def, '$function$');
      v_close := length(v_def) - strpos(reverse(v_def), reverse('$function$')) - 8;
      v_head := substr(v_def, 1, v_open - 1);
      v_body := btrim(substr(v_def, v_open + 10, v_close - (v_open + 10)), E' \n\t;');
      if v_head !~* 'language sql' then
        raise exception 'Se esperaba una función SQL en %', k;
      end if;
      v_head := regexp_replace(v_head, 'LANGUAGE sql', 'LANGUAGE plpgsql', 'i');
      v_check := format(E'begin\n  if not public.has_permission(%L) then\n    raise exception ''Su usuario no tiene permiso para esta operación.'' using errcode = ''42501'';\n  end if;\n', v_map ->> k);
      if r.res like 'TABLE%' then
        v_def := v_head || '$function$' || E'\n' || v_check || '  return query ' || v_body || E';\nend;\n$function$';
      else
        v_def := v_head || '$function$' || E'\n' || v_check || '  return (' || v_body || E');\nend;\n$function$';
      end if;
      execute v_def;
    end loop;
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- Caja: columnas de control, conteos, alertas y bitácora.
-- ---------------------------------------------------------------------------
alter table public.cash_sessions
  add column close_kind text check (close_kind is null or close_kind in ('normal', 'excepcional')),
  add column authorized_by uuid references auth.users (id) on delete set null,
  add column authorized_at timestamptz,
  add column exception_note text check (exception_note is null or length(exception_note) <= 500),
  add column final_denominations jsonb,
  add column self_authorized boolean not null default false;

-- NOT VALID: se exige en cada cierre nuevo; los cierres históricos (sin esta información) no se tocan.
alter table public.cash_sessions add constraint cash_sessions_close_control check (
  status = 'abierta'
  or (close_kind = 'normal' and difference = 0)
  or (close_kind = 'excepcional' and difference <> 0 and authorized_by is not null and authorized_at is not null
      and length(trim(exception_note)) >= 10)
) not valid;

create table public.cash_count_attempts (
  id                uuid primary key default gen_random_uuid(),
  session_id        uuid not null references public.cash_sessions (id) on delete restrict,
  attempt_no        integer not null check (attempt_no >= 1),
  counted_cash      numeric(12, 2) not null check (counted_cash >= 0),
  expected_cash     numeric(12, 2) not null,
  difference        numeric(12, 2) not null,
  denominations     jsonb,
  justification     text check (justification is null or length(justification) <= 500),
  client_request_id uuid not null unique,
  counted_by        uuid default auth.uid() references auth.users (id) on delete set null,
  counted_at        timestamptz not null default now(),
  unique (session_id, attempt_no),
  constraint cash_count_difference check (difference = counted_cash - expected_cash)
);
create index cash_count_attempts_session_idx on public.cash_count_attempts (session_id, attempt_no);

create table public.cash_alerts (
  id          uuid primary key default gen_random_uuid(),
  session_id  uuid not null unique references public.cash_sessions (id) on delete restrict,
  kind        text not null check (kind in ('faltante', 'sobrante')),
  amount      numeric(12, 2) not null check (amount <> 0),
  status      text not null default 'pendiente' check (status in ('pendiente', 'autorizada', 'resuelta')),
  detail      text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid references auth.users (id) on delete set null
);

create table public.cash_audit_log (
  id         bigint generated always as identity primary key,
  session_id uuid not null references public.cash_sessions (id) on delete restrict,
  event      text not null check (event in ('apertura', 'conteo', 'alerta', 'cierre', 'cierre_excepcional', 'alerta_resuelta')),
  actor      uuid default auth.uid() references auth.users (id) on delete set null,
  at         timestamptz not null default now(),
  detail     jsonb not null default '{}'::jsonb
);
create index cash_audit_log_session_idx on public.cash_audit_log (session_id, at);

create trigger cash_count_attempts_immutable before update or delete on public.cash_count_attempts
  for each row execute function public.forbid_change();
create trigger cash_audit_log_immutable before update or delete on public.cash_audit_log
  for each row execute function public.forbid_change();

create or replace function public.guard_cash_alert()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Las alertas de caja no se eliminan.' using errcode = 'P0001';
  end if;
  if (new.id, new.session_id, new.created_at) is distinct from (old.id, old.session_id, old.created_at) then
    raise exception 'La alerta de caja no cambia de caja.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger cash_alerts_guard before update or delete on public.cash_alerts
  for each row execute function public.guard_cash_alert();

alter table public.cash_count_attempts enable row level security;
alter table public.cash_alerts enable row level security;
alter table public.cash_audit_log enable row level security;
revoke all on public.cash_count_attempts, public.cash_alerts, public.cash_audit_log from anon, authenticated;
grant select on public.cash_count_attempts, public.cash_alerts, public.cash_audit_log to authenticated;
grant all on public.cash_count_attempts, public.cash_alerts, public.cash_audit_log to service_role;
create policy cash_count_attempts_select on public.cash_count_attempts for select to authenticated
  using ((select public.has_permission('cash.read')));
create policy cash_alerts_select on public.cash_alerts for select to authenticated
  using ((select public.has_permission('cash.authorize')));
create policy cash_audit_log_select on public.cash_audit_log for select to authenticated
  using ((select public.has_permission('cash.authorize')));

-- Resumen de caja: ahora con totales por tipo de medio (efectivo, tarjeta, transferencia) y con
-- permiso de caja (security definer: el flujo incluye gastos y pagos que recepción no lee directamente).
create or replace function public.cash_session_summary(p_session_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
begin
  if not public.has_permission('cash.read') then
    raise exception 'Su usuario no tiene permiso para esta operación.' using errcode = '42501';
  end if;
  with s as (select * from public.cash_sessions where id = p_session_id),
  f as (
    select f.source, f.amount, f.payment_method_id,
           coalesce(pm.kind, 'efectivo') as method_kind, coalesce(pm.name, 'Efectivo (manual)') as method_name
      from public.cash_flows f left join public.payment_methods pm on pm.id = f.payment_method_id
     where f.session_id = p_session_id
  )
  select jsonb_build_object(
    'opening_cash', (select opening_cash from s),
    'cash_in', coalesce((select sum(amount) from f where method_kind = 'efectivo' and amount > 0), 0),
    'cash_out', coalesce((select -sum(amount) from f where method_kind = 'efectivo' and amount < 0), 0),
    'expected_cash', (select opening_cash from s) + coalesce((select sum(amount) from f where method_kind = 'efectivo'), 0),
    'by_method', coalesce((
      select jsonb_agg(jsonb_build_object('method', method_name, 'kind', method_kind, 'in', inflow, 'out', outflow,
                                          'net', net) order by method_name)
        from (select method_name, method_kind,
                     coalesce(sum(amount) filter (where amount > 0), 0) as inflow,
                     coalesce(-sum(amount) filter (where amount < 0), 0) as outflow,
                     sum(amount) as net
                from f group by method_name, method_kind) m), '[]'::jsonb),
    'by_kind', coalesce((
      select jsonb_agg(jsonb_build_object('kind', method_kind, 'in', inflow, 'out', outflow, 'net', net)
                       order by case method_kind when 'efectivo' then 1 when 'tarjeta' then 2 when 'transferencia' then 3 else 4 end)
        from (select method_kind,
                     coalesce(sum(amount) filter (where amount > 0), 0) as inflow,
                     coalesce(-sum(amount) filter (where amount < 0), 0) as outflow,
                     sum(amount) as net
                from f group by method_kind) m), '[]'::jsonb),
    'by_source', coalesce((
      select jsonb_agg(jsonb_build_object('source', source, 'count', n, 'amount', total) order by source)
        from (select source, count(*) as n, sum(amount) as total from f group by source) x), '[]'::jsonb)
  ) into v_result
  from s;
  return v_result;
end;
$$;

-- Apertura y movimientos: permiso de operación de caja (antes: administrador).
create or replace function public.open_cash_session(p_branch_id uuid, p_opening_cash numeric, p_notes text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not public.has_permission('cash.operate') then
    raise exception 'Su usuario no tiene permiso para esta operación.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.branches where id = p_branch_id and is_active) then
    raise exception 'Seleccione una sucursal activa.' using errcode = 'P0001';
  end if;
  if p_opening_cash is null or p_opening_cash < 0 or p_opening_cash <> round(p_opening_cash, 2) then
    raise exception 'Indique el efectivo inicial (puede ser 0).' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('caja:' || p_branch_id::text, 0));
  if exists (select 1 from public.cash_sessions where branch_id = p_branch_id and status = 'abierta') then
    raise exception 'Ya hay una caja abierta en esta sucursal.' using errcode = 'P0001', hint = 'caja_abierta';
  end if;
  insert into public.cash_sessions (number, branch_id, opening_cash, notes)
  values (public._next_document_number('caja', 'CJ'), p_branch_id, p_opening_cash, nullif(trim(p_notes), ''))
  returning id into v_id;
  insert into public.cash_audit_log (session_id, event, detail)
  values (v_id, 'apertura', jsonb_build_object('opening_cash', p_opening_cash));
  return v_id;
end;
$$;

create or replace function public.record_cash_movement(
  p_request_id uuid, p_session_id uuid, p_kind text, p_amount numeric, p_reason text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text;
  v_id uuid;
begin
  if not public.has_permission('cash.operate') then
    raise exception 'Su usuario no tiene permiso para esta operación.' using errcode = '42501';
  end if;
  -- Serializa reintentos simultáneos de la misma solicitud.
  perform pg_advisory_xact_lock(hashtextextended('movimiento:' || p_request_id::text, 0));
  select id into v_id from public.cash_movements where client_request_id = p_request_id;
  if v_id is not null then
    return v_id;
  end if;
  select status into v_status from public.cash_sessions where id = p_session_id for share;
  if v_status is distinct from 'abierta' then
    raise exception 'La caja no está abierta.' using errcode = 'P0001';
  end if;
  if p_kind not in ('ingreso', 'egreso') then
    raise exception 'Tipo de movimiento no válido.' using errcode = 'P0001';
  end if;
  if p_amount is null or p_amount <= 0 or p_amount <> round(p_amount, 2) then
    raise exception 'Indique un monto válido.' using errcode = 'P0001';
  end if;
  if length(coalesce(trim(p_reason), '')) < 3 then
    raise exception 'Indique el motivo del movimiento.' using errcode = 'P0001';
  end if;
  insert into public.cash_movements (session_id, kind, amount, reason, client_request_id)
  values (p_session_id, p_kind, p_amount, trim(p_reason), p_request_id)
  returning id into v_id;
  return v_id;
end;
$$;

-- Valida un conteo por denominaciones: [{"value": 100, "qty": 3}, ...] debe sumar el efectivo contado.
create or replace function public._check_denominations(p_denominations jsonb, p_counted numeric)
returns void
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_total numeric;
begin
  if p_denominations is null then
    return;
  end if;
  if jsonb_typeof(p_denominations) <> 'array' then
    raise exception 'El conteo por denominaciones no es válido.' using errcode = 'P0001';
  end if;
  select coalesce(sum((d ->> 'value')::numeric * (d ->> 'qty')::numeric), 0) into v_total
    from jsonb_array_elements(p_denominations) d
   where (d ->> 'value')::numeric > 0 and (d ->> 'qty')::numeric >= 0 and (d ->> 'qty')::numeric = trunc((d ->> 'qty')::numeric);
  if v_total <> p_counted then
    raise exception 'El conteo por denominaciones (%) no coincide con el efectivo contado (%).', v_total, p_counted
      using errcode = 'P0001', hint = 'denominaciones';
  end if;
end;
$$;

-- Registra un conteo (arqueo) sin cerrar la caja. Con diferencia: crea o actualiza la alerta persistente;
-- el reconteo es obligatorio y, si la diferencia persiste, también la justificación.
create or replace function public.submit_cash_count(
  p_request_id uuid, p_session_id uuid, p_counted_cash numeric,
  p_denominations jsonb default null, p_justification text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.cash_sessions;
  v_existing public.cash_count_attempts;
  v_expected numeric;
  v_diff numeric;
  v_no integer;
  v_just text := nullif(trim(p_justification), '');
  v_status text;
  v_alert public.cash_alerts;
begin
  if not public.has_permission('cash.operate') then
    raise exception 'Su usuario no tiene permiso para esta operación.' using errcode = '42501';
  end if;
  if p_request_id is null then
    raise exception 'Solicitud incompleta.' using errcode = 'P0001';
  end if;
  select * into v from public.cash_sessions where id = p_session_id for update;
  if v.id is null then
    raise exception 'No se encontró la caja.' using errcode = 'P0002';
  end if;
  select * into v_existing from public.cash_count_attempts where client_request_id = p_request_id;
  if v_existing.id is not null then
    return jsonb_build_object('attempt_no', v_existing.attempt_no, 'expected_cash', v_existing.expected_cash,
      'counted_cash', v_existing.counted_cash, 'difference', v_existing.difference,
      'status', case when v_existing.difference = 0 then 'cuadra'
                     when v_existing.justification is null then 'reconteo_requerido' else 'pendiente_autorizacion' end);
  end if;
  if v.status <> 'abierta' then
    raise exception 'La caja ya está cerrada.' using errcode = 'P0001';
  end if;
  if p_counted_cash is null or p_counted_cash < 0 or p_counted_cash <> round(p_counted_cash, 2) then
    raise exception 'Indique el efectivo contado.' using errcode = 'P0001';
  end if;
  perform public._check_denominations(p_denominations, p_counted_cash);

  v_expected := (public.cash_session_summary(v.id) ->> 'expected_cash')::numeric;
  v_diff := p_counted_cash - v_expected;
  select coalesce(max(attempt_no), 0) + 1 into v_no from public.cash_count_attempts where session_id = v.id;

  if v_diff <> 0 and v_no >= 2 and length(coalesce(v_just, '')) < 10 then
    raise exception 'La diferencia persiste tras el reconteo: escriba la justificación (mínimo 10 caracteres).'
      using errcode = 'P0001', hint = 'justificacion_requerida';
  end if;

  insert into public.cash_count_attempts (session_id, attempt_no, counted_cash, expected_cash, difference,
                                          denominations, justification, client_request_id)
  values (v.id, v_no, p_counted_cash, v_expected, v_diff, p_denominations, case when v_diff <> 0 then v_just end,
          p_request_id);
  insert into public.cash_audit_log (session_id, event, detail)
  values (v.id, 'conteo', jsonb_build_object('attempt_no', v_no, 'counted_cash', p_counted_cash,
            'expected_cash', v_expected, 'difference', v_diff, 'with_denominations', p_denominations is not null));

  select * into v_alert from public.cash_alerts where session_id = v.id for update;
  if v_diff <> 0 then
    if v_alert.id is null then
      insert into public.cash_alerts (session_id, kind, amount, detail)
      values (v.id, case when v_diff < 0 then 'faltante' else 'sobrante' end, v_diff, v_just);
      insert into public.cash_audit_log (session_id, event, detail)
      values (v.id, 'alerta', jsonb_build_object('difference', v_diff));
    else
      update public.cash_alerts
         set kind = case when v_diff < 0 then 'faltante' else 'sobrante' end, amount = v_diff, status = 'pendiente',
             detail = coalesce(v_just, detail), updated_at = now(), resolved_at = null, resolved_by = null
       where id = v_alert.id;
    end if;
    v_status := case when v_no = 1 then 'reconteo_requerido' else 'pendiente_autorizacion' end;
  else
    if v_alert.id is not null and v_alert.status = 'pendiente' then
      update public.cash_alerts set status = 'resuelta', updated_at = now(), resolved_at = now(),
             resolved_by = auth.uid(), detail = coalesce(detail, '') || ' [cuadró en el reconteo]'
       where id = v_alert.id;
      insert into public.cash_audit_log (session_id, event, detail)
      values (v.id, 'alerta_resuelta', jsonb_build_object('attempt_no', v_no));
    end if;
    v_status := 'cuadra';
  end if;

  return jsonb_build_object('attempt_no', v_no, 'expected_cash', v_expected, 'counted_cash', p_counted_cash,
                            'difference', v_diff, 'status', v_status);
end;
$$;

-- Firma anterior: las aplicaciones abiertas con la versión previa la siguen llamando. No cierra nada.
drop function public.close_cash_session(uuid, numeric, text);
create function public.close_cash_session(p_session_id uuid, p_counted_cash numeric, p_notes text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
begin
  raise exception 'Esta versión de la aplicación quedó desactualizada. Ciérrela y vuelva a abrirla para contar y cerrar la caja.'
    using errcode = 'P0001', hint = 'version_desactualizada';
end;
$$;

-- Administradores que no participaron en el arqueo y pueden autorizar su diferencia.
create or replace function public._independent_authorizers(p_session_id uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer
    from (select a.user_id from public.app_admins a
          union
          select u.user_id from public.app_users u where u.role = 'administrador' and u.is_active) x
   where not exists (select 1 from public.cash_count_attempts c
                      where c.session_id = p_session_id and c.counted_by = x.user_id)
$$;

-- Cierre normal: solo si el último conteo cuadra y sigue vigente (sin movimientos posteriores).
create or replace function public.close_cash_session(p_session_id uuid, p_notes text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.cash_sessions;
  v_last public.cash_count_attempts;
  v_summary jsonb;
  v_expected numeric;
begin
  if not public.has_permission('cash.operate') then
    raise exception 'Su usuario no tiene permiso para esta operación.' using errcode = '42501';
  end if;
  select * into v from public.cash_sessions where id = p_session_id for update;
  if v.id is null then
    raise exception 'No se encontró la caja.' using errcode = 'P0002';
  end if;
  if v.status = 'cerrada' then
    return v.id;
  end if;
  select * into v_last from public.cash_count_attempts where session_id = v.id order by attempt_no desc limit 1;
  if v_last.id is null then
    raise exception 'Cuente el efectivo antes de cerrar la caja.' using errcode = 'P0001', hint = 'conteo_requerido';
  end if;
  v_summary := public.cash_session_summary(v.id);
  v_expected := (v_summary ->> 'expected_cash')::numeric;
  if v_last.difference <> 0 then
    raise exception 'La caja tiene una diferencia de %: no se puede cerrar de forma normal. Recuente y justifique; un administrador debe autorizar el cierre excepcional.',
      v_last.difference using errcode = 'P0001', hint = 'diferencia_caja';
  end if;
  if v_last.expected_cash <> v_expected then
    raise exception 'Hubo movimientos después del último conteo: cuente de nuevo.' using errcode = 'P0001',
      hint = 'conteo_desactualizado';
  end if;
  update public.cash_sessions
     set status = 'cerrada', closed_at = now(), closed_by = auth.uid(), expected_cash = v_expected,
         counted_cash = v_last.counted_cash, difference = 0, summary = v_summary, close_kind = 'normal',
         final_denominations = v_last.denominations, notes = coalesce(nullif(trim(p_notes), ''), notes)
   where id = v.id;
  insert into public.cash_audit_log (session_id, event, detail)
  values (v.id, 'cierre', jsonb_build_object('counted_cash', v_last.counted_cash, 'expected_cash', v_expected));
  return v.id;
end;
$$;

-- Cierre excepcional con diferencia: solo con permiso de autorización, tras reconteo y justificación.
-- La diferencia real queda registrada; nada se ajusta ni se oculta.
create or replace function public.authorize_cash_exception_close(
  p_session_id uuid, p_authorization_note text, p_single_admin boolean default false
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.cash_sessions;
  v_last public.cash_count_attempts;
  v_summary jsonb;
  v_expected numeric;
  v_note text := nullif(trim(p_authorization_note), '');
  v_self boolean;
begin
  if not public.has_permission('cash.authorize') then
    raise exception 'Solo un administrador puede autorizar un cierre con diferencia.' using errcode = '42501';
  end if;
  if length(coalesce(v_note, '')) < 10 then
    raise exception 'Escriba el motivo de la autorización (mínimo 10 caracteres).' using errcode = 'P0001',
      hint = 'autorizacion_requerida';
  end if;
  select * into v from public.cash_sessions where id = p_session_id for update;
  if v.id is null then
    raise exception 'No se encontró la caja.' using errcode = 'P0002';
  end if;
  if v.status = 'cerrada' then
    raise exception 'La caja ya está cerrada.' using errcode = 'P0001';
  end if;
  select * into v_last from public.cash_count_attempts where session_id = v.id order by attempt_no desc limit 1;
  if v_last.id is null or v_last.difference = 0 then
    raise exception 'No hay una diferencia pendiente de autorización.' using errcode = 'P0001', hint = 'sin_diferencia';
  end if;
  if v_last.attempt_no < 2 or length(coalesce(v_last.justification, '')) < 10 then
    raise exception 'Falta el reconteo con su justificación.' using errcode = 'P0001', hint = 'justificacion_requerida';
  end if;
  -- Separación de funciones: quien contó no autoriza, salvo que no exista otro administrador.
  v_self := exists (select 1 from public.cash_count_attempts c where c.session_id = v.id and c.counted_by = auth.uid());
  if v_self then
    if public._independent_authorizers(v.id) > 0 then
      raise exception 'Usted participó en el arqueo: otro administrador debe autorizar esta diferencia.'
        using errcode = 'P0001', hint = 'separacion_funciones';
    end if;
    if not coalesce(p_single_admin, false) or length(v_note) < 30 then
      raise exception 'No hay otro administrador: confirme el procedimiento excepcional y detalle el motivo (mínimo 30 caracteres).'
        using errcode = 'P0001', hint = 'excepcion_unico_admin';
    end if;
  end if;
  v_summary := public.cash_session_summary(v.id);
  v_expected := (v_summary ->> 'expected_cash')::numeric;
  if v_last.expected_cash <> v_expected then
    raise exception 'Hubo movimientos después del último conteo: cuente de nuevo.' using errcode = 'P0001',
      hint = 'conteo_desactualizado';
  end if;
  update public.cash_sessions
     set status = 'cerrada', closed_at = now(), closed_by = v_last.counted_by, expected_cash = v_expected,
         counted_cash = v_last.counted_cash, difference = v_last.counted_cash - v_expected, summary = v_summary,
         close_kind = 'excepcional', authorized_by = auth.uid(), authorized_at = now(), exception_note = v_note,
         final_denominations = v_last.denominations, self_authorized = v_self,
         notes = coalesce(notes || E'\n', '') || 'Justificación: ' || v_last.justification
   where id = v.id;
  update public.cash_alerts set status = 'autorizada', updated_at = now(), resolved_at = now(), resolved_by = auth.uid(),
         detail = coalesce(detail, '') || ' [autorizada: ' || v_note || ']'
   where session_id = v.id;
  insert into public.cash_audit_log (session_id, event, detail)
  values (v.id, 'cierre_excepcional', jsonb_build_object('counted_cash', v_last.counted_cash, 'expected_cash', v_expected,
            'difference', v_last.counted_cash - v_expected, 'justification', v_last.justification,
            'authorization', v_note, 'counted_by', v_last.counted_by, 'self_authorized', v_self));
  return v.id;
end;
$$;

-- Detalle de una caja para el arqueo: conteos, alerta y bitácora con nombres de los responsables.
create or replace function public.cash_session_detail(p_session_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v public.cash_sessions;
begin
  if not public.has_permission('cash.read') then
    raise exception 'Su usuario no tiene permiso para esta operación.' using errcode = '42501';
  end if;
  select * into v from public.cash_sessions where id = p_session_id;
  if v.id is null then
    raise exception 'No se encontró la caja.' using errcode = 'P0002';
  end if;
  return jsonb_build_object(
    'opened_by', public._user_label(v.opened_by), 'closed_by', public._user_label(v.closed_by),
    'authorized_by', public._user_label(v.authorized_by), 'authorized_at', v.authorized_at,
    'close_kind', v.close_kind, 'exception_note', v.exception_note, 'final_denominations', v.final_denominations,
    'self_authorized', v.self_authorized,
    -- Cómo puede autorizar quien consulta (solo con caja abierta y permiso).
    'authorization_mode', case
      when v.status <> 'abierta' or not public.has_permission('cash.authorize') then null
      when not exists (select 1 from public.cash_count_attempts c where c.session_id = v.id and c.counted_by = auth.uid())
        then 'independiente'
      when public._independent_authorizers(v.id) > 0 then 'requiere_otro'
      else 'unico_administrador' end,
    'attempts', coalesce((select jsonb_agg(jsonb_build_object('attempt_no', a.attempt_no, 'counted_cash', a.counted_cash,
                'expected_cash', a.expected_cash, 'difference', a.difference, 'denominations', a.denominations,
                'justification', a.justification, 'counted_by', public._user_label(a.counted_by), 'counted_at', a.counted_at)
                order by a.attempt_no) from public.cash_count_attempts a where a.session_id = v.id), '[]'::jsonb),
    'alert', (select jsonb_build_object('kind', x.kind, 'amount', x.amount, 'status', x.status, 'created_at', x.created_at)
                from public.cash_alerts x where x.session_id = v.id
                 and public.has_permission('cash.authorize')),
    'audit', case when public.has_permission('cash.authorize') then coalesce((
              select jsonb_agg(jsonb_build_object('event', l.event, 'at', l.at, 'actor', public._user_label(l.actor),
                'detail', l.detail) order by l.at, l.id) from public.cash_audit_log l where l.session_id = v.id),
              '[]'::jsonb) end);
end;
$$;

-- Alertas de caja pendientes (administrador).
create or replace function public.pending_cash_alerts()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.has_permission('cash.authorize') then
    raise exception 'Su usuario no tiene permiso para esta operación.' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('session_id', s.id, 'number', s.number, 'kind', a.kind, 'amount', a.amount,
             'status', a.status, 'created_at', a.created_at, 'detail', a.detail) order by a.created_at)
      from public.cash_alerts a join public.cash_sessions s on s.id = a.session_id
     where a.status = 'pendiente'), '[]'::jsonb);
end;
$$;

-- ---------------------------------------------------------------------------
-- Expediente: notas clínicas de seguimiento (solo se agregan; se corrigen con una nota nueva).
-- ---------------------------------------------------------------------------
create table public.patient_visit_notes (
  id             uuid primary key default gen_random_uuid(),
  patient_id     uuid not null references public.patients (id) on delete restrict,
  appointment_id uuid references public.appointments (id) on delete restrict,
  kind           text not null check (kind in ('observacion', 'seguimiento', 'recomendacion')),
  body           text not null check (length(trim(body)) between 3 and 4000),
  follow_up_on   date,
  corrects_id    uuid references public.patient_visit_notes (id) on delete restrict,
  author_id      uuid not null default auth.uid() references auth.users (id) on delete restrict,
  author_name    text not null default 'Usuario',
  created_at     timestamptz not null default now()
);
create index patient_visit_notes_patient_idx on public.patient_visit_notes (patient_id, created_at desc);

create or replace function public.patient_visit_notes_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Autor y fecha los fija el servidor: lo que envíe el cliente se descarta.
  new.author_id := auth.uid();
  new.created_at := now();
  new.author_name := coalesce(public._user_label(new.author_id), 'Usuario');
  new.body := trim(new.body);
  if new.appointment_id is not null and not exists (
       select 1 from public.appointments a
        where a.id = new.appointment_id and a.patient_id = new.patient_id
          and (public.has_permission('records.all') or a.staff_id = public.my_staff_id())) then
    raise exception 'La cita vinculada no corresponde a este paciente.' using errcode = 'P0001', hint = 'cita_de_otro_paciente';
  end if;
  if new.corrects_id is not null and not exists (
       select 1 from public.patient_visit_notes n where n.id = new.corrects_id and n.patient_id = new.patient_id) then
    raise exception 'La nota que se corrige no pertenece a este paciente.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger patient_visit_notes_before_insert before insert on public.patient_visit_notes
  for each row execute function public.patient_visit_notes_before_insert();
create trigger patient_visit_notes_immutable before update or delete on public.patient_visit_notes
  for each row execute function public.forbid_change();

alter table public.patient_visit_notes enable row level security;
revoke all on public.patient_visit_notes from anon, authenticated;
grant select on public.patient_visit_notes to authenticated;
-- author_id, author_name y created_at no se pueden enviar desde la API.
grant insert (id, patient_id, appointment_id, kind, body, follow_up_on, corrects_id)
  on public.patient_visit_notes to authenticated;
grant all on public.patient_visit_notes to service_role;
create policy patient_visit_notes_select on public.patient_visit_notes for select to authenticated
  using ((select public.has_permission('clinical.read'))
         and ((select public.has_permission('records.all')) or public.is_assigned_patient(patient_id)));
create policy patient_visit_notes_insert on public.patient_visit_notes for insert to authenticated
  with check ((select public.has_permission('clinical.write')) and author_id = (select auth.uid())
              and ((select public.has_permission('records.all')) or public.is_assigned_patient(patient_id)));

-- Una cita con notas clínicas no puede pasar a otro paciente (la nota quedaría en el expediente equivocado).
create or replace function public.guard_appointment_patient()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.patient_id is distinct from old.patient_id
     and exists (select 1 from public.patient_visit_notes n where n.appointment_id = old.id) then
    raise exception 'La cita tiene notas clínicas: no puede cambiarse de paciente.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger appointments_guard_patient before update of patient_id on public.appointments
  for each row execute function public.guard_appointment_patient();

-- ---------------------------------------------------------------------------
-- Privilegios de ejecución.
-- ---------------------------------------------------------------------------
revoke execute on function public.guard_cash_alert() from public, anon, authenticated;
revoke execute on function public.patient_visit_notes_before_insert() from public, anon, authenticated;
revoke execute on function public._check_denominations(jsonb, numeric) from public, anon, authenticated;
revoke execute on function public._user_label(uuid) from public, anon, authenticated;
revoke execute on function public._independent_authorizers(uuid) from public, anon, authenticated;
revoke execute on function public.guard_appointment_patient() from public, anon, authenticated;
do $$
declare
  f text;
begin
  foreach f in array array[
    'public.current_app_role()', 'public.has_permission(text)', 'public.my_access()', 'public.list_app_users()',
    'public.assign_app_user(text, text, text, uuid)', 'public.set_app_user_active(uuid, boolean)',
    'public.cash_session_flows(uuid)', 'public.cash_session_summary(uuid)',
    'public.open_cash_session(uuid, numeric, text)', 'public.record_cash_movement(uuid, uuid, text, numeric, text)',
    'public.submit_cash_count(uuid, uuid, numeric, jsonb, text)', 'public.close_cash_session(uuid, text)',
    'public.authorize_cash_exception_close(uuid, text, boolean)', 'public.cash_session_detail(uuid)',
    'public.close_cash_session(uuid, numeric, text)', 'public.is_admin()', 'public.my_staff_id()',
    'public.is_assigned_patient(uuid)',
    'public.pending_cash_alerts()'
  ] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end;
$$;

-- Sincronización entre dispositivos (alertas y conteos).
do $$
declare
  t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    raise notice 'Publicación supabase_realtime inexistente (entorno sin Realtime): se omite.';
    return;
  end if;
  foreach t in array array['cash_alerts', 'cash_count_attempts', 'patient_visit_notes'] loop
    if not exists (
      select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end;
$$;
