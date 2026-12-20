-- Pruebas de RLS y privilegios. Se ejecutan dentro de una transacción revertida.
begin;

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000000001', 'admin@ejemplo.test'),
  ('00000000-0000-4000-8000-000000000002', 'otro@ejemplo.test');
insert into public.app_admins (user_id, display_name)
  values ('00000000-0000-4000-8000-000000000001', 'Administración QA');

-- 1. Anónimo: sin acceso a datos.
set local role anon;
do $$
begin
  begin
    perform 1 from public.clinic_settings;
    raise exception 'anon no debería leer clinic_settings';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from public.branches;
    raise exception 'anon no debería leer branches';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

-- 2. Autenticado sin registro de administrador: no ve ni escribe nada.
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000002';
do $$
begin
  assert (select count(*) from public.clinic_settings) = 0, 'no admin no debe ver la configuración';
  assert (select count(*) from public.app_admins) = 0, 'no admin no debe ver administradores';
  assert not public.is_admin(), 'is_admin() debe ser falso';
  begin
    insert into public.branches (code, name) values ('NOADM', 'No permitido');
    raise exception 'no admin no debería crear sucursales';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

-- 3. Administrador: CRUD de configuración.
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
do $$
declare
  v_branch uuid;
begin
  assert public.is_admin(), 'is_admin() debe ser verdadero';
  assert (select count(*) from public.app_admins) = 1, 'el admin ve solo su fila';
  assert (select currency_code from public.clinic_settings) = 'NIO', 'moneda NIO';
  assert (select time_zone from public.clinic_settings) = 'America/Managua', 'zona horaria';

  update public.clinic_settings set phone = '0000-0000' where id = 1;
  assert (select phone from public.clinic_settings) = '0000-0000', 'actualización de configuración';

  begin
    insert into public.clinic_settings (id) values (2);
    raise exception 'no se debe crear otra fila de configuración';
  exception when insufficient_privilege then null;
  end;

  begin
    update public.clinic_settings set currency_code = 'USD' where id = 1;
    raise exception 'la moneda debe permanecer NIO';
  exception when check_violation then null;
  end;

  insert into public.branches (code, name) values ('QA-CENTRAL', 'Sucursal QA') returning id into v_branch;
  insert into public.warehouses (branch_id, code, name, purpose) values (v_branch, 'QA-VENTA', 'Vitrina QA', 'venta');
  insert into public.payment_methods (code, name, kind) values ('QA-EFE', 'Efectivo QA', 'efectivo');

  -- Eliminar solo registros sin dependencias.
  begin
    delete from public.branches where id = v_branch;
    raise exception 'no se debe eliminar una sucursal con almacenes';
  exception when foreign_key_violation then null;
  end;
  delete from public.payment_methods where code = 'QA-EFE';
  assert not exists (select 1 from public.payment_methods where code = 'QA-EFE'), 'eliminación sin dependencias';

  -- Validaciones de formato.
  begin
    insert into public.branches (code, name) values ('minúsculas', 'Código inválido');
    raise exception 'código inválido aceptado';
  exception when check_violation then null;
  end;

  -- Precio de venta solo para productos comerciales.
  insert into public.items (sku, name, kind) values ('QA-SUM-1', 'Suministro QA', 'suministro');
  begin
    insert into public.item_prices (item_id, valid_from, sale_price)
      select id, current_date, 10 from public.items where sku = 'QA-SUM-1';
    raise exception 'un suministro no debe tener precio de venta';
  exception when check_violation then null;
  end;

  -- Ediciones desde la app marcan user_edited.
  update public.items set name = 'Suministro QA editado' where sku = 'QA-SUM-1';
  assert (select user_edited from public.items where sku = 'QA-SUM-1'), 'user_edited tras edición';

  -- La carga inicial no está disponible para el cliente.
  begin
    perform public.admin_import_catalog('{}'::jsonb);
    raise exception 'el cliente no debe ejecutar la carga inicial';
  exception when insufficient_privilege then null;
  end;

  -- Las tasas de comisión se limitan a 0–1.
  begin
    insert into public.commission_rules (name, applies_to, rate, valid_from) values ('Inválida', 'equipo', 4, current_date);
    raise exception 'tasa fuera de rango aceptada';
  exception when check_violation then null;
  end;
end $$;
reset role;

rollback;
