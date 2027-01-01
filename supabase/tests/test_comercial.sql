-- Actualización comercial: comisiones por trabajador (servicios y productos, excepciones, 0 %, sin regla,
-- modalidad fija y solo comisión), planilla quincenal con desglose y préstamos, costos de referencia,
-- rentabilidad y permisos. Datos ficticios.
begin;

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000000a1', 'admin@ejemplo.test'),
  ('00000000-0000-4000-8000-0000000000c3', 'recepcion@ejemplo.test'),
  ('00000000-0000-4000-8000-0000000000d4', 'tecnico@ejemplo.test');
insert into public.app_admins (user_id) values ('00000000-0000-4000-8000-0000000000a1');

select set_config('app.importing', 'on', true);
insert into public.branches (id, code, name) values ('e1000000-0000-4000-8000-000000000001', 'QA-CO', 'Comercial QA');
insert into public.warehouses (id, branch_id, code, name, purpose) values
  ('e2000000-0000-4000-8000-000000000001', 'e1000000-0000-4000-8000-000000000001', 'QA-CO-V', 'Vitrina CO', 'venta');
insert into public.payment_methods (id, code, name, kind) values
  ('e3000000-0000-4000-8000-000000000001', 'QA-CO-EF', 'Efectivo CO', 'efectivo'),
  ('e3000000-0000-4000-8000-000000000002', 'QA-CO-TR', 'Banco CO', 'transferencia');
insert into public.staff_members (id, full_name, is_technician) values
  ('e4000000-0000-4000-8000-000000000001', 'Podóloga A', true),
  ('e4000000-0000-4000-8000-000000000002', 'Podóloga B', true),
  ('e4000000-0000-4000-8000-000000000003', 'Esteticista C', true),
  ('e4000000-0000-4000-8000-000000000004', 'Recepción fija D', false),
  ('e4000000-0000-4000-8000-000000000005', 'Vendedora cero E', true),
  ('e4000000-0000-4000-8000-000000000006', 'Técnica sin regla F', true);
insert into public.app_users (user_id, role, display_name, staff_id) values
  ('00000000-0000-4000-8000-0000000000c3', 'recepcion', 'Recepción', null),
  ('00000000-0000-4000-8000-0000000000d4', 'tecnico', 'Técnica', 'e4000000-0000-4000-8000-000000000001');
insert into public.staff_compensation (staff_id, valid_from, monthly_base_salary, salary_day_divisor, pay_mode) values
  ('e4000000-0000-4000-8000-000000000001', public.clinic_today() - 400, 9000, 30, 'salario_comision'),
  ('e4000000-0000-4000-8000-000000000002', public.clinic_today() - 400, 9000, 30, 'salario_comision'),
  ('e4000000-0000-4000-8000-000000000003', public.clinic_today() - 400, null, 30, 'solo_comision'),
  ('e4000000-0000-4000-8000-000000000004', public.clinic_today() - 400, 9000, 30, 'fijo'),
  ('e4000000-0000-4000-8000-000000000005', public.clinic_today() - 400, 5000, 30, 'salario_comision'),
  ('e4000000-0000-4000-8000-000000000006', public.clinic_today() - 400, 5000, 30, 'salario_comision');
insert into public.services (id, name, category_id) values
  ('e5000000-0000-4000-8000-000000000001', 'Podología CO',
   (select id from public.service_categories where source_key = 'categoria:podologia')),
  ('e5000000-0000-4000-8000-000000000002', 'Estética CO',
   (select id from public.service_categories where source_key = 'categoria:estetica'));
insert into public.service_prices (service_id, valid_from, price) values
  ('e5000000-0000-4000-8000-000000000001', public.clinic_today() - 30, 580),
  ('e5000000-0000-4000-8000-000000000002', public.clinic_today() - 30, 600);
insert into public.items (id, name, sku, kind, is_manufactured) values
  ('e7000000-0000-4000-8000-000000000001', 'Benzatol CO', 'QA-CO-BZ', 'producto', true),
  ('e7000000-0000-4000-8000-000000000002', 'Yodo CO', 'QA-CO-YO', 'producto', false);
insert into public.item_prices (item_id, valid_from, sale_price) values
  ('e7000000-0000-4000-8000-000000000001', public.clinic_today() - 30, 250),
  ('e7000000-0000-4000-8000-000000000002', public.clinic_today() - 30, 160);
insert into public.item_costs (item_id, valid_from, cost_kind, unit_cost, wholesale_price) values
  ('e7000000-0000-4000-8000-000000000001', public.clinic_today() - 30, 'fabricacion', 44.18, 81.37);
insert into public.suppliers (id, name) values ('e6000000-0000-4000-8000-000000000001', 'Proveedor CO');
-- Reglas: por persona (servicios y productos), excepción por servicio, 0 % explícito y una general de productos.
insert into public.commission_rules (source_key, name, applies_to, rate, staff_id, service_id, item_id, valid_from) values
  ('co:a:serv', 'A servicios', 'servicio', 0.15, 'e4000000-0000-4000-8000-000000000001', null, null, public.clinic_today() - 30),
  ('co:a:prod', 'A productos', 'producto', 0.20, 'e4000000-0000-4000-8000-000000000001', null, null, public.clinic_today() - 30),
  ('co:a:est', 'A estética (excepción)', 'servicio', 0.50, 'e4000000-0000-4000-8000-000000000001',
   'e5000000-0000-4000-8000-000000000002', null, public.clinic_today() - 30),
  ('co:b:serv', 'B servicios', 'servicio', 0.15, 'e4000000-0000-4000-8000-000000000002', null, null, public.clinic_today() - 30),
  ('co:b:prod', 'B productos', 'producto', 0.20, 'e4000000-0000-4000-8000-000000000002', null, null, public.clinic_today() - 30),
  ('co:c:serv', 'C servicios', 'servicio', 0.30, 'e4000000-0000-4000-8000-000000000003', null, null, public.clinic_today() - 30),
  ('co:e:prod', 'E productos 0 %', 'producto', 0, 'e4000000-0000-4000-8000-000000000005', null, null, public.clinic_today() - 30),
  ('co:general:prod', 'Productos (general)', 'producto', 0.10, null, null, null, public.clinic_today() - 30);
select set_config('app.importing', 'off', true);

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000a1';
create temporary table ids (k text primary key, v uuid) on commit drop;
grant all on ids to authenticated;

create or replace function pg_temp.sale(p_lines jsonb, p_total numeric) returns uuid language sql as $f$
  select public.confirm_sale(gen_random_uuid(), jsonb_build_object('branch_id', 'e1000000-0000-4000-8000-000000000001',
    'warehouse_id', 'e2000000-0000-4000-8000-000000000001', 'lines', p_lines,
    'payments', jsonb_build_array(jsonb_build_object('payment_method_id', 'e3000000-0000-4000-8000-000000000002',
                                                     'amount', p_total, 'reference', 'TR'))))
$f$;
create or replace function pg_temp.srv(p_service text, p_staff text, p_price numeric) returns jsonb language sql as $f$
  select jsonb_build_object('kind', 'servicio', 'service_id', p_service, 'staff_id', p_staff, 'quantity', 1, 'unit_price', p_price)
$f$;
create or replace function pg_temp.prd(p_item text, p_staff text, p_qty numeric, p_price numeric) returns jsonb language sql as $f$
  select jsonb_build_object('kind', 'producto', 'item_id', p_item, 'staff_id', p_staff, 'quantity', p_qty, 'unit_price', p_price)
$f$;
create or replace function pg_temp.com(p_sale uuid, p_staff text) returns numeric language sql as $f$
  select coalesce(sum(amount), 0) from public.commission_entries where sale_id = p_sale and staff_id = p_staff::uuid
$f$;

-- Existencias por compra (costo de adquisición 40 y 30): base del costo real reconocido.
select public.record_purchase(gen_random_uuid(), jsonb_build_object('supplier_id', 'e6000000-0000-4000-8000-000000000001',
  'warehouse_id', 'e2000000-0000-4000-8000-000000000001',
  'lines', jsonb_build_array(jsonb_build_object('item_id', 'e7000000-0000-4000-8000-000000000001', 'quantity', 20, 'unit_cost', 40),
                             jsonb_build_object('item_id', 'e7000000-0000-4000-8000-000000000002', 'quantity', 20, 'unit_cost', 30))))
  is not null as compra;

-- ───────────── 1. Venta servicio + producto con porcentajes distintos (ejemplo de aceptación).
do $$
declare
  v_sale uuid := pg_temp.sale(jsonb_build_array(
    pg_temp.srv('e5000000-0000-4000-8000-000000000001', 'e4000000-0000-4000-8000-000000000001', 580),
    pg_temp.prd('e7000000-0000-4000-8000-000000000001', 'e4000000-0000-4000-8000-000000000001', 1, 250)), 830);
begin
  insert into ids values ('venta1', v_sale);
  assert (select total from public.sales where id = v_sale) = 830, 'total de la venta';
  assert (select amount from public.commission_entries c join public.sale_lines l on l.id = c.sale_line_id
           where c.sale_id = v_sale and l.kind = 'servicio') = 87, 'servicio 580 × 15 % = 87';
  assert (select amount from public.commission_entries c join public.sale_lines l on l.id = c.sale_line_id
           where c.sale_id = v_sale and l.kind = 'producto') = 50, 'Benzatol 250 × 20 % = 50';
  assert pg_temp.com(v_sale, 'e4000000-0000-4000-8000-000000000001') = 137, 'comisión total 137';
  -- Venta confirmada: ingreso, inventario, pago por método y comisión devengada.
  assert (select count(*) from public.sale_payments where sale_id = v_sale) = 1;
  assert (select quantity from public.stock_balances where item_id = 'e7000000-0000-4000-8000-000000000001') = 19;
  assert (select cost_total from public.sale_lines where sale_id = v_sale and kind = 'producto') = 40, 'costo real reconocido';
end $$;

-- ───────────── 2. Dos trabajadores en una misma venta (por línea; no se asume quien cobra).
do $$
declare
  v_sale uuid := pg_temp.sale(jsonb_build_array(
    pg_temp.srv('e5000000-0000-4000-8000-000000000001', 'e4000000-0000-4000-8000-000000000001', 500),
    pg_temp.prd('e7000000-0000-4000-8000-000000000002', 'e4000000-0000-4000-8000-000000000002', 2, 160)), 820);
begin
  assert pg_temp.com(v_sale, 'e4000000-0000-4000-8000-000000000001') = 75, 'A: servicio 500 × 15 %';
  assert pg_temp.com(v_sale, 'e4000000-0000-4000-8000-000000000002') = 64, 'B: productos 320 × 20 %';
  -- Excepción por servicio: A en Estética cobra 50 %, no su 15 % general.
  v_sale := pg_temp.sale(jsonb_build_array(
    pg_temp.srv('e5000000-0000-4000-8000-000000000002', 'e4000000-0000-4000-8000-000000000001', 600)), 600);
  assert pg_temp.com(v_sale, 'e4000000-0000-4000-8000-000000000001') = 300, 'excepción por servicio';
  -- Descuento: la comisión se calcula sobre el neto de la línea.
  v_sale := public.confirm_sale(gen_random_uuid(), jsonb_build_object('branch_id', 'e1000000-0000-4000-8000-000000000001',
    'discount_reason', 'Cortesía', 'lines', jsonb_build_array(pg_temp.srv('e5000000-0000-4000-8000-000000000001',
      'e4000000-0000-4000-8000-000000000002', 580) || jsonb_build_object('discount', 80)),
    'payments', jsonb_build_array(jsonb_build_object('payment_method_id', 'e3000000-0000-4000-8000-000000000002', 'amount', 500))));
  assert (select base_amount = 500 and amount = 75 from public.commission_entries where sale_id = v_sale), 'sobre el neto';
end $$;

-- ───────────── 3. Solo comisión; 4. 0 % explícito, sin regla y modalidad fija.
do $$
declare
  v_sale uuid;
begin
  v_sale := pg_temp.sale(jsonb_build_array(
    pg_temp.srv('e5000000-0000-4000-8000-000000000002', 'e4000000-0000-4000-8000-000000000003', 600)), 600);
  assert pg_temp.com(v_sale, 'e4000000-0000-4000-8000-000000000003') = 180, 'solo comisión: 30 %';

  v_sale := pg_temp.sale(jsonb_build_array(
    pg_temp.prd('e7000000-0000-4000-8000-000000000002', 'e4000000-0000-4000-8000-000000000005', 1, 160)), 160);
  assert (select count(*) = 1 and sum(amount) = 0 and min(rate) = 0 from public.commission_entries where sale_id = v_sale),
    '0 % explícito: devengo en cero (no aplica la general)';

  v_sale := pg_temp.sale(jsonb_build_array(
    pg_temp.srv('e5000000-0000-4000-8000-000000000001', 'e4000000-0000-4000-8000-000000000006', 580)), 580);
  assert not exists (select 1 from public.commission_entries where sale_id = v_sale), 'sin regla: sin devengo';
  v_sale := pg_temp.sale(jsonb_build_array(
    pg_temp.prd('e7000000-0000-4000-8000-000000000002', 'e4000000-0000-4000-8000-000000000006', 1, 160)), 160);
  assert pg_temp.com(v_sale, 'e4000000-0000-4000-8000-000000000006') = 16, 'regla general de productos';

  v_sale := pg_temp.sale(jsonb_build_array(
    pg_temp.prd('e7000000-0000-4000-8000-000000000002', 'e4000000-0000-4000-8000-000000000004', 1, 160)), 160);
  assert not exists (select 1 from public.commission_entries where sale_id = v_sale), 'modalidad fija: no devenga';
  -- Producto sin vendedor: sin comisión.
  v_sale := pg_temp.sale(jsonb_build_array(
    pg_temp.prd('e7000000-0000-4000-8000-000000000002', null, 1, 160)), 160);
  assert not exists (select 1 from public.commission_entries where sale_id = v_sale);
end $$;

-- ───────────── 5. Cambio de precio y de comisión sin alterar la historia.
do $$
declare
  v_rule uuid := (select id from public.commission_rules where source_key = 'co:a:serv');
  v_before numeric := (select sum(amount) from public.commission_entries);
  v_new uuid;
  v_hint text;
begin
  v_new := public.new_commission_rule_version(v_rule, public.clinic_today() + 1, 0.18, 'Nuevo porcentaje');
  assert (select valid_to from public.commission_rules where id = v_rule) = public.clinic_today();
  assert (public.effective_commission_rule('servicio', 'e4000000-0000-4000-8000-000000000001',
            'e5000000-0000-4000-8000-000000000001', null, public.clinic_today())).rate = 0.15, 'hoy sigue 15 %';
  assert (public.effective_commission_rule('servicio', 'e4000000-0000-4000-8000-000000000001',
            'e5000000-0000-4000-8000-000000000001', null, public.clinic_today() + 1)).rate = 0.18, 'mañana 18 %';
  insert into public.service_prices (service_id, valid_from, price) values
    ('e5000000-0000-4000-8000-000000000001', public.clinic_today() + 1, 620);
  assert (select sum(amount) from public.commission_entries) = v_before, 'devengos intactos';
  assert (select catalog_price from public.sale_lines where sale_id = (select v from ids where k = 'venta1') and kind = 'servicio') = 580;
  -- La regla en curso no se reescribe.
  begin
    update public.commission_rules set rate = 0.99 where id = v_rule;
    raise exception 'permitió reescribir la regla';
  exception when raise_exception then assert sqlerrm not like 'permitió%', sqlerrm; end;
  -- Cambio de modalidad: nueva vigencia, la anterior queda en el historial.
  perform public.save_staff('e4000000-0000-4000-8000-000000000006', false, '{"full_name": "Técnica sin regla F"}'::jsonb,
    jsonb_build_object('valid_from', public.clinic_today() + 1, 'monthly_base_salary', null, 'salary_day_divisor', 30,
                       'pay_mode', 'solo_comision'));
  assert (select monthly_base_salary = 0 from public.staff_compensation
           where staff_id = 'e4000000-0000-4000-8000-000000000006' and valid_from = public.clinic_today() + 1);
  assert public.staff_pay_mode('e4000000-0000-4000-8000-000000000006', public.clinic_today()) = 'salario_comision';
  assert public.staff_pay_mode('e4000000-0000-4000-8000-000000000006', public.clinic_today() + 1) = 'solo_comision';
end $$;

-- ───────────── 6. Anulación y reversión de la comisión.
do $$
declare
  v_sale uuid := pg_temp.sale(jsonb_build_array(
    pg_temp.prd('e7000000-0000-4000-8000-000000000001', 'e4000000-0000-4000-8000-000000000002', 1, 250)), 250);
begin
  insert into ids values ('anular', v_sale);
  assert pg_temp.com(v_sale, 'e4000000-0000-4000-8000-000000000002') = 50;
  perform public.void_sale(v_sale, 'Devolución de prueba');
  assert pg_temp.com(v_sale, 'e4000000-0000-4000-8000-000000000002') = 0, 'reversa del devengo';
  assert (select count(*) from public.commission_entries where sale_id = v_sale and entry_type = 'reversa') = 1;
end $$;

-- ───────────── Vista previa: desglose servicios / productos / anteriores; solo comisión sin ordinario.
do $$
declare
  v jsonb := public.payroll_preview(public.clinic_today(), public.clinic_today());
  a jsonb := (select x from jsonb_array_elements(v) x where x ->> 'staff_id' = 'e4000000-0000-4000-8000-000000000001');
  c jsonb := (select x from jsonb_array_elements(v) x where x ->> 'staff_id' = 'e4000000-0000-4000-8000-000000000003');
  d jsonb := (select x from jsonb_array_elements(v) x where x ->> 'staff_id' = 'e4000000-0000-4000-8000-000000000004');
begin
  assert (a ->> 'commissions_services')::numeric = 87 + 75 + 300, a::text;
  assert (a ->> 'commissions_products')::numeric = 50, a::text;
  assert (a ->> 'commissions_prior')::numeric = 0 and (a ->> 'commissions')::numeric = 512;
  assert (a ->> 'pay_mode') = 'salario_comision';
  assert (c ->> 'pay_mode') = 'solo_comision' and (c ->> 'ordinary')::numeric = 0 and (c ->> 'commissions')::numeric = 180, c::text;
  assert (d ->> 'pay_mode') = 'fijo' and (d ->> 'commissions')::numeric = 0;
end $$;

-- ───────────── 7 y 9. Planilla con asistencia, adelanto, préstamo, extras y deducciones manuales;
-- comisión liquidada no se vuelve a pagar; comisiones de períodos anteriores por separado.
do $$
declare
  v_run uuid;
  v_line public.payroll_lines;
  v_hint text;
  v_adv uuid;
begin
  v_adv := public.record_advance(gen_random_uuid(), jsonb_build_object('staff_id', 'e4000000-0000-4000-8000-000000000001',
    'branch_id', 'e1000000-0000-4000-8000-000000000001', 'amount', 300,
    'payment_method_id', 'e3000000-0000-4000-8000-000000000002', 'reference', 'TR-ADV'));
  perform public.save_attendance('e4000000-0000-4000-8000-000000000001', public.clinic_today(), 'falta', 'Prueba');
  assert ((select x from jsonb_array_elements(public.payroll_preview(public.clinic_today(), public.clinic_today())) x
            where x ->> 'staff_id' = 'e4000000-0000-4000-8000-000000000001') -> 'attendance' ->> 'falta')::int = 1;

  -- Préstamo sin concepto: rechazado.
  begin
    perform public.approve_payroll(gen_random_uuid(), jsonb_build_object('period_start', public.clinic_today(),
      'period_end', public.clinic_today(), 'frequency', 'personalizado',
      'lines', jsonb_build_array(jsonb_build_object('staff_id', 'e4000000-0000-4000-8000-000000000001', 'days', 1, 'loan', 100))));
    raise exception 'aceptó un préstamo sin concepto';
  exception when raise_exception then assert sqlerrm like '%concepto%', sqlerrm; end;

  v_run := public.approve_payroll(gen_random_uuid(), jsonb_build_object('period_start', public.clinic_today(),
    'period_end', public.clinic_today(), 'frequency', 'personalizado',
    'lines', jsonb_build_array(
      jsonb_build_object('staff_id', 'e4000000-0000-4000-8000-000000000001', 'days', 1,
        'extras', 100, 'extras_note', 'Horas extra', 'bonus', 50, 'bonus_note', 'Bono',
        'advance_deduction', 300, 'loan', 200, 'loan_note', 'Préstamo cuota 1', 'inss', 10, 'ir', 5,
        'other_deductions', 20, 'other_deductions_note', 'Uniforme'),
      jsonb_build_object('staff_id', 'e4000000-0000-4000-8000-000000000003', 'days', 1))));
  insert into ids values ('run1', v_run);
  select * into v_line from public.payroll_lines where run_id = v_run and staff_id = 'e4000000-0000-4000-8000-000000000001';
  insert into ids values ('lineA', v_line.id);
  assert v_line.ordinary_amount = round(9000 / 30.0, 2), 'ordinario = mensual ÷ divisor × días';
  assert v_line.commissions_services = 462 and v_line.commissions_products = 50 and v_line.commissions_prior = 0;
  assert v_line.commissions_amount = 512;
  assert v_line.gross_amount = v_line.ordinary_amount + 512 + 100 + 50, 'bruto';
  assert v_line.loan_amount = 200 and v_line.deductions_amount = 300 + 200 + 10 + 5 + 20, 'deducciones';
  assert v_line.net_amount = v_line.gross_amount - v_line.deductions_amount, 'neto';
  assert (select count(*) from public.payroll_line_commissions(v_line.id)) = 4, 'detalle por venta';
  assert (select sum(amount) from public.payroll_line_commissions(v_line.id)) = 512;
  assert (select ordinary_amount = 0 and commissions_amount = 180 and gross_amount = 180 and pay_mode = 'solo_comision'
            from public.payroll_lines where run_id = v_run and staff_id = 'e4000000-0000-4000-8000-000000000003');

  -- La comisión liquidada no aparece de nuevo.
  assert ((select x from jsonb_array_elements(public.payroll_preview(public.clinic_today() + 1, public.clinic_today() + 15)) x
            where x ->> 'staff_id' = 'e4000000-0000-4000-8000-000000000001') ->> 'commissions')::numeric = 0;
  -- El comprobante aprobado no se modifica.
  begin
    update public.payroll_lines set commissions_amount = 0 where id = v_line.id;
    raise exception 'modificó la planilla';
  exception
    when insufficient_privilege then null;
    when raise_exception then assert sqlerrm like '%no se modifica%', sqlerrm;
  end;
end $$;

-- Venta de hoy anulada después de liquidar: la reversa se descuenta en la siguiente planilla
-- como comisión de un período anterior, sin tocar el comprobante ya aprobado.
do $$
declare
  v_sale uuid := pg_temp.sale(jsonb_build_array(
    pg_temp.prd('e7000000-0000-4000-8000-000000000001', 'e4000000-0000-4000-8000-000000000005', 1, 250)), 250);
  v_sale2 uuid := pg_temp.sale(jsonb_build_array(
    pg_temp.srv('e5000000-0000-4000-8000-000000000001', 'e4000000-0000-4000-8000-000000000002', 580)), 580);
  v_run uuid;
  v_line public.payroll_lines;
begin
  -- B: la venta de hoy queda pendiente y se liquida en el período siguiente como «anterior».
  v_run := public.approve_payroll(gen_random_uuid(), jsonb_build_object('period_start', public.clinic_today() + 1,
    'period_end', public.clinic_today() + 15, 'frequency', 'personalizado',
    'lines', jsonb_build_array(jsonb_build_object('staff_id', 'e4000000-0000-4000-8000-000000000002', 'days', 15))));
  select * into v_line from public.payroll_lines where run_id = v_run;
  assert v_line.commissions_services = 0 and v_line.commissions_products = 0, v_line::text;
  -- Pendientes de B: 64 + 75 + 87 + (50 − 50 anulada) = 226.
  assert v_line.commissions_prior = 64 + 75 + 87, v_line::text;
  assert (select bool_and(prior_period) from public.payroll_line_commissions(v_line.id));
end $$;

create or replace function pg_temp.days(p_start date, p_end date) returns numeric language sql as $f$
  select (x ->> 'days')::numeric from jsonb_array_elements(public.payroll_preview(p_start, p_end)) x
   where x ->> 'staff_id' = 'e4000000-0000-4000-8000-000000000004'
$f$;
-- ───────────── 8. Primera y segunda quincena: febrero y meses de 31 días (divisor 30 → 15 días).
do $$
begin
  assert pg_temp.days('2027-02-01', '2027-02-15') = 15;
  assert pg_temp.days('2027-02-16', '2027-02-28') = 15, 'febrero 2.ª quincena';
  assert pg_temp.days('2028-02-16', '2028-02-29') = 15, 'febrero bisiesto';
  assert pg_temp.days('2027-01-16', '2027-01-31') = 15, 'mes de 31 días';
  assert pg_temp.days('2027-04-16', '2027-04-30') = 15, 'mes de 30 días';
  assert pg_temp.days('2027-01-01', '2027-01-31') = 30, 'mes completo';
  assert pg_temp.days('2027-01-04', '2027-01-10') = 7, 'semana';
  -- Persona fija: aprobación de ambas quincenas de febrero sin comisiones.
  perform public.approve_payroll(gen_random_uuid(), jsonb_build_object('period_start', '2027-02-01', 'period_end', '2027-02-15',
    'frequency', 'quincenal', 'lines', jsonb_build_array(jsonb_build_object('staff_id', 'e4000000-0000-4000-8000-000000000004', 'days', 15))));
  perform public.approve_payroll(gen_random_uuid(), jsonb_build_object('period_start', '2027-02-16', 'period_end', '2027-02-28',
    'frequency', 'quincenal', 'lines', jsonb_build_array(jsonb_build_object('staff_id', 'e4000000-0000-4000-8000-000000000004', 'days', 15))));
  assert (select count(*) = 2 and bool_and(ordinary_amount = 4500 and commissions_amount = 0 and pay_mode = 'fijo')
            from public.payroll_lines where staff_id = 'e4000000-0000-4000-8000-000000000004');
end $$;

-- ───────────── 10. Pagos parciales y caja insuficiente.
do $$
declare
  v_line uuid := (select v from ids where k = 'lineA');
  v_net numeric := (select net_amount from public.payroll_lines where id = v_line);
  v_cash uuid := public.open_cash_session('e1000000-0000-4000-8000-000000000001', 100);
  v_hint text;
begin
  perform public.record_payroll_payment(gen_random_uuid(), v_line, 'e3000000-0000-4000-8000-000000000002', 300,
    'e1000000-0000-4000-8000-000000000001', 'TR-P1');
  begin
    perform public.record_payroll_payment(gen_random_uuid(), v_line, 'e3000000-0000-4000-8000-000000000001', 110,
      'e1000000-0000-4000-8000-000000000001');
    raise exception 'pagó sin fondos';
  exception when raise_exception then
    get stacked diagnostics v_hint = pg_exception_hint;
    assert v_hint = 'fondos_insuficientes', sqlerrm;
  end;
  perform public.record_payroll_payment(gen_random_uuid(), v_line, 'e3000000-0000-4000-8000-000000000001', 100,
    'e1000000-0000-4000-8000-000000000001');
  begin
    perform public.record_payroll_payment(gen_random_uuid(), v_line, 'e3000000-0000-4000-8000-000000000002', v_net,
      'e1000000-0000-4000-8000-000000000001', 'TR-P3');
    raise exception 'pagó más del saldo';
  exception when raise_exception then assert sqlerrm not like 'pagó%', sqlerrm; end;
  assert (select sum(amount) from public.payroll_payments where line_id = v_line) = 400;
  -- La planilla con pagos no se anula.
  begin
    perform public.void_payroll((select v from ids where k = 'run1'), 'Prueba');
    raise exception 'anuló con pagos';
  exception when raise_exception then assert sqlerrm not like 'anuló%', sqlerrm; end;
end $$;

-- ───────────── 11. Valoración de inventario y rentabilidad con costo real (no el de fabricación).
do $$
declare
  v jsonb := public.report_profitability(public.clinic_today(), public.clinic_today());
  b jsonb := (select x from jsonb_array_elements(v -> 'products') x where x ->> 'sku' = 'QA-CO-BZ');
  s jsonb := (select x from jsonb_array_elements(v -> 'services') x where x ->> 'name' = 'Podología CO');
begin
  -- Benzatol: vendidas (sin anuladas) 1 (venta 1) + 1 (E, 0 %) = 2 a 250; costo 40 c/u.
  assert (b ->> 'units')::numeric = 2 and (b ->> 'net')::numeric = 500, b::text;
  assert (b ->> 'cost')::numeric = 80 and (b ->> 'margin')::numeric = 420, b::text;
  assert (b ->> 'commissions')::numeric = 50 and (b ->> 'contribution')::numeric = 370, b::text;
  assert (b ->> 'reference_cost')::numeric = 44.18 and (b ->> 'wholesale_price')::numeric = 81.37;
  assert (b ->> 'is_manufactured')::boolean and (b ->> 'current_price')::numeric = 250;
  assert (b ->> 'stock_quantity')::numeric = 18 and (b ->> 'stock_avg_cost')::numeric = 40, b::text;
  assert (s ->> 'category') = 'Podología' and (s ->> 'count')::int = 5, s::text;
  assert (select count(*) from jsonb_array_elements(v -> 'catalog')) = 2;
  -- Costo de referencia: historial; el vigente no se reescribe.
  begin
    update public.item_costs set unit_cost = 1 where item_id = 'e7000000-0000-4000-8000-000000000001';
    raise exception 'reescribió el costo';
  exception when raise_exception then assert sqlerrm like '%historial%', sqlerrm; end;
  insert into public.item_costs (item_id, valid_from, cost_kind, unit_cost) values
    ('e7000000-0000-4000-8000-000000000001', public.clinic_today() + 1, 'fabricacion', 46);
  assert (public.current_item_cost('e7000000-0000-4000-8000-000000000001')).unit_cost = 44.18;
  assert (public.current_item_cost('e7000000-0000-4000-8000-000000000001', public.clinic_today() + 1)).unit_cost = 46;
end $$;

-- ───────────── 11b. Resumen de rentabilidad: margen comercial, costo de inventario, comisiones y resultado.
do $$
declare
  v jsonb := public.report_profitability(public.clinic_today(), public.clinic_today());
  t jsonb := v -> 'summary';
begin
  assert (t ->> 'complete')::boolean and (t ->> 'lines_without_cost')::int = 0, t::text;
  assert (t ->> 'sales_net')::numeric = (t ->> 'products_net')::numeric + (t ->> 'services_net')::numeric, t::text;
  assert (t ->> 'inventory_cost')::numeric = (t ->> 'products_cost')::numeric + (t ->> 'supplies_cost')::numeric, t::text;
  assert (t ->> 'commercial_margin')::numeric = (t ->> 'sales_net')::numeric - (t ->> 'inventory_cost')::numeric, t::text;
  assert (t ->> 'contribution')::numeric = (t ->> 'commercial_margin')::numeric - (t ->> 'commissions')::numeric, t::text;
  assert (t ->> 'final_result')::numeric = (t ->> 'contribution')::numeric - (t ->> 'expenses')::numeric
                                           - (t ->> 'salaries')::numeric, t::text;
  assert (t ->> 'known_margin')::numeric = (t ->> 'commercial_margin')::numeric, t::text;
end $$;

-- Una venta sin costo reconocido (la línea se marca sin costo dentro de un punto de guardado que se deshace):
-- ningún indicador de ganancia se presenta como real.
savepoint sin_costo;
reset role;
do $$
declare
  v_line public.sale_lines;
begin
  select sl.* into v_line from public.sale_lines sl join public.sales s on s.id = sl.sale_id
   where s.status = 'confirmada' and sl.item_id = 'e7000000-0000-4000-8000-000000000001' limit 1;
  perform set_config('app.sale_draft', v_line.sale_id::text, true);
  update public.sale_lines set cost_total = null where id = v_line.id;
  perform set_config('app.sale_draft', '', true);
end $$;
set local role authenticated;
do $$
declare
  v jsonb := public.report_profitability(public.clinic_today(), public.clinic_today());
  t jsonb := v -> 'summary';
  b jsonb := (select x from jsonb_array_elements(v -> 'products') x where x ->> 'sku' = 'QA-CO-BZ');
begin
  assert not (t ->> 'complete')::boolean and (t ->> 'lines_without_cost')::int = 1, t::text;
  assert t -> 'commercial_margin' = 'null'::jsonb and t -> 'contribution' = 'null'::jsonb
         and t -> 'final_result' = 'null'::jsonb, t::text;
  assert (t ->> 'net_without_cost')::numeric = 250, t::text;
  -- Parcial: solo lo que tiene costo (venta neta − venta sin costo − costo reconocido).
  assert (t ->> 'known_margin')::numeric = (t ->> 'sales_net')::numeric - 250 - (t ->> 'inventory_cost')::numeric, t::text;
  assert b -> 'margin' = 'null'::jsonb and b -> 'contribution' = 'null'::jsonb, b::text;
  assert (b ->> 'lines_without_cost')::int = 1 and (b ->> 'net_without_cost')::numeric = 250, b::text;
end $$;
rollback to savepoint sin_costo;
do $$
begin
  assert (public.report_profitability(public.clinic_today(), public.clinic_today()) -> 'summary' ->> 'complete')::boolean;
end $$;

-- ───────────── 11c. Costo de fabricación y de adquisición del mismo producto, con vigencias propias.
do $$
declare
  v_bz constant uuid := 'e7000000-0000-4000-8000-000000000001';
  v_yo constant uuid := 'e7000000-0000-4000-8000-000000000002';
  v jsonb;
  b jsonb;
begin
  -- Mismo producto y misma fecha, distinto origen: permitido; el mismo origen y fecha, no.
  perform public.save_item_cost(v_bz, 'adquisicion', public.clinic_today() + 1, 70, null, 'Compra a tercero');
  begin
    perform public.save_item_cost(v_bz, 'adquisicion', public.clinic_today() + 1, 71);
    raise exception 'duplicó la vigencia';
  exception when raise_exception then assert sqlerrm like 'Ya hay un costo de adquisición%', sqlerrm; end;
  perform public.save_item_cost(v_bz, 'adquisicion', public.clinic_today() + 5, 72);
  -- El principal de un producto de fabricación propia es el de fabricación; cada origen conserva su historial.
  assert (public.current_item_cost(v_bz, public.clinic_today() + 1)).unit_cost = 46;
  assert (public.current_item_cost(v_bz, public.clinic_today() + 1, 'adquisicion')).unit_cost = 70;
  assert (public.current_item_cost(v_bz, public.clinic_today() + 6, 'adquisicion')).unit_cost = 72;
  assert (public.current_item_cost(v_bz, public.clinic_today() + 6, 'fabricacion')).unit_cost = 46;
  assert (public.current_item_cost(v_bz, public.clinic_today(), 'adquisicion')) is null
         or (public.current_item_cost(v_bz, public.clinic_today(), 'adquisicion')).id is null;
  v := public.report_profitability(public.clinic_today() + 1, public.clinic_today() + 1);
  b := (select x from jsonb_array_elements(v -> 'catalog') x where x ->> 'sku' = 'QA-CO-BZ');
  assert (b ->> 'manufacturing_cost')::numeric = 46 and (b ->> 'acquisition_cost')::numeric = 70, b::text;
  assert (b ->> 'reference_cost_kind') = 'fabricacion', b::text;
  -- El costo promedio real del inventario no cambia por registrar costos de referencia.
  assert (b ->> 'stock_avg_cost')::numeric = 40, b::text;
  -- Atomicidad: el costo y la clasificación se guardan juntos o no se guarda ninguno.
  perform public.save_item_cost(v_yo, 'fabricacion', public.clinic_today() + 1, 20, null, null, true);
  assert (select is_manufactured from public.items where id = v_yo);
  assert (public.current_item_cost(v_yo, public.clinic_today() + 1)).cost_kind = 'fabricacion';
  begin
    perform public.save_item_cost(v_yo, 'fabricacion', public.clinic_today() + 1, 21, null, null, false);
    raise exception 'guardó un duplicado';
  exception when raise_exception then assert sqlerrm like 'Ya hay un costo de fabricación%', sqlerrm; end;
  assert (select is_manufactured from public.items where id = v_yo), 'cambió la clasificación sin guardar el costo';
  begin
    perform public.save_item_cost(v_yo, 'fabricacion', public.clinic_today() - 1, 21, null, null, false);
    raise exception 'guardó una vigencia pasada';
  exception when raise_exception then assert sqlerrm like 'Las vigencias se registran%', sqlerrm; end;
  assert (select is_manufactured from public.items where id = v_yo), 'cambió la clasificación con un costo rechazado';
  begin
    perform public.save_item_cost(v_yo, 'otro', public.clinic_today() + 2, 1);
    raise exception 'aceptó un origen inválido';
  exception when raise_exception then assert sqlerrm like 'Indique si el costo%', sqlerrm; end;
  perform public.save_item_cost(v_yo, 'adquisicion', public.clinic_today() + 2, 18, null, null, false);
  assert not (select is_manufactured from public.items where id = v_yo);
  assert (public.current_item_cost(v_yo, public.clinic_today() + 2)).cost_kind = 'adquisicion';
end $$;

-- ───────────── 12. Restricciones: recepción y técnico.
create or replace function pg_temp.denied(p_sql text) returns void language plpgsql as $f$
begin
  execute p_sql;
  raise exception 'permitió: %', p_sql;
exception when insufficient_privilege then null;
end $f$;
do $$
declare
  u text;
begin
  foreach u in array array['00000000-0000-4000-8000-0000000000c3', '00000000-0000-4000-8000-0000000000d4'] loop
    perform set_config('request.jwt.claim.sub', u, true);
    perform pg_temp.denied($q$select public.payroll_preview(public.clinic_today(), public.clinic_today())$q$);
    perform pg_temp.denied($q$select public.approve_payroll(gen_random_uuid(), '{"period_start":"2027-03-01","period_end":"2027-03-15","lines":[{"staff_id":"e4000000-0000-4000-8000-000000000004","days":15}]}')$q$);
    perform pg_temp.denied(format('select * from public.payroll_line_commissions(%L)', (select v from ids where k = 'lineA')));
    perform pg_temp.denied($q$select public.report_profitability(public.clinic_today(), public.clinic_today())$q$);
    perform pg_temp.denied($q$select public.save_item_cost('e7000000-0000-4000-8000-000000000002', 'adquisicion', public.clinic_today() + 3, 1)$q$);
    assert (select count(*) from public.item_costs) = 0, 'costos ocultos';
    assert (select count(*) from public.staff_compensation) = 0, 'salarios ocultos';
    assert (select count(*) from public.commission_rules) = 0, 'reglas ocultas';
    begin
      insert into public.item_costs (item_id, valid_from, cost_kind, unit_cost)
      values ('e7000000-0000-4000-8000-000000000002', public.clinic_today() + 2, 'adquisicion', 1);
      raise exception 'permitió registrar costos';
    exception when insufficient_privilege then null; end;
  end loop;
  perform set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000000a1', true);
end $$;

-- La carga autorizada de costos es exclusiva del proceso con service_role.
do $$
begin
  perform public.admin_import_item_costs('{"item_costs":[]}');
  raise exception 'un usuario ejecutó la carga';
exception when insufficient_privilege then null;
end $$;

reset role;
set local role service_role;
do $$
declare
  v jsonb;
begin
  v := public.admin_import_item_costs(jsonb_build_object('item_costs', jsonb_build_array(
    jsonb_build_object('source_key', 'co:costo:yodo', 'item_sku', 'QA-CO-YO', 'valid_from', public.clinic_today() - 10,
                       'cost_kind', 'adquisicion', 'unit_cost', 30, 'is_manufactured', false),
    jsonb_build_object('source_key', 'co:costo:nada', 'item_sku', 'NO-EXISTE', 'valid_from', public.clinic_today(),
                       'cost_kind', 'fabricacion', 'unit_cost', 1))));
  assert (v -> 'item_costs' ->> 'upserted')::int = 1 and (v -> 'item_costs' ->> 'missing_item')::int = 1, v::text;
  -- Repetir la carga no duplica.
  v := public.admin_import_item_costs(jsonb_build_object('item_costs', jsonb_build_array(
    jsonb_build_object('source_key', 'co:costo:yodo', 'item_sku', 'QA-CO-YO', 'valid_from', public.clinic_today() - 10,
                       'cost_kind', 'adquisicion', 'unit_cost', 30))));
  assert (select count(*) from public.item_costs where source_key = 'co:costo:yodo') = 1;
end $$;

rollback;
