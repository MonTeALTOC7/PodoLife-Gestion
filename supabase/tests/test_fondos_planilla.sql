-- Fondos disponibles, clasificación de movimientos, asistencia, planilla y reporte gerencial.
-- Datos ficticios.
begin;

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000000a1', 'admin@ejemplo.test'),
  ('00000000-0000-4000-8000-0000000000c3', 'recepcion@ejemplo.test'),
  ('00000000-0000-4000-8000-0000000000d4', 'tecnico@ejemplo.test');
insert into public.app_admins (user_id) values ('00000000-0000-4000-8000-0000000000a1');
insert into public.app_users (user_id, role, display_name) values
  ('00000000-0000-4000-8000-0000000000c3', 'recepcion', 'Recepción');

select set_config('app.importing', 'on', true);
insert into public.branches (id, code, name) values ('c1000000-0000-4000-8000-000000000001', 'QA-FD', 'Fondos QA');
insert into public.warehouses (id, branch_id, code, name, purpose) values
  ('c2000000-0000-4000-8000-000000000001', 'c1000000-0000-4000-8000-000000000001', 'QA-FD-V', 'Vitrina FD', 'venta');
insert into public.payment_methods (id, code, name, kind) values
  ('c3000000-0000-4000-8000-000000000001', 'QA-FD-EF', 'Efectivo FD', 'efectivo'),
  ('c3000000-0000-4000-8000-000000000002', 'QA-FD-TR', 'Banco FD', 'transferencia');
insert into public.staff_members (id, full_name, is_technician) values
  ('c4000000-0000-4000-8000-000000000001', 'Técnica FD', true);
insert into public.app_users (user_id, role, display_name, staff_id) values
  ('00000000-0000-4000-8000-0000000000d4', 'tecnico', 'Técnica', 'c4000000-0000-4000-8000-000000000001');
insert into public.staff_compensation (staff_id, valid_from, monthly_base_salary, salary_day_divisor) values
  ('c4000000-0000-4000-8000-000000000001', public.clinic_today() - 400, 9000, 30);
insert into public.staff_schedules (staff_id, branch_id, weekday, start_time, end_time)
  select 'c4000000-0000-4000-8000-000000000001', 'c1000000-0000-4000-8000-000000000001', d, '08:00', '17:00'
    from generate_series(1, 7) d;
insert into public.services (id, name, duration_minutes) values ('c5000000-0000-4000-8000-000000000001', 'Servicio FD', 45);
insert into public.service_prices (service_id, valid_from, price) values
  ('c5000000-0000-4000-8000-000000000001', public.clinic_today() - 30, 880);
insert into public.suppliers (id, name) values ('c6000000-0000-4000-8000-000000000001', 'Proveedor FD');
insert into public.items (id, name, sku, kind) values
  ('c7000000-0000-4000-8000-000000000001', 'Producto FD', 'QA-FD-P', 'producto');
select set_config('app.importing', 'off', true);

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000a1';
create temporary table ids (k text primary key, v uuid) on commit drop;
grant all on ids to authenticated;

create or replace function pg_temp.expected(p uuid) returns numeric language sql as
  $f$ select (public.cash_session_summary(p) ->> 'expected_cash')::numeric $f$;
-- Ejecuta una sentencia que debe rechazarse por falta de fondos.
create or replace function pg_temp.sin_fondos(p_sql text) returns void language plpgsql as $f$
declare v_hint text;
begin
  execute p_sql;
  raise exception 'se permitió un egreso sin fondos: %', p_sql;
exception when raise_exception then
  get stacked diagnostics v_hint = pg_exception_hint;
  if v_hint is distinct from 'fondos_insuficientes' then raise; end if;
end $f$;

-- ───────────── Caso CJ-000002: fondo 0, ingresa 880 y se intenta sacar 900.
do $$
declare
  v_cash uuid := public.open_cash_session('c1000000-0000-4000-8000-000000000001', 0);
  v_sale uuid;
  v_sales_before bigint;
  v_mov uuid := gen_random_uuid();
  v_adv jsonb;
  v_hint text;
begin
  insert into ids values ('cash', v_cash);
  v_sale := public.confirm_sale(gen_random_uuid(), jsonb_build_object('branch_id', 'c1000000-0000-4000-8000-000000000001',
    'lines', jsonb_build_array(jsonb_build_object('kind', 'servicio', 'service_id', 'c5000000-0000-4000-8000-000000000001',
      'staff_id', 'c4000000-0000-4000-8000-000000000001', 'quantity', 1, 'unit_price', 880, 'discount', 0)),
    'payments', jsonb_build_array(jsonb_build_object('payment_method_id', 'c3000000-0000-4000-8000-000000000001', 'amount', 880))));
  insert into ids values ('sale', v_sale);
  assert pg_temp.expected(v_cash) = 880;

  -- Cada camino de salida de efectivo.
  perform pg_temp.sin_fondos(format('select public.record_cash_movement(gen_random_uuid(), %L, ''egreso'', 900, ''Retiro'')', v_cash));
  perform pg_temp.sin_fondos($q$select public.record_expense(gen_random_uuid(), jsonb_build_object('branch_id', 'c1000000-0000-4000-8000-000000000001',
    'category', 'Varios', 'description', 'Gasto', 'amount', 900, 'payment_method_id', 'c3000000-0000-4000-8000-000000000001'))$q$);
  perform pg_temp.sin_fondos($q$select public.record_advance(gen_random_uuid(), jsonb_build_object('staff_id', 'c4000000-0000-4000-8000-000000000001',
    'branch_id', 'c1000000-0000-4000-8000-000000000001', 'amount', 900, 'payment_method_id', 'c3000000-0000-4000-8000-000000000001'))$q$);
  perform pg_temp.sin_fondos($q$select public.record_purchase(gen_random_uuid(), jsonb_build_object('supplier_id', 'c6000000-0000-4000-8000-000000000001',
    'warehouse_id', 'c2000000-0000-4000-8000-000000000001',
    'lines', jsonb_build_array(jsonb_build_object('item_id', 'c7000000-0000-4000-8000-000000000001', 'quantity', 10, 'unit_cost', 90)),
    'payments', jsonb_build_array(jsonb_build_object('payment_method_id', 'c3000000-0000-4000-8000-000000000001', 'amount', 900))))$q$);
  assert pg_temp.expected(v_cash) = 880, 'nada se registró';
  assert (select count(*) from public.purchases) = 0 and (select count(*) from public.inventory_movements) = 0,
    'la compra rechazada no deja inventario';

  -- Al crédito sí; el pago en efectivo sin fondos no, por transferencia sí.
  insert into ids values ('purchase', public.record_purchase(gen_random_uuid(), jsonb_build_object(
    'supplier_id', 'c6000000-0000-4000-8000-000000000001', 'warehouse_id', 'c2000000-0000-4000-8000-000000000001',
    'lines', jsonb_build_array(jsonb_build_object('item_id', 'c7000000-0000-4000-8000-000000000001', 'quantity', 10, 'unit_cost', 90)))));
  perform pg_temp.sin_fondos(format('select public.record_purchase_payment(gen_random_uuid(), %L, ''c3000000-0000-4000-8000-000000000001'', 900)',
    (select v from ids where k = 'purchase')));
  perform public.record_purchase_payment(gen_random_uuid(), (select v from ids where k = 'purchase'),
    'c3000000-0000-4000-8000-000000000002', 100, 'TR-1');
  assert pg_temp.expected(v_cash) = 880, 'la transferencia no toca el efectivo';

  -- Exactamente el saldo sí se puede; un centavo más no.
  perform public.record_cash_movement(v_mov, v_cash, 'egreso', 880, 'Depósito al banco', 'traslado_salida');
  assert pg_temp.expected(v_cash) = 0;
  perform pg_temp.sin_fondos(format('select public.record_cash_movement(gen_random_uuid(), %L, ''egreso'', 0.01, ''Retiro'')', v_cash));
  -- Devolver el efectivo de una venta sin fondos tampoco.
  perform pg_temp.sin_fondos(format('select public.void_sale(%L, ''Devolución de prueba'')', v_sale));
  assert (select status from public.sales where id = v_sale) = 'confirmada';

  -- Reintento idéntico: mismo registro. Mismo identificador con otro contenido: error.
  assert public.record_cash_movement(v_mov, v_cash, 'egreso', 880, 'Depósito al banco', 'traslado_salida') is not null;
  assert (select count(*) from public.cash_movements where client_request_id = v_mov) = 1;
  begin perform public.record_cash_movement(v_mov, v_cash, 'egreso', 1, 'Otro', null); raise exception 'aceptó';
  exception when raise_exception then get stacked diagnostics v_hint = pg_exception_hint;
    assert v_hint = 'solicitud_distinta', sqlerrm; end;
  begin perform public.record_cash_movement(gen_random_uuid(), v_cash, 'ingreso', 5, 'Mal clasificado', 'retiro_propietario');
    raise exception 'aceptó';
  exception when raise_exception then assert sqlerrm like '%clasificación%', sqlerrm; end;

  -- Aporte del propietario (dinero real que entra) y devolución de la venta.
  perform public.record_cash_movement(gen_random_uuid(), v_cash, 'ingreso', 1000, 'Aporte para cambio', 'aporte_propietario');
  -- La aplicación publicada llama sin clasificación y sigue funcionando.
  perform public.record_cash_movement(gen_random_uuid(), v_cash, 'ingreso', 20, 'Desde la app publicada');
  assert pg_temp.expected(v_cash) = 1020;
end $$;

-- Recepción opera la caja pero no registra aportes ni retiros del propietario.
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000c3';
do $$
begin
  begin perform public.record_cash_movement(gen_random_uuid(), (select v from ids where k = 'cash'), 'ingreso', 5, 'Aporte', 'aporte_propietario');
    raise exception 'aceptó';
  exception when insufficient_privilege then null; end;
  begin perform public.save_attendance('c4000000-0000-4000-8000-000000000001', public.clinic_today(), 'trabajado');
    raise exception 'aceptó';
  exception when insufficient_privilege then null; end;
  begin perform public.report_management(public.clinic_today(), public.clinic_today()); raise exception 'aceptó';
  exception when insufficient_privilege then null; end;
  assert (select count(*) from public.staff_attendance) = 0;
end $$;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000a1';

-- ───────────── Días remunerados por defecto.
reset role;
do $$
begin
  assert public._default_paid_days(30, '2026-02-01', '2026-02-28', null, null) = 30, 'mes completo';
  assert public._default_paid_days(30, '2026-03-01', '2026-03-15', null, null) = 15, 'primera quincena';
  assert public._default_paid_days(30, '2026-03-16', '2026-03-31', null, null) = 15, 'segunda quincena';
  assert public._default_paid_days(30, '2026-03-02', '2026-03-08', null, null) = 7, 'semana';
  assert public._default_paid_days(30, '2026-03-16', '2026-03-31', '2026-03-20', null) = 12, 'alta a mitad';
end $$;
set local role authenticated;

-- ───────────── Asistencia, planilla con bono, pagos parciales y reporte.
do $$
declare
  v_start date := public.clinic_today() - 6;
  v_end date := public.clinic_today();
  v_run uuid;
  v_line public.payroll_lines;
  v_pre jsonb;
  v_rep jsonb;
  v_req uuid := gen_random_uuid();
  v_hint text;
  v_cash uuid := (select v from ids where k = 'cash');
begin
  perform public.save_attendance('c4000000-0000-4000-8000-000000000001', v_start, 'falta');
  perform public.save_attendance('c4000000-0000-4000-8000-000000000001', v_start, 'permiso_con_goce', 'Cita médica');
  perform public.save_attendance('c4000000-0000-4000-8000-000000000001', v_start + 1, 'trabajado');
  perform public.save_attendance('c4000000-0000-4000-8000-000000000001', v_start + 2, 'falta');
  assert (select count(*) from public.staff_attendance) = 4, 'cada cambio queda registrado';

  v_pre := public.payroll_preview(v_start, v_end) -> 0;
  assert (v_pre -> 'attendance' ->> 'scheduled')::int = 7 and (v_pre -> 'attendance' ->> 'falta')::int = 1
     and (v_pre -> 'attendance' ->> 'permiso_con_goce')::int = 1, v_pre::text;
  assert (v_pre ->> 'days')::numeric = 7, 'las faltas no se descuentan solas';

  begin
    perform public.approve_payroll(gen_random_uuid(), jsonb_build_object('period_start', v_start, 'period_end', v_end,
      'lines', jsonb_build_array(jsonb_build_object('staff_id', 'c4000000-0000-4000-8000-000000000001', 'days', 6, 'bonus', 100))));
    raise exception 'bono sin concepto';
  exception when raise_exception then assert sqlerrm like '%concepto%', sqlerrm; end;

  v_run := public.approve_payroll(v_req, jsonb_build_object('period_start', v_start, 'period_end', v_end, 'frequency', 'semanal',
    'lines', jsonb_build_array(jsonb_build_object('staff_id', 'c4000000-0000-4000-8000-000000000001', 'days', 6,
      'bonus', 100, 'bonus_note', 'Puntualidad'))));
  select * into v_line from public.payroll_lines where run_id = v_run;
  -- 9000/30×6 = 1800; comisión 40 % de 880 solo si hay regla (aquí no); bono 100.
  assert v_line.ordinary_amount = 1800 and v_line.bonus_amount = 100 and v_line.net_amount = 1900, to_jsonb(v_line)::text;
  assert (v_line.attendance ->> 'scheduled')::int = 7 and v_line.days = 6, 'programados y remunerados separados';
  begin perform public.save_attendance('c4000000-0000-4000-8000-000000000001', v_start, 'trabajado'); raise exception 'aceptó';
  exception when raise_exception then get stacked diagnostics v_hint = pg_exception_hint;
    assert v_hint = 'periodo_liquidado', sqlerrm; end;

  -- Pago salarial: sin fondos queda pendiente; parcial en efectivo y resto por transferencia.
  perform pg_temp.sin_fondos(format('select public.record_payroll_payment(gen_random_uuid(), %L, ''c3000000-0000-4000-8000-000000000001'', 1900, ''c1000000-0000-4000-8000-000000000001'')', v_line.id));
  perform public.record_payroll_payment(v_req, v_line.id, 'c3000000-0000-4000-8000-000000000001', 1000, 'c1000000-0000-4000-8000-000000000001');
  perform public.record_payroll_payment(v_req, v_line.id, 'c3000000-0000-4000-8000-000000000001', 1000, 'c1000000-0000-4000-8000-000000000001');
  assert (select count(*) from public.payroll_payments) = 1, 'reintento sin duplicar';
  begin perform public.record_payroll_payment(gen_random_uuid(), v_line.id, 'c3000000-0000-4000-8000-000000000002', 901,
      'c1000000-0000-4000-8000-000000000001', 'TR-2'); raise exception 'sobrepago';
  exception when raise_exception then assert sqlerrm like '%superar el saldo%', sqlerrm; end;
  perform public.record_payroll_payment(gen_random_uuid(), v_line.id, 'c3000000-0000-4000-8000-000000000002', 500,
    'c1000000-0000-4000-8000-000000000001', 'TR-3');
  assert pg_temp.expected(v_cash) = 20;

  v_rep := public.report_management(v_end, v_end);
  -- Resultado: ventas 880 − salarios (1800 + 100); la compra (900) no es gasto hasta vender o consumir.
  assert (v_rep -> 'results' ->> 'sales')::numeric = 880 and (v_rep -> 'results' ->> 'salaries')::numeric = 1900
     and (v_rep -> 'results' ->> 'expenses')::numeric = 0 and (v_rep -> 'results' ->> 'purchases')::numeric = 900, v_rep::text;
  assert (v_rep -> 'pending' ->> 'payables')::numeric = 800 and (v_rep -> 'pending' ->> 'salaries')::numeric = 400, v_rep::text;
  -- Conciliación: el efectivo del flujo coincide con la caja (fondo inicial 0).
  assert (select sum((f ->> 'amount')::numeric) from jsonb_array_elements(v_rep -> 'flows') f where f ->> 'kind' = 'efectivo')
         = pg_temp.expected(v_cash), v_rep::text;
  assert (select sum((f ->> 'amount')::numeric) from jsonb_array_elements(v_rep -> 'flows') f
           where f ->> 'kind' = 'transferencia') = -600, v_rep::text;
end $$;

-- ───────────── Una caja que ya estaba en negativo conserva su historia: admite ingresos, no egresos.
reset role;
set local session_replication_role = replica;
insert into public.cash_movements (session_id, kind, amount, reason, client_request_id)
  select v, 'egreso', 40, 'Registro anterior al control', gen_random_uuid() from ids where k = 'cash';
set local session_replication_role = origin;
set local role authenticated;
do $$
declare v_cash uuid := (select v from ids where k = 'cash');
begin
  assert pg_temp.expected(v_cash) = -20;
  perform pg_temp.sin_fondos(format('select public.record_cash_movement(gen_random_uuid(), %L, ''egreso'', 1, ''Retiro'')', v_cash));
  perform public.record_cash_movement(gen_random_uuid(), v_cash, 'ingreso', 20, 'Ingreso real', 'otro_ingreso');
  assert pg_temp.expected(v_cash) = 0;
end $$;

-- ───────────── Saldo negativo: el arqueo lo señala como inconsistencia, no como sobrante.
reset role;
set local session_replication_role = replica;
insert into public.cash_movements (session_id, kind, amount, reason, client_request_id)
  select v, 'egreso', 20, 'Registro anterior al control', gen_random_uuid() from ids where k = 'cash';
set local session_replication_role = origin;
set local role authenticated;
do $$
declare v_cash uuid := (select v from ids where k = 'cash'); v_r jsonb;
begin
  assert pg_temp.expected(v_cash) = -20;
  v_r := public.submit_cash_count(gen_random_uuid(), v_cash, 0);
  assert (v_r ->> 'difference')::numeric = 20, v_r::text;
  assert (select kind from public.cash_alerts where session_id = v_cash) = 'inconsistencia';
end $$;

-- ───────────── Gasto pendiente: no mueve dinero hasta pagarlo; anular el gasto lo reabre.
do $$
declare
  v_req uuid := gen_random_uuid();
  v_pay uuid := gen_random_uuid();
  v_ob uuid;
  v_exp uuid;
  v_data jsonb := jsonb_build_object('category', 'Servicios básicos', 'description', 'Recibo ficticio', 'amount', 300);
  v_cash uuid := (select v from ids where k = 'cash');
  v_today date := public.clinic_today();
begin
  v_ob := public.create_expense_obligation(v_req, v_data);
  assert public.create_expense_obligation(v_req, v_data) = v_ob;
  assert (select count(*) from public.expenses) = 0, 'no hay gasto todavía';
  assert (public.report_management(v_today, v_today) -> 'pending' ->> 'obligations')::numeric = 300;
  -- En efectivo no alcanza: sigue pendiente. Por transferencia sí.
  perform pg_temp.sin_fondos(format('select public.pay_expense_obligation(gen_random_uuid(), %L, ''c3000000-0000-4000-8000-000000000001'', ''c1000000-0000-4000-8000-000000000001'')', v_ob));
  assert (select status from public.expense_obligations where id = v_ob) = 'pendiente';
  v_exp := public.pay_expense_obligation(v_pay, v_ob, 'c3000000-0000-4000-8000-000000000002',
    'c1000000-0000-4000-8000-000000000001', 'TR-9');
  assert public.pay_expense_obligation(v_pay, v_ob, 'c3000000-0000-4000-8000-000000000002',
    'c1000000-0000-4000-8000-000000000001', 'TR-9') = v_exp, 'reintento sin duplicar';
  begin perform public.pay_expense_obligation(gen_random_uuid(), v_ob, 'c3000000-0000-4000-8000-000000000002',
      'c1000000-0000-4000-8000-000000000001', 'TR-10'); raise exception 'pagó dos veces';
  exception when raise_exception then assert sqlerrm like '%ya no está pendiente%', sqlerrm; end;
  assert (select count(*) from public.expenses) = 1;
  assert (public.report_management(v_today, v_today) -> 'results' ->> 'expenses')::numeric = 300;
  perform public.void_expense(v_exp, 'Pago registrado por error');
  assert (select status from public.expense_obligations where id = v_ob) = 'pendiente';
  perform public.void_expense_obligation(v_ob, 'Recibo duplicado');
  begin delete from public.expense_obligations where id = v_ob; exception when others then null; end;
  assert (select status from public.expense_obligations where id = v_ob) = 'anulada';
end $$;

-- ───────────── INSS e IR manuales: restan del neto y enterarlos no duplica el gasto.
do $$
declare
  v_start date := public.clinic_today() - 14;
  v_end date := public.clinic_today() - 7;
  v_today date := public.clinic_today();
  v_run uuid;
  v_line public.payroll_lines;
  v_rep jsonb;
begin
  v_run := public.approve_payroll(gen_random_uuid(), jsonb_build_object('period_start', v_start, 'period_end', v_end,
    'lines', jsonb_build_array(jsonb_build_object('staff_id', 'c4000000-0000-4000-8000-000000000001', 'days', 6,
      'inss', 126, 'ir', 40))));
  select * into v_line from public.payroll_lines where run_id = v_run;
  assert v_line.ordinary_amount = 1800 and v_line.net_amount = 1634 and v_line.deductions_amount = 166, to_jsonb(v_line)::text;
  v_rep := public.report_management(v_today, v_today);
  assert (v_rep -> 'pending' ->> 'withholdings')::numeric = 166, v_rep::text;
  perform public.record_expense(gen_random_uuid(), jsonb_build_object('branch_id', 'c1000000-0000-4000-8000-000000000001',
    'category', 'Retenciones de planilla (INSS/IR)', 'description', 'Entero ficticio', 'amount', 166,
    'payment_method_id', 'c3000000-0000-4000-8000-000000000002', 'reference', 'TR-11'));
  v_rep := public.report_management(v_today, v_today);
  assert (v_rep -> 'pending' ->> 'withholdings')::numeric = 0 and (v_rep -> 'results' ->> 'expenses')::numeric = 0, v_rep::text;
end $$;

-- ───────────── Recepción y técnico: nada de obligaciones, planilla, asistencia ni resultados.
do $$
declare
  u text;
  call text;
begin
  foreach u in array array['00000000-0000-4000-8000-0000000000c3', '00000000-0000-4000-8000-0000000000d4'] loop
    perform set_config('request.jwt.claim.sub', u, true);
    assert (select count(*) from public.expense_obligations) = 0, 've obligaciones ' || u;
    assert (select count(*) from public.staff_attendance) = 0, 've asistencia ' || u;
    assert (select count(*) from public.payroll_lines) = 0, 've planilla ' || u;
    foreach call in array array[
      $q$select public.create_expense_obligation(gen_random_uuid(), '{"category":"x","description":"x","amount":1}')$q$,
      $q$select public.pay_expense_obligation(gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), null)$q$,
      $q$select public.void_expense_obligation(gen_random_uuid(), 'motivo de prueba')$q$,
      $q$select public.approve_payroll(gen_random_uuid(), '{}')$q$,
      $q$select public.payroll_preview(public.clinic_today(), public.clinic_today())$q$,
      $q$select * from public.attendance_sheet(public.clinic_today(), public.clinic_today())$q$,
      $q$select public.report_management(public.clinic_today(), public.clinic_today())$q$
    ] loop
      begin
        execute call;
        raise exception 'aceptó: % (%)', call, u;
      exception when insufficient_privilege then null;
      end;
    end loop;
  end loop;
  -- El técnico tampoco opera la caja.
  begin
    perform public.record_cash_movement(gen_random_uuid(), gen_random_uuid(), 'ingreso', 1, 'Intento');
    raise exception 'aceptó caja';
  exception when insufficient_privilege then null;
  end;
end $$;

rollback;
