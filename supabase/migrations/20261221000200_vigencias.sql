-- Podo Life Gestión — Fase 2: vigencias de precios, tarifas, salarios y reglas de comisión.
--
-- Una vigencia que ya comenzó (valid_from anterior a hoy, hora de la clínica) es historial: no se
-- modifica ni se elimina. Los cambios se registran como una nueva vigencia desde hoy o una fecha
-- futura. La vigencia que empieza hoy puede corregirse el mismo día. La carga inicial autorizada
-- (app.importing = on) conserva su comportamiento.

create or replace function public.guard_effective_history()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if coalesce(current_setting('app.importing', true), '') = 'on' then
    return coalesce(new, old);
  end if;
  if tg_op in ('UPDATE', 'DELETE') and old.valid_from < public.clinic_today() then
    raise exception 'La vigencia desde el % ya está en curso o cerrada y forma parte del historial. Registre una nueva vigencia.',
      to_char(old.valid_from, 'DD/MM/YYYY') using errcode = 'P0001';
  end if;
  if tg_op in ('INSERT', 'UPDATE') and new.valid_from < public.clinic_today() then
    raise exception 'Las vigencias se registran desde hoy o una fecha futura.' using errcode = 'P0001';
  end if;
  return coalesce(new, old);
end;
$$;

create trigger item_prices_guard_history
  before insert or update or delete on public.item_prices
  for each row execute function public.guard_effective_history();
create trigger service_prices_guard_history
  before insert or update or delete on public.service_prices
  for each row execute function public.guard_effective_history();
create trigger staff_compensation_guard_history
  before insert or update or delete on public.staff_compensation
  for each row execute function public.guard_effective_history();

-- Reglas de comisión: en una regla ya vigente solo cambian nombre, notas, estado y fecha de cierre.
create or replace function public.guard_commission_history()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if coalesce(current_setting('app.importing', true), '') = 'on' then
    return coalesce(new, old);
  end if;
  if tg_op = 'INSERT' then
    if new.valid_from < public.clinic_today() then
      raise exception 'Las reglas se registran con vigencia desde hoy o una fecha futura.' using errcode = 'P0001';
    end if;
    return new;
  end if;
  if old.valid_from >= public.clinic_today() then
    if tg_op = 'UPDATE' and new.valid_from < public.clinic_today() then
      raise exception 'Las reglas se registran con vigencia desde hoy o una fecha futura.' using errcode = 'P0001';
    end if;
    return coalesce(new, old);
  end if;
  if tg_op = 'DELETE' then
    raise exception 'La regla ya estuvo vigente y forma parte del historial: desactívela o ciérrela en lugar de eliminarla.'
      using errcode = 'P0001';
  end if;
  if (new.rate, new.applies_to, new.service_id, new.item_id, new.staff_id, new.valid_from)
     is distinct from (old.rate, old.applies_to, old.service_id, old.item_id, old.staff_id, old.valid_from) then
    raise exception 'La regla ya está vigente: para cambiar porcentaje, destino o empleado registre una nueva vigencia.'
      using errcode = 'P0001';
  end if;
  if new.valid_to is distinct from old.valid_to and new.valid_to is not null
     and new.valid_to < public.clinic_today() - 1 then
    raise exception 'La fecha de cierre no puede ser anterior a ayer.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create trigger commission_rules_guard_history
  before insert or update or delete on public.commission_rules
  for each row execute function public.guard_commission_history();

-- ---------------------------------------------------------------------------
-- Reglas sin ambigüedad.
-- Alcance de una regla: destino (servicio, producto o equipo), servicio o producto concreto (o
-- todos) y empleado (o todo el personal). Dos reglas ACTIVAS del mismo alcance no pueden tener
-- vigencias que se superpongan. Las inactivas (p. ej. la propuesta de equipo de la carga inicial)
-- no cuentan hasta activarse. Un bloqueo consultivo por alcance serializa las altas simultáneas.
-- La carga inicial autorizada no se valida aquí: conserva las reglas precargadas tal como están.
-- ---------------------------------------------------------------------------
create or replace function public._commission_scope(p_applies_to text, p_service_id uuid, p_item_id uuid, p_staff_id uuid)
returns text
language sql
immutable
set search_path = ''
as $$
  select concat_ws('|', p_applies_to, coalesce(p_service_id::text, '*'), coalesce(p_item_id::text, '*'),
                   coalesce(p_staff_id::text, '*'))
$$;

create or replace function public.guard_commission_overlap()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_other public.commission_rules;
begin
  if coalesce(current_setting('app.importing', true), '') = 'on' or not new.is_active then
    return new;
  end if;
  if tg_op = 'UPDATE'
     and old.is_active
     and (new.applies_to, new.service_id, new.item_id, new.staff_id, new.valid_from, new.valid_to)
         is not distinct from (old.applies_to, old.service_id, old.item_id, old.staff_id, old.valid_from, old.valid_to) then
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtextextended(
    'commission:' || public._commission_scope(new.applies_to, new.service_id, new.item_id, new.staff_id), 0));
  select * into v_other from public.commission_rules r
   where r.id <> new.id and r.is_active
     and public._commission_scope(r.applies_to, r.service_id, r.item_id, r.staff_id)
         = public._commission_scope(new.applies_to, new.service_id, new.item_id, new.staff_id)
     and daterange(r.valid_from, r.valid_to, '[]') && daterange(new.valid_from, new.valid_to, '[]')
   order by r.valid_from
   limit 1;
  if v_other.id is not null then
    raise exception 'Ya existe una regla activa con el mismo alcance en ese período («%», desde el %). Ajuste las fechas o registre una nueva vigencia de esa regla.',
      v_other.name, to_char(v_other.valid_from, 'DD/MM/YYYY')
      using errcode = 'P0001', hint = 'comision_superpuesta';
  end if;
  return new;
end;
$$;

create trigger commission_rules_guard_overlap
  before insert or update on public.commission_rules
  for each row execute function public.guard_commission_overlap();

-- Regla aplicable a una operación (fases 3 y 5). SECURITY INVOKER: se aplica la RLS de
-- commission_rules (solo el administrador las lee; service_role la omite por diseño de Supabase).
-- Precedencia, de mayor a menor:
-- 1) regla del empleado sobre la general; 2) regla del servicio o producto concreto sobre la del destino.
-- Dentro de un mismo alcance la vigencia es única (ver guard_commission_overlap).
create or replace function public.effective_commission_rule(
  p_applies_to text, p_staff_id uuid, p_service_id uuid, p_item_id uuid, p_on date
)
returns public.commission_rules
language sql
stable
security invoker
set search_path = ''
as $$
  select r.* from public.commission_rules r
   where r.is_active and r.applies_to = p_applies_to
     and (r.staff_id is null or r.staff_id = p_staff_id)
     and (r.service_id is null or r.service_id = p_service_id)
     and (r.item_id is null or r.item_id = p_item_id)
     and p_on between r.valid_from and coalesce(r.valid_to, 'infinity'::date)
   order by (r.staff_id is not null) desc, (r.service_id is not null or r.item_id is not null) desc, r.valid_from desc
   limit 1
$$;

-- Nueva vigencia de una regla: cierra la actual el día anterior y crea la nueva con el porcentaje
-- indicado. Si ya hay una vigencia posterior programada, la nueva se intercala y termina el día
-- anterior a esa sucesora; también respeta el cierre que tuviera la regla original.
create or replace function public.new_commission_rule_version(
  p_id uuid,
  p_valid_from date,
  p_rate numeric,
  p_notes text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.commission_rules;
  v_next date;
  v_to date;
  v_new uuid;
begin
  if not public.is_admin() then
    raise exception 'Su usuario no tiene permiso para esta operación.' using errcode = '42501';
  end if;
  select * into v from public.commission_rules where id = p_id for update;
  if v.id is null then
    raise exception 'No se encontró la regla.' using errcode = 'P0002';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(
    'commission:' || public._commission_scope(v.applies_to, v.service_id, v.item_id, v.staff_id), 0));
  if p_valid_from is null or p_valid_from < public.clinic_today() then
    raise exception 'La nueva vigencia debe comenzar hoy o en una fecha futura.' using errcode = 'P0001';
  end if;
  if p_valid_from <= v.valid_from then
    raise exception 'La nueva vigencia debe comenzar después del %.', to_char(v.valid_from, 'DD/MM/YYYY')
      using errcode = 'P0001';
  end if;
  if v.valid_to is not null and v.valid_to < p_valid_from then
    raise exception 'La regla ya está cerrada en esa fecha; cree una regla nueva.' using errcode = 'P0001';
  end if;
  select min(r.valid_from) into v_next from public.commission_rules r
   where r.id <> v.id and r.is_active and r.valid_from > v.valid_from
     and public._commission_scope(r.applies_to, r.service_id, r.item_id, r.staff_id)
         = public._commission_scope(v.applies_to, v.service_id, v.item_id, v.staff_id);
  if v_next is not null and p_valid_from >= v_next then
    raise exception 'Ya hay una vigencia programada desde el %; registre el cambio sobre esa vigencia.',
      to_char(v_next, 'DD/MM/YYYY') using errcode = 'P0001';
  end if;
  v_to := least(v.valid_to, v_next - 1);
  update public.commission_rules set valid_to = p_valid_from - 1 where id = v.id;
  insert into public.commission_rules (name, applies_to, rate, service_id, item_id, staff_id, valid_from, valid_to,
                                       notes, is_active)
  values (v.name, v.applies_to, p_rate, v.service_id, v.item_id, v.staff_id, p_valid_from, v_to,
          coalesce(nullif(trim(p_notes), ''), v.notes), v.is_active)
  returning id into v_new;
  return v_new;
end;
$$;

revoke execute on function public.guard_effective_history() from public;
revoke execute on function public.guard_commission_history() from public;
revoke execute on function public.guard_commission_overlap() from public;
revoke execute on function public._commission_scope(text, uuid, uuid, uuid) from public;
revoke execute on function public.effective_commission_rule(text, uuid, uuid, uuid, date) from public;
grant execute on function public.effective_commission_rule(text, uuid, uuid, uuid, date) to authenticated, service_role;
revoke execute on function public.new_commission_rule_version(uuid, date, numeric, text) from public;
grant execute on function public.new_commission_rule_version(uuid, date, numeric, text) to authenticated;

-- ACL explícitas (ver la nota de la migración de agenda sobre los privilegios predeterminados).
revoke execute on function public.guard_effective_history() from anon, authenticated;
revoke execute on function public.guard_commission_history() from anon, authenticated;
revoke execute on function public.guard_commission_overlap() from anon, authenticated;
revoke execute on function public._commission_scope(text, uuid, uuid, uuid) from anon, authenticated;
revoke execute on function public.effective_commission_rule(text, uuid, uuid, uuid, date) from anon;
revoke execute on function public.new_commission_rule_version(uuid, date, numeric, text) from anon;
