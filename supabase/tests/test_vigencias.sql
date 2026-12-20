-- Fase 2: vigencias. El historial no se reescribe; los cambios se registran desde hoy o una fecha futura.
begin;

insert into auth.users (id, email) values ('00000000-0000-4000-8000-0000000000a1', 'admin@ejemplo.test');
insert into public.app_admins (user_id) values ('00000000-0000-4000-8000-0000000000a1');

-- Datos con vigencia pasada, como los de la carga inicial (app.importing).
select set_config('app.importing', 'on', true);
insert into public.items (id, name, kind) values ('70000000-0000-4000-8000-000000000001', 'Producto QA', 'producto');
insert into public.item_prices (item_id, valid_from, sale_price)
  values ('70000000-0000-4000-8000-000000000001', date '2026-06-15', 150);
insert into public.staff_members (id, full_name) values ('70000000-0000-4000-8000-000000000002', 'Persona QA');
insert into public.staff_compensation (staff_id, valid_from, monthly_base_salary, salary_day_divisor)
  values ('70000000-0000-4000-8000-000000000002', date '2026-06-15', 9000, 30);
insert into public.commission_rules (id, name, applies_to, rate, staff_id, valid_from)
  values ('70000000-0000-4000-8000-000000000003', 'Regla QA', 'producto', 0.2,
          '70000000-0000-4000-8000-000000000002', date '2026-06-15');
select set_config('app.importing', 'off', true);

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000a1';

do $$
declare
  v_new uuid;
  v_msg text;
begin
  -- Precio: la vigencia pasada no se edita ni se borra; se agrega una nueva desde hoy o futura.
  begin
    update public.item_prices set sale_price = 175 where item_id = '70000000-0000-4000-8000-000000000001';
    raise exception 'debió proteger el historial';
  exception when raise_exception then
    get stacked diagnostics v_msg = message_text;
    assert v_msg not like 'debió%', v_msg;
  end;
  begin
    delete from public.item_prices where item_id = '70000000-0000-4000-8000-000000000001';
    raise exception 'debió impedir borrar historial';
  exception when raise_exception then
    get stacked diagnostics v_msg = message_text;
    assert v_msg not like 'debió%', v_msg;
  end;
  begin
    insert into public.item_prices (item_id, valid_from, sale_price)
    values ('70000000-0000-4000-8000-000000000001', public.clinic_today() - 1, 175);
    raise exception 'debió impedir vigencia retroactiva';
  exception when raise_exception then
    get stacked diagnostics v_msg = message_text;
    assert v_msg not like 'debió%', v_msg;
  end;
  insert into public.item_prices (item_id, valid_from, sale_price)
    values ('70000000-0000-4000-8000-000000000001', public.clinic_today() + 10, 175);
  -- Una vigencia futura se corrige o elimina antes de comenzar.
  update public.item_prices set sale_price = 180
   where item_id = '70000000-0000-4000-8000-000000000001' and valid_from = public.clinic_today() + 10;
  delete from public.item_prices
   where item_id = '70000000-0000-4000-8000-000000000001' and valid_from = public.clinic_today() + 10;
  -- Corrección del mismo día.
  insert into public.item_prices (item_id, valid_from, sale_price)
    values ('70000000-0000-4000-8000-000000000001', public.clinic_today(), 170);
  update public.item_prices set sale_price = 172
   where item_id = '70000000-0000-4000-8000-000000000001' and valid_from = public.clinic_today();
  assert (select count(*) from public.item_prices where item_id = '70000000-0000-4000-8000-000000000001') = 2,
    'historial conservado';

  -- Salario: igual.
  begin
    update public.staff_compensation set monthly_base_salary = 1 where staff_id = '70000000-0000-4000-8000-000000000002';
    raise exception 'debió proteger salario histórico';
  exception when raise_exception then
    get stacked diagnostics v_msg = message_text;
    assert v_msg not like 'debió%', v_msg;
  end;
  insert into public.staff_compensation (staff_id, valid_from, monthly_base_salary, salary_day_divisor)
    values ('70000000-0000-4000-8000-000000000002', public.clinic_today() + 1, 9500, 30);

  -- Regla vigente: nombre, notas y estado cambian; el porcentaje requiere nueva vigencia.
  update public.commission_rules set name = 'Regla QA renombrada', notes = 'nota', is_active = false
   where id = '70000000-0000-4000-8000-000000000003';
  begin
    update public.commission_rules set rate = 0.25 where id = '70000000-0000-4000-8000-000000000003';
    raise exception 'debió exigir nueva vigencia';
  exception when raise_exception then
    get stacked diagnostics v_msg = message_text;
    assert v_msg not like 'debió%', v_msg;
  end;
  begin
    delete from public.commission_rules where id = '70000000-0000-4000-8000-000000000003';
    raise exception 'debió impedir borrar regla histórica';
  exception when raise_exception then
    get stacked diagnostics v_msg = message_text;
    assert v_msg not like 'debió%', v_msg;
  end;
  begin
    perform public.new_commission_rule_version('70000000-0000-4000-8000-000000000003', public.clinic_today() - 1, 0.25);
    raise exception 'debió rechazar vigencia pasada';
  exception when raise_exception then
    get stacked diagnostics v_msg = message_text;
    assert v_msg not like 'debió%', v_msg;
  end;
  v_new := public.new_commission_rule_version('70000000-0000-4000-8000-000000000003', public.clinic_today() + 1, 0.25, 'Aumento');
  assert (select valid_to from public.commission_rules where id = '70000000-0000-4000-8000-000000000003') = public.clinic_today(),
    'regla anterior cerrada';
  assert (select (rate, staff_id, valid_from, is_active) from public.commission_rules where id = v_new)
         = (0.25::numeric(7, 6), '70000000-0000-4000-8000-000000000002'::uuid, public.clinic_today() + 1, false),
    'nueva vigencia con el mismo destino y empleado';
  -- La nueva (futura) se puede corregir.
  update public.commission_rules set rate = 0.22 where id = v_new;
end $$;

rollback;
