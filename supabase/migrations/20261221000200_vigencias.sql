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

-- Nueva vigencia de una regla: cierra la actual el día anterior y crea la nueva con el porcentaje indicado.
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
  v_new uuid;
begin
  if not public.is_admin() then
    raise exception 'Su usuario no tiene permiso para esta operación.' using errcode = '42501';
  end if;
  select * into v from public.commission_rules where id = p_id for update;
  if v.id is null then
    raise exception 'No se encontró la regla.' using errcode = 'P0002';
  end if;
  if p_valid_from is null or p_valid_from < public.clinic_today() then
    raise exception 'La nueva vigencia debe comenzar hoy o en una fecha futura.' using errcode = 'P0001';
  end if;
  if p_valid_from <= v.valid_from then
    raise exception 'La nueva vigencia debe comenzar después del %.', to_char(v.valid_from, 'DD/MM/YYYY')
      using errcode = 'P0001';
  end if;
  if v.valid_to is not null and v.valid_to < p_valid_from - 1 then
    raise exception 'La regla ya está cerrada; cree una regla nueva.' using errcode = 'P0001';
  end if;
  update public.commission_rules set valid_to = p_valid_from - 1 where id = v.id;
  insert into public.commission_rules (name, applies_to, rate, service_id, item_id, staff_id, valid_from, notes, is_active)
  values (v.name, v.applies_to, p_rate, v.service_id, v.item_id, v.staff_id, p_valid_from,
          coalesce(nullif(trim(p_notes), ''), v.notes), v.is_active)
  returning id into v_new;
  return v_new;
end;
$$;

revoke execute on function public.guard_effective_history() from public;
revoke execute on function public.guard_commission_history() from public;
revoke execute on function public.new_commission_rule_version(uuid, date, numeric, text) from public;
grant execute on function public.new_commission_rule_version(uuid, date, numeric, text) to authenticated;
