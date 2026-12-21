-- =============================================================================
-- Podo Life Gestión — Fase 3: reportes de ventas, inventario y comisiones.
--
-- Todos los reportes leen las operaciones reales (ventas, líneas, pagos, movimientos y comisiones):
-- no hay tablas de totales que puedan desincronizarse. Se ejecutan con los permisos del usuario
-- (security invoker): la RLS limita los datos al administrador.
--
-- Criterios:
-- - Período por fecha de negocio de la clínica (America/Managua), inclusivo.
-- - Ventas netas = ventas confirmadas del período. Las anuladas se informan aparte (no se restan
--   dos veces ni se mezclan con las vigentes).
-- - Costo y margen solo cuando todas las líneas de producto tienen costo verificable; si falta
--   alguno, el costo se informa como pendiente y no se calcula utilidad.
-- =============================================================================

create or replace function public.report_sales(p_from date, p_to date, p_branch_id uuid default null)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with s as (
    select * from public.sales
     where business_date between p_from and p_to and (p_branch_id is null or branch_id = p_branch_id)
  ),
  ok as (select * from s where status = 'confirmada'),
  l as (
    select sl.*, ok.business_date, ok.branch_id
      from public.sale_lines sl join ok on ok.id = sl.sale_id
  )
  select jsonb_build_object(
    'summary', (
      select jsonb_build_object(
        'operations', count(*),
        'gross', coalesce(sum(subtotal), 0),
        'discount', coalesce(sum(discount_total), 0),
        'net', coalesce(sum(total), 0),
        'average_ticket', case when count(*) > 0 then round(sum(total) / count(*), 2) else 0 end,
        'products_net', (select coalesce(sum(line_total), 0) from l where kind = 'producto'),
        'services_net', (select coalesce(sum(line_total), 0) from l where kind = 'servicio'),
        'product_cost', (select case when bool_and(cost_total is not null) then round(sum(cost_total), 2) end
                           from l where kind = 'producto'),
        'product_lines_without_cost', (select count(*) from l where kind = 'producto' and cost_total is null),
        'voided_operations', (select count(*) from s where status = 'anulada'),
        'voided_total', (select coalesce(sum(total), 0) from s where status = 'anulada')
      ) from ok
    ),
    'by_day', coalesce((
      select jsonb_agg(d order by d.day) from (
        select business_date as day, count(*) as operations, sum(subtotal) as gross, sum(discount_total) as discount,
               sum(total) as net
          from ok group by business_date
      ) d
    ), '[]'::jsonb),
    'by_payment', coalesce((
      select jsonb_agg(p order by p.amount desc) from (
        select pm.id as payment_method_id, pm.name, count(distinct sp.sale_id) as operations, sum(sp.amount) as amount
          from public.sale_payments sp join ok on ok.id = sp.sale_id
          join public.payment_methods pm on pm.id = sp.payment_method_id
         group by pm.id, pm.name
      ) p
    ), '[]'::jsonb),
    'by_staff', coalesce((
      select jsonb_agg(t order by t.net desc) from (
        select st.id as staff_id, st.full_name as name,
               count(*) filter (where l.kind = 'servicio') as services,
               coalesce(sum(l.quantity) filter (where l.kind = 'producto'), 0) as product_units,
               sum(l.line_total) as net,
               coalesce((select sum(c.amount) from public.commission_entries c
                          join ok on ok.id = c.sale_id
                         where c.staff_id = st.id and c.entry_type = 'devengo'), 0) as commission
          from l join public.staff_members st on st.id = l.staff_id
         group by st.id, st.full_name
      ) t
    ), '[]'::jsonb),
    'by_item', coalesce((
      select jsonb_agg(i order by i.net desc) from (
        select l.kind, coalesce(l.item_id, l.service_id) as id, max(l.description) as name,
               sum(l.quantity) as quantity, sum(round(l.quantity * l.unit_price, 2)) as gross, sum(l.discount) as discount,
               sum(l.line_total) as net,
               case when l.kind = 'producto' and bool_and(l.cost_total is not null) then round(sum(l.cost_total), 2) end as cost
          from l group by l.kind, coalesce(l.item_id, l.service_id)
      ) i
    ), '[]'::jsonb),
    'by_branch', coalesce((
      select jsonb_agg(b order by b.net desc) from (
        select br.id as branch_id, br.name, count(*) as operations, sum(ok.total) as net
          from ok join public.branches br on br.id = ok.branch_id group by br.id, br.name
      ) b
    ), '[]'::jsonb)
  )
$$;

-- Existencias actuales por almacén (incluye artículos activos aún sin conteo inicial).
create or replace function public.report_stock(p_branch_id uuid default null, p_warehouse_id uuid default null)
returns table (
  item_id uuid, item_name text, sku text, kind text, unit_name text, warehouse_id uuid, warehouse_name text,
  branch_id uuid, branch_name text, quantity numeric, min_stock numeric, avg_unit_cost numeric, cost_status text,
  stock_value numeric, sale_price numeric, counted boolean, nearest_expiry date
)
language sql
stable
security invoker
set search_path = ''
as $$
  select i.id, i.name, i.sku, i.kind, u.name, w.id, w.name, br.id, br.name,
         coalesce(b.quantity, 0), i.min_stock, b.avg_unit_cost, coalesce(b.cost_status, 'sin_existencia'),
         case when b.cost_status = 'valorado' then round(b.quantity * b.avg_unit_cost, 2) end,
         case when i.kind = 'producto' then public.current_item_price(i.id) end,
         exists (select 1 from public.inventory_movements m where m.item_id = i.id and m.warehouse_id = w.id),
         (select min(l.expires_on) from public.stock_lot_balances lb join public.stock_lots l on l.id = lb.lot_id
           where lb.warehouse_id = w.id and lb.item_id = i.id and lb.quantity > 0)
    from public.items i
    join public.units u on u.code = i.unit_code
    join public.warehouses w on w.is_active
         and (w.purpose = 'general' or (w.purpose = 'venta' and i.kind = 'producto')
              or (w.purpose = 'clinico' and i.kind = 'suministro'))
    join public.branches br on br.id = w.branch_id
    left join public.stock_balances b on b.item_id = i.id and b.warehouse_id = w.id
   where (i.is_active or coalesce(b.quantity, 0) > 0)
     and (p_branch_id is null or w.branch_id = p_branch_id)
     and (p_warehouse_id is null or w.id = p_warehouse_id)
   order by i.kind, i.name, w.name
$$;

-- Movimientos de inventario del período (entradas, salidas, transferencias, ventas…).
create or replace function public.report_movements(
  p_from date, p_to date, p_warehouse_id uuid default null, p_item_id uuid default null
)
returns table (
  movement_id bigint, business_date date, created_at timestamptz, document_id uuid, document_number text,
  kind text, subtype text, reason text, reference text, sale_number text, item_id uuid, item_name text, item_kind text,
  warehouse_id uuid, warehouse_name text, lot_code text, quantity_in numeric, quantity_out numeric, unit_cost numeric,
  balance_after numeric
)
language sql
stable
security invoker
set search_path = ''
as $$
  select m.id, m.business_date, m.created_at, d.id, d.number, d.kind, d.subtype, d.reason, d.reference, s.number,
         i.id, i.name, i.kind, w.id, w.name, lt.lot_code,
         case when m.quantity > 0 then m.quantity end, case when m.quantity < 0 then -m.quantity end,
         m.unit_cost, m.balance_after
    from public.inventory_movements m
    join public.inventory_documents d on d.id = m.document_id
    join public.items i on i.id = m.item_id
    join public.warehouses w on w.id = m.warehouse_id
    left join public.stock_lots lt on lt.id = m.lot_id
    left join public.sales s on s.id = d.sale_id
   where m.business_date between p_from and p_to
     and (p_warehouse_id is null or m.warehouse_id = p_warehouse_id)
     and (p_item_id is null or m.item_id = p_item_id)
   order by m.id
$$;

-- Kardex de un artículo: saldo inicial, movimientos con saldo acumulado y saldo final.
-- Sin almacén indicado, el saldo acumulado suma todos los almacenes.
create or replace function public.report_kardex(
  p_item_id uuid, p_from date, p_to date, p_warehouse_id uuid default null
)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with base as (
    select m.*, d.number, d.kind, d.subtype, d.reason, d.reference, w.name as warehouse_name, s.number as sale_number
      from public.inventory_movements m
      join public.inventory_documents d on d.id = m.document_id
      join public.warehouses w on w.id = m.warehouse_id
      left join public.sales s on s.id = d.sale_id
     where m.item_id = p_item_id and (p_warehouse_id is null or m.warehouse_id = p_warehouse_id)
  ),
  opening as (select coalesce(sum(quantity), 0) as q from base where business_date < p_from),
  period as (
    select b.*, (select q from opening) + sum(b.quantity) over (order by b.id) as running
      from base b where b.business_date between p_from and p_to
  )
  select jsonb_build_object(
    'opening', (select q from opening),
    'entries', (select coalesce(sum(quantity) filter (where quantity > 0), 0) from period),
    'exits', (select coalesce(-sum(quantity) filter (where quantity < 0), 0) from period),
    'closing', (select q from opening) + (select coalesce(sum(quantity), 0) from period),
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', id, 'business_date', business_date, 'created_at', created_at, 'document_number', number, 'kind', kind,
        'subtype', subtype, 'reason', reason, 'reference', reference, 'sale_number', sale_number,
        'warehouse_name', warehouse_name, 'quantity', quantity, 'unit_cost', unit_cost, 'balance', running
      ) order by id) from period
    ), '[]'::jsonb)
  )
$$;

-- Rotación de productos: unidades vendidas en el período (incluye los que no se vendieron).
create or replace function public.report_rotation(p_from date, p_to date, p_branch_id uuid default null)
returns table (item_id uuid, item_name text, sku text, units_sold numeric, net_sales numeric, operations bigint,
               current_stock numeric)
language sql
stable
security invoker
set search_path = ''
as $$
  select i.id, i.name, i.sku,
         coalesce(sum(sl.quantity), 0), coalesce(sum(sl.line_total), 0), count(distinct sl.sale_id),
         (select coalesce(sum(b.quantity), 0) from public.stock_balances b join public.warehouses w on w.id = b.warehouse_id
           where b.item_id = i.id and (p_branch_id is null or w.branch_id = p_branch_id))
    from public.items i
    left join (
      select sl.* from public.sale_lines sl join public.sales s on s.id = sl.sale_id
       where s.status = 'confirmada' and s.business_date between p_from and p_to
         and (p_branch_id is null or s.branch_id = p_branch_id)
    ) sl on sl.item_id = i.id
   where i.kind = 'producto' and i.is_active
   group by i.id, i.name, i.sku
   order by coalesce(sum(sl.quantity), 0) desc, i.name
$$;

-- Comisiones devengadas por empleado en el período (devengos menos reversas de anulaciones).
create or replace function public.report_commissions(p_from date, p_to date, p_staff_id uuid default null)
returns table (
  entry_id uuid, business_date date, staff_id uuid, staff_name text, sale_id uuid, sale_number text, sale_status text,
  description text, entry_type text, rule_name text, rule_valid_from date, rate numeric, base_amount numeric,
  amount numeric
)
language sql
stable
security invoker
set search_path = ''
as $$
  select c.id, c.business_date, st.id, st.full_name, s.id, s.number, s.status, sl.description, c.entry_type,
         c.rule_name, c.rule_valid_from, c.rate, c.base_amount, c.amount
    from public.commission_entries c
    join public.staff_members st on st.id = c.staff_id
    join public.sales s on s.id = c.sale_id
    join public.sale_lines sl on sl.id = c.sale_line_id
   where c.business_date between p_from and p_to and (p_staff_id is null or c.staff_id = p_staff_id)
   order by st.full_name, c.business_date, s.number, c.entry_type
$$;

do $$
declare
  f text;
begin
  foreach f in array array[
    'public.report_sales(date, date, uuid)',
    'public.report_stock(uuid, uuid)',
    'public.report_movements(date, date, uuid, uuid)',
    'public.report_kardex(uuid, date, date, uuid)',
    'public.report_rotation(date, date, uuid)',
    'public.report_commissions(date, date, uuid)'
  ] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end;
$$;
