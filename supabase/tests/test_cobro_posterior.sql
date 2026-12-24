-- Cobro posterior de atenciones de días anteriores ("cobrar después"). Datos ficticios.
-- La venta se registra en la fecha efectiva del cobro; la cita conserva su fecha; un solo cobro
-- confirmado por cita; la venta entra en la caja abierta del día del cobro.
begin;

insert into auth.users (id, email) values ('00000000-0000-4000-8000-0000000000a1', 'admin@ejemplo.test');
insert into public.app_admins (user_id) values ('00000000-0000-4000-8000-0000000000a1');

select set_config('app.importing', 'on', true);
insert into public.branches (id, code, name) values ('81000000-0000-4000-8000-000000000001', 'QA-CP', 'Cobro posterior QA');
insert into public.payment_methods (id, code, name, kind, requires_reference) values
  ('83000000-0000-4000-8000-000000000001', 'QA-CP-EF', 'Efectivo CP', 'efectivo', false);
insert into public.staff_members (id, full_name, is_technician) values
  ('84000000-0000-4000-8000-000000000001', 'Técnica CP', true);
insert into public.services (id, name, duration_minutes) values ('85000000-0000-4000-8000-000000000001', 'Servicio CP', 45);
insert into public.service_prices (service_id, valid_from, price) values
  ('85000000-0000-4000-8000-000000000001', public.clinic_today() - 400, 580);
insert into public.patients (id, full_name) values ('88000000-0000-4000-8000-000000000001', 'Paciente CP');
select set_config('app.importing', 'off', true);

-- Atenciones ficticias: ayer finalizada, hace 40 días finalizada, ayer cancelada, ayer no asistió.
create temporary table appt (k text primary key, id uuid, starts_at timestamptz) on commit drop;
insert into appt values
  ('ayer',      '89000000-0000-4000-8000-000000000001', ((public.clinic_today() - 1)  + time '09:00') at time zone 'America/Managua'),
  ('antigua',   '89000000-0000-4000-8000-000000000002', ((public.clinic_today() - 40) + time '10:00') at time zone 'America/Managua'),
  ('cancelada', '89000000-0000-4000-8000-000000000003', ((public.clinic_today() - 1)  + time '11:00') at time zone 'America/Managua'),
  ('ausente',   '89000000-0000-4000-8000-000000000004', ((public.clinic_today() - 1)  + time '12:00') at time zone 'America/Managua');
insert into public.appointments (id, branch_id, staff_id, patient_id, service_id, starts_at, ends_at, status)
select a.id, '81000000-0000-4000-8000-000000000001', '84000000-0000-4000-8000-000000000001',
       '88000000-0000-4000-8000-000000000001', '85000000-0000-4000-8000-000000000001',
       a.starts_at, a.starts_at + interval '45 minutes',
       case a.k when 'cancelada' then 'cancelada' when 'ausente' then 'no_asistio' else 'finalizada' end
from appt a;
grant select on appt to authenticated;

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000a1';

do $$
declare
  v_cash uuid;
  v_sale uuid;
  v_hint text;
  v_ayer uuid := (select id from appt where k = 'ayer');
  v_starts timestamptz := (select starts_at from public.appointments where id = (select id from appt where k = 'ayer'));
  v_pending int;
  v_payload jsonb;
begin
  -- Consulta de pendientes (mismo criterio que la app: finalizadas antes de hoy, sin venta confirmada).
  select count(*) into v_pending
  from public.appointments a
  left join public.sales s on s.appointment_id = a.id and s.status = 'confirmada'
  where a.status = 'finalizada' and s.id is null
    and a.starts_at < (public.clinic_today() + time '00:00') at time zone 'America/Managua';
  assert v_pending = 2, 'dos atenciones finalizadas de días anteriores sin cobrar: ' || v_pending;

  v_cash := public.open_cash_session('81000000-0000-4000-8000-000000000001', 500);
  v_payload := jsonb_build_object(
    'branch_id', '81000000-0000-4000-8000-000000000001', 'appointment_id', v_ayer,
    'lines', jsonb_build_array(jsonb_build_object('kind', 'servicio',
      'service_id', '85000000-0000-4000-8000-000000000001', 'staff_id', '84000000-0000-4000-8000-000000000001',
      'quantity', 1, 'unit_price', 580)),
    'payments', jsonb_build_array(jsonb_build_object('payment_method_id', '83000000-0000-4000-8000-000000000001',
      'amount', 580, 'tendered', 600)));

  -- Cobro al día siguiente.
  v_sale := public.confirm_sale('8a000000-0000-4000-8000-000000000001', v_payload);
  assert (select business_date from public.sales where id = v_sale) = public.clinic_today(),
    'la venta queda en la fecha efectiva del cobro';
  assert (select patient_id from public.sales where id = v_sale) = '88000000-0000-4000-8000-000000000001',
    'la venta toma el paciente de la cita';
  assert (select starts_at from public.appointments where id = v_ayer) = v_starts, 'la cita conserva su fecha';
  assert (select status from public.appointments where id = v_ayer) = 'finalizada', 'la cita sigue finalizada';
  assert (select cash_session_id from public.sales where id = v_sale) = v_cash, 'la venta entra en la caja de hoy';

  -- Idempotencia: el mismo request devuelve la misma venta, sin duplicar.
  assert public.confirm_sale('8a000000-0000-4000-8000-000000000001', v_payload) = v_sale, 'reintento idempotente';
  assert (select count(*) from public.sales where appointment_id = v_ayer) = 1, 'sin ventas duplicadas';

  -- Otro cobro de la misma cita: rechazado.
  begin
    perform public.confirm_sale('8a000000-0000-4000-8000-000000000002', v_payload);
    raise exception 'debió rechazar el segundo cobro';
  exception when raise_exception then
    get stacked diagnostics v_hint = pg_exception_hint;
    assert v_hint = 'cita_cobrada', 'segundo cobro de la cita: ' || coalesce(v_hint, '∅');
  end;

  -- Canceladas e inasistencias de días anteriores siguen sin poder cobrarse.
  begin
    perform public.confirm_sale('8a000000-0000-4000-8000-000000000003',
      v_payload || jsonb_build_object('appointment_id', (select id from appt where k = 'cancelada')));
    raise exception 'debió rechazar la cancelada';
  exception when raise_exception then
    get stacked diagnostics v_hint = message_text;
    assert v_hint like '%cancelada o el paciente no asistió%', 'cancelada: ' || v_hint;
  end;
  begin
    perform public.confirm_sale('8a000000-0000-4000-8000-000000000004',
      v_payload || jsonb_build_object('appointment_id', (select id from appt where k = 'ausente')));
    raise exception 'debió rechazar la inasistencia';
  exception when raise_exception then
    get stacked diagnostics v_hint = message_text;
    assert v_hint like '%cancelada o el paciente no asistió%', 'inasistencia: ' || v_hint;
  end;

  -- Atención antigua (40 días): también se cobra hoy (la tarifa no cambió en ese período).
  v_sale := public.confirm_sale('8a000000-0000-4000-8000-000000000005',
    v_payload || jsonb_build_object('appointment_id', (select id from appt where k = 'antigua')));
  assert (select business_date from public.sales where id = v_sale) = public.clinic_today(), 'antigua: fecha del cobro';

  -- Ya no queda nada pendiente.
  select count(*) into v_pending
  from public.appointments a
  left join public.sales s on s.appointment_id = a.id and s.status = 'confirmada'
  where a.status = 'finalizada' and s.id is null;
  assert v_pending = 0, 'sin pendientes tras cobrar: ' || v_pending;

  -- Conciliación de caja: 500 de fondo + 580 + 580 en efectivo.
  assert (public.cash_session_summary(v_cash) ->> 'expected_cash')::numeric = 1660,
    'efectivo esperado: ' || (public.cash_session_summary(v_cash) ->> 'expected_cash');
  perform public.submit_cash_count(gen_random_uuid(), v_cash, 1660);
  perform public.close_cash_session(v_cash);
  assert (select difference from public.cash_sessions where id = v_cash) = 0, 'caja cuadrada';
end $$;

rollback;
