-- Fase 3: inventario, ventas, comisiones, anulaciones, reportes y permisos. Datos ficticios.
begin;

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000000a1', 'admin@ejemplo.test'),
  ('00000000-0000-4000-8000-0000000000b2', 'otro@ejemplo.test');
insert into public.app_admins (user_id) values ('00000000-0000-4000-8000-0000000000a1');

-- Catálogo ficticio (como la carga inicial: precios y reglas con vigencia pasada).
select set_config('app.importing', 'on', true);
insert into public.branches (id, code, name) values ('61000000-0000-4000-8000-000000000001', 'QA-CENTRO', 'Centro QA');
insert into public.warehouses (id, branch_id, code, name, purpose) values
  ('62000000-0000-4000-8000-000000000001', '61000000-0000-4000-8000-000000000001', 'QA-VITRINA', 'Vitrina QA', 'venta'),
  ('62000000-0000-4000-8000-000000000002', '61000000-0000-4000-8000-000000000001', 'QA-BODEGA', 'Bodega QA', 'general'),
  ('62000000-0000-4000-8000-000000000003', '61000000-0000-4000-8000-000000000001', 'QA-CLINICO', 'Clínico QA', 'clinico');
insert into public.payment_methods (id, code, name, kind, requires_reference) values
  ('63000000-0000-4000-8000-000000000001', 'QA-EF', 'Efectivo QA', 'efectivo', false),
  ('63000000-0000-4000-8000-000000000002', 'QA-TJ', 'Tarjeta QA', 'tarjeta', true);
insert into public.staff_members (id, full_name, is_technician) values
  ('64000000-0000-4000-8000-000000000001', 'Técnica QA', true),
  ('64000000-0000-4000-8000-000000000002', 'Recepción QA', false);
insert into public.services (id, name, duration_minutes) values ('65000000-0000-4000-8000-000000000001', 'Podología QA', 45);
insert into public.service_prices (service_id, valid_from, price) values
  ('65000000-0000-4000-8000-000000000001', public.clinic_today() - 30, 580);
insert into public.items (id, name, sku, kind, min_stock, tracks_lots) values
  ('66000000-0000-4000-8000-000000000001', 'Crema QA', 'QA-CREMA', 'producto', 5, false),
  ('66000000-0000-4000-8000-000000000002', 'Talco QA', 'QA-TALCO', 'producto', null, false),
  ('66000000-0000-4000-8000-000000000003', 'Guantes QA', 'QA-GUANTES', 'suministro', 10, false),
  ('66000000-0000-4000-8000-000000000004', 'Yodo QA', 'QA-YODO', 'producto', null, true),
  ('66000000-0000-4000-8000-000000000005', 'Sin precio QA', 'QA-SINPRECIO', 'producto', null, false);
insert into public.item_prices (item_id, valid_from, sale_price) values
  ('66000000-0000-4000-8000-000000000001', public.clinic_today() - 30, 200),
  ('66000000-0000-4000-8000-000000000002', public.clinic_today() - 30, 150),
  ('66000000-0000-4000-8000-000000000004', public.clinic_today() - 30, 160);
-- Reglas: técnica en servicio 40 %, productos general 20 %, equipo 4 % INACTIVA (no debe devengarse),
-- y una regla de productos INACTIVA de la recepción que tampoco debe usarse.
insert into public.commission_rules (id, name, applies_to, rate, service_id, staff_id, valid_from, is_active) values
  ('67000000-0000-4000-8000-000000000001', 'Servicio técnica QA', 'servicio', 0.40, null,
   '64000000-0000-4000-8000-000000000001', public.clinic_today() - 30, true),
  ('67000000-0000-4000-8000-000000000002', 'Productos QA', 'producto', 0.20, null, null, public.clinic_today() - 30, true),
  ('67000000-0000-4000-8000-000000000003', 'Equipo QA', 'equipo', 0.04, null, null, public.clinic_today() - 30, false),
  ('67000000-0000-4000-8000-000000000004', 'Recepción inactiva QA', 'producto', 0.50, null,
   '64000000-0000-4000-8000-000000000002', public.clinic_today() - 30, false);
insert into public.patients (id, full_name) values ('68000000-0000-4000-8000-000000000001', 'Paciente QA');
select set_config('app.importing', 'off', true);

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000a1';

-- ───────────────────────────── Inventario
do $$
declare
  v_doc uuid;
  v_hint text;
begin
  -- Apertura por conteo: con costo verificable (crema) y sin costo (talco).
  v_doc := public.post_inventory_document('69000000-0000-4000-8000-000000000001', 'apertura',
    '62000000-0000-4000-8000-000000000001',
    '[{"item_id":"66000000-0000-4000-8000-000000000001","quantity":10,"unit_cost":100},
      {"item_id":"66000000-0000-4000-8000-000000000002","quantity":4}]');
  assert (select number from public.inventory_documents where id = v_doc) = 'INV-000001', 'numeración';
  assert (select quantity from public.stock_balances where item_id = '66000000-0000-4000-8000-000000000001') = 10;
  assert (select cost_status from public.stock_balances where item_id = '66000000-0000-4000-8000-000000000002') = 'pendiente',
    'sin costo verificable: pendiente';
  -- Reintento idéntico: mismo documento; con otro contenido: rechazo.
  assert public.post_inventory_document('69000000-0000-4000-8000-000000000001', 'apertura',
    '62000000-0000-4000-8000-000000000001',
    '[{"item_id":"66000000-0000-4000-8000-000000000001","quantity":10,"unit_cost":100},
      {"item_id":"66000000-0000-4000-8000-000000000002","quantity":4}]') = v_doc, 'idempotencia';
  begin
    perform public.post_inventory_document('69000000-0000-4000-8000-000000000001', 'apertura',
      '62000000-0000-4000-8000-000000000001', '[{"item_id":"66000000-0000-4000-8000-000000000001","quantity":11}]');
    raise exception 'debió rechazar contenido distinto';
  exception when raise_exception then
    get stacked diagnostics v_hint = pg_exception_hint;
    assert v_hint = 'solicitud_distinta', 'hint ' || coalesce(v_hint, 'null');
  end;
  -- Segunda apertura del mismo artículo y almacén: rechazada (se usa ajuste por conteo).
  begin
    perform public.post_inventory_document('69000000-0000-4000-8000-000000000002', 'apertura',
      '62000000-0000-4000-8000-000000000001', '[{"item_id":"66000000-0000-4000-8000-000000000001","quantity":3}]');
    raise exception 'debió rechazar segunda apertura';
  exception when raise_exception then null;
  end;
  -- Entrada con costo: promedio ponderado (10 × 100 + 10 × 130) / 20 = 115.
  perform public.post_inventory_document('69000000-0000-4000-8000-000000000003', 'entrada',
    '62000000-0000-4000-8000-000000000001', '[{"item_id":"66000000-0000-4000-8000-000000000001","quantity":10,"unit_cost":130}]',
    p_reference => 'FAC-123');
  assert (select avg_unit_cost from public.stock_balances where item_id = '66000000-0000-4000-8000-000000000001'
           and warehouse_id = '62000000-0000-4000-8000-000000000001') = 115, 'costo promedio ponderado';
  -- Un suministro no entra a un almacén de venta; un producto no entra a uno clínico; el consumo es de suministros.
  begin
    perform public.post_inventory_document('69000000-0000-4000-8000-000000000004', 'entrada',
      '62000000-0000-4000-8000-000000000001', '[{"item_id":"66000000-0000-4000-8000-000000000003","quantity":5}]');
    raise exception 'debió rechazar suministro en vitrina';
  exception when raise_exception then null;
  end;
  begin
    perform public.post_inventory_document('69000000-0000-4000-8000-000000000005', 'entrada',
      '62000000-0000-4000-8000-000000000003', '[{"item_id":"66000000-0000-4000-8000-000000000001","quantity":5}]');
    raise exception 'debió rechazar producto en almacén clínico';
  exception when raise_exception then null;
  end;
  perform public.post_inventory_document('69000000-0000-4000-8000-000000000006', 'entrada',
    '62000000-0000-4000-8000-000000000003', '[{"item_id":"66000000-0000-4000-8000-000000000003","quantity":50,"unit_cost":4}]');
  perform public.post_inventory_document('69000000-0000-4000-8000-000000000007', 'consumo',
    '62000000-0000-4000-8000-000000000003', '[{"item_id":"66000000-0000-4000-8000-000000000003","quantity":8}]');
  assert (select quantity from public.stock_balances where item_id = '66000000-0000-4000-8000-000000000003') = 42, 'consumo';
  -- Salida mayor que la existencia: rechazada sin tocar nada.
  begin
    perform public.post_inventory_document('69000000-0000-4000-8000-000000000008', 'merma',
      '62000000-0000-4000-8000-000000000003', '[{"item_id":"66000000-0000-4000-8000-000000000003","quantity":43}]',
      p_subtype => 'danado', p_reason => 'Caja mojada');
    raise exception 'debió rechazar existencia insuficiente';
  exception when raise_exception then
    get stacked diagnostics v_hint = pg_exception_hint;
    assert v_hint = 'inventario_insuficiente', 'hint insuficiente';
  end;
  assert (select quantity from public.stock_balances where item_id = '66000000-0000-4000-8000-000000000003') = 42, 'sin cambios';
  -- Merma y ajustes exigen motivo.
  begin
    perform public.post_inventory_document('69000000-0000-4000-8000-000000000009', 'merma',
      '62000000-0000-4000-8000-000000000003', '[{"item_id":"66000000-0000-4000-8000-000000000003","quantity":1}]',
      p_subtype => 'vencido');
    raise exception 'debió exigir motivo';
  exception when raise_exception then null;
  end;
  perform public.post_inventory_document('69000000-0000-4000-8000-00000000000a', 'merma',
    '62000000-0000-4000-8000-000000000003', '[{"item_id":"66000000-0000-4000-8000-000000000003","quantity":2}]',
    p_subtype => 'vencido', p_reason => 'Lote vencido');
  -- Ajuste por conteo físico: contado 35 → diferencia −5 registrada.
  perform public.post_inventory_document('69000000-0000-4000-8000-00000000000b', 'ajuste',
    '62000000-0000-4000-8000-000000000003', '[{"item_id":"66000000-0000-4000-8000-000000000003","counted":35}]',
    p_subtype => 'conteo', p_reason => 'Conteo mensual');
  assert (select quantity from public.stock_balances where item_id = '66000000-0000-4000-8000-000000000003') = 35, 'conteo';
  assert (select quantity from public.inventory_movements m join public.inventory_documents d on d.id = m.document_id
           where d.client_request_id = '69000000-0000-4000-8000-00000000000b') = -5, 'diferencia del conteo';
  -- Transferencia: salida y entrada al mismo costo en un solo documento.
  v_doc := public.post_inventory_document('69000000-0000-4000-8000-00000000000c', 'transferencia',
    '62000000-0000-4000-8000-000000000001', '[{"item_id":"66000000-0000-4000-8000-000000000001","quantity":5}]',
    p_target_warehouse_id => '62000000-0000-4000-8000-000000000002');
  assert (select count(*) from public.inventory_movements where document_id = v_doc) = 2, 'dos movimientos';
  assert (select sum(quantity) from public.inventory_movements where document_id = v_doc) = 0, 'transferencia neutra';
  assert (select avg_unit_cost from public.stock_balances where item_id = '66000000-0000-4000-8000-000000000001'
           and warehouse_id = '62000000-0000-4000-8000-000000000002') = 115, 'el destino conserva el costo';
  assert (select quantity from public.stock_balances where item_id = '66000000-0000-4000-8000-000000000001'
           and warehouse_id = '62000000-0000-4000-8000-000000000001') = 15, 'origen 15';
  -- Lotes (backend): entrada por lotes y salida FEFO.
  perform public.post_inventory_document('69000000-0000-4000-8000-00000000000d', 'entrada',
    '62000000-0000-4000-8000-000000000001',
    format('[{"item_id":"66000000-0000-4000-8000-000000000004","quantity":3,"lot_code":"L-B","expires_on":"%s","unit_cost":50},
             {"item_id":"66000000-0000-4000-8000-000000000004","quantity":3,"lot_code":"L-A","expires_on":"%s","unit_cost":50}]',
           public.clinic_today() + 200, public.clinic_today() + 100)::jsonb);
  perform public.post_inventory_document('69000000-0000-4000-8000-00000000000e', 'salida',
    '62000000-0000-4000-8000-000000000001', '[{"item_id":"66000000-0000-4000-8000-000000000004","quantity":4}]',
    p_reason => 'Muestra para revisión');
  assert (select lb.quantity from public.stock_lot_balances lb join public.stock_lots l on l.id = lb.lot_id
           where l.lot_code = 'L-A') = 0, 'FEFO agota primero el lote que vence antes';
  assert (select lb.quantity from public.stock_lot_balances lb join public.stock_lots l on l.id = lb.lot_id
           where l.lot_code = 'L-B') = 2, 'FEFO';
end $$;

-- Los movimientos y documentos son inmutables y las tablas no se escriben directamente.
do $$ begin
  update public.inventory_movements set quantity = 1;
  raise exception 'debió impedir la escritura directa';
exception when insufficient_privilege then null;
end $$;
do $$ begin
  insert into public.stock_balances (warehouse_id, item_id, quantity)
  values ('62000000-0000-4000-8000-000000000002', '66000000-0000-4000-8000-000000000002', 99);
  raise exception 'debió impedir crear existencias sin movimiento';
exception when insufficient_privilege then null;
end $$;

-- ───────────────────────────── Ventas
do $$
declare
  v_sale uuid;
  v_hint text;
  v_req jsonb := '{
    "branch_id":"61000000-0000-4000-8000-000000000001","warehouse_id":"62000000-0000-4000-8000-000000000001",
    "patient_id":"68000000-0000-4000-8000-000000000001","discount_reason":"Cliente frecuente",
    "lines":[
      {"kind":"servicio","service_id":"65000000-0000-4000-8000-000000000001","staff_id":"64000000-0000-4000-8000-000000000001","quantity":1,"unit_price":600},
      {"kind":"producto","item_id":"66000000-0000-4000-8000-000000000001","staff_id":"64000000-0000-4000-8000-000000000002","quantity":2,"unit_price":200,"discount":40},
      {"kind":"producto","item_id":"66000000-0000-4000-8000-000000000004","quantity":1,"unit_price":160}],
    "payments":[
      {"payment_method_id":"63000000-0000-4000-8000-000000000001","amount":500,"tendered":1000},
      {"payment_method_id":"63000000-0000-4000-8000-000000000002","amount":620,"reference":"AUT-1"}]}';
begin
  -- Desde la fase 4 el efectivo exige caja abierta.
  if to_regclass('public.cash_sessions') is not null then
    execute 'select public.open_cash_session($1, 0)' using '61000000-0000-4000-8000-000000000001'::uuid;
  end if;
  v_sale := public.confirm_sale('6a000000-0000-4000-8000-000000000001', v_req);
  assert (select number from public.sales where id = v_sale) = 'V-000001', 'número de venta';
  assert (select (subtotal, discount_total, total, paid_total, change_total) from public.sales where id = v_sale)
         = (1160.00, 40.00, 1120.00, 1120.00, 500.00)::record, 'totales y vuelto';
  assert (select catalog_price from public.sale_lines where sale_id = v_sale and line_no = 1) = 580, 'tarifa de catálogo';
  assert (select unit_price from public.sale_lines where sale_id = v_sale and line_no = 1) = 600, 'precio efectivo';
  assert (select cost_total from public.sale_lines where sale_id = v_sale and line_no = 2) = 230, 'costo 2 × 115';
  assert (select cost_total from public.sale_lines where sale_id = v_sale and line_no = 3) = 50, 'costo del lote FEFO';
  assert (select lb.quantity from public.stock_lot_balances lb join public.stock_lots l on l.id = lb.lot_id
           where l.lot_code = 'L-B') = 1, 'venta por FEFO';
  assert (select quantity from public.stock_balances where item_id = '66000000-0000-4000-8000-000000000001'
           and warehouse_id = '62000000-0000-4000-8000-000000000001') = 13, 'salida de inventario';
  -- Comisiones: técnica 40 % de 600; recepción con regla de productos general 20 % de 360 (su regla
  -- individual está inactiva y no se usa); sin vendedor no hay comisión; equipo inactiva no se devenga.
  assert (select amount from public.commission_entries where staff_id = '64000000-0000-4000-8000-000000000001') = 240, 'comisión servicio';
  assert (select (rate, base_amount, amount) from public.commission_entries
           where staff_id = '64000000-0000-4000-8000-000000000002') = (0.200000, 360.00, 72.00)::record, 'comisión producto';
  assert (select rule_id from public.commission_entries where staff_id = '64000000-0000-4000-8000-000000000002')
         = '67000000-0000-4000-8000-000000000002', 'no se activa la regla inactiva';
  assert (select count(*) from public.commission_entries where sale_id = v_sale) = 2, 'sin comisión de equipo ni sin vendedor';

  -- Doble clic / reintento: misma venta, sin duplicar inventario ni número.
  assert public.confirm_sale('6a000000-0000-4000-8000-000000000001', v_req) = v_sale, 'idempotente';
  assert (select count(*) from public.sales) = 1, 'una sola venta';
  begin
    perform public.confirm_sale('6a000000-0000-4000-8000-000000000001', jsonb_set(v_req, '{notes}', '"otra"'));
    raise exception 'debió rechazar contenido distinto';
  exception when raise_exception then
    get stacked diagnostics v_hint = pg_exception_hint;
    assert v_hint = 'solicitud_distinta', 'solicitud distinta';
  end;

  -- Precio desactualizado en el carrito: rechazo explícito.
  begin
    perform public.confirm_sale('6a000000-0000-4000-8000-000000000002', '{
      "branch_id":"61000000-0000-4000-8000-000000000001","warehouse_id":"62000000-0000-4000-8000-000000000001",
      "lines":[{"kind":"producto","item_id":"66000000-0000-4000-8000-000000000001","quantity":1,"unit_price":180}],
      "payments":[{"payment_method_id":"63000000-0000-4000-8000-000000000001","amount":180}]}');
    raise exception 'debió rechazar precio distinto';
  exception when raise_exception then
    get stacked diagnostics v_hint = pg_exception_hint;
    assert v_hint = 'venta_precio', 'venta_precio';
  end;
  -- Inventario insuficiente: la venta completa se revierte (ni número, ni pagos, ni comisiones).
  begin
    perform public.confirm_sale('6a000000-0000-4000-8000-000000000003', '{
      "branch_id":"61000000-0000-4000-8000-000000000001","warehouse_id":"62000000-0000-4000-8000-000000000001",
      "lines":[{"kind":"servicio","service_id":"65000000-0000-4000-8000-000000000001","staff_id":"64000000-0000-4000-8000-000000000001","quantity":1,"unit_price":580},
               {"kind":"producto","item_id":"66000000-0000-4000-8000-000000000002","quantity":5,"unit_price":150}],
      "payments":[{"payment_method_id":"63000000-0000-4000-8000-000000000001","amount":1330}]}');
    raise exception 'debió rechazar inventario insuficiente';
  exception when raise_exception then
    get stacked diagnostics v_hint = pg_exception_hint;
    assert v_hint = 'inventario_insuficiente', 'insuficiente';
  end;
  assert (select count(*) from public.sales) = 1 and (select count(*) from public.commission_entries) = 2, 'reversión total';
  -- Pagos que no cubren el total, producto sin precio, servicio sin técnico, descuento sin motivo,
  -- tarjeta sin referencia: rechazados.
  begin
    perform public.confirm_sale('6a000000-0000-4000-8000-000000000004', '{
      "branch_id":"61000000-0000-4000-8000-000000000001","warehouse_id":"62000000-0000-4000-8000-000000000001",
      "lines":[{"kind":"producto","item_id":"66000000-0000-4000-8000-000000000001","quantity":1,"unit_price":200}],
      "payments":[{"payment_method_id":"63000000-0000-4000-8000-000000000001","amount":150}]}');
    raise exception 'debió rechazar pago incompleto';
  exception when raise_exception then
    get stacked diagnostics v_hint = pg_exception_hint;
    assert v_hint = 'venta_pagos', 'pagos';
  end;
  begin
    perform public.confirm_sale('6a000000-0000-4000-8000-000000000005', '{
      "branch_id":"61000000-0000-4000-8000-000000000001","warehouse_id":"62000000-0000-4000-8000-000000000001",
      "lines":[{"kind":"producto","item_id":"66000000-0000-4000-8000-000000000005","quantity":1,"unit_price":10}],
      "payments":[{"payment_method_id":"63000000-0000-4000-8000-000000000001","amount":10}]}');
    raise exception 'debió rechazar producto sin precio';
  exception when raise_exception then null;
  end;
  begin
    perform public.confirm_sale('6a000000-0000-4000-8000-000000000006', '{
      "branch_id":"61000000-0000-4000-8000-000000000001",
      "lines":[{"kind":"servicio","service_id":"65000000-0000-4000-8000-000000000001","quantity":1,"unit_price":580}],
      "payments":[{"payment_method_id":"63000000-0000-4000-8000-000000000001","amount":580}]}');
    raise exception 'debió exigir técnico';
  exception when raise_exception then null;
  end;
  begin
    perform public.confirm_sale('6a000000-0000-4000-8000-000000000007', '{
      "branch_id":"61000000-0000-4000-8000-000000000001",
      "lines":[{"kind":"servicio","service_id":"65000000-0000-4000-8000-000000000001","staff_id":"64000000-0000-4000-8000-000000000001","quantity":1,"unit_price":580,"discount":80}],
      "payments":[{"payment_method_id":"63000000-0000-4000-8000-000000000001","amount":500}]}');
    raise exception 'debió exigir motivo del descuento';
  exception when raise_exception then null;
  end;
  begin
    perform public.confirm_sale('6a000000-0000-4000-8000-000000000008', '{
      "branch_id":"61000000-0000-4000-8000-000000000001",
      "lines":[{"kind":"servicio","service_id":"65000000-0000-4000-8000-000000000001","staff_id":"64000000-0000-4000-8000-000000000001","quantity":1,"unit_price":580}],
      "payments":[{"payment_method_id":"63000000-0000-4000-8000-000000000002","amount":580}]}');
    raise exception 'debió exigir referencia';
  exception when raise_exception then null;
  end;
  -- Los números de venta no tienen saltos tras los rechazos.
  v_sale := public.confirm_sale('6a000000-0000-4000-8000-000000000009', '{
    "branch_id":"61000000-0000-4000-8000-000000000001",
    "lines":[{"kind":"servicio","service_id":"65000000-0000-4000-8000-000000000001","staff_id":"64000000-0000-4000-8000-000000000001","quantity":1,"unit_price":580}],
    "payments":[{"payment_method_id":"63000000-0000-4000-8000-000000000001","amount":580}]}');
  assert (select number from public.sales where id = v_sale) = 'V-000002', 'numeración sin saltos';
end $$;

-- Una venta confirmada no se edita ni se elimina directamente.
do $$ begin
  update public.sales set total = 1;
  raise exception 'debió impedir la edición';
exception when insufficient_privilege then null;
end $$;

-- ───────────────────────────── Anulación
do $$
declare
  v_sale uuid := (select id from public.sales where number = 'V-000001');
begin
  begin
    perform public.void_sale(v_sale, 'no');
    raise exception 'debió exigir motivo';
  exception when raise_exception then null;
  end;
  perform public.void_sale(v_sale, 'Error de digitación');
  assert (select status from public.sales where id = v_sale) = 'anulada', 'anulada';
  assert (select quantity from public.stock_balances where item_id = '66000000-0000-4000-8000-000000000001'
           and warehouse_id = '62000000-0000-4000-8000-000000000001') = 15, 'reingreso';
  assert (select avg_unit_cost from public.stock_balances where item_id = '66000000-0000-4000-8000-000000000001'
           and warehouse_id = '62000000-0000-4000-8000-000000000001') = 115, 'reingreso al mismo costo';
  assert (select lb.quantity from public.stock_lot_balances lb join public.stock_lots l on l.id = lb.lot_id
           where l.lot_code = 'L-B') = 2, 'reingreso al mismo lote';
  assert (select sum(amount) from public.commission_entries where sale_id = v_sale) = 0, 'comisiones revertidas';
  assert (select count(*) from public.commission_entries where sale_id = v_sale and entry_type = 'reversa') = 2, 'contramovimientos';
  -- Anular otra vez: idempotente, sin duplicar reversas.
  perform public.void_sale(v_sale, 'Error de digitación');
  assert (select count(*) from public.commission_entries where sale_id = v_sale) = 4, 'sin reversas duplicadas';
  assert (select count(*) from public.inventory_documents where sale_id = v_sale) = 2, 'un solo reingreso';
end $$;

-- ───────────────────────────── Cambio de precio: las ventas confirmadas conservan su precio.
do $$
declare
  v_sale uuid;
begin
  v_sale := public.confirm_sale('6a000000-0000-4000-8000-00000000000a', '{
    "branch_id":"61000000-0000-4000-8000-000000000001","warehouse_id":"62000000-0000-4000-8000-000000000001",
    "lines":[{"kind":"producto","item_id":"66000000-0000-4000-8000-000000000002","quantity":1,"unit_price":150}],
    "payments":[{"payment_method_id":"63000000-0000-4000-8000-000000000001","amount":150}]}');
  insert into public.item_prices (item_id, valid_from, sale_price)
  values ('66000000-0000-4000-8000-000000000002', public.clinic_today(), 175);
  assert public.current_item_price('66000000-0000-4000-8000-000000000002') = 175, 'precio nuevo';
  assert (select unit_price from public.sale_lines where sale_id = v_sale) = 150, 'precio congelado';
  assert (select cost_total from public.sale_lines where sale_id = v_sale) is null, 'costo pendiente sin inventar';
end $$;

-- ───────────────────────────── Reportes
do $$
declare
  r jsonb := public.report_sales(public.clinic_today(), public.clinic_today());
  k jsonb;
begin
  assert (r #>> '{summary,operations}')::int = 2, 'confirmadas: ' || r::text;
  assert (r #>> '{summary,net}')::numeric = 730, 'neto';
  assert (r #>> '{summary,voided_operations}')::int = 1 and (r #>> '{summary,voided_total}')::numeric = 1120, 'anuladas aparte';
  assert r #> '{summary,product_cost}' = 'null'::jsonb, 'costo pendiente: sin utilidad';
  assert (select sum((p ->> 'amount')::numeric) from jsonb_array_elements(r -> 'by_payment') p) = 730, 'pagos concilian';
  assert (select count(*) from public.report_stock() where item_name = 'Guantes QA' and quantity = 35) = 1, 'existencia';
  assert (select count(*) from public.report_stock() where item_name = 'Sin precio QA' and not counted) >= 1, 'sin conteo';
  k := public.report_kardex('66000000-0000-4000-8000-000000000001', public.clinic_today(), public.clinic_today(),
                            '62000000-0000-4000-8000-000000000001');
  assert (k ->> 'opening')::numeric = 0 and (k ->> 'closing')::numeric = 15, 'kardex: ' || k::text;
  assert (k ->> 'closing')::numeric = (k ->> 'opening')::numeric + (k ->> 'entries')::numeric - (k ->> 'exits')::numeric,
    'apertura + entradas − salidas = cierre';
  assert (select sum(amount) from public.report_commissions(public.clinic_today(), public.clinic_today())) = 232,
    'comisiones netas (240 + 72 − 312 + 232 de la segunda venta)';
  assert (select units_sold from public.report_rotation(public.clinic_today(), public.clinic_today())
           where item_name = 'Talco QA') = 1, 'rotación';
end $$;

-- ───────────────────────────── Permisos
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000b2';
do $$ begin
  assert (select count(*) from public.sales) = 0, 'otro usuario no ve ventas';
  assert (select count(*) from public.stock_balances) = 0, 'otro usuario no ve existencias';
  begin
    perform public.report_sales(public.clinic_today(), public.clinic_today());
    raise exception 'el reporte financiero exige permiso';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.confirm_sale(gen_random_uuid(), '{"branch_id":"61000000-0000-4000-8000-000000000001","lines":[]}');
    raise exception 'debió rechazar';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.void_sale((select gen_random_uuid()), 'Intento ajeno');
    raise exception 'debió rechazar';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.post_inventory_document(gen_random_uuid(), 'entrada', '62000000-0000-4000-8000-000000000001',
      '[{"item_id":"66000000-0000-4000-8000-000000000001","quantity":1}]');
    raise exception 'debió rechazar';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

do $$
declare
  f text;
begin
  foreach f in array array[
    'public._apply_stock(uuid, uuid, uuid, uuid, numeric, numeric)', 'public._issue_stock(uuid, uuid, uuid, uuid, numeric)',
    'public._resolve_lot(uuid, text, date, boolean)', 'public._next_document_number(text, text)',
    'public.forbid_ledger_change()', 'public.guard_sale_change()', 'public.guard_sale_line_change()',
    'public.guard_commission_entry()'] loop
    assert not has_function_privilege('anon', f, 'execute'), 'anon ' || f;
    assert not has_function_privilege('authenticated', f, 'execute'), 'authenticated ' || f;
  end loop;
  foreach f in array array[
    'public.confirm_sale(uuid, jsonb)', 'public.void_sale(uuid, text)',
    'public.post_inventory_document(uuid, text, uuid, jsonb, uuid, text, text, text, text)',
    'public.report_sales(date, date, uuid)', 'public.report_stock(uuid, uuid)', 'public.report_kardex(uuid, date, date, uuid)'] loop
    assert not has_function_privilege('anon', f, 'execute'), 'anon ' || f;
    assert has_function_privilege('authenticated', f, 'execute'), 'authenticated ' || f;
  end loop;
  assert not exists (
    select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity
  ), 'todas las tablas con RLS';
end $$;

rollback;
