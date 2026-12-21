-- =============================================================================
-- Podo Life Gestión — Fase 5: planilla, adelantos y comprobantes salariales.
--
-- Principios:
-- - Salario ordinario = salario mensual vigente / divisor de días × días pagados. El salario vigente
--   es el de la versión de staff_compensation vigente al cierre del período. Sin salario registrado
--   la persona no se puede incluir (nunca se presume cero).
-- - Comisiones: se liquidan TODAS las comisiones devengadas (y sus reversas) aún no liquidadas hasta
--   el cierre del período, una sola vez (commission_entries.payroll_settlement_id).
-- - Adelantos: se descuentan una sola vez (payroll_advance_deductions), en orden de antigüedad.
-- - Extras y otras deducciones son importes indicados por el administrador con su concepto.
--   No se automatizan deducciones legales (INSS, IR): sus parámetros no están validados.
-- - Una persona no puede aparecer en dos planillas aprobadas de períodos que se solapen.
-- - La planilla aprobada es inmutable. Solo se puede anular si no tiene pagos: libera comisiones y
--   adelantos para volver a calcularla.
-- =============================================================================

create table public.payroll_advances (
  id                   uuid primary key default gen_random_uuid(),
  number               text not null unique,
  staff_id             uuid not null references public.staff_members (id) on delete restrict,
  branch_id            uuid not null references public.branches (id) on delete restrict,
  business_date        date not null,
  amount               numeric(12, 2) not null check (amount > 0),
  payment_method_id    uuid not null references public.payment_methods (id) on delete restrict,
  reference            text check (reference is null or length(reference) <= 80),
  notes                text check (notes is null or length(notes) <= 300),
  cash_session_id      uuid references public.cash_sessions (id) on delete restrict,
  status               text not null default 'registrado' check (status in ('registrado', 'anulado')),
  void_reason          text,
  voided_at            timestamptz,
  voided_by            uuid references auth.users (id) on delete set null,
  void_cash_session_id uuid references public.cash_sessions (id) on delete restrict,
  client_request_id    uuid not null unique,
  request_fingerprint  jsonb not null,
  created_by           uuid default auth.uid() references auth.users (id) on delete set null,
  created_at           timestamptz not null default now(),
  constraint payroll_advances_void check (
    (status = 'registrado' and voided_at is null and void_reason is null)
    or (status = 'anulado' and voided_at is not null and length(trim(void_reason)) >= 5)
  )
);
create index payroll_advances_staff_idx on public.payroll_advances (staff_id);
create trigger payroll_advances_guard before update or delete on public.payroll_advances
  for each row execute function public.guard_void_only();

create table public.payroll_runs (
  id                  uuid primary key default gen_random_uuid(),
  number              text not null unique,
  period_start        date not null,
  period_end          date not null,
  status              text not null default 'aprobada' check (status in ('aprobada', 'anulada')),
  gross_total         numeric(12, 2) not null,
  deductions_total    numeric(12, 2) not null,
  net_total           numeric(12, 2) not null,
  notes               text check (notes is null or length(notes) <= 500),
  approved_at         timestamptz not null default now(),
  approved_by         uuid default auth.uid() references auth.users (id) on delete set null,
  void_reason         text,
  voided_at           timestamptz,
  voided_by           uuid references auth.users (id) on delete set null,
  client_request_id   uuid not null unique,
  request_fingerprint jsonb not null,
  constraint payroll_runs_period check (period_end >= period_start and period_end - period_start <= 92),
  constraint payroll_runs_void check (
    (status = 'aprobada' and voided_at is null and void_reason is null)
    or (status = 'anulada' and voided_at is not null and length(trim(void_reason)) >= 5)
  )
);
create index payroll_runs_period_idx on public.payroll_runs (period_end desc);

create table public.payroll_lines (
  id                    uuid primary key default gen_random_uuid(),
  run_id                uuid not null references public.payroll_runs (id) on delete restrict,
  slip_number           text not null unique,
  staff_id              uuid not null references public.staff_members (id) on delete restrict,
  staff_name            text not null,
  role_title            text,
  period_start          date not null,
  period_end            date not null,
  compensation_id       uuid not null references public.staff_compensation (id) on delete restrict,
  monthly_base_salary   numeric(12, 2) not null check (monthly_base_salary >= 0),
  salary_day_divisor    smallint not null check (salary_day_divisor between 1 and 31),
  days                  numeric(5, 2) not null check (days >= 0),
  ordinary_amount       numeric(12, 2) not null check (ordinary_amount >= 0),
  commissions_amount    numeric(12, 2) not null,
  extras_amount         numeric(12, 2) not null default 0 check (extras_amount >= 0),
  extras_note           text check (extras_note is null or length(extras_note) <= 200),
  advances_amount       numeric(12, 2) not null default 0 check (advances_amount >= 0),
  other_deductions      numeric(12, 2) not null default 0 check (other_deductions >= 0),
  other_deductions_note text check (other_deductions_note is null or length(other_deductions_note) <= 200),
  gross_amount          numeric(12, 2) not null,
  deductions_amount     numeric(12, 2) not null,
  net_amount            numeric(12, 2) not null check (net_amount >= 0),
  voided                boolean not null default false,
  constraint payroll_lines_math check (
    gross_amount = ordinary_amount + commissions_amount + extras_amount
    and deductions_amount = advances_amount + other_deductions
    and net_amount = gross_amount - deductions_amount
  ),
  constraint payroll_lines_notes check (
    (extras_amount = 0 or length(trim(coalesce(extras_note, ''))) > 0)
    and (other_deductions = 0 or length(trim(coalesce(other_deductions_note, ''))) > 0)
  ),
  -- Una persona no se paga dos veces por el mismo período.
  constraint payroll_lines_no_overlap exclude using gist (
    staff_id with =,
    daterange(period_start, period_end, '[]') with &&
  ) where (not voided)
);
create index payroll_lines_run_idx on public.payroll_lines (run_id);

alter table public.commission_entries
  add constraint commission_entries_payroll_fk foreign key (payroll_settlement_id)
  references public.payroll_lines (id) on delete restrict;

create table public.payroll_advance_deductions (
  id         uuid primary key default gen_random_uuid(),
  advance_id uuid not null references public.payroll_advances (id) on delete restrict,
  line_id    uuid not null references public.payroll_lines (id) on delete restrict,
  amount     numeric(12, 2) not null check (amount > 0),
  unique (advance_id, line_id)
);

create table public.payroll_payments (
  id                uuid primary key default gen_random_uuid(),
  line_id           uuid not null references public.payroll_lines (id) on delete restrict,
  payment_method_id uuid not null references public.payment_methods (id) on delete restrict,
  amount            numeric(12, 2) not null check (amount > 0),
  paid_on           date not null default public.clinic_today(),
  reference         text check (reference is null or length(reference) <= 80),
  branch_id         uuid not null references public.branches (id) on delete restrict,
  cash_session_id   uuid references public.cash_sessions (id) on delete restrict,
  client_request_id uuid not null unique,
  created_by        uuid default auth.uid() references auth.users (id) on delete set null,
  created_at        timestamptz not null default now()
);
create index payroll_payments_line_idx on public.payroll_payments (line_id);

-- Inmutabilidad. La anulación de una planilla sin pagos solo marca run.status y lines.voided.
create or replace function public.guard_payroll_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- approve_payroll fija los totales del encabezado de la planilla que está creando.
  if tg_op = 'UPDATE' and tg_table_name = 'payroll_runs'
     and current_setting('app.payroll_totals', true) = old.id::text
     and (to_jsonb(new) - array['gross_total', 'deductions_total', 'net_total'])
       = (to_jsonb(old) - array['gross_total', 'deductions_total', 'net_total']) then
    return new;
  end if;
  if tg_op = 'UPDATE' and current_setting('app.payroll_void', true) = 'on' then
    if tg_table_name = 'payroll_lines' and (to_jsonb(new) - 'voided') = (to_jsonb(old) - 'voided')
       and (to_jsonb(new) ->> 'voided')::boolean then
      return new;
    end if;
    if tg_table_name = 'payroll_runs'
       and (to_jsonb(new) - array['status', 'void_reason', 'voided_at', 'voided_by'])
         = (to_jsonb(old) - array['status', 'void_reason', 'voided_at', 'voided_by'])
       and to_jsonb(old) ->> 'status' = 'aprobada' and to_jsonb(new) ->> 'status' = 'anulada' then
      return new;
    end if;
  end if;
  raise exception 'La planilla aprobada no se modifica: anúlela (si no tiene pagos) y vuelva a calcularla.'
    using errcode = 'P0001';
end;
$$;
create trigger payroll_runs_guard before update or delete on public.payroll_runs
  for each row execute function public.guard_payroll_change();
create trigger payroll_lines_guard before update or delete on public.payroll_lines
  for each row execute function public.guard_payroll_change();
create trigger payroll_advance_deductions_immutable before update or delete on public.payroll_advance_deductions
  for each row execute function public.forbid_change();
create trigger payroll_payments_immutable before update or delete on public.payroll_payments
  for each row execute function public.forbid_change();

-- Saldo pendiente de adelantos de una persona (sin las deducciones de planillas anuladas).
create or replace function public._advance_balance(p_advance_id uuid)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select a.amount - coalesce((
    select sum(d.amount) from public.payroll_advance_deductions d
      join public.payroll_lines l on l.id = d.line_id
     where d.advance_id = a.id and not l.voided), 0)
    from public.payroll_advances a where a.id = p_advance_id
$$;

-- ---------------------------------------------------------------------------
-- Adelantos.
-- ---------------------------------------------------------------------------
create or replace function public.record_advance(p_request_id uuid, p jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_existing public.payroll_advances;
  v_staff public.staff_members;
  v_method public.payment_methods;
  v_amount numeric := nullif(p ->> 'amount', '')::numeric;
  v_date date := coalesce(nullif(p ->> 'business_date', '')::date, public.clinic_today());
  v_branch uuid := nullif(p ->> 'branch_id', '')::uuid;
  v_id uuid;
begin
  if not public.is_admin() then
    raise exception 'Su usuario no tiene permiso para esta operación.' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('adelanto:' || p_request_id::text, 0));
  select * into v_existing from public.payroll_advances where client_request_id = p_request_id;
  if v_existing.id is not null then
    if v_existing.request_fingerprint is distinct from p then
      raise exception 'El identificador ya se usó para otro adelanto.' using errcode = 'P0001', hint = 'solicitud_distinta';
    end if;
    return v_existing.id;
  end if;
  select * into v_staff from public.staff_members where id = nullif(p ->> 'staff_id', '')::uuid;
  if v_staff.id is null or not v_staff.is_active then
    raise exception 'Seleccione un empleado activo.' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.branches where id = v_branch and is_active) then
    raise exception 'Seleccione una sucursal activa.' using errcode = 'P0001';
  end if;
  if v_date > public.clinic_today() then
    raise exception 'La fecha no puede ser futura.' using errcode = 'P0001';
  end if;
  if v_amount is null or v_amount <= 0 or v_amount <> round(v_amount, 2) then
    raise exception 'Indique un monto válido.' using errcode = 'P0001';
  end if;
  select * into v_method from public.payment_methods where id = nullif(p ->> 'payment_method_id', '')::uuid;
  if v_method.id is null or not v_method.is_active then
    raise exception 'Seleccione un medio de pago activo.' using errcode = 'P0001';
  end if;
  if v_method.requires_reference and length(coalesce(trim(p ->> 'reference'), '')) = 0 then
    raise exception '«%» requiere referencia.', v_method.name using errcode = 'P0001';
  end if;
  insert into public.payroll_advances (number, staff_id, branch_id, business_date, amount, payment_method_id, reference,
                                       notes, cash_session_id, client_request_id, request_fingerprint)
  values (public._next_document_number('adelanto', 'AD'), v_staff.id, v_branch, v_date, v_amount, v_method.id,
          nullif(trim(p ->> 'reference'), ''), nullif(trim(p ->> 'notes'), ''),
          public._cash_link(v_branch, v_method.id),
          p_request_id, p)
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.void_advance(p_id uuid, p_reason text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.payroll_advances;
begin
  if not public.is_admin() then
    raise exception 'Su usuario no tiene permiso para esta operación.' using errcode = '42501';
  end if;
  select * into v from public.payroll_advances where id = p_id for update;
  if v.id is null then
    raise exception 'No se encontró el adelanto.' using errcode = 'P0002';
  end if;
  if v.status = 'anulado' then
    return v.id;
  end if;
  if length(coalesce(trim(p_reason), '')) < 5 then
    raise exception 'Indique el motivo de la anulación (mínimo 5 caracteres).' using errcode = 'P0001';
  end if;
  if public._advance_balance(v.id) <> v.amount then
    raise exception 'El adelanto ya se descontó en una planilla: no se puede anular.' using errcode = 'P0001';
  end if;
  update public.payroll_advances
     set status = 'anulado', void_reason = trim(p_reason), voided_at = now(), voided_by = auth.uid(),
         void_cash_session_id = case when v.cash_session_id is not null
                                     then public._cash_link(v.branch_id, v.payment_method_id) end
   where id = v.id;
  return v.id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Vista previa del período: lo que el sistema calcula para cada persona.
-- Días por defecto: período de mes calendario completo = divisor; si no, días del período dentro de
-- la relación laboral (alta/baja), sin superar el divisor.
-- ---------------------------------------------------------------------------
create or replace function public.payroll_preview(p_start date, p_end date)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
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
           case
             when comp.id is null then null
             when p_start = date_trunc('month', p_start)::date
                  and p_end = (date_trunc('month', p_start) + interval '1 month - 1 day')::date
                  and (st.hire_date is null or st.hire_date <= p_start)
                  and (st.termination_date is null or st.termination_date >= p_end)
               then comp.salary_day_divisor::numeric
             else least(comp.salary_day_divisor,
                        least(p_end, coalesce(st.termination_date, p_end))
                        - greatest(p_start, coalesce(st.hire_date, p_start)) + 1)::numeric
           end as days,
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
           'commissions', commissions, 'advances_pending', advances_pending, 'already_paid', already_paid)
         order by full_name), '[]'::jsonb)
    from rows
$$;

-- ---------------------------------------------------------------------------
-- Aprobar planilla. p: { period_start, period_end, notes?,
--   lines: [{ staff_id, days, extras?, extras_note?, other_deductions?, other_deductions_note?,
--             advance_deduction? }] }
-- El servidor recalcula ordinario, comisiones y saldos; el cliente solo aporta los ajustes.
-- ---------------------------------------------------------------------------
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
  v_run uuid := gen_random_uuid();
  v_line jsonb;
  v_staff public.staff_members;
  v_comp public.staff_compensation;
  v_days numeric;
  v_ordinary numeric;
  v_commissions numeric;
  v_extras numeric;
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
  if jsonb_typeof(p -> 'lines') is distinct from 'array' or jsonb_array_length(p -> 'lines') = 0 then
    raise exception 'Incluya al menos una persona.' using errcode = 'P0001';
  end if;

  insert into public.payroll_runs (id, number, period_start, period_end, gross_total, deductions_total, net_total, notes,
                                   client_request_id, request_fingerprint)
  values (v_run, public._next_document_number('planilla', 'PL'), v_start, v_end, 0, 0, 0,
          nullif(trim(p ->> 'notes'), ''), p_request_id, p);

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
    v_other := coalesce(nullif(v_line ->> 'other_deductions', '')::numeric, 0);
    v_adv := coalesce(nullif(v_line ->> 'advance_deduction', '')::numeric, 0);
    if v_extras < 0 or v_other < 0 or v_adv < 0
       or v_extras <> round(v_extras, 2) or v_other <> round(v_other, 2) or v_adv <> round(v_adv, 2) then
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

    v_gross := v_ordinary + v_commissions + v_extras;
    v_net := v_gross - v_adv - v_other;
    if v_net < 0 then
      raise exception 'El neto de % sería negativo: reduzca las deducciones.', v_staff.full_name using errcode = 'P0001';
    end if;

    begin
      insert into public.payroll_lines (run_id, slip_number, staff_id, staff_name, role_title, period_start, period_end,
                                        compensation_id, monthly_base_salary, salary_day_divisor, days, ordinary_amount,
                                        commissions_amount, extras_amount, extras_note, advances_amount, other_deductions,
                                        other_deductions_note, gross_amount, deductions_amount, net_amount)
      values (v_run, public._next_document_number('comprobante_salarial', 'CS'), v_staff.id, v_staff.full_name,
              v_staff.role_title, v_start, v_end, v_comp.id, v_comp.monthly_base_salary, v_comp.salary_day_divisor,
              v_days, v_ordinary, v_commissions, v_extras, nullif(trim(v_line ->> 'extras_note'), ''), v_adv, v_other,
              nullif(trim(v_line ->> 'other_deductions_note'), ''), v_gross, v_adv + v_other, v_net)
      returning id into v_line_id;
    exception
      when exclusion_violation then
        raise exception '% ya tiene una planilla aprobada que se solapa con este período.', v_staff.full_name
          using errcode = 'P0001', hint = 'planilla_duplicada';
      when check_violation then
        raise exception 'Revise los importes de %: los extras y otras deducciones requieren concepto.', v_staff.full_name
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

create or replace function public.void_payroll(p_run_id uuid, p_reason text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.payroll_runs;
begin
  if not public.is_admin() then
    raise exception 'Su usuario no tiene permiso para esta operación.' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('planilla', 0));
  select * into v from public.payroll_runs where id = p_run_id for update;
  if v.id is null then
    raise exception 'No se encontró la planilla.' using errcode = 'P0002';
  end if;
  if v.status = 'anulada' then
    return v.id;
  end if;
  if length(coalesce(trim(p_reason), '')) < 5 then
    raise exception 'Indique el motivo de la anulación (mínimo 5 caracteres).' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.payroll_payments pp join public.payroll_lines l on l.id = pp.line_id
              where l.run_id = v.id) then
    raise exception 'La planilla ya tiene pagos: no se puede anular. Corrija en la siguiente planilla.'
      using errcode = 'P0001';
  end if;
  perform set_config('app.payroll_void', 'on', true);
  update public.commission_entries set payroll_settlement_id = null
   where payroll_settlement_id in (select id from public.payroll_lines where run_id = v.id);
  update public.payroll_lines set voided = true where run_id = v.id;
  update public.payroll_runs
     set status = 'anulada', void_reason = trim(p_reason), voided_at = now(), voided_by = auth.uid()
   where id = v.id;
  perform set_config('app.payroll_void', '', true);
  return v.id;
end;
$$;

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
  v_paid numeric;
  v_id uuid;
begin
  if not public.is_admin() then
    raise exception 'Su usuario no tiene permiso para esta operación.' using errcode = '42501';
  end if;
  select id into v_id from public.payroll_payments where client_request_id = p_request_id;
  if v_id is not null then
    return v_id;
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

-- ---------------------------------------------------------------------------
-- Caja: adelantos y pagos de planilla también salen de la caja abierta.
-- ---------------------------------------------------------------------------
create or replace view public.cash_flows with (security_invoker = true) as
  select s.cash_session_id as session_id, 'venta'::text as source, s.number as reference, s.sold_at as at,
         sp.payment_method_id, sp.amount
    from public.sales s join public.sale_payments sp on sp.sale_id = s.id
   where s.cash_session_id is not null
  union all
  select s.void_cash_session_id, 'anulacion_venta', s.number, s.voided_at, sp.payment_method_id, -sp.amount
    from public.sales s join public.sale_payments sp on sp.sale_id = s.id
   where s.void_cash_session_id is not null
  union all
  select e.cash_session_id, 'gasto', e.number, e.created_at, e.payment_method_id, -e.amount
    from public.expenses e where e.cash_session_id is not null
  union all
  select e.void_cash_session_id, 'anulacion_gasto', e.number, e.voided_at, e.payment_method_id, e.amount
    from public.expenses e where e.void_cash_session_id is not null
  union all
  select pp.cash_session_id, case pp.entry_type when 'pago' then 'pago_compra' else 'reversa_compra' end, pu.number,
         pp.created_at, pp.payment_method_id, -pp.amount
    from public.purchase_payments pp join public.purchases pu on pu.id = pp.purchase_id
   where pp.cash_session_id is not null
  union all
  select m.session_id, case m.kind when 'ingreso' then 'ingreso_manual' else 'egreso_manual' end, m.reason, m.created_at,
         null, case m.kind when 'ingreso' then m.amount else -m.amount end
    from public.cash_movements m
  union all
  select a.cash_session_id, 'adelanto', a.number, a.created_at, a.payment_method_id, -a.amount
    from public.payroll_advances a where a.cash_session_id is not null
  union all
  select a.void_cash_session_id, 'anulacion_adelanto', a.number, a.voided_at, a.payment_method_id, a.amount
    from public.payroll_advances a where a.void_cash_session_id is not null
  union all
  select pp.cash_session_id, 'pago_planilla', l.slip_number, pp.created_at, pp.payment_method_id, -pp.amount
    from public.payroll_payments pp join public.payroll_lines l on l.id = pp.line_id
   where pp.cash_session_id is not null;

-- ---------------------------------------------------------------------------
-- RLS y privilegios.
-- ---------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array[
    'payroll_advances', 'payroll_runs', 'payroll_lines', 'payroll_advance_deductions', 'payroll_payments'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format(
      'create policy %1$I_admin_select on public.%1$I for select to authenticated using ((select public.is_admin()))', t);
  end loop;
end;
$$;
revoke all on public.cash_flows from anon, authenticated;
grant select on public.cash_flows to authenticated;

revoke execute on function public.guard_payroll_change() from public, anon, authenticated;
revoke execute on function public._advance_balance(uuid) from public, anon;
grant execute on function public._advance_balance(uuid) to authenticated, service_role;
do $$
declare
  f text;
begin
  foreach f in array array[
    'public.record_advance(uuid, jsonb)',
    'public.void_advance(uuid, text)',
    'public.payroll_preview(date, date)',
    'public.approve_payroll(uuid, jsonb)',
    'public.void_payroll(uuid, text)',
    'public.record_payroll_payment(uuid, uuid, uuid, numeric, uuid, text)'
  ] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end;
$$;

do $$
declare
  t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    raise notice 'Publicación supabase_realtime inexistente (entorno sin Realtime): se omite.';
    return;
  end if;
  foreach t in array array['payroll_advances', 'payroll_runs', 'payroll_lines', 'payroll_payments'] loop
    if not exists (
      select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end;
$$;
