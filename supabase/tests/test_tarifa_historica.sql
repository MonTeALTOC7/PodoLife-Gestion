-- Cobro posterior cuando la tarifa del servicio cambió entre la atención y el cobro. Datos ficticios.
-- El historial de vigencias (inmutable una vez iniciado) permite recuperar la tarifa del día de la
-- atención; la app la sugiere como precio. La venta y la comisión se reconocen en la fecha del
-- cobro, sobre el precio cobrado, y quedan ligadas a la atención original.
begin;

insert into auth.users (id, email) values ('00000000-0000-4000-8000-0000000000b1', 'admin@ejemplo.test');
insert into public.app_admins (user_id) values ('00000000-0000-4000-8000-0000000000b1');

select set_config('app.importing', 'on', true);
insert into public.branches (id, code, name) values ('91000000-0000-4000-8000-000000000001', 'QA-TH', 'Tarifa histórica QA');
insert into public.payment_methods (id, code, name, kind, requires_reference) values
  ('93000000-0000-4000-8000-000000000001', 'QA-TH-EF', 'Efectivo TH', 'efectivo', false);
insert into public.staff_members (id, full_name, is_technician) values
  ('94000000-0000-4000-8000-000000000001', 'Técnica TH', true);
insert into public.services (id, name, duration_minutes) values ('95000000-0000-4000-8000-000000000001', 'Servicio TH', 45);
-- Tarifa ficticia de 500 hasta ayer; sube a 650 desde hoy.
insert into public.service_prices (service_id, valid_from, price) values
  ('95000000-0000-4000-8000-000000000001', public.clinic_today() - 400, 500),
  ('95000000-0000-4000-8000-000000000001', public.clinic_today(), 650);
insert into public.commission_rules (id, name, applies_to, rate, valid_from, is_active) values
  ('96000000-0000-4000-8000-000000000001', 'Servicios TH', 'servicio', 0.10, public.clinic_today() - 400, true);
insert into public.patients (id, full_name) values ('98000000-0000-4000-8000-000000000001', 'Paciente TH');
select set_config('app.importing', 'off', true);

-- Atenciones ficticias finalizadas: hace 3 días (tarifa 500) y hace 500 días (antes de la primera tarifa).
create temporary table appt (k text primary key, id uuid, starts_at timestamptz) on commit drop;
insert into appt values
  ('reciente', '99000000-0000-4000-8000-000000000001', ((public.clinic_today() - 3)   + time '09:00') at time zone 'America/Managua'),
  ('sin_tarifa', '99000000-0000-4000-8000-000000000002', ((public.clinic_today() - 500) + time '10:00') at time zone 'America/Managua');
insert into public.appointments (id, branch_id, staff_id, patient_id, service_id, starts_at, ends_at, status)
select a.id, '91000000-0000-4000-8000-000000000001', '94000000-0000-4000-8000-000000000001',
       '98000000-0000-4000-8000-000000000001', '95000000-0000-4000-8000-000000000001',
       a.starts_at, a.starts_at + interval '45 minutes', 'finalizada'
from appt a;
grant select on appt to authenticated;

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000b1';

do $$
declare
  v_service uuid := '95000000-0000-4000-8000-000000000001';
  v_appt uuid := (select id from appt where k = 'reciente');
  v_day date := ((select starts_at from appt where k = 'reciente') at time zone 'America/Managua')::date;
  v_old_day date := ((select starts_at from appt where k = 'sin_tarifa') at time zone 'America/Managua')::date;
  v_historic numeric;
  v_cash uuid;
  v_sale uuid;
  v_msg text;
  v_payload jsonb;
  r record;
begin
  -- 1) Tarifa del día de la atención, con la misma consulta que la app (historial de vigencias).
  select price into v_historic from public.service_prices
  where service_id = v_service and valid_from <= v_day order by valid_from desc limit 1;
  assert v_historic = 500, 'tarifa histórica: ' || coalesce(v_historic::text, '∅');
  assert public.current_service_price(v_service, v_day) = 500, 'precio vigente en la fecha de la atención';
  assert public.current_service_price(v_service, public.clinic_today()) = 650, 'precio vigente hoy';
  -- Sin vigencia que cubra la fecha: no hay referencia confiable (la app advierte antes de cobrar).
  assert not exists (select 1 from public.service_prices where service_id = v_service and valid_from <= v_old_day),
    'la atención antigua es anterior a la primera tarifa';

  -- 2) El historial no se puede reescribir: la referencia es confiable.
  begin
    update public.service_prices set price = 999
    where service_id = v_service and valid_from = public.clinic_today() - 400;
    raise exception 'debió proteger la vigencia pasada';
  exception when raise_exception then
    get stacked diagnostics v_msg = message_text;
    assert v_msg like '%forma parte del historial%', 'vigencia pasada: ' || v_msg;
  end;

  -- 3) Cobro hoy de la atención de hace 3 días, al precio histórico sugerido.
  v_cash := public.open_cash_session('91000000-0000-4000-8000-000000000001', 0);
  v_payload := jsonb_build_object(
    'branch_id', '91000000-0000-4000-8000-000000000001', 'appointment_id', v_appt,
    'lines', jsonb_build_array(jsonb_build_object('kind', 'servicio', 'service_id', v_service,
      'staff_id', '94000000-0000-4000-8000-000000000001', 'quantity', 1, 'unit_price', v_historic)),
    'payments', jsonb_build_array(jsonb_build_object('payment_method_id', '93000000-0000-4000-8000-000000000001',
      'amount', v_historic, 'tendered', v_historic)));
  v_sale := public.confirm_sale('9a000000-0000-4000-8000-000000000001', v_payload);

  assert (select business_date from public.sales where id = v_sale) = public.clinic_today(), 'venta en la fecha del cobro';
  assert (select total from public.sales where id = v_sale) = 500, 'total al precio histórico';
  select unit_price, catalog_price into r from public.sale_lines where sale_id = v_sale;
  assert r.unit_price = 500, 'precio cobrado: ' || r.unit_price;
  assert r.catalog_price = 650, 'la tarifa de hoy queda como referencia: ' || r.catalog_price;

  -- 4) Comisión: reconocida en la fecha del cobro, sobre el precio cobrado, ligada a la atención.
  select * into r from public.commission_entries where sale_id = v_sale;
  assert r.business_date = public.clinic_today(), 'comisión en la fecha del cobro';
  assert r.base_amount = 500 and r.amount = 50, 'base y monto: ' || r.base_amount || ' / ' || r.amount;
  assert (select appointment_id from public.sales where id = r.sale_id) = v_appt, 'vínculo con la atención original';
  assert (select count(*) from public.report_commissions(v_day, v_day, null) x where x.sale_id = v_sale) = 0,
    'no se reconoce en la fecha de la atención';
  select * into r from public.report_commissions(public.clinic_today(), public.clinic_today(), null) x
  where x.sale_id = v_sale;
  assert r.business_date = public.clinic_today() and r.base_amount = 500 and r.amount = 50, 'reporte de comisiones';

  -- 5) La atención sin tarifa histórica se cobra con el precio revisado (ajuste autorizado).
  v_sale := public.confirm_sale('9a000000-0000-4000-8000-000000000002', jsonb_set(jsonb_set(jsonb_set(
    v_payload, '{appointment_id}', to_jsonb((select id from appt where k = 'sin_tarifa'))),
    '{lines,0,unit_price}', '450'), '{payments,0}',
    jsonb_build_object('payment_method_id', '93000000-0000-4000-8000-000000000001', 'amount', 450, 'tendered', 450)));
  select unit_price, catalog_price into r from public.sale_lines where sale_id = v_sale;
  assert r.unit_price = 450 and r.catalog_price = 650, 'precio revisado: ' || r.unit_price;
  assert (select base_amount from public.commission_entries where sale_id = v_sale) = 450, 'comisión sobre lo cobrado';

  -- Caja: 500 + 450 en efectivo.
  assert (public.cash_session_summary(v_cash) ->> 'expected_cash')::numeric = 950,
    'efectivo esperado: ' || (public.cash_session_summary(v_cash) ->> 'expected_cash');
end $$;

rollback;
