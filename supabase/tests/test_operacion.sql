-- Fases 4 y 5: caja, gastos, compras, adelantos y planilla. Datos ficticios.
begin;

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000000a1', 'admin@ejemplo.test'),
  ('00000000-0000-4000-8000-0000000000b2', 'otro@ejemplo.test');
insert into public.app_admins (user_id) values ('00000000-0000-4000-8000-0000000000a1');

select set_config('app.importing', 'on', true);
insert into public.branches (id, code, name) values ('71000000-0000-4000-8000-000000000001', 'QA-OP', 'Operación QA');
insert into public.warehouses (id, branch_id, code, name, purpose) values
  ('72000000-0000-4000-8000-000000000001', '71000000-0000-4000-8000-000000000001', 'QA-OP-VIT', 'Vitrina OP', 'venta');
insert into public.payment_methods (id, code, name, kind, requires_reference) values
  ('73000000-0000-4000-8000-000000000001', 'QA-OP-EF', 'Efectivo OP', 'efectivo', false),
  ('73000000-0000-4000-8000-000000000002', 'QA-OP-TJ', 'Tarjeta OP', 'tarjeta', true);
insert into public.staff_members (id, full_name, is_technician) values
  ('74000000-0000-4000-8000-000000000001', 'Técnica OP', true),
  ('74000000-0000-4000-8000-000000000002', 'Recepción OP', false);
insert into public.staff_compensation (staff_id, valid_from, monthly_base_salary, salary_day_divisor) values
  ('74000000-0000-4000-8000-000000000001', public.clinic_today() - 400, 9000, 30);
insert into public.services (id, name, duration_minutes) values ('75000000-0000-4000-8000-000000000001', 'Servicio OP', 45);
insert into public.service_prices (service_id, valid_from, price) values
  ('75000000-0000-4000-8000-000000000001', public.clinic_today() - 30, 580);
insert into public.items (id, name, sku, kind) values
  ('76000000-0000-4000-8000-000000000001', 'Crema OP', 'QA-OP-CREMA', 'producto');
insert into public.item_prices (item_id, valid_from, sale_price) values
  ('76000000-0000-4000-8000-000000000001', public.clinic_today() - 30, 200);
insert into public.commission_rules (name, applies_to, rate, staff_id, valid_from, is_active) values
  ('Servicio técnica OP', 'servicio', 0.40, '74000000-0000-4000-8000-000000000001', public.clinic_today() - 30, true),
  ('Productos OP', 'producto', 0.20, null, public.clinic_today() - 30, true);
select set_config('app.importing', 'off', true);

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000a1';

create temporary table ids (k text primary key, v uuid) on commit drop;

-- ───────────────────────────── Caja, ventas, gastos, compras y adelantos
do $$
declare
  v_cash uuid;
  v_sale uuid;
  v_exp uuid;
  v_old_exp uuid;
  v_sup uuid;
  v_pur uuid;
  v_adv uuid;
  v_hint text;
  v_sum jsonb;
  v_sale_line jsonb := '{"kind":"servicio","service_id":"75000000-0000-4000-8000-000000000001",
    "staff_id":"74000000-0000-4000-8000-000000000001","quantity":1,"unit_price":580}';
begin
  v_cash := public.open_cash_session('71000000-0000-4000-8000-000000000001', 500);
  assert (select number from public.cash_sessions where id = v_cash) = 'CJ-000001', 'número de caja';
  begin
    perform public.open_cash_session('71000000-0000-4000-8000-000000000001', 0);
    raise exception 'debió rechazar una segunda caja abierta';
  exception when raise_exception then
    get stacked diagnostics v_hint = pg_exception_hint;
    assert v_hint = 'caja_abierta', 'una caja abierta por sucursal';
  end;

  perform public.post_inventory_document('77000000-0000-4000-8000-000000000001', 'apertura',
    '72000000-0000-4000-8000-000000000001', '[{"item_id":"76000000-0000-4000-8000-000000000001","quantity":10,"unit_cost":100}]');

  -- Venta en efectivo: queda en la caja abierta.
  v_sale := public.confirm_sale('77000000-0000-4000-8000-000000000002', jsonb_build_object(
    'branch_id', '71000000-0000-4000-8000-000000000001', 'warehouse_id', '72000000-0000-4000-8000-000000000001',
    'lines', jsonb_build_array(v_sale_line::jsonb, jsonb_build_object('kind', 'producto',
      'item_id', '76000000-0000-4000-8000-000000000001', 'staff_id', '74000000-0000-4000-8000-000000000001',
      'quantity', 1, 'unit_price', 200)),
    'payments', jsonb_build_array(jsonb_build_object('payment_method_id', '73000000-0000-4000-8000-000000000001',
      'amount', 780, 'tendered', 1000))));
  assert (select cash_session_id from public.sales where id = v_sale) = v_cash, 'venta ligada a la caja';
  insert into ids values ('venta1', v_sale);

  -- Gastos: el efectivo sale de la caja abierta; la tarjeta se liga solo para el resumen por medio.
  v_exp := public.record_expense('77000000-0000-4000-8000-000000000003', jsonb_build_object(
    'branch_id', '71000000-0000-4000-8000-000000000001', 'category', 'Limpieza', 'description', 'Detergente',
    'amount', 100, 'payment_method_id', '73000000-0000-4000-8000-000000000001'));
  assert public.record_expense('77000000-0000-4000-8000-000000000003', jsonb_build_object(
    'branch_id', '71000000-0000-4000-8000-000000000001', 'category', 'Limpieza', 'description', 'Detergente',
    'amount', 100, 'payment_method_id', '73000000-0000-4000-8000-000000000001')) = v_exp, 'gasto idempotente';
  assert (select number from public.expenses where id = v_exp) = 'G-000001';
  assert (select cash_session_id from public.expenses where id = v_exp) = v_cash, 'gasto de hoy en caja';
  v_old_exp := public.record_expense('77000000-0000-4000-8000-000000000004', jsonb_build_object(
    'branch_id', '71000000-0000-4000-8000-000000000001', 'business_date', public.clinic_today() - 1,
    'category', 'Servicios', 'description', 'Agua', 'amount', 40,
    'payment_method_id', '73000000-0000-4000-8000-000000000002', 'reference', 'TX-1'));
  assert (select cash_session_id from public.expenses where id = v_old_exp) = v_cash, 'tarjeta ligada a la caja';
  insert into ids values ('gasto1', v_exp);
  begin
    perform public.record_expense('77000000-0000-4000-8000-000000000005', jsonb_build_object(
      'branch_id', '71000000-0000-4000-8000-000000000001', 'category', 'X', 'description', 'Y', 'amount', 10,
      'payment_method_id', '73000000-0000-4000-8000-000000000002'));
    raise exception 'debió exigir la referencia de la tarjeta';
  exception when raise_exception then null;
  end;

  -- Compra a crédito parcial: entra al inventario con costo y deja saldo por pagar.
  v_sup := public.save_supplier(null, 'Proveedor OP');
  begin
    perform public.save_supplier(null, '  proveedor op ');
    raise exception 'debió rechazar el proveedor duplicado';
  exception when raise_exception then null;
  end;
  v_pur := public.record_purchase('77000000-0000-4000-8000-000000000006', jsonb_build_object(
    'supplier_id', v_sup, 'warehouse_id', '72000000-0000-4000-8000-000000000001', 'invoice_ref', 'F-001',
    'lines', jsonb_build_array(jsonb_build_object('item_id', '76000000-0000-4000-8000-000000000001',
      'quantity', 5, 'unit_cost', 90)),
    'payments', jsonb_build_array(jsonb_build_object('payment_method_id', '73000000-0000-4000-8000-000000000001',
      'amount', 200))));
  assert (select number || ':' || total from public.purchases where id = v_pur) = 'C-000001:450.00', 'compra';
  assert (select quantity from public.stock_balances where item_id = '76000000-0000-4000-8000-000000000001') = 14,
    'entrada de la compra: 10 − 1 + 5';
  assert (select avg_unit_cost from public.stock_balances where item_id = '76000000-0000-4000-8000-000000000001')
    = round((9 * 100 + 5 * 90) / 14.0, 4), 'costo promedio con el costo de compra';
  assert (public.report_purchases_expenses(public.clinic_today(), public.clinic_today()) #>> '{payables,0,balance}')::numeric
    = 250, 'cuenta por pagar';
  begin
    perform public.record_purchase_payment('77000000-0000-4000-8000-000000000007', v_pur,
      '73000000-0000-4000-8000-000000000002', 300, 'T-9');
    raise exception 'debió rechazar el pago que supera el saldo';
  exception when raise_exception then null;
  end;
  perform public.record_purchase_payment('77000000-0000-4000-8000-000000000008', v_pur,
    '73000000-0000-4000-8000-000000000002', 250, 'T-9');
  assert jsonb_array_length(public.report_purchases_expenses(public.clinic_today(), public.clinic_today()) -> 'payables')
    = 0, 'compra saldada';
  insert into ids values ('compra1', v_pur);

  perform public.record_cash_movement('77000000-0000-4000-8000-000000000009', v_cash, 'egreso', 50, 'Depósito al banco');
  perform public.record_cash_movement('77000000-0000-4000-8000-000000000009', v_cash, 'egreso', 50, 'Depósito al banco');

  v_adv := public.record_advance('77000000-0000-4000-8000-000000000010', jsonb_build_object(
    'staff_id', '74000000-0000-4000-8000-000000000001', 'branch_id', '71000000-0000-4000-8000-000000000001',
    'amount', 300, 'payment_method_id', '73000000-0000-4000-8000-000000000001'));
  assert (select number from public.payroll_advances where id = v_adv) = 'AD-000001';
  insert into ids values ('adelanto1', v_adv);

  -- Efectivo esperado = 500 + 780 − 100 − 200 − 50 − 300 = 630 (la tarjeta no cuenta como efectivo).
  v_sum := public.cash_session_summary(v_cash);
  assert (v_sum ->> 'expected_cash')::numeric = 630, 'efectivo esperado ' || (v_sum ->> 'expected_cash');
  -- Con un faltante de 30 el cierre normal está bloqueado: reconteo, justificación y autorización (ver test_caja_controles).
  perform public.submit_cash_count(gen_random_uuid(), v_cash, 600);
  perform public.submit_cash_count(gen_random_uuid(), v_cash, 600, null, 'Faltante de 30 sin explicación en el turno');
  -- Único administrador y además contó: exige el procedimiento excepcional explícito.
  begin
    perform public.authorize_cash_exception_close(v_cash, 'Autorizo el cierre con el faltante real de 30');
    raise exception 'debió exigir el procedimiento excepcional';
  exception when raise_exception then
    get stacked diagnostics v_hint = pg_exception_hint;
    assert v_hint = 'excepcion_unico_admin', 'único administrador: ' || coalesce(v_hint, '');
  end;
  perform public.authorize_cash_exception_close(v_cash,
    'No hay otro administrador; verifiqué el faltante real de 30 con el personal', true);
  assert (select self_authorized from public.cash_sessions where id = v_cash), 'queda marcado';
  assert (select difference from public.cash_sessions where id = v_cash) = -30, 'faltante de 30';
  assert (select status from public.cash_sessions where id = v_cash) = 'cerrada';

  -- Con la caja cerrada no se mueve efectivo: ni devoluciones, ni gastos, ni adelantos, ni cobros.
  begin
    perform public.void_sale(v_sale, 'Prueba de anulación sin caja');
    raise exception 'debió exigir caja para devolver efectivo';
  exception when raise_exception then
    get stacked diagnostics v_hint = pg_exception_hint;
    assert v_hint = 'caja_cerrada', 'anulación sin caja: ' || coalesce(v_hint, '');
  end;
  begin
    perform public.record_expense('77000000-0000-4000-8000-0000000000e1', jsonb_build_object(
      'branch_id', '71000000-0000-4000-8000-000000000001', 'category', 'Limpieza', 'description', 'Sin caja',
      'amount', 10, 'payment_method_id', '73000000-0000-4000-8000-000000000001'));
    raise exception 'debió exigir caja para un gasto en efectivo';
  exception when raise_exception then
    get stacked diagnostics v_hint = pg_exception_hint;
    assert v_hint = 'caja_cerrada', 'gasto sin caja';
  end;
  begin
    perform public.confirm_sale('77000000-0000-4000-8000-0000000000e2', jsonb_build_object(
      'branch_id', '71000000-0000-4000-8000-000000000001',
      'lines', jsonb_build_array(v_sale_line::jsonb),
      'payments', jsonb_build_array(jsonb_build_object('payment_method_id', '73000000-0000-4000-8000-000000000001',
        'amount', 580))));
    raise exception 'debió exigir caja para cobrar en efectivo';
  exception when raise_exception then
    get stacked diagnostics v_hint = pg_exception_hint;
    assert v_hint = 'caja_cerrada', 'venta sin caja';
  end;
  -- Los medios que no son efectivo no requieren caja.
  perform public.record_expense('77000000-0000-4000-8000-0000000000e3', jsonb_build_object(
    'branch_id', '71000000-0000-4000-8000-000000000001', 'category', 'Servicios', 'description', 'Pago con tarjeta',
    'amount', 10, 'payment_method_id', '73000000-0000-4000-8000-000000000002', 'reference', 'T-1'));

  -- Nueva caja: la venta anulada devuelve su efectivo (780) y el gasto anulado lo reintegra (100).
  v_cash := public.open_cash_session('71000000-0000-4000-8000-000000000001', 1000);
  perform public.void_sale(v_sale, 'Prueba de anulación con caja');
  assert (select void_cash_session_id from public.sales where id = v_sale) = v_cash, 'devolución en la caja abierta';
  perform public.void_expense(v_exp, 'Gasto duplicado');
  assert (select void_cash_session_id from public.expenses where id = v_exp) = v_cash, 'reintegro en la caja abierta';
  assert (public.cash_session_summary(v_cash) ->> 'expected_cash')::numeric = 1000 - 780 + 100,
    'devolución de la venta y reintegro del gasto: ' || (public.cash_session_summary(v_cash) ->> 'expected_cash');
  insert into ids values ('caja2', v_cash);

  -- Anular la compra: devuelve existencias y revierte los pagos (el de efectivo entra a la caja abierta).
  perform public.void_purchase(v_pur, 'Mercadería equivocada');
  assert (select quantity from public.stock_balances where item_id = '76000000-0000-4000-8000-000000000001') = 10,
    '14 − 5 devueltos + 1 de la venta anulada';
  assert (select count(*) from public.purchase_payments where purchase_id = v_pur and entry_type = 'reversa') = 2;
  assert (public.cash_session_summary(v_cash) ->> 'expected_cash')::numeric = 1000 - 780 + 100 + 200,
    'reversa del pago en efectivo';
  assert public.void_purchase(v_pur, 'otra vez') = v_pur, 'anulación idempotente';

  -- Venta vigente para la planilla (comisión 40 % de 580 = 232).
  perform public.confirm_sale('77000000-0000-4000-8000-000000000011', jsonb_build_object(
    'branch_id', '71000000-0000-4000-8000-000000000001',
    'lines', jsonb_build_array(v_sale_line::jsonb),
    'payments', jsonb_build_array(jsonb_build_object('payment_method_id', '73000000-0000-4000-8000-000000000001',
      'amount', 580))));
end $$;

-- ───────────────────────────── Planilla
do $$
declare
  v_start date := date_trunc('month', public.clinic_today())::date;
  v_end date := (date_trunc('month', public.clinic_today()) + interval '1 month - 1 day')::date;
  v_prev jsonb;
  v_run uuid;
  v_run2 uuid;
  v_line uuid;
  v_hint text;
begin
  v_prev := public.payroll_preview(v_start, v_end);
  assert (select (e ->> 'days')::numeric from jsonb_array_elements(v_prev) e
           where e ->> 'staff_id' = '74000000-0000-4000-8000-000000000001') = 30, 'mes completo = divisor';
  assert (select (e ->> 'ordinary')::numeric from jsonb_array_elements(v_prev) e
           where e ->> 'staff_id' = '74000000-0000-4000-8000-000000000001') = 9000;
  -- 232 + 40 (venta anulada) − 272 (reversa) + 232 (venta vigente)
  assert (select (e ->> 'commissions')::numeric from jsonb_array_elements(v_prev) e
           where e ->> 'staff_id' = '74000000-0000-4000-8000-000000000001') = 232, 'comisiones netas';
  assert (select (e ->> 'advances_pending')::numeric from jsonb_array_elements(v_prev) e
           where e ->> 'staff_id' = '74000000-0000-4000-8000-000000000001') = 300;
  assert (select e ->> 'ordinary' from jsonb_array_elements(v_prev) e
           where e ->> 'staff_id' = '74000000-0000-4000-8000-000000000002') is null, 'sin salario: no se presume';

  begin
    perform public.approve_payroll('78000000-0000-4000-8000-000000000001', jsonb_build_object(
      'period_start', v_start, 'period_end', v_end,
      'lines', jsonb_build_array(jsonb_build_object('staff_id', '74000000-0000-4000-8000-000000000002', 'days', 30))));
    raise exception 'debió exigir el salario';
  exception when raise_exception then
    get stacked diagnostics v_hint = pg_exception_hint;
    assert v_hint = 'salario_pendiente', 'salario pendiente';
  end;

  v_run := public.approve_payroll('78000000-0000-4000-8000-000000000002', jsonb_build_object(
    'period_start', v_start, 'period_end', v_end,
    'lines', jsonb_build_array(jsonb_build_object('staff_id', '74000000-0000-4000-8000-000000000001', 'days', 30,
      'advance_deduction', 300, 'extras', 100, 'extras_note', 'Horas extra'))));
  select id into v_line from public.payroll_lines where run_id = v_run;
  assert (select net_amount from public.payroll_lines where id = v_line) = 9000 + 232 + 100 - 300, 'neto';
  assert (select slip_number from public.payroll_lines where id = v_line) = 'CS-000001';
  assert (select net_total from public.payroll_runs where id = v_run) = 9032, 'total de la planilla';
  assert not exists (select 1 from public.commission_entries
                      where staff_id = '74000000-0000-4000-8000-000000000001' and payroll_settlement_id is null),
    'comisiones liquidadas';
  assert public._advance_balance((select v from ids where k = 'adelanto1')) = 0, 'adelanto descontado';
  assert public.approve_payroll('78000000-0000-4000-8000-000000000002', jsonb_build_object(
    'period_start', v_start, 'period_end', v_end,
    'lines', jsonb_build_array(jsonb_build_object('staff_id', '74000000-0000-4000-8000-000000000001', 'days', 30,
      'advance_deduction', 300, 'extras', 100, 'extras_note', 'Horas extra')))) = v_run, 'aprobación idempotente';

  -- No se paga dos veces el mismo período.
  begin
    perform public.approve_payroll('78000000-0000-4000-8000-000000000003', jsonb_build_object(
      'period_start', v_end, 'period_end', v_end,
      'lines', jsonb_build_array(jsonb_build_object('staff_id', '74000000-0000-4000-8000-000000000001', 'days', 1))));
    raise exception 'debió rechazar el período solapado';
  exception when raise_exception then
    get stacked diagnostics v_hint = pg_exception_hint;
    assert v_hint = 'planilla_duplicada', 'planilla duplicada';
  end;
  begin
    perform public.void_advance((select v from ids where k = 'adelanto1'), 'ya no aplica');
    raise exception 'debió rechazar anular un adelanto descontado';
  exception when raise_exception then null;
  end;

  -- Sin efectivo suficiente el pago queda pendiente; entra un aporte real y entonces se paga.
  begin
    perform public.record_payroll_payment(gen_random_uuid(), v_line, '73000000-0000-4000-8000-000000000001', 5000,
      '71000000-0000-4000-8000-000000000001');
    raise exception 'pagó sin fondos';
  exception when raise_exception then
    get stacked diagnostics v_hint = pg_exception_hint;
    assert v_hint = 'fondos_insuficientes', sqlerrm;
  end;
  perform public.record_cash_movement(gen_random_uuid(), (select v from ids where k = 'caja2'), 'ingreso', 5000,
    'Aporte para planilla', 'aporte_propietario');
  -- Pago parcial desde la caja abierta.
  perform public.record_payroll_payment('78000000-0000-4000-8000-000000000004', v_line,
    '73000000-0000-4000-8000-000000000001', 5000, '71000000-0000-4000-8000-000000000001');
  assert (public.cash_session_summary((select v from ids where k = 'caja2')) ->> 'expected_cash')::numeric
    = 1000 - 780 + 100 + 200 + 580 + 5000 - 5000, 'pago de planilla en caja';
  begin
    perform public.record_payroll_payment('78000000-0000-4000-8000-000000000005', v_line,
      '73000000-0000-4000-8000-000000000001', 5000, '71000000-0000-4000-8000-000000000001');
    raise exception 'debió rechazar el pago mayor al saldo';
  exception when raise_exception then null;
  end;
  begin
    perform public.void_payroll(v_run, 'Corrección de días');
    raise exception 'debió rechazar anular una planilla con pagos';
  exception when raise_exception then null;
  end;

  -- Planilla sin pagos: se anula, libera comisiones y adelantos, y se puede volver a aprobar.
  reset role;
  perform set_config('app.importing', 'on', true);
  insert into public.staff_compensation (staff_id, valid_from, monthly_base_salary, salary_day_divisor) values
    ('74000000-0000-4000-8000-000000000002', public.clinic_today() - 400, 6000, 30);
  perform set_config('app.importing', 'off', true);
  set local role authenticated;
  perform public.record_advance('78000000-0000-4000-8000-000000000006', jsonb_build_object(
    'staff_id', '74000000-0000-4000-8000-000000000002', 'branch_id', '71000000-0000-4000-8000-000000000001',
    'amount', 100, 'payment_method_id', '73000000-0000-4000-8000-000000000001'));
  v_run2 := public.approve_payroll('78000000-0000-4000-8000-000000000007', jsonb_build_object(
    'period_start', v_end - 14, 'period_end', v_end,
    'lines', jsonb_build_array(jsonb_build_object('staff_id', '74000000-0000-4000-8000-000000000002', 'days', 15,
      'advance_deduction', 100))));
  assert (select net_amount from public.payroll_lines where run_id = v_run2) = 2900, '6000/30×15 − 100';
  perform public.void_payroll(v_run2, 'Días mal registrados');
  assert (select status from public.payroll_runs where id = v_run2) = 'anulada';
  assert (select voided from public.payroll_lines where run_id = v_run2);
  assert (select sum(public._advance_balance(id)) from public.payroll_advances
           where staff_id = '74000000-0000-4000-8000-000000000002') = 100, 'adelanto liberado';
  perform public.approve_payroll('78000000-0000-4000-8000-000000000008', jsonb_build_object(
    'period_start', v_end - 14, 'period_end', v_end,
    'lines', jsonb_build_array(jsonb_build_object('staff_id', '74000000-0000-4000-8000-000000000002', 'days', 14))));
end $$;

-- ───────────────────────────── Conciliación
do $$
declare
  r record;
begin
  -- Ningún movimiento en efectivo queda fuera de un arqueo.
  assert not exists (
    select 1 from public.sale_payments sp join public.payment_methods pm on pm.id = sp.payment_method_id
      join public.sales s on s.id = sp.sale_id
     where pm.kind = 'efectivo' and (s.cash_session_id is null or (s.status = 'anulada' and s.void_cash_session_id is null))),
    'venta en efectivo sin caja';
  assert not exists (select 1 from public.expenses e join public.payment_methods pm on pm.id = e.payment_method_id
                      where pm.kind = 'efectivo' and (e.cash_session_id is null
                        or (e.status = 'anulado' and e.void_cash_session_id is null))), 'gasto en efectivo sin caja';
  assert not exists (select 1 from public.purchase_payments x join public.payment_methods pm on pm.id = x.payment_method_id
                      where pm.kind = 'efectivo' and x.cash_session_id is null), 'pago de compra en efectivo sin caja';
  assert not exists (select 1 from public.payroll_advances a join public.payment_methods pm on pm.id = a.payment_method_id
                      where pm.kind = 'efectivo' and a.cash_session_id is null), 'adelanto en efectivo sin caja';
  assert not exists (select 1 from public.payroll_payments x join public.payment_methods pm on pm.id = x.payment_method_id
                      where pm.kind = 'efectivo' and x.cash_session_id is null), 'pago de planilla en efectivo sin caja';
  -- Cada arqueo = fondo + suma de los flujos en efectivo de su caja; el cierre guarda lo mismo.
  for r in select * from public.cash_sessions loop
    assert (public.cash_session_summary(r.id) ->> 'expected_cash')::numeric
      = r.opening_cash + coalesce((select sum(f.amount) from public.cash_session_flows(r.id) f
                                     left join public.payment_methods pm on pm.id = f.payment_method_id
                                    where coalesce(pm.kind, 'efectivo') = 'efectivo'), 0),
      'arqueo ' || r.number;
    if r.status = 'cerrada' then
      assert r.difference = r.counted_cash - r.expected_cash, 'diferencia ' || r.number;
    end if;
  end loop;
end $$;

-- ───────────────────────────── Inmutabilidad y permisos
do $$
begin
  begin
    update public.expenses set amount = 1;
    raise exception 'debió negar la escritura directa';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

do $$
declare
  f text;
begin
  begin
    update public.payroll_lines set net_amount = 0;
    raise exception 'debió proteger la planilla';
  exception when raise_exception then null;
  end;
  begin
    update public.cash_sessions set counted_cash = 0 where status = 'cerrada';
    raise exception 'debió proteger la caja cerrada';
  exception when raise_exception then null;
  end;
  begin
    delete from public.purchase_payments;
    raise exception 'debió proteger los pagos';
  exception when raise_exception then null;
  end;
  foreach f in array array[
    'public._open_cash_session(uuid)', 'public._pay_purchase(public.purchases, uuid, uuid, numeric, text, date)',
    'public.guard_void_only()', 'public.guard_payroll_change()'] loop
    assert not has_function_privilege('anon', f, 'execute'), 'anon ' || f;
    assert not has_function_privilege('authenticated', f, 'execute'), 'authenticated ' || f;
  end loop;
  foreach f in array array[
    'public.record_expense(uuid, jsonb)', 'public.record_purchase(uuid, jsonb)', 'public.open_cash_session(uuid, numeric, text)',
    'public.close_cash_session(uuid, text)', 'public.authorize_cash_exception_close(uuid, text, boolean)',
    'public.submit_cash_count(uuid, uuid, numeric, jsonb, text)', 'public.approve_payroll(uuid, jsonb)',
    'public.record_payroll_payment(uuid, uuid, uuid, numeric, uuid, text)', 'public.payroll_preview(date, date)'] loop
    assert not has_function_privilege('anon', f, 'execute'), 'anon ' || f;
    assert has_function_privilege('authenticated', f, 'execute'), 'authenticated ' || f;
  end loop;
  assert not exists (
    select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity
  ), 'todas las tablas con RLS';
end $$;

-- Un usuario que no es administrador no opera.
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000b2';
do $$
begin
  perform public.open_cash_session('71000000-0000-4000-8000-000000000001', 0);
  raise exception 'debió negar al no administrador';
exception when insufficient_privilege then null;
end $$;
reset role;

rollback;
