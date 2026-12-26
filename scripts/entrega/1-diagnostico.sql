-- Diagnóstico de producción: SOLO LECTURA. Pegar completo en Supabase → SQL Editor y presionar Run.
-- Devuelve cantidades y un estado por control; no muestra nombres, importes ni datos clínicos.
with
caja_teorica as (
  select c.id, c.status, c.expected_cash, c.opening_cash + coalesce((
           select sum(f.amount) from public.cash_flows f
             left join public.payment_methods pm on pm.id = f.payment_method_id
            where f.session_id = c.id and coalesce(pm.kind, 'efectivo') = 'efectivo'), 0) as teorico
    from public.cash_sessions c
),
controles (orden, modulo, control, valor, correcto) as (
  select 1, 'Estructura', 'Sucursales activas (debe ser 1)', count(*), count(*) = 1 from public.branches where is_active
  union all select 2, 'Estructura', 'Almacenes activos (debe ser 1)', count(*), count(*) = 1 from public.warehouses where is_active
  union all select 3, 'Estructura', 'Migración final aplicada (1 = sí)', count(*), count(*) = 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'payroll_lines' and column_name = 'inss_amount'
  union all select 4, 'Seguridad', 'Tablas sin protección por filas (debe ser 0)', count(*), count(*) = 0 from pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and not c.relrowsecurity
  union all select 5, 'Seguridad', 'Políticas abiertas a visitantes (debe ser 0)', count(*), count(*) = 0 from pg_policies
    where schemaname = 'public' and roles && array['anon', 'public']::name[]
  union all select 6, 'Permisos', 'Cuentas administradoras', count(*), count(*) >= 1 from public.app_admins
  union all select 7, 'Permisos', 'Usuarios activos de recepción', count(*), null from public.app_users where is_active and role = 'recepcion'
  union all select 8, 'Permisos', 'Usuarios activos técnicos', count(*), null from public.app_users where is_active and role = 'tecnico'
  union all select 9, 'Permisos', 'Cuentas sin perfil (sin acceso)', count(*), count(*) = 0 from auth.users u
    where not exists (select 1 from public.app_admins a where a.user_id = u.id)
      and not exists (select 1 from public.app_users a where a.user_id = u.id)
  union all select 10, 'Caja', 'Cajas abiertas', count(*), count(*) = 0 from public.cash_sessions where status = 'abierta'
  union all select 11, 'Caja', 'Cajas cerradas que no cuadran con sus movimientos (debe ser 0)', count(*), count(*) = 0 from caja_teorica
    where status = 'cerrada' and expected_cash is distinct from teorico
  union all select 12, 'Caja', 'Cajas con efectivo teórico negativo', count(*), count(*) = 0 from caja_teorica where teorico < 0
  union all select 13, 'Caja', 'Alertas de caja sin resolver', count(*), count(*) = 0 from public.cash_alerts where resolved_at is null
  union all select 14, 'Ventas', 'Ventas registradas', count(*), null from public.sales
  union all select 15, 'Ventas', 'Ventas cuyo total no coincide con sus líneas (debe ser 0)', count(*), count(*) = 0 from public.sales s
    where s.total is distinct from (select coalesce(sum(l.line_total), 0) from public.sale_lines l where l.sale_id = s.id)
  union all select 16, 'Inventario', 'Existencias que no cuadran con sus movimientos (debe ser 0)', count(*), count(*) = 0 from public.stock_balances b
    where b.quantity <> (select coalesce(sum(m.quantity), 0) from public.inventory_movements m
                          where m.item_id = b.item_id and m.warehouse_id = b.warehouse_id)
  union all select 17, 'Inventario', 'Insumos activos', count(*), count(*) > 0 from public.items where is_active and kind = 'suministro'
  union all select 18, 'Inventario', 'Productos activos', count(*), count(*) > 0 from public.items where is_active and kind = 'producto'
  union all select 19, 'Inventario', 'Productos activos sin precio vigente', count(*), count(*) = 0 from public.items i
    where i.is_active and i.kind = 'producto' and not exists (select 1 from public.item_prices p
          where p.item_id = i.id and p.valid_from <= public.clinic_today())
  union all select 20, 'Compras', 'Compras registradas', count(*), null from public.purchases
  union all select 21, 'Gastos', 'Gastos registrados', count(*), null from public.expenses
  union all select 22, 'Planilla', 'Personal activo sin salario vigente', count(*), count(*) = 0 from public.staff_members m
    where m.is_active and not exists (select 1 from public.staff_compensation c
          where c.staff_id = m.id and c.valid_from <= public.clinic_today() and c.monthly_base_salary is not null)
  union all select 23, 'Planilla', 'Planillas que no cuadran con sus líneas (debe ser 0)', count(*), count(*) = 0 from public.payroll_runs r
    where r.status = 'aprobada' and r.net_total is distinct from
          (select coalesce(sum(l.net_amount), 0) from public.payroll_lines l where l.run_id = r.id)
  union all select 24, 'Pacientes', 'Pacientes registrados', count(*), null from public.patients
  union all select 25, 'Agenda', 'Citas registradas', count(*), null from public.appointments
  union all select 26, 'Agenda', 'Servicios activos', count(*), count(*) > 0 from public.services where is_active
  union all select 27, 'Sincronización', 'Tablas con tiempo real', count(*), count(*) > 0 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public'
)
select modulo, control, valor,
       case when correcto is null then 'informativo' when correcto then 'correcto' else 'REVISAR' end as estado
  from controles order by orden;
