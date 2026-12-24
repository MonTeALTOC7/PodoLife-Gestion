-- =============================================================================
-- Podo Life Gestión — fondos disponibles, asistencia, frecuencias de planilla y reporte gerencial.
--
-- - Ningún egreso en efectivo puede dejar la caja en negativo. Se comprueba en la base, sobre cada
--   tabla que saca efectivo, con un bloqueo por caja para que dos egresos simultáneos no pasen juntos.
--   No se corrige ni recalcula nada del historial: una caja que ya estaba en negativo solo admite
--   ingresos.
-- - Los movimientos manuales se clasifican (aporte, retiro, traslado, otro). Los anteriores quedan
--   «sin clasificar».
-- - Asistencia: registro que solo agrega; vale la última anotación de cada día.
-- - Planilla: frecuencia del período, bonos y resumen de asistencia. No se automatizan INSS, IR ni
--   otras deducciones legales, ni se descuentan faltas por sí solas.
-- Compatible con la aplicación publicada: las firmas nuevas solo agregan parámetros opcionales.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Fondos en efectivo.
-- ---------------------------------------------------------------------------
create or replace function public._assert_cash_funds(p_session_id uuid, p_amount numeric, p_method_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_available numeric;
begin
  if p_session_id is null
     or (p_method_id is not null
         and not exists (select 1 from public.payment_methods where id = p_method_id and kind = 'efectivo')) then
    return;
  end if;
  -- Un egreso a la vez por caja; el saldo se lee después de obtener el turno.
  perform pg_advisory_xact_lock(hashtextextended('fondos:' || p_session_id::text, 0));
  select s.opening_cash + coalesce((
           select sum(f.amount) from public.cash_flows f
             left join public.payment_methods pm on pm.id = f.payment_method_id
            where f.session_id = s.id and coalesce(pm.kind, 'efectivo') = 'efectivo'), 0)
    into v_available
    from public.cash_sessions s where s.id = p_session_id;
  -- El saldo ya incluye este egreso (disparador posterior).
  if v_available < 0 then
    raise exception 'No hay efectivo suficiente en la caja: disponible C$ %, se necesita C$ %. Déjelo pendiente o páguelo con otro medio.',
      to_char(v_available + p_amount, 'FM999G999G990D00'), to_char(p_amount, 'FM999G999G990D00')
      using errcode = 'P0001', hint = 'fondos_insuficientes';
  end if;
end;
$$;

create or replace function public.guard_cash_funds()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_amount numeric;
  r record;
begin
  if tg_table_name = 'cash_movements' then
    if new.kind = 'egreso' then
      perform public._assert_cash_funds(new.session_id, new.amount, null);
    end if;
  elsif tg_table_name = 'purchase_payments' then
    if new.entry_type = 'pago' then
      perform public._assert_cash_funds(new.cash_session_id, new.amount, new.payment_method_id);
    end if;
  elsif tg_table_name = 'sales' then
    -- Anulación de una venta: se devuelve el efectivo cobrado.
    if old.status = 'confirmada' and new.status = 'anulada' and new.void_cash_session_id is not null then
      for r in select sp.payment_method_id, sum(sp.amount) as amount from public.sale_payments sp
                 join public.payment_methods pm on pm.id = sp.payment_method_id and pm.kind = 'efectivo'
                where sp.sale_id = new.id group by sp.payment_method_id
      loop
        perform public._assert_cash_funds(new.void_cash_session_id, r.amount, r.payment_method_id);
      end loop;
    end if;
  else
    perform public._assert_cash_funds(new.cash_session_id, new.amount, new.payment_method_id);
  end if;
  return null;
end;
$$;

create trigger cash_movements_funds after insert on public.cash_movements
  for each row execute function public.guard_cash_funds();
create trigger expenses_funds after insert on public.expenses
  for each row execute function public.guard_cash_funds();
create trigger purchase_payments_funds after insert on public.purchase_payments
  for each row execute function public.guard_cash_funds();
create trigger payroll_advances_funds after insert on public.payroll_advances
  for each row execute function public.guard_cash_funds();
create trigger payroll_payments_funds after insert on public.payroll_payments
  for each row execute function public.guard_cash_funds();
create trigger sales_funds after update on public.sales
  for each row execute function public.guard_cash_funds();

-- ---------------------------------------------------------------------------
-- Movimientos manuales clasificados e idempotentes.
-- ---------------------------------------------------------------------------
alter table public.cash_movements
  add column category text
  constraint cash_movements_category check (
    category is null
    or (kind = 'ingreso' and category in ('aporte_propietario', 'traslado_entrada', 'otro_ingreso'))
    or (kind = 'egreso' and category in ('retiro_propietario', 'traslado_salida', 'otro_egreso'))
  );

drop function public.record_cash_movement(uuid, uuid, text, numeric, text);
create function public.record_cash_movement(
  p_request_id uuid, p_session_id uuid, p_kind text, p_amount numeric, p_reason text, p_category text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text;
  v_existing public.cash_movements;
  v_id uuid;
begin
  if not public.has_permission('cash.operate') then
    raise exception 'Su usuario no tiene permiso para esta operación.' using errcode = '42501';
  end if;
  -- Aportes y retiros del propietario: solo quien autoriza diferencias de caja.
  if p_category in ('aporte_propietario', 'retiro_propietario') and not public.has_permission('cash.authorize') then
    raise exception 'Solo un administrador registra aportes o retiros del propietario.' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('movimiento:' || p_request_id::text, 0));
  select * into v_existing from public.cash_movements where client_request_id = p_request_id;
  if v_existing.id is not null then
    if (v_existing.session_id, v_existing.kind, v_existing.amount) is distinct from (p_session_id, p_kind, p_amount) then
      raise exception 'El identificador ya se usó para otro movimiento.' using errcode = 'P0001', hint = 'solicitud_distinta';
    end if;
    return v_existing.id;
  end if;
  select status into v_status from public.cash_sessions where id = p_session_id for share;
  if v_status is distinct from 'abierta' then
    raise exception 'La caja no está abierta.' using errcode = 'P0001';
  end if;
  if p_kind not in ('ingreso', 'egreso') then
    raise exception 'Tipo de movimiento no válido.' using errcode = 'P0001';
  end if;
  if p_amount is null or p_amount <= 0 or p_amount <> round(p_amount, 2) then
    raise exception 'Indique un monto válido.' using errcode = 'P0001';
  end if;
  if length(coalesce(trim(p_reason), '')) < 3 then
    raise exception 'Indique el motivo del movimiento.' using errcode = 'P0001';
  end if;
  begin
    insert into public.cash_movements (session_id, kind, amount, reason, client_request_id, category)
    values (p_session_id, p_kind, p_amount, trim(p_reason), p_request_id, p_category)
    returning id into v_id;
  exception when check_violation then
    raise exception 'La clasificación no corresponde al tipo de movimiento.' using errcode = 'P0001';
  end;
  return v_id;
end;
$$;

-- Pagos con reintento seguro: mismo identificador y distinto contenido es un error, no un duplicado.
create or replace function public.record_payroll_payment(
  p_request_id uuid, p_line_id uuid, p_payment_method_id uuid, p_amount numeric, p_branch_id uuid,
  p_reference text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.payroll_lines;
  v_method public.payment_methods;
  v_existing public.payroll_payments;
  v_paid numeric;
  v_id uuid;
begin
  if not public.is_admin() then
    raise exception 'Su usuario no tiene permiso para esta operación.' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('pago_planilla:' || p_request_id::text, 0));
  select * into v_existing from public.payroll_payments where client_request_id = p_request_id;
  if v_existing.id is not null then
    if (v_existing.line_id, v_existing.payment_method_id, v_existing.amount)
       is distinct from (p_line_id, p_payment_method_id, p_amount) then
      raise exception 'El identificador ya se usó para otro pago.' using errcode = 'P0001', hint = 'solicitud_distinta';
    end if;
    return v_existing.id;
  end if;
  select * into v from public.payroll_lines where id = p_line_id for update;
  if v.id is null then
    raise exception 'No se encontró el comprobante.' using errcode = 'P0002';
  end if;
  if v.voided then
    raise exception 'La planilla está anulada.' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.branches where id = p_branch_id and is_active) then
    raise exception 'Seleccione una sucursal activa.' using errcode = 'P0001';
  end if;
  select * into v_method from public.payment_methods where id = p_payment_method_id;
  if v_method.id is null or not v_method.is_active then
    raise exception 'Seleccione un medio de pago activo.' using errcode = 'P0001';
  end if;
  if v_method.requires_reference and length(coalesce(trim(p_reference), '')) = 0 then
    raise exception '«%» requiere referencia.', v_method.name using errcode = 'P0001';
  end if;
  select coalesce(sum(amount), 0) into v_paid from public.payroll_payments where line_id = v.id;
  if p_amount is null or p_amount <= 0 or p_amount <> round(p_amount, 2) or p_amount > v.net_amount - v_paid then
    raise exception 'El pago debe ser mayor que cero y no superar el saldo (C$ %).',
      to_char(v.net_amount - v_paid, 'FM999G999G990D00') using errcode = 'P0001';
  end if;
  insert into public.payroll_payments (line_id, payment_method_id, amount, reference, branch_id, cash_session_id,
                                       client_request_id)
  values (v.id, v_method.id, p_amount, nullif(trim(p_reference), ''), p_branch_id,
          public._cash_link(p_branch_id, v_method.id), p_request_id)
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.record_purchase_payment(
  p_request_id uuid, p_purchase_id uuid, p_payment_method_id uuid, p_amount numeric, p_reference text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.purchases;
  v_existing public.purchase_payments;
begin
  if not public.is_admin() then
    raise exception 'Su usuario no tiene permiso para esta operación.' using errcode = '42501';
  end if;
  select * into v from public.purchases where id = p_purchase_id for update;
  if v.id is null then
    raise exception 'No se encontró la compra.' using errcode = 'P0002';
  end if;
  select * into v_existing from public.purchase_payments where client_request_id = p_request_id;
  if v_existing.id is not null then
    if (v_existing.purchase_id, v_existing.payment_method_id, v_existing.amount)
       is distinct from (p_purchase_id, p_payment_method_id, p_amount) then
      raise exception 'El identificador ya se usó para otro pago.' using errcode = 'P0001', hint = 'solicitud_distinta';
    end if;
    return v_existing.id;
  end if;
  if v.status <> 'registrada' then
    raise exception 'La compra está anulada.' using errcode = 'P0001';
  end if;
  return public._pay_purchase(v, p_request_id, p_payment_method_id, p_amount, p_reference, null);
end;
$$;

-- ---------------------------------------------------------------------------
-- Asistencia.
-- ---------------------------------------------------------------------------
create table public.staff_attendance (
  id         bigint generated always as identity primary key,
  staff_id   uuid not null references public.staff_members (id) on delete restrict,
  work_date  date not null,
  -- null = se retira la anotación del día.
  status     text check (status in ('trabajado', 'falta', 'permiso_con_goce', 'permiso_sin_goce', 'incapacidad',
                                    'vacaciones', 'feriado', 'descanso')),
  note       text check (note is null or length(note) <= 300),
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index staff_attendance_day_idx on public.staff_attendance (staff_id, work_date, id desc);
create trigger staff_attendance_immutable before update or delete on public.staff_attendance
  for each row execute function public.forbid_change();
alter table public.staff_attendance enable row level security;
revoke all on public.staff_attendance from anon, authenticated;
grant select on public.staff_attendance to authenticated;
grant all on public.staff_attendance to service_role;
create policy staff_attendance_admin_select on public.staff_attendance for select to authenticated
  using ((select public.is_admin()));

create or replace function public.save_attendance(
  p_staff_id uuid, p_date date, p_status text, p_note text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_current record;
  v_note text := nullif(trim(p_note), '');
begin
  if not public.is_admin() then
    raise exception 'Su usuario no tiene permiso para esta operación.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.staff_members where id = p_staff_id) then
    raise exception 'Empleado no encontrado.' using errcode = 'P0001';
  end if;
  if p_date is null or p_date > public.clinic_today() then
    raise exception 'La asistencia se anota para hoy o fechas anteriores.' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('asistencia:' || p_staff_id::text || p_date::text, 0));
  if exists (select 1 from public.payroll_lines l
              where l.staff_id = p_staff_id and not l.voided and p_date between l.period_start and l.period_end) then
    raise exception 'Ese día pertenece a una planilla aprobada: no se modifica.' using errcode = 'P0001',
      hint = 'periodo_liquidado';
  end if;
  select status, note into v_current from public.staff_attendance
   where staff_id = p_staff_id and work_date = p_date order by id desc limit 1;
  if v_current.status is not distinct from p_status and v_current.note is not distinct from v_note then
    return;
  end if;
  begin
    insert into public.staff_attendance (staff_id, work_date, status, note) values (p_staff_id, p_date, p_status, v_note);
  exception when check_violation then
    raise exception 'Anotación de asistencia no válida.' using errcode = 'P0001';
  end;
end;
$$;

-- Días programados según el horario semanal y la relación laboral.
create or replace function public._scheduled_dates(p_staff_id uuid, p_start date, p_end date)
returns setof date
language sql
stable
security definer
set search_path = ''
as $$
  select d::date
    from public.staff_members sm,
         generate_series(p_start::timestamp, p_end::timestamp, interval '1 day') d
   where sm.id = p_staff_id
     and d::date >= coalesce(sm.hire_date, p_start) and d::date <= coalesce(sm.termination_date, p_end)
     and exists (select 1 from public.staff_schedules s
                  where s.staff_id = sm.id and s.weekday = extract(isodow from d))
$$;

create or replace function public._attendance_counts(p_staff_id uuid, p_start date, p_end date)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with latest as (
    select distinct on (work_date) work_date, status from public.staff_attendance
     where staff_id = p_staff_id and work_date between p_start and p_end
     order by work_date, id desc
  )
  select jsonb_build_object('scheduled', (select count(*) from public._scheduled_dates(p_staff_id, p_start, p_end)))
         || coalesce((select jsonb_object_agg(status, n)
                        from (select status, count(*) as n from latest where status is not null group by status) x),
                     '{}'::jsonb)
$$;

-- Hoja de asistencia del período: por persona, días programados y anotaciones vigentes.
create or replace function public.attendance_sheet(p_start date, p_end date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Su usuario no tiene permiso para esta operación.' using errcode = '42501';
  end if;
  if p_start is null or p_end is null or p_end < p_start or p_end - p_start > 92 then
    raise exception 'Indique un período válido (máximo 3 meses).' using errcode = 'P0001';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'staff_id', sm.id, 'staff_name', sm.full_name,
             'scheduled', coalesce((select jsonb_agg(d order by d)
                                      from public._scheduled_dates(sm.id, p_start, p_end) d), '[]'::jsonb),
             'locked', coalesce((select jsonb_agg(jsonb_build_object('from', l.period_start, 'to', l.period_end))
                                   from public.payroll_lines l
                                  where l.staff_id = sm.id and not l.voided
                                    and daterange(l.period_start, l.period_end, '[]')
                                        && daterange(p_start, p_end, '[]')), '[]'::jsonb),
             'entries', coalesce((
                select jsonb_agg(jsonb_build_object('date', e.work_date, 'status', e.status, 'note', e.note)
                                 order by e.work_date)
                  from (select distinct on (work_date) work_date, status, note from public.staff_attendance
                         where staff_id = sm.id and work_date between p_start and p_end
                         order by work_date, id desc) e
                 where e.status is not null), '[]'::jsonb))
           order by sm.full_name)
      from public.staff_members sm
     where sm.is_active
       and (sm.hire_date is null or sm.hire_date <= p_end)
       and (sm.termination_date is null or sm.termination_date >= p_start)), '[]'::jsonb);
end;
$$;

-- ---------------------------------------------------------------------------
-- Planilla: frecuencia, bonos y asistencia del período.
-- ---------------------------------------------------------------------------
alter table public.payroll_runs
  add column frequency text
  constraint payroll_runs_frequency check (frequency is null or frequency in ('semanal', 'quincenal', 'mensual', 'personalizado'));
alter table public.payroll_lines
  add column bonus_amount numeric(12, 2) not null default 0 check (bonus_amount >= 0),
  add column bonus_note text check (bonus_note is null or length(bonus_note) <= 200),
  add column attendance jsonb;
alter table public.payroll_lines drop constraint payroll_lines_math;
alter table public.payroll_lines add constraint payroll_lines_math check (
  gross_amount = ordinary_amount + commissions_amount + extras_amount + bonus_amount
  and deductions_amount = advances_amount + other_deductions
  and net_amount = gross_amount - deductions_amount
);
alter table public.payroll_lines add constraint payroll_lines_bonus_note check (
  bonus_amount = 0 or length(trim(coalesce(bonus_note, ''))) > 0
);

-- Días remunerados por defecto (siempre editables): mes calendario completo = divisor; quincena
-- natural (1–15 o 16–fin) = la mitad del divisor; en otro caso, días del período dentro de la
-- relación laboral, sin superar el divisor.
create or replace function public._default_paid_days(
  p_divisor integer, p_start date, p_end date, p_hire date, p_termination date
)
returns numeric
language sql
immutable
set search_path = ''
as $$
  select case
    when coalesce(p_hire, p_start) <= p_start and coalesce(p_termination, p_end) >= p_end
         and p_start = date_trunc('month', p_start)::date
         and p_end = (date_trunc('month', p_start) + interval '1 month - 1 day')::date
      then p_divisor::numeric
    when coalesce(p_hire, p_start) <= p_start and coalesce(p_termination, p_end) >= p_end
         and ((extract(day from p_start) = 1 and p_end = p_start + 14)
              or (extract(day from p_start) = 16
                  and p_end = (date_trunc('month', p_start) + interval '1 month - 1 day')::date))
      then round(p_divisor / 2.0, 2)
    else least(p_divisor,
               greatest(0, least(p_end, coalesce(p_termination, p_end))
                           - greatest(p_start, coalesce(p_hire, p_start)) + 1))::numeric
  end
$$;

create or replace function public.payroll_preview(p_start date, p_end date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.has_permission('payroll.read') then
    raise exception 'Su usuario no tiene permiso para esta operación.' using errcode = '42501';
  end if;
  return (
    with staff as (
      select sm.*
        from public.staff_members sm
       where (sm.hire_date is null or sm.hire_date <= p_end)
         and (sm.termination_date is null or sm.termination_date >= p_start)
         and (sm.is_active
              or exists (select 1 from public.commission_entries c where c.staff_id = sm.id and c.payroll_settlement_id is null)
              or exists (select 1 from public.payroll_advances a where a.staff_id = sm.id and a.status = 'registrado'
                           and public._advance_balance(a.id) > 0))
    ), comp as (
      select distinct on (sc.staff_id) sc.*
        from public.staff_compensation sc where sc.valid_from <= p_end
       order by sc.staff_id, sc.valid_from desc
    ), rows as (
      select st.id, st.full_name, st.role_title, comp.id as compensation_id, comp.monthly_base_salary,
             comp.salary_day_divisor,
             case when comp.id is null then null
                  else public._default_paid_days(comp.salary_day_divisor, p_start, p_end, st.hire_date,
                                                 st.termination_date) end as days,
             coalesce((select sum(c.amount) from public.commission_entries c
                        where c.staff_id = st.id and c.payroll_settlement_id is null and c.business_date <= p_end), 0)
               as commissions,
             coalesce((select sum(public._advance_balance(a.id)) from public.payroll_advances a
                        where a.staff_id = st.id and a.status = 'registrado' and a.business_date <= p_end), 0)
               as advances_pending,
             exists (select 1 from public.payroll_lines l
                      where l.staff_id = st.id and not l.voided
                        and daterange(l.period_start, l.period_end, '[]') && daterange(p_start, p_end, '[]')) as already_paid
        from staff st left join comp on comp.staff_id = st.id
    )
    select coalesce(jsonb_agg(jsonb_build_object(
             'staff_id', id, 'staff_name', full_name, 'role_title', role_title,
             'compensation_id', compensation_id, 'monthly_base_salary', monthly_base_salary,
             'salary_day_divisor', salary_day_divisor, 'days', days,
             'ordinary', case when monthly_base_salary is null then null
                              else round(monthly_base_salary / salary_day_divisor * days, 2) end,
             'commissions', commissions, 'advances_pending', advances_pending, 'already_paid', already_paid,
             'attendance', public._attendance_counts(id, p_start, p_end))
           order by full_name), '[]'::jsonb)
      from rows);
end;
$$;

create or replace function public.approve_payroll(p_request_id uuid, p jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_existing public.payroll_runs;
  v_start date := nullif(p ->> 'period_start', '')::date;
  v_end date := nullif(p ->> 'period_end', '')::date;
  v_frequency text := nullif(p ->> 'frequency', '');
  v_run uuid := gen_random_uuid();
  v_line jsonb;
  v_staff public.staff_members;
  v_comp public.staff_compensation;
  v_days numeric;
  v_ordinary numeric;
  v_commissions numeric;
  v_extras numeric;
  v_bonus numeric;
  v_other numeric;
  v_adv numeric;
  v_adv_pending numeric;
  v_left numeric;
  v_take numeric;
  v_gross numeric;
  v_net numeric;
  v_line_id uuid;
  v_gross_total numeric := 0;
  v_ded_total numeric := 0;
  v_net_total numeric := 0;
  a record;
begin
  if not public.is_admin() then
    raise exception 'Su usuario no tiene permiso para esta operación.' using errcode = '42501';
  end if;
  if p_request_id is null or p is null then
    raise exception 'Solicitud incompleta.' using errcode = 'P0001';
  end if;
  -- Una aprobación a la vez: comisiones y adelantos se reparten sin carreras.
  perform pg_advisory_xact_lock(hashtextextended('planilla', 0));
  select * into v_existing from public.payroll_runs where client_request_id = p_request_id;
  if v_existing.id is not null then
    if v_existing.request_fingerprint is distinct from p then
      raise exception 'El identificador ya se usó para otra planilla.' using errcode = 'P0001', hint = 'solicitud_distinta';
    end if;
    return v_existing.id;
  end if;
  if v_start is null or v_end is null or v_end < v_start or v_end - v_start > 92 then
    raise exception 'Indique un período válido (máximo 3 meses).' using errcode = 'P0001';
  end if;
  if v_frequency is not null and v_frequency not in ('semanal', 'quincenal', 'mensual', 'personalizado') then
    raise exception 'Frecuencia no válida.' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p -> 'lines') is distinct from 'array' or jsonb_array_length(p -> 'lines') = 0 then
    raise exception 'Incluya al menos una persona.' using errcode = 'P0001';
  end if;

  insert into public.payroll_runs (id, number, period_start, period_end, gross_total, deductions_total, net_total, notes,
                                   client_request_id, request_fingerprint, frequency)
  values (v_run, public._next_document_number('planilla', 'PL'), v_start, v_end, 0, 0, 0,
          nullif(trim(p ->> 'notes'), ''), p_request_id, p, v_frequency);

  for v_line in select value from jsonb_array_elements(p -> 'lines') loop
    select * into v_staff from public.staff_members where id = nullif(v_line ->> 'staff_id', '')::uuid;
    if v_staff.id is null then
      raise exception 'Empleado no encontrado.' using errcode = 'P0001';
    end if;
    select * into v_comp from public.staff_compensation
     where staff_id = v_staff.id and valid_from <= v_end order by valid_from desc limit 1;
    if v_comp.id is null or v_comp.monthly_base_salary is null then
      raise exception 'Registre el salario de % (Personal) antes de aprobar la planilla.', v_staff.full_name
        using errcode = 'P0001', hint = 'salario_pendiente';
    end if;
    v_days := nullif(v_line ->> 'days', '')::numeric;
    if v_days is null or v_days < 0 or v_days > v_comp.salary_day_divisor or v_days <> round(v_days, 2) then
      raise exception 'Días de % fuera de rango (0 a %).', v_staff.full_name, v_comp.salary_day_divisor
        using errcode = 'P0001';
    end if;
    v_ordinary := round(v_comp.monthly_base_salary / v_comp.salary_day_divisor * v_days, 2);
    v_extras := coalesce(nullif(v_line ->> 'extras', '')::numeric, 0);
    v_bonus := coalesce(nullif(v_line ->> 'bonus', '')::numeric, 0);
    v_other := coalesce(nullif(v_line ->> 'other_deductions', '')::numeric, 0);
    v_adv := coalesce(nullif(v_line ->> 'advance_deduction', '')::numeric, 0);
    if v_extras < 0 or v_bonus < 0 or v_other < 0 or v_adv < 0
       or v_extras <> round(v_extras, 2) or v_bonus <> round(v_bonus, 2)
       or v_other <> round(v_other, 2) or v_adv <> round(v_adv, 2) then
      raise exception 'Importes inválidos para %.', v_staff.full_name using errcode = 'P0001';
    end if;

    -- Comisiones pendientes hasta el cierre (bloqueadas para esta aprobación).
    perform 1 from public.commission_entries c
     where c.staff_id = v_staff.id and c.payroll_settlement_id is null and c.business_date <= v_end for update;
    select coalesce(sum(amount), 0) into v_commissions from public.commission_entries c
     where c.staff_id = v_staff.id and c.payroll_settlement_id is null and c.business_date <= v_end;

    select coalesce(sum(public._advance_balance(a2.id)), 0) into v_adv_pending
      from public.payroll_advances a2 where a2.staff_id = v_staff.id and a2.status = 'registrado' and a2.business_date <= v_end;
    if v_adv > v_adv_pending then
      raise exception 'El descuento de adelantos de % (C$ %) supera lo pendiente (C$ %).', v_staff.full_name,
        to_char(v_adv, 'FM999G999G990D00'), to_char(v_adv_pending, 'FM999G999G990D00') using errcode = 'P0001';
    end if;

    v_gross := v_ordinary + v_commissions + v_extras + v_bonus;
    v_net := v_gross - v_adv - v_other;
    if v_net < 0 then
      raise exception 'El neto de % sería negativo: reduzca las deducciones.', v_staff.full_name using errcode = 'P0001';
    end if;

    begin
      insert into public.payroll_lines (run_id, slip_number, staff_id, staff_name, role_title, period_start, period_end,
                                        compensation_id, monthly_base_salary, salary_day_divisor, days, ordinary_amount,
                                        commissions_amount, extras_amount, extras_note, advances_amount, other_deductions,
                                        other_deductions_note, gross_amount, deductions_amount, net_amount,
                                        bonus_amount, bonus_note, attendance)
      values (v_run, public._next_document_number('comprobante_salarial', 'CS'), v_staff.id, v_staff.full_name,
              v_staff.role_title, v_start, v_end, v_comp.id, v_comp.monthly_base_salary, v_comp.salary_day_divisor,
              v_days, v_ordinary, v_commissions, v_extras, nullif(trim(v_line ->> 'extras_note'), ''), v_adv, v_other,
              nullif(trim(v_line ->> 'other_deductions_note'), ''), v_gross, v_adv + v_other, v_net,
              v_bonus, nullif(trim(v_line ->> 'bonus_note'), ''),
              public._attendance_counts(v_staff.id, v_start, v_end))
      returning id into v_line_id;
    exception
      when exclusion_violation then
        raise exception '% ya tiene una planilla aprobada que se solapa con este período.', v_staff.full_name
          using errcode = 'P0001', hint = 'planilla_duplicada';
      when check_violation then
        raise exception 'Revise los importes de %: los extras, bonos y otras deducciones requieren concepto.', v_staff.full_name
          using errcode = 'P0001';
    end;

    update public.commission_entries set payroll_settlement_id = v_line_id
     where staff_id = v_staff.id and payroll_settlement_id is null and business_date <= v_end;

    -- Adelantos: del más antiguo al más reciente, una sola vez.
    v_left := v_adv;
    for a in
      select a3.id from public.payroll_advances a3
       where a3.staff_id = v_staff.id and a3.status = 'registrado' and a3.business_date <= v_end
       order by a3.business_date, a3.created_at for update
    loop
      exit when v_left <= 0;
      v_take := least(v_left, public._advance_balance(a.id));
      if v_take > 0 then
        insert into public.payroll_advance_deductions (advance_id, line_id, amount) values (a.id, v_line_id, v_take);
        v_left := v_left - v_take;
      end if;
    end loop;

    v_gross_total := v_gross_total + v_gross;
    v_ded_total := v_ded_total + v_adv + v_other;
    v_net_total := v_net_total + v_net;
  end loop;

  perform set_config('app.payroll_totals', v_run::text, true);
  update public.payroll_runs set gross_total = v_gross_total, deductions_total = v_ded_total, net_total = v_net_total
   where id = v_run;
  perform set_config('app.payroll_totals', '', true);
  return v_run;
end;
$$;

-- ---------------------------------------------------------------------------
-- Reporte gerencial del período: flujo de dinero, resultado operativo y pendientes.
-- El dinero se cuenta cuando se mueve; el resultado, cuando se genera. Una compra no es gasto:
-- su costo entra al resultado cuando el producto se vende o se consume.
-- ---------------------------------------------------------------------------
create or replace function public.report_management(p_from date, p_to date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.has_permission('finance.read') then
    raise exception 'Su usuario no tiene permiso para esta operación.' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_to < p_from then
    raise exception 'Indique un período válido.' using errcode = 'P0001';
  end if;
  return (
    with flows as (
      select 'venta' as concept, sp.payment_method_id as method_id, sp.amount
        from public.sales s join public.sale_payments sp on sp.sale_id = s.id
       where s.business_date between p_from and p_to
      union all
      select 'anulacion_venta', sp.payment_method_id, -sp.amount
        from public.sales s join public.sale_payments sp on sp.sale_id = s.id
       where s.status = 'anulada' and s.void_business_date between p_from and p_to
      union all
      select 'gasto', e.payment_method_id, -e.amount from public.expenses e
       where (e.created_at at time zone 'America/Managua')::date between p_from and p_to
      union all
      select 'anulacion_gasto', e.payment_method_id, e.amount from public.expenses e
       where e.status = 'anulado' and (e.voided_at at time zone 'America/Managua')::date between p_from and p_to
      union all
      select case pp.entry_type when 'pago' then 'pago_compra' else 'reversa_compra' end, pp.payment_method_id, -pp.amount
        from public.purchase_payments pp where pp.paid_on between p_from and p_to
      union all
      select 'adelanto', a.payment_method_id, -a.amount from public.payroll_advances a
       where (a.created_at at time zone 'America/Managua')::date between p_from and p_to
      union all
      select 'anulacion_adelanto', a.payment_method_id, a.amount from public.payroll_advances a
       where a.status = 'anulado' and (a.voided_at at time zone 'America/Managua')::date between p_from and p_to
      union all
      select 'pago_planilla', pp.payment_method_id, -pp.amount from public.payroll_payments pp
       where pp.paid_on between p_from and p_to
      union all
      select coalesce(m.category, case m.kind when 'ingreso' then 'ingreso_sin_clasificar' else 'egreso_sin_clasificar' end),
             null::uuid, case m.kind when 'ingreso' then m.amount else -m.amount end
        from public.cash_movements m
       where (m.created_at at time zone 'America/Managua')::date between p_from and p_to
    ), sold as (
      select * from public.sales where status = 'confirmada' and business_date between p_from and p_to
    ), sold_lines as (
      select l.* from public.sale_lines l join sold on sold.id = l.sale_id where l.kind = 'producto'
    ), used as (
      select m.quantity, m.unit_cost from public.inventory_movements m
        join public.inventory_documents d on d.id = m.document_id
       where d.kind in ('consumo', 'merma') and m.business_date between p_from and p_to
    ), wages as (
      select l.* from public.payroll_lines l where not l.voided and l.period_end between p_from and p_to
    ), payables as (
      select pu.total - coalesce((select sum(amount) from public.purchase_payments x where x.purchase_id = pu.id), 0) as balance
        from public.purchases pu where pu.status = 'registrada'
    ), salaries as (
      select l.net_amount - coalesce((select sum(amount) from public.payroll_payments x where x.line_id = l.id), 0) as balance
        from public.payroll_lines l where not l.voided
    )
    select jsonb_build_object(
      'flows', coalesce((
        select jsonb_agg(jsonb_build_object('concept', concept, 'method', method, 'kind', kind, 'amount', amount)
                         order by concept, method)
          from (select f.concept, coalesce(pm.name, 'Efectivo (manual)') as method,
                       coalesce(pm.kind, 'efectivo') as kind, sum(f.amount) as amount
                  from flows f left join public.payment_methods pm on pm.id = f.method_id
                 group by 1, 2, 3) g), '[]'::jsonb),
      'results', jsonb_build_object(
        'sales', coalesce((select sum(total) from sold), 0),
        'product_cost', coalesce((select round(sum(cost_total), 2) from sold_lines), 0),
        'supplies_cost', coalesce((select round(sum(-quantity * unit_cost), 2) from used), 0),
        'expenses', coalesce((select sum(amount) from public.expenses
                               where status = 'registrado' and business_date between p_from and p_to), 0),
        'salaries', coalesce((select sum(ordinary_amount + extras_amount + bonus_amount) from wages), 0),
        'commissions', coalesce((select sum(amount) from public.commission_entries
                                  where business_date between p_from and p_to), 0),
        'purchases', coalesce((select sum(total) from public.purchases
                                where status = 'registrada' and business_date between p_from and p_to), 0),
        'lines_without_cost', (select count(*) from sold_lines where cost_total is null)
                              + (select count(*) from used where unit_cost is null)),
      'pending', jsonb_build_object(
        'payables', coalesce((select sum(balance) from payables where balance > 0), 0),
        'salaries', coalesce((select sum(balance) from salaries where balance > 0), 0),
        'advances', coalesce((select sum(public._advance_balance(id)) from public.payroll_advances
                               where status = 'registrado'), 0),
        'commissions', coalesce((select sum(amount) from public.commission_entries where payroll_settlement_id is null), 0),
        'uncollected_visits', (select count(*) from public.appointments ap
                                where ap.status = 'finalizada'
                                  and not exists (select 1 from public.sales s
                                                   where s.appointment_id = ap.id and s.status = 'confirmada'))))
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Privilegios y sincronización.
-- ---------------------------------------------------------------------------
revoke execute on function public._assert_cash_funds(uuid, numeric, uuid) from public, anon, authenticated;
revoke execute on function public.guard_cash_funds() from public, anon, authenticated;
revoke execute on function public._scheduled_dates(uuid, date, date) from public, anon, authenticated;
revoke execute on function public._attendance_counts(uuid, date, date) from public, anon, authenticated;
revoke execute on function public._default_paid_days(integer, date, date, date, date) from public, anon, authenticated;
do $$
declare
  f text;
begin
  foreach f in array array[
    'public.record_cash_movement(uuid, uuid, text, numeric, text, text)',
    'public.save_attendance(uuid, date, text, text)',
    'public.attendance_sheet(date, date)',
    'public.payroll_preview(date, date)',
    'public.report_management(date, date)'
  ] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.staff_attendance;
  end if;
end;
$$;
