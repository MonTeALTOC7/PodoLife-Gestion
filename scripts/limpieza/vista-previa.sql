-- Lista de registros operativos para marcar cuáles fueron de prueba. SOLO LECTURA.
-- Contiene nombres e importes: guardar el resultado fuera del repositorio.
begin;
set transaction read only;

select tipo, numero, fecha, detalle, monto, estado from (
  select 'caja' as tipo, number as numero, opened_at::date as fecha, 'Caja' as detalle, opening_cash as monto, status as estado
    from public.cash_sessions
  union all
  select 'venta', number, business_date, coalesce(p.full_name, s.customer_name, 'Cliente ocasional'), s.total, s.status
    from public.sales s left join public.patients p on p.id = s.patient_id
  union all
  select 'gasto', number, business_date, description, amount, status from public.expenses
  union all
  select 'obligacion', number, business_date, description, amount, status from public.expense_obligations
  union all
  select 'compra', number, business_date, coalesce(invoice_ref, ''), total, status from public.purchases
  union all
  select 'adelanto', a.number, a.business_date, m.full_name, a.amount, a.status
    from public.payroll_advances a join public.staff_members m on m.id = a.staff_id
  union all
  select 'planilla', number, period_end, period_start::text || ' a ' || period_end::text, net_total, status
    from public.payroll_runs
  union all
  select 'inventario', number, business_date, kind || coalesce(' · ' || reference, ''), null, null
    from public.inventory_documents where sale_id is null
      and id not in (select inventory_document_id from public.purchases where inventory_document_id is not null
                     union select void_inventory_document_id from public.purchases where void_inventory_document_id is not null)
  union all
  select 'cita', a.id::text, a.starts_at::date, p.full_name, null, a.status
    from public.appointments a join public.patients p on p.id = a.patient_id
  union all
  select 'paciente', code, created_at::date, full_name, null, case when is_active then 'activo' else 'inactivo' end
    from public.patients
  union all
  select distinct 'asistencia', work_date::text, work_date, 'Asistencia del día', null::numeric, null::text
    from public.staff_attendance
) x order by tipo, numero;

rollback;
