-- Actualización comercial: modalidad de pago, comisiones por trabajador con excepciones,
-- planilla quincenal con desglose de comisiones y préstamos, categorías de servicio,
-- costos de referencia con historial y rentabilidad por producto.
--
-- Principios:
--  * No modifica ni recalcula comisiones devengadas, planillas aprobadas ni pagos.
--  * No carga datos reales: tarifas, salarios y reglas de la clínica se cargan por el
--    proceso autorizado (service_role) fuera del repositorio público.
--  * Conserva todas las comprobaciones de permisos existentes (has_permission).

-- ---------------------------------------------------------------------------
-- 1. Modalidad de pago por vigencia salarial
-- ---------------------------------------------------------------------------
alter table public.staff_compensation
  add column if not exists pay_mode text not null default 'salario_comision';

alter table public.staff_compensation
  drop constraint if exists staff_compensation_pay_mode_check;
alter table public.staff_compensation
  add constraint staff_compensation_pay_mode_check
  check (pay_mode in ('fijo', 'salario_comision', 'solo_comision'));

comment on column public.staff_compensation.pay_mode is
  'fijo: solo salario (no devenga comisiones); salario_comision: salario más comisiones; '
  'solo_comision: sin salario ordinario, solo comisiones.';

-- Modalidad vigente de una persona en una fecha (null si no tiene vigencia registrada).
create or replace function public.staff_pay_mode(p_staff_id uuid, p_on date)
returns text
language sql
stable
set search_path = ''
as $$
  select sc.pay_mode from public.staff_compensation sc
   where sc.staff_id = p_staff_id and sc.valid_from <= p_on
   order by sc.valid_from desc
   limit 1
$$;
revoke execute on function public.staff_pay_mode(uuid, date) from public, anon;
grant execute on function public.staff_pay_mode(uuid, date) to authenticated, service_role;

-- Regla vigente: igual que antes, salvo que una persona con modalidad «fijo» no devenga comisiones.
-- Prioridad: persona + servicio/producto > persona (general) > servicio/producto (todas) > general.
create or replace function public.effective_commission_rule(
  p_applies_to text, p_staff_id uuid, p_service_id uuid, p_item_id uuid, p_on date)
returns public.commission_rules
language sql
stable
set search_path = ''
as $$
  select r.* from public.commission_rules r
   where r.is_active and r.applies_to = p_applies_to
     and (r.staff_id is null or r.staff_id = p_staff_id)
     and (r.service_id is null or r.service_id = p_service_id)
     and (r.item_id is null or r.item_id = p_item_id)
     and p_on between r.valid_from and coalesce(r.valid_to, 'infinity'::date)
     and coalesce(public.staff_pay_mode(p_staff_id, p_on), 'salario_comision') <> 'fijo'
   order by (r.staff_id is not null) desc, (r.service_id is not null or r.item_id is not null) desc, r.valid_from desc
   limit 1
$$;

-- Guardar persona: acepta la modalidad de pago en la vigencia salarial.
create or replace function public.save_staff(p_id uuid, p_create boolean, p_fields jsonb, p_compensation jsonb default null)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_mode text;
begin
  perform public._upsert_catalog_row('staff_members', p_id, p_create, p_fields - 'id');
  if p_compensation is not null then
    v_mode := coalesce(nullif(p_compensation->>'pay_mode', ''), 'salario_comision');
    insert into public.staff_compensation (staff_id, valid_from, monthly_base_salary, salary_day_divisor, pay_mode)
    values (p_id,
            coalesce((p_compensation->>'valid_from')::date, public.clinic_today()),
            case when v_mode = 'solo_comision' then coalesce((p_compensation->>'monthly_base_salary')::numeric, 0)
                 else (p_compensation->>'monthly_base_salary')::numeric end,
            (p_compensation->>'salary_day_divisor')::smallint,
            v_mode)
    on conflict (staff_id, valid_from) do update
      set monthly_base_salary = excluded.monthly_base_salary,
          salary_day_divisor = excluded.salary_day_divisor,
          pay_mode = excluded.pay_mode;
  end if;
  return p_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Comprobante salarial: desglose de comisiones y préstamos
-- ---------------------------------------------------------------------------
alter table public.payroll_lines
  add column if not exists pay_mode text,
  add column if not exists commissions_services numeric(12,2) not null default 0,
  add column if not exists commissions_products numeric(12,2) not null default 0,
  add column if not exists commissions_prior numeric(12,2) not null default 0,
  add column if not exists loan_amount numeric(12,2) not null default 0,
  add column if not exists loan_note text;

-- Desglose de los comprobantes ya aprobados a partir de las comisiones que liquidaron.
-- No cambia ningún importe: solo reparte commissions_amount en sus componentes.
--  · Si las comisiones liquidadas suman exactamente commissions_amount, se reparten por destino y fecha:
--    servicios y productos del período, y «períodos anteriores» las de fecha previa al inicio.
--  · Si no suman lo mismo (o el comprobante no tiene comisiones vinculadas), el importe pagado se conserva
--    íntegro como «servicios» y se informa cuántos comprobantes quedaron así para revisarlos.
alter table public.payroll_lines disable trigger payroll_lines_guard;
update public.payroll_lines l
   set commissions_services = case when s.total = l.commissions_amount then s.services else l.commissions_amount end,
       commissions_products = case when s.total = l.commissions_amount then s.products else 0 end,
       commissions_prior = case when s.total = l.commissions_amount then s.prior else 0 end,
       pay_mode = 'salario_comision'
  from (
    select pl.id as line_id,
           coalesce(sum(c.amount), 0) as total,
           coalesce(sum(c.amount) filter (where c.business_date >= pl.period_start and c.applies_to = 'servicio'), 0) as services,
           coalesce(sum(c.amount) filter (where c.business_date >= pl.period_start and c.applies_to = 'producto'), 0) as products,
           coalesce(sum(c.amount) filter (where c.business_date < pl.period_start), 0) as prior
      from public.payroll_lines pl
      left join public.commission_entries c on c.payroll_settlement_id = pl.id
     where pl.pay_mode is null
     group by pl.id
  ) s
 where s.line_id = l.id;
do $$
declare
  v_mismatch integer;
begin
  select count(*) into v_mismatch
    from public.payroll_lines l
   where l.commissions_amount <> coalesce((select sum(c.amount) from public.commission_entries c
                                            where c.payroll_settlement_id = l.id), 0);
  if v_mismatch > 0 then
    raise notice 'Comprobantes cuyo importe de comisiones no coincide con lo liquidado (conservado como servicios): %',
      v_mismatch;
  end if;
end $$;
alter table public.payroll_lines enable trigger payroll_lines_guard;

alter table public.payroll_lines
  drop constraint if exists payroll_lines_pay_mode_check,
  drop constraint if exists payroll_lines_commission_split,
  drop constraint if exists payroll_lines_loan_check,
  drop constraint if exists payroll_lines_loan_note,
  drop constraint if exists payroll_lines_math;
alter table public.payroll_lines
  add constraint payroll_lines_pay_mode_check
    check (pay_mode is null or pay_mode in ('fijo', 'salario_comision', 'solo_comision')),
  add constraint payroll_lines_commission_split
    check (commissions_amount = commissions_services + commissions_products + commissions_prior),
  add constraint payroll_lines_loan_check check (loan_amount >= 0),
  add constraint payroll_lines_loan_note
    check ((loan_amount = 0 or length(trim(coalesce(loan_note, ''))) > 0)
           and (loan_note is null or length(loan_note) <= 200)),
  add constraint payroll_lines_math
    check (gross_amount = ordinary_amount + commissions_amount + extras_amount + bonus_amount
           and deductions_amount = advances_amount + loan_amount + other_deductions + inss_amount + ir_amount
           and net_amount = gross_amount - deductions_amount);

-- Vista previa: modalidad, comisiones separadas (servicios, productos, períodos anteriores).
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
             comp.salary_day_divisor, comp.pay_mode,
             case when comp.id is null then null
                  else public._default_paid_days(comp.salary_day_divisor, p_start, p_end, st.hire_date,
                                                 st.termination_date) end as days,
             coalesce((select sum(c.amount) filter (where c.business_date >= p_start and c.applies_to = 'servicio')
                         from public.commission_entries c
                        where c.staff_id = st.id and c.payroll_settlement_id is null and c.business_date <= p_end), 0)
               as commissions_services,
             coalesce((select sum(c.amount) filter (where c.business_date >= p_start and c.applies_to = 'producto')
                         from public.commission_entries c
                        where c.staff_id = st.id and c.payroll_settlement_id is null and c.business_date <= p_end), 0)
               as commissions_products,
             coalesce((select sum(c.amount) from public.commission_entries c
                        where c.staff_id = st.id and c.payroll_settlement_id is null and c.business_date < p_start), 0)
               as commissions_prior,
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
             'salary_day_divisor', salary_day_divisor, 'days', days, 'pay_mode', pay_mode,
             'ordinary', case when pay_mode = 'solo_comision' then 0
                              when monthly_base_salary is null then null
                              else round(monthly_base_salary / salary_day_divisor * days, 2) end,
             'commissions', commissions_services + commissions_products + commissions_prior,
             'commissions_services', commissions_services, 'commissions_products', commissions_products,
             'commissions_prior', commissions_prior,
             'advances_pending', advances_pending, 'already_paid', already_paid,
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
  v_com_services numeric;
  v_com_products numeric;
  v_com_prior numeric;
  v_commissions numeric;
  v_entry_ids uuid[];
  v_settled integer;
  v_extras numeric;
  v_bonus numeric;
  v_other numeric;
  v_loan numeric;
  v_inss numeric;
  v_ir numeric;
  v_adv numeric;
  v_adv_pending numeric;
  v_left numeric;
  v_take numeric;
  v_gross numeric;
  v_ded numeric;
  v_net numeric;
  v_line_id uuid;
  v_gross_total numeric := 0;
  v_ded_total numeric := 0;
  v_net_total numeric := 0;
  a record;
begin
  if not public.has_permission('payroll.write') then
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
    if v_comp.id is null or (v_comp.monthly_base_salary is null and v_comp.pay_mode <> 'solo_comision') then
      raise exception 'Registre el salario de % (Personal) antes de aprobar la planilla.', v_staff.full_name
        using errcode = 'P0001', hint = 'salario_pendiente';
    end if;
    v_days := nullif(v_line ->> 'days', '')::numeric;
    if v_days is null or v_days < 0 or v_days > v_comp.salary_day_divisor or v_days <> round(v_days, 2) then
      raise exception 'Días de % fuera de rango (0 a %).', v_staff.full_name, v_comp.salary_day_divisor
        using errcode = 'P0001';
    end if;
    v_ordinary := case when v_comp.pay_mode = 'solo_comision' then 0
                       else round(v_comp.monthly_base_salary / v_comp.salary_day_divisor * v_days, 2) end;
    v_extras := coalesce(nullif(v_line ->> 'extras', '')::numeric, 0);
    v_bonus := coalesce(nullif(v_line ->> 'bonus', '')::numeric, 0);
    v_other := coalesce(nullif(v_line ->> 'other_deductions', '')::numeric, 0);
    v_loan := coalesce(nullif(v_line ->> 'loan', '')::numeric, 0);
    v_adv := coalesce(nullif(v_line ->> 'advance_deduction', '')::numeric, 0);
    v_inss := coalesce(nullif(v_line ->> 'inss', '')::numeric, 0);
    v_ir := coalesce(nullif(v_line ->> 'ir', '')::numeric, 0);
    if v_extras < 0 or v_bonus < 0 or v_other < 0 or v_adv < 0 or v_inss < 0 or v_ir < 0 or v_loan < 0
       or v_extras <> round(v_extras, 2) or v_bonus <> round(v_bonus, 2)
       or v_other <> round(v_other, 2) or v_adv <> round(v_adv, 2) or v_loan <> round(v_loan, 2)
       or v_inss <> round(v_inss, 2) or v_ir <> round(v_ir, 2) then
      raise exception 'Importes inválidos para %.', v_staff.full_name using errcode = 'P0001';
    end if;

    -- Comisiones pendientes hasta el cierre (bloqueadas para esta aprobación). Provienen de las ventas:
    -- no se digitan. Las de períodos anteriores aún no liquidadas se muestran por separado.
    -- Se fija el conjunto exacto de registros: cada sentencia en READ COMMITTED ve una foto nueva, así
    -- que una venta confirmada entre la suma y la liquidación no debe quedar liquidada sin sumarse.
    select coalesce(array_agg(x.id), '{}') into v_entry_ids
      from (select c.id from public.commission_entries c
             where c.staff_id = v_staff.id and c.payroll_settlement_id is null and c.business_date <= v_end
             for update) x;
    select coalesce(sum(amount) filter (where business_date >= v_start and applies_to = 'servicio'), 0),
           coalesce(sum(amount) filter (where business_date >= v_start and applies_to = 'producto'), 0),
           coalesce(sum(amount) filter (where business_date < v_start), 0)
      into v_com_services, v_com_products, v_com_prior
      from public.commission_entries c
     where c.id = any(v_entry_ids);
    v_commissions := v_com_services + v_com_products + v_com_prior;

    select coalesce(sum(public._advance_balance(a2.id)), 0) into v_adv_pending
      from public.payroll_advances a2 where a2.staff_id = v_staff.id and a2.status = 'registrado' and a2.business_date <= v_end;
    if v_adv > v_adv_pending then
      raise exception 'El descuento de adelantos de % (C$ %) supera lo pendiente (C$ %).', v_staff.full_name,
        to_char(v_adv, 'FM999G999G990D00'), to_char(v_adv_pending, 'FM999G999G990D00') using errcode = 'P0001';
    end if;

    v_gross := v_ordinary + v_commissions + v_extras + v_bonus;
    v_ded := v_adv + v_loan + v_other + v_inss + v_ir;
    v_net := v_gross - v_ded;
    if v_net < 0 then
      raise exception 'El neto de % sería negativo: reduzca las deducciones.', v_staff.full_name using errcode = 'P0001';
    end if;

    begin
      insert into public.payroll_lines (run_id, slip_number, staff_id, staff_name, role_title, period_start, period_end,
                                        compensation_id, monthly_base_salary, salary_day_divisor, days, ordinary_amount,
                                        commissions_amount, commissions_services, commissions_products, commissions_prior,
                                        extras_amount, extras_note, advances_amount, loan_amount, loan_note,
                                        other_deductions, other_deductions_note, gross_amount, deductions_amount, net_amount,
                                        bonus_amount, bonus_note, attendance, inss_amount, ir_amount, pay_mode)
      values (v_run, public._next_document_number('comprobante_salarial', 'CS'), v_staff.id, v_staff.full_name,
              v_staff.role_title, v_start, v_end, v_comp.id, coalesce(v_comp.monthly_base_salary, 0),
              v_comp.salary_day_divisor, v_days, v_ordinary,
              v_commissions, v_com_services, v_com_products, v_com_prior,
              v_extras, nullif(trim(v_line ->> 'extras_note'), ''), v_adv, v_loan, nullif(trim(v_line ->> 'loan_note'), ''),
              v_other, nullif(trim(v_line ->> 'other_deductions_note'), ''), v_gross, v_ded, v_net,
              v_bonus, nullif(trim(v_line ->> 'bonus_note'), ''),
              public._attendance_counts(v_staff.id, v_start, v_end), v_inss, v_ir, v_comp.pay_mode)
      returning id into v_line_id;
    exception
      when exclusion_violation then
        raise exception '% ya tiene una planilla aprobada que se solapa con este período.', v_staff.full_name
          using errcode = 'P0001', hint = 'planilla_duplicada';
      when check_violation then
        raise exception 'Revise los importes de %: los extras, bonos, préstamos y otras deducciones requieren concepto.',
          v_staff.full_name using errcode = 'P0001';
    end;

    update public.commission_entries set payroll_settlement_id = v_line_id
     where id = any(v_entry_ids) and payroll_settlement_id is null;
    get diagnostics v_settled = row_count;
    -- Lo liquidado es exactamente lo sumado en el comprobante.
    if v_settled <> cardinality(v_entry_ids)
       or (select coalesce(sum(amount), 0) from public.commission_entries where payroll_settlement_id = v_line_id)
          <> v_commissions then
      raise exception 'Las comisiones de % cambiaron durante la aprobación; vuelva a calcular la planilla.',
        v_staff.full_name using errcode = '40001', hint = 'comisiones_cambiaron';
    end if;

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
    v_ded_total := v_ded_total + v_ded;
    v_net_total := v_net_total + v_net;
  end loop;

  perform set_config('app.payroll_totals', v_run::text, true);
  update public.payroll_runs set gross_total = v_gross_total, deductions_total = v_ded_total, net_total = v_net_total
   where id = v_run;
  perform set_config('app.payroll_totals', '', true);
  return v_run;
end;
$$;

-- Detalle de las comisiones liquidadas en un comprobante (ventas que las generaron).
create or replace function public.payroll_line_commissions(p_line_id uuid)
returns table (
  entry_id uuid, business_date date, sale_id uuid, sale_number text, description text, applies_to text,
  entry_type text, rule_name text, rate numeric, base_amount numeric, amount numeric, prior_period boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.has_permission('payroll.read') then
    raise exception 'Su usuario no tiene permiso para esta operación.' using errcode = '42501';
  end if;
  return query
    select c.id, c.business_date, c.sale_id, s.number, sl.description, c.applies_to, c.entry_type, c.rule_name,
           c.rate, c.base_amount, c.amount, c.business_date < l.period_start
      from public.commission_entries c
      join public.payroll_lines l on l.id = c.payroll_settlement_id
      join public.sales s on s.id = c.sale_id
      left join public.sale_lines sl on sl.id = c.sale_line_id
     where c.payroll_settlement_id = p_line_id
     order by c.business_date, s.number, sl.line_no, c.created_at;
end;
$$;
revoke execute on function public.payroll_line_commissions(uuid) from public, anon;
grant execute on function public.payroll_line_commissions(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Categorías de servicio predeterminadas (estructura, no datos de la clínica)
-- ---------------------------------------------------------------------------
insert into public.service_categories (source_key, name, sort_order)
values ('categoria:podologia', 'Podología', 1),
       ('categoria:estetica', 'Estética', 2),
       ('categoria:masajes', 'Masajes', 3)
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- 4. Productos de fabricación propia y costos de referencia con historial
-- ---------------------------------------------------------------------------
alter table public.items add column if not exists is_manufactured boolean not null default false;
comment on column public.items.is_manufactured is
  'Producto de fabricación propia. Su costo de fabricación es referencial: la rentabilidad usa el costo de inventario.';

create table if not exists public.item_costs (
  id uuid primary key default gen_random_uuid(),
  source_key text unique,
  item_id uuid not null references public.items(id) on delete restrict,
  valid_from date not null,
  cost_kind text not null check (cost_kind in ('fabricacion', 'adquisicion')),
  unit_cost numeric(12,2) not null check (unit_cost >= 0),
  wholesale_price numeric(12,2) check (wholesale_price is null or wholesale_price >= 0),
  notes text check (notes is null or length(notes) <= 300),
  user_edited boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Fabricación y adquisición llevan vigencias independientes para el mismo producto.
  unique (item_id, cost_kind, valid_from)
);
comment on table public.item_costs is
  'Costo unitario de referencia (fabricación o adquisición) por vigencia. Informativo: el costo reconocido '
  'en ventas e inventario es el promedio ponderado de existencias.';

drop trigger if exists item_costs_guard_history on public.item_costs;
create trigger item_costs_guard_history before insert or update or delete on public.item_costs
  for each row execute function public.guard_effective_history();
drop trigger if exists item_costs_user_edited on public.item_costs;
create trigger item_costs_user_edited before update on public.item_costs
  for each row execute function public.mark_user_edited();
drop trigger if exists item_costs_updated_at on public.item_costs;
create trigger item_costs_updated_at before update on public.item_costs
  for each row execute function public.set_updated_at();

alter table public.item_costs enable row level security;
revoke all on public.item_costs from anon, authenticated;
grant select, insert, update, delete on public.item_costs to authenticated;
grant all on public.item_costs to service_role;
drop policy if exists item_costs_perm_select on public.item_costs;
create policy item_costs_perm_select on public.item_costs for select to authenticated
  using ((select public.has_permission('finance.read')));
drop policy if exists item_costs_perm_write on public.item_costs;
create policy item_costs_perm_write on public.item_costs for all to authenticated
  using ((select public.has_permission('finance.read')) and (select public.has_permission('catalog.write')))
  with check ((select public.has_permission('finance.read')) and (select public.has_permission('catalog.write')));

-- Costo de referencia vigente. Con p_kind elige ese origen; sin él, el principal: fabricación para los
-- productos de fabricación propia y adquisición para los demás (si falta, el otro origen).
create or replace function public.current_item_cost(p_item_id uuid, p_on date default null, p_kind text default null)
returns public.item_costs
language sql
stable
set search_path = ''
as $$
  select c.* from public.item_costs c
    join public.items i on i.id = c.item_id
   where c.item_id = p_item_id and c.valid_from <= coalesce(p_on, public.clinic_today())
     and (p_kind is null or c.cost_kind = p_kind)
   order by (c.cost_kind = case when i.is_manufactured then 'fabricacion' else 'adquisicion' end) desc, c.valid_from desc
   limit 1
$$;
revoke execute on function public.current_item_cost(uuid, date, text) from public, anon;
grant execute on function public.current_item_cost(uuid, date, text) to authenticated;

-- Guardar un costo de referencia y, si se indica, la clasificación del producto, en una sola transacción.
create or replace function public.save_item_cost(
  p_item_id uuid, p_cost_kind text, p_valid_from date, p_unit_cost numeric,
  p_wholesale_price numeric default null, p_notes text default null, p_is_manufactured boolean default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not (public.has_permission('finance.read') and public.has_permission('catalog.write')) then
    raise exception 'Su usuario no tiene permiso para esta operación.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.items where id = p_item_id and kind = 'producto') then
    raise exception 'Producto no encontrado.' using errcode = 'P0001';
  end if;
  if p_cost_kind is null or p_cost_kind not in ('fabricacion', 'adquisicion') then
    raise exception 'Indique si el costo es de fabricación o de adquisición.' using errcode = 'P0001';
  end if;
  if p_unit_cost is null or p_unit_cost < 0 or p_unit_cost <> round(p_unit_cost, 2)
     or (p_wholesale_price is not null and (p_wholesale_price < 0 or p_wholesale_price <> round(p_wholesale_price, 2))) then
    raise exception 'Importes inválidos.' using errcode = 'P0001';
  end if;
  begin
    insert into public.item_costs (item_id, valid_from, cost_kind, unit_cost, wholesale_price, notes)
    values (p_item_id, coalesce(p_valid_from, public.clinic_today()), p_cost_kind, p_unit_cost, p_wholesale_price,
            nullif(trim(p_notes), ''))
    returning id into v_id;
  exception when unique_violation then
    raise exception 'Ya hay un costo de % con esa vigencia para este producto.',
      case p_cost_kind when 'fabricacion' then 'fabricación' else 'adquisición' end
      using errcode = 'P0001', hint = 'costo_duplicado';
  end;
  if p_is_manufactured is not null then
    update public.items set is_manufactured = p_is_manufactured
     where id = p_item_id and is_manufactured is distinct from p_is_manufactured;
  end if;
  return v_id;
end;
$$;
revoke execute on function public.save_item_cost(uuid, text, date, numeric, numeric, text, boolean) from public, anon;
grant execute on function public.save_item_cost(uuid, text, date, numeric, numeric, text, boolean) to authenticated;

-- Rentabilidad por producto y por servicio en un período, con el costo real reconocido
-- en las ventas (promedio ponderado del inventario), no con el costo teórico de fabricación.
-- Resumen separado: venta neta, costo de inventario (productos vendidos e insumos consumidos), margen
-- comercial, comisiones, contribución, gastos y salarios, y resultado final. Si alguna venta o consumo no
-- tiene costo reconocido, los indicadores de ganancia quedan nulos (incompletos) y se informan aparte los
-- importes parciales: nunca se presenta una ganancia incompleta como real.
create or replace function public.report_profitability(p_from date, p_to date)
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
    with lines as (
      select sl.*, s.business_date
        from public.sale_lines sl join public.sales s on s.id = sl.sale_id
       where s.status = 'confirmada' and s.business_date between p_from and p_to
    ), com as (
      select c.sale_line_id, sum(c.amount) as amount
        from public.commission_entries c
        join lines l on l.id = c.sale_line_id
       group by c.sale_line_id
    ), prod as (
      select i.id, i.sku, i.name, i.is_manufactured,
             sum(l.quantity) as units,
             sum(l.line_total) as net,
             sum(l.cost_total) as cost,
             count(*) filter (where l.cost_total is null) as lines_without_cost,
             coalesce(sum(l.line_total) filter (where l.cost_total is null), 0) as net_without_cost,
             coalesce(sum(com.amount), 0) as commissions
        from lines l join public.items i on i.id = l.item_id
        left join com on com.sale_line_id = l.id
       where l.kind = 'producto'
       group by i.id
    ), serv as (
      select sv.id, sv.name, sc.name as category,
             count(*) as count, sum(l.quantity) as units, sum(l.line_total) as net,
             coalesce(sum(com.amount), 0) as commissions
        from lines l join public.services sv on sv.id = l.service_id
        left join public.service_categories sc on sc.id = sv.category_id
        left join com on com.sale_line_id = l.id
       where l.kind = 'servicio'
       group by sv.id, sc.name
    ), used as (
      select m.quantity, m.unit_cost from public.inventory_movements m
        join public.inventory_documents d on d.id = m.document_id
       where d.kind in ('consumo', 'merma') and m.business_date between p_from and p_to
    ), stock as (
      select sb.item_id, sum(sb.quantity) as quantity,
             case when sum(sb.quantity) > 0 and bool_and(sb.cost_status <> 'pendiente')
                  then round(sum(sb.quantity * coalesce(sb.avg_unit_cost, 0)) / sum(sb.quantity), 4) end as avg_cost
        from public.stock_balances sb group by sb.item_id
    ), t as (
      select coalesce((select sum(net) from prod), 0) as products_net,
             coalesce((select sum(net) from serv), 0) as services_net,
             coalesce((select round(sum(cost), 2) from prod), 0) as products_cost,
             coalesce((select sum(lines_without_cost) from prod), 0) as lines_without_cost,
             coalesce((select sum(net_without_cost) from prod), 0) as net_without_cost,
             coalesce((select round(sum(-quantity * unit_cost), 2) from used), 0) as supplies_cost,
             (select count(*) from used where unit_cost is null) as supplies_without_cost,
             coalesce((select sum(amount) from com), 0) as commissions,
             coalesce((select sum(amount) from public.expenses
                        where status = 'registrado' and business_date between p_from and p_to
                          and category <> public._withholding_category()), 0) as expenses,
             coalesce((select sum(ordinary_amount + extras_amount + bonus_amount) from public.payroll_lines
                        where not voided and period_end between p_from and p_to), 0) as salaries
    ), r as (
      select t.*, t.products_net + t.services_net as sales_net,
             t.products_cost + t.supplies_cost as inventory_cost,
             (t.lines_without_cost = 0 and t.supplies_without_cost = 0) as complete,
             -- Parcial: solo lo que tiene costo reconocido (no es una ganancia real si está incompleto).
             t.products_net + t.services_net - t.net_without_cost - t.products_cost - t.supplies_cost as known_margin
        from t
    )
    select jsonb_build_object(
      'summary', (select jsonb_build_object(
          'sales_net', r.sales_net, 'products_net', r.products_net, 'services_net', r.services_net,
          'products_cost', r.products_cost, 'supplies_cost', r.supplies_cost, 'inventory_cost', r.inventory_cost,
          'lines_without_cost', r.lines_without_cost, 'net_without_cost', r.net_without_cost,
          'supplies_without_cost', r.supplies_without_cost, 'complete', r.complete,
          'commissions', r.commissions, 'expenses', r.expenses, 'salaries', r.salaries,
          'commercial_margin', case when r.complete then r.sales_net - r.inventory_cost end,
          'contribution', case when r.complete then r.sales_net - r.inventory_cost - r.commissions end,
          'final_result', case when r.complete
                               then r.sales_net - r.inventory_cost - r.commissions - r.expenses - r.salaries end,
          'known_margin', r.known_margin)
        from r),
      'products', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'item_id', p.id, 'sku', p.sku, 'name', p.name, 'is_manufactured', p.is_manufactured,
                 'units', p.units, 'net', p.net, 'cost', p.cost, 'lines_without_cost', p.lines_without_cost,
                 'net_without_cost', p.net_without_cost,
                 'margin', case when p.lines_without_cost = 0 then p.net - coalesce(p.cost, 0) end,
                 'commissions', p.commissions,
                 'contribution', case when p.lines_without_cost = 0 then p.net - coalesce(p.cost, 0) - p.commissions end,
                 'current_price', (public.current_item_price(p.id, p_to)),
                 'reference_cost', rc.unit_cost, 'reference_cost_kind', rc.cost_kind,
                 'wholesale_price', rc.wholesale_price,
                 'manufacturing_cost', (public.current_item_cost(p.id, p_to, 'fabricacion')).unit_cost,
                 'acquisition_cost', (public.current_item_cost(p.id, p_to, 'adquisicion')).unit_cost,
                 'stock_quantity', st.quantity, 'stock_avg_cost', st.avg_cost)
               order by p.net desc, p.name)
          from prod p
          left join lateral (select * from public.current_item_cost(p.id, p_to)) rc on rc.id is not null
          left join stock st on st.item_id = p.id), '[]'::jsonb),
      'services', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'service_id', s.id, 'name', s.name, 'category', s.category, 'count', s.count,
                 'net', s.net, 'commissions', s.commissions, 'contribution', s.net - s.commissions)
               order by s.net desc, s.name)
          from serv s), '[]'::jsonb),
      'catalog', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'item_id', i.id, 'sku', i.sku, 'name', i.name, 'is_manufactured', i.is_manufactured,
                 'current_price', public.current_item_price(i.id, p_to),
                 'reference_cost', rc.unit_cost, 'reference_cost_kind', rc.cost_kind,
                 'wholesale_price', rc.wholesale_price,
                 'manufacturing_cost', (public.current_item_cost(i.id, p_to, 'fabricacion')).unit_cost,
                 'acquisition_cost', (public.current_item_cost(i.id, p_to, 'adquisicion')).unit_cost,
                 'stock_quantity', st.quantity, 'stock_avg_cost', st.avg_cost)
               order by i.name)
          from public.items i
          left join lateral (select * from public.current_item_cost(i.id, p_to)) rc on rc.id is not null
          left join stock st on st.item_id = i.id
         where i.kind = 'producto' and i.is_active), '[]'::jsonb)
    ));
end;
$$;
revoke execute on function public.report_profitability(date, date) from public, anon;
grant execute on function public.report_profitability(date, date) to authenticated;

-- Carga autorizada de costos de referencia y marca de fabricación (solo service_role).
-- Igual que la carga inicial: idempotente por source_key y sin sobrescribir lo editado por la clínica.
create or replace function public.admin_import_item_costs(payload jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_ins int := 0;
  v_kept int := 0;
  v_skip int := 0;
  v_marked int := 0;
  r record;
  v_item uuid;
begin
  perform set_config('app.importing', 'on', true);
  for r in select * from jsonb_to_recordset(coalesce(payload->'item_costs', '[]'::jsonb))
             as x(source_key text, item_sku text, valid_from date, cost_kind text, unit_cost numeric,
                  wholesale_price numeric, notes text, is_manufactured boolean)
  loop
    select id into v_item from public.items where sku = r.item_sku;
    if v_item is null then
      v_skip := v_skip + 1;
      continue;
    end if;
    if r.is_manufactured is true then
      update public.items set is_manufactured = true where id = v_item and not is_manufactured and not user_edited;
      if found then v_marked := v_marked + 1; end if;
    end if;
    if exists (select 1 from public.item_costs where source_key = r.source_key and user_edited) then
      v_kept := v_kept + 1;
      continue;
    end if;
    insert into public.item_costs (source_key, item_id, valid_from, cost_kind, unit_cost, wholesale_price, notes)
    values (r.source_key, v_item, r.valid_from, r.cost_kind, r.unit_cost, r.wholesale_price, r.notes)
    on conflict (source_key) do update
      set unit_cost = excluded.unit_cost, wholesale_price = excluded.wholesale_price, notes = excluded.notes,
          cost_kind = excluded.cost_kind
      where not public.item_costs.user_edited;
    v_ins := v_ins + 1;
  end loop;
  perform set_config('app.importing', 'off', true);
  return jsonb_build_object('item_costs', jsonb_build_object('upserted', v_ins, 'kept_user_edited', v_kept,
                                                             'missing_item', v_skip),
                            'items_marked_manufactured', v_marked);
end;
$$;
revoke execute on function public.admin_import_item_costs(jsonb) from public, anon, authenticated;
grant execute on function public.admin_import_item_costs(jsonb) to service_role;

-- ---------------------------------------------------------------------------
-- Reporte de comisiones: agrega el destino (servicio/producto) para el desglose.
-- Cambia la forma del resultado, por eso se reemplaza la función (misma seguridad y permisos).
-- ---------------------------------------------------------------------------
drop function if exists public.report_commissions(date, date, uuid);
create function public.report_commissions(p_from date, p_to date, p_staff_id uuid default null)
returns table (
  entry_id uuid, business_date date, staff_id uuid, staff_name text, sale_id uuid, sale_number text,
  sale_status text, description text, entry_type text, rule_name text, rule_valid_from date, rate numeric,
  base_amount numeric, amount numeric, applies_to text)
language plpgsql
stable
set search_path = ''
as $$
begin
  if not public.has_permission('finance.read') then
    raise exception 'Su usuario no tiene permiso para esta operación.' using errcode = '42501';
  end if;
  return query select c.id, c.business_date, st.id, st.full_name, s.id, s.number, s.status, sl.description, c.entry_type,
         c.rule_name, c.rule_valid_from, c.rate, c.base_amount, c.amount, c.applies_to
    from public.commission_entries c
    join public.staff_members st on st.id = c.staff_id
    join public.sales s on s.id = c.sale_id
    join public.sale_lines sl on sl.id = c.sale_line_id
   where c.business_date between p_from and p_to and (p_staff_id is null or c.staff_id = p_staff_id)
   order by st.full_name, c.business_date, s.number, c.entry_type;
end;
$$;
revoke execute on function public.report_commissions(date, date, uuid) from public, anon;
grant execute on function public.report_commissions(date, date, uuid) to authenticated, service_role;
