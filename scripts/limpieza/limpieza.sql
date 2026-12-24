-- Borrado selectivo de registros de PRUEBA. Lo ejecuta limpiar.sh; por defecto solo simula (ROLLBACK).
--
-- Entrada: tabla temporal `seleccion(tipo, numero)`. Cada registro elegido arrastra únicamente sus
-- detalles (líneas, pagos, comisiones, movimientos). Si otro registro que se conserva depende de uno
-- elegido, la base lo impide y no se borra nada. No toca catálogos, personal, configuración ni usuarios,
-- ni reinicia la numeración.
\set ON_ERROR_STOP on
-- `ejecutar_confirmado` = 1 confirma el borrado; cualquier otra cosa solo simula.
\if :{?ejecutar_confirmado}
\else
  \set ejecutar_confirmado 0
\endif

begin;
set local lock_timeout = '10s';

-- Toda fila de la selección debe existir: un número mal escrito detiene el proceso.
create temporary table elegidos (tabla text, id uuid) on commit drop;
insert into elegidos
  select 'cash_sessions', c.id from public.cash_sessions c join seleccion s on s.tipo = 'caja' and s.numero = c.number
  union all select 'sales', v.id from public.sales v join seleccion s on s.tipo = 'venta' and s.numero = v.number
  union all select 'expenses', e.id from public.expenses e join seleccion s on s.tipo = 'gasto' and s.numero = e.number
  union all select 'expense_obligations', o.id from public.expense_obligations o
    join seleccion s on s.tipo = 'obligacion' and s.numero = o.number
  union all select 'purchases', p.id from public.purchases p join seleccion s on s.tipo = 'compra' and s.numero = p.number
  union all select 'payroll_advances', a.id from public.payroll_advances a
    join seleccion s on s.tipo = 'adelanto' and s.numero = a.number
  union all select 'payroll_runs', r.id from public.payroll_runs r join seleccion s on s.tipo = 'planilla' and s.numero = r.number
  union all select 'inventory_documents', d.id from public.inventory_documents d
    join seleccion s on s.tipo = 'inventario' and s.numero = d.number
  union all select 'appointments', a.id from public.appointments a join seleccion s on s.tipo = 'cita' and s.numero = a.id::text
  union all select 'patients', p.id from public.patients p join seleccion s on s.tipo = 'paciente' and s.numero = p.code;

do $$
declare
  missing text;
begin
  select string_agg(s.tipo || ' ' || s.numero, ', ') into missing from seleccion s
   where not case s.tipo
     when 'caja' then exists (select 1 from public.cash_sessions x where x.number = s.numero)
     when 'venta' then exists (select 1 from public.sales x where x.number = s.numero)
     when 'gasto' then exists (select 1 from public.expenses x where x.number = s.numero)
     when 'obligacion' then exists (select 1 from public.expense_obligations x where x.number = s.numero)
     when 'compra' then exists (select 1 from public.purchases x where x.number = s.numero)
     when 'adelanto' then exists (select 1 from public.payroll_advances x where x.number = s.numero)
     when 'planilla' then exists (select 1 from public.payroll_runs x where x.number = s.numero)
     when 'inventario' then exists (select 1 from public.inventory_documents x where x.number = s.numero)
     when 'cita' then exists (select 1 from public.appointments x where x.id::text = s.numero)
     when 'paciente' then exists (select 1 from public.patients x where x.code = s.numero)
     when 'asistencia' then exists (select 1 from public.staff_attendance x where x.work_date::text = s.numero)
     else false
   end;
  if missing is not null then
    raise exception 'No existen (o el tipo es incorrecto): %', missing;
  end if;
end $$;

-- Documentos de inventario de las ventas y compras elegidas.
insert into elegidos
  select 'inventory_documents', d.id from public.inventory_documents d
   where d.sale_id in (select id from elegidos where tabla = 'sales')
  union
  select 'inventory_documents', x.doc from public.purchases p
   cross join lateral (values (p.inventory_document_id), (p.void_inventory_document_id)) x(doc)
   where p.id in (select id from elegidos where tabla = 'purchases') and x.doc is not null;

\echo '== Registros que se borrarían (cantidad por tipo) =='
select tabla, count(distinct id) as registros from elegidos group by tabla
union all
select 'staff_attendance', count(*) from public.staff_attendance
 where work_date::text in (select numero from seleccion where tipo = 'asistencia') having count(*) > 0
order by 1;

create temporary table movidos on commit drop as
  select * from public.inventory_movements
   where document_id in (select id from elegidos where tabla = 'inventory_documents');

-- Las protecciones de historial impiden borrar: se suspenden SOLO dentro de esta transacción. Las
-- claves foráneas siguen activas (no son disparadores de usuario).
do $$
declare
  t text;
begin
  foreach t in array array['sales','sale_lines','sale_payments','commission_entries','inventory_documents',
    'inventory_movements','stock_balances','stock_lot_balances','purchases','purchase_lines','purchase_payments',
    'expenses','expense_obligations','cash_sessions','cash_movements','cash_count_attempts','cash_alerts',
    'cash_audit_log','payroll_advances','payroll_runs','payroll_lines','payroll_advance_deductions',
    'payroll_payments','appointments','appointment_events','appointment_reminders','patient_visit_notes',
    'patients','staff_attendance'] loop
    execute format('alter table public.%I disable trigger user', t);
  end loop;
end $$;

-- Inventario: solo se puede quitar el final de la historia de cada artículo.
do $$
declare
  bad int;
begin
  select count(*) into bad from (
    select distinct m.item_id, m.warehouse_id from public.inventory_movements m
      join (select item_id, warehouse_id, min(id) as desde from movidos group by 1, 2) d using (item_id, warehouse_id)
     where m.id > d.desde and m.id not in (select id from movidos)) x;
  if bad > 0 then
    raise exception 'Hay % artículo(s) con movimientos posteriores que se conservan: inclúyalos o anule desde la aplicación.', bad;
  end if;
end $$;

-- Comisiones de ventas conservadas liquidadas en una planilla que se borra: vuelven a pendientes.
update public.commission_entries set payroll_settlement_id = null
 where payroll_settlement_id in (select l.id from public.payroll_lines l
                                  where l.run_id in (select id from elegidos where tabla = 'payroll_runs'))
   and sale_id not in (select id from elegidos where tabla = 'sales');

delete from public.payroll_payments where line_id in (select id from public.payroll_lines where run_id in (select id from elegidos where tabla = 'payroll_runs'));
delete from public.payroll_advance_deductions where line_id in (select id from public.payroll_lines where run_id in (select id from elegidos where tabla = 'payroll_runs'));
delete from public.commission_entries where sale_id in (select id from elegidos where tabla = 'sales') and entry_type = 'reversa';
delete from public.commission_entries where sale_id in (select id from elegidos where tabla = 'sales');
delete from public.payroll_lines where run_id in (select id from elegidos where tabla = 'payroll_runs');
delete from public.payroll_runs where id in (select id from elegidos where tabla = 'payroll_runs');
delete from public.payroll_advances where id in (select id from elegidos where tabla = 'payroll_advances');

delete from public.purchase_payments where purchase_id in (select id from elegidos where tabla = 'purchases') and entry_type <> 'pago';
delete from public.purchase_payments where purchase_id in (select id from elegidos where tabla = 'purchases');
delete from public.purchase_lines where purchase_id in (select id from elegidos where tabla = 'purchases');
delete from public.purchases where id in (select id from elegidos where tabla = 'purchases');

delete from public.inventory_movements where id in (select id from movidos);
-- Primero las anulaciones (apuntan al documento original).
delete from public.inventory_documents where id in (select id from elegidos where tabla = 'inventory_documents') and reverses_id is not null;
delete from public.inventory_documents where id in (select id from elegidos where tabla = 'inventory_documents');
delete from public.sale_payments where sale_id in (select id from elegidos where tabla = 'sales');
delete from public.sale_lines where sale_id in (select id from elegidos where tabla = 'sales');
delete from public.sales where id in (select id from elegidos where tabla = 'sales');

delete from public.expense_obligations where id in (select id from elegidos where tabla = 'expense_obligations');
delete from public.expenses where id in (select id from elegidos where tabla = 'expenses');

delete from public.cash_movements where session_id in (select id from elegidos where tabla = 'cash_sessions');
delete from public.cash_count_attempts where session_id in (select id from elegidos where tabla = 'cash_sessions');
delete from public.cash_alerts where session_id in (select id from elegidos where tabla = 'cash_sessions');
delete from public.cash_audit_log where session_id in (select id from elegidos where tabla = 'cash_sessions');
delete from public.cash_sessions where id in (select id from elegidos where tabla = 'cash_sessions');

delete from public.patient_visit_notes where patient_id in (select id from elegidos where tabla = 'patients');
delete from public.appointment_reminders where appointment_id in (select id from elegidos where tabla = 'appointments');
delete from public.appointment_events where appointment_id in (select id from elegidos where tabla = 'appointments');
delete from public.appointments where id in (select id from elegidos where tabla = 'appointments');
delete from public.patients where id in (select id from elegidos where tabla = 'patients');
delete from public.staff_attendance where work_date::text in (select numero from seleccion where tipo = 'asistencia');

-- Existencias: se reconstruyen a partir de los movimientos que quedan.
do $$
declare
  k record;
  last public.inventory_movements;
begin
  for k in select distinct item_id, warehouse_id from movidos loop
    select * into last from public.inventory_movements
     where item_id = k.item_id and warehouse_id = k.warehouse_id order by id desc limit 1;
    if last.id is null then
      delete from public.stock_balances where item_id = k.item_id and warehouse_id = k.warehouse_id;
    else
      update public.stock_balances
         set quantity = last.balance_after,
             avg_unit_cost = case when last.balance_after > 0 then last.avg_cost_after end,
             cost_status = case when last.balance_after = 0 then 'sin_existencia'
                                when last.avg_cost_after is null then 'pendiente' else 'valorado' end,
             last_movement_at = last.created_at
       where item_id = k.item_id and warehouse_id = k.warehouse_id;
    end if;
    delete from public.stock_lot_balances b where b.item_id = k.item_id and b.warehouse_id = k.warehouse_id
      and not exists (select 1 from public.inventory_movements m where m.lot_id = b.lot_id and m.warehouse_id = b.warehouse_id);
    update public.stock_lot_balances b
       set quantity = (select sum(m.quantity) from public.inventory_movements m
                        where m.lot_id = b.lot_id and m.warehouse_id = b.warehouse_id)
     where b.item_id = k.item_id and b.warehouse_id = k.warehouse_id;
  end loop;
end $$;

do $$
declare
  t text;
begin
  foreach t in array array['sales','sale_lines','sale_payments','commission_entries','inventory_documents',
    'inventory_movements','stock_balances','stock_lot_balances','purchases','purchase_lines','purchase_payments',
    'expenses','expense_obligations','cash_sessions','cash_movements','cash_count_attempts','cash_alerts',
    'cash_audit_log','payroll_advances','payroll_runs','payroll_lines','payroll_advance_deductions',
    'payroll_payments','appointments','appointment_events','appointment_reminders','patient_visit_notes',
    'patients','staff_attendance'] loop
    execute format('alter table public.%I enable trigger user', t);
  end loop;
end $$;

-- Conciliación: si algo no cuadra, no se borra nada.
do $$
declare
  problems text := '';
  n int;
begin
  select count(*) into n from public.cash_sessions c
   where c.status = 'cerrada' and c.expected_cash is distinct from
         c.opening_cash + coalesce((select sum(f.amount) from public.cash_flows f
              left join public.payment_methods pm on pm.id = f.payment_method_id
             where f.session_id = c.id and coalesce(pm.kind, 'efectivo') = 'efectivo'), 0);
  if n > 0 then problems := problems || format(' %s caja(s) cerrada(s) no cuadran;', n); end if;

  select count(*) into n from public.stock_balances b
   where b.quantity <> coalesce((select sum(m.quantity) from public.inventory_movements m
                                  where m.item_id = b.item_id and m.warehouse_id = b.warehouse_id), 0);
  if n > 0 then problems := problems || format(' %s existencia(s) no cuadran;', n); end if;

  select count(*) into n from public.payroll_runs r
   where r.status = 'aprobada' and r.net_total is distinct from
         (select coalesce(sum(l.net_amount), 0) from public.payroll_lines l where l.run_id = r.id);
  if n > 0 then problems := problems || format(' %s planilla(s) no cuadran;', n); end if;

  if problems <> '' then
    raise exception 'La conciliación falló:% no se borra nada.', problems;
  end if;
end $$;

\echo '== Conciliación correcta =='

\if :ejecutar_confirmado
  commit;
  \echo '== BORRADO CONFIRMADO =='
\else
  rollback;
  \echo '== SIMULACIÓN: no se borró nada =='
\endif
