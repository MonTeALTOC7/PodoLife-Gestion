#!/usr/bin/env bash
# Aplica las migraciones en un PostgreSQL local efímero y ejecuta las pruebas SQL.
# Requiere los binarios de PostgreSQL (initdb, pg_ctl, psql). No usa el proyecto cloud.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
PG_BIN="${PG_BIN:-$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)}"
WORK="$(mktemp -d)"
PORT="${PGTEST_PORT:-54329}"
RUN_AS=()
if [ "$(id -u)" = "0" ]; then
  chown postgres "$WORK"
  RUN_AS=(runuser -u postgres --)
fi

cleanup() {
  "${RUN_AS[@]}" "$PG_BIN/pg_ctl" -D "$WORK/data" -m immediate stop >/dev/null 2>&1 || true
  rm -rf "$WORK"
}
trap cleanup EXIT

"${RUN_AS[@]}" "$PG_BIN/initdb" -D "$WORK/data" -U postgres --auth=trust -E UTF8 --locale=C.UTF-8 >/dev/null
"${RUN_AS[@]}" "$PG_BIN/pg_ctl" -D "$WORK/data" -o "-p $PORT -k $WORK -c listen_addresses=''" -l "$WORK/log" -w start >/dev/null

export PGOPTIONS="-c client_min_messages=warning"
PSQL=("$PG_BIN/psql" -h "$WORK" -p "$PORT" -U postgres -d postgres -v ON_ERROR_STOP=1 -q -X)

"${PSQL[@]}" -f "$ROOT/supabase/tests/shim_supabase.sql"
for f in "$ROOT"/supabase/migrations/*.sql; do
  echo "→ migración $(basename "$f")"
  "${PSQL[@]}" -f "$f"
done

status=0
for t in "$ROOT"/supabase/tests/test_*.sql; do
  if "${PSQL[@]}" -f "$t"; then
    echo "✓ $(basename "$t")"
  else
    echo "✗ $(basename "$t")"
    status=1
  fi
done
# Contrato importador (JS) ↔ función SQL: el documento generado por el extractor real se carga dos veces.
if command -v node >/dev/null 2>&1; then
  node "$ROOT/scripts/import/fixture-payload.ts" > "$WORK/payload.json"
  chmod a+r "$WORK/payload.json"
  if "${PSQL[@]}" -v payload="$(cat "$WORK/payload.json")" <<'SQL'
begin;
select set_config('app.payload', :'payload', true) is not null as payload_cargado \gset
set local role service_role;
do $$
declare
  first jsonb := public.admin_import_catalog(current_setting('app.payload')::jsonb);
  second jsonb := public.admin_import_catalog(current_setting('app.payload')::jsonb);
begin
  -- Libro ficticio con la estructura real: 8 productos + 13 insumos, 7 precios, 4 empleados, 2 reglas (equipo inactiva).
  assert (first #>> '{items,inserted}')::int = 21, 'artículos: ' || first::text;
  assert (select count(*) from public.items where kind = 'producto') = 8, 'productos';
  assert (select count(*) from public.items where kind = 'suministro') = 13, 'insumos';
  assert (first #>> '{item_prices,inserted}')::int = 7, 'precios: ' || first::text;
  assert (first #>> '{staff_members,inserted}')::int = 4, 'personal: ' || first::text;
  assert (select count(*) from public.staff_compensation where monthly_base_salary is not null) = 3, 'salarios';
  assert (first #>> '{services,inserted}')::int = 4, 'servicios: ' || first::text;
  assert (first #>> '{service_prices,inserted}')::int = 0, 'sin tarifas inventadas';
  assert (first #>> '{commission_rules,inserted}')::int = 2, 'reglas: ' || first::text;
  assert (select rate = 0.2 and is_active from public.commission_rules where source_key = 'rule:producto'), 'regla productos';
  assert (select rate = 0.04 and not is_active from public.commission_rules where source_key = 'rule:equipo'), 'equipo inactiva';
  assert not exists (select 1 from public.commission_rules where applies_to = 'servicio'), 'sin reglas de servicio';
  assert exists (select 1 from public.catalog_review_flags where entity_key = 'rule:equipo' and field = 'activation'
                   and resolved_at is null), 'activación pendiente';
  assert (first #>> '{review_flags,inserted}')::int = jsonb_array_length(current_setting('app.payload')::jsonb->'review_flags'),
    'campos pendientes: ' || first::text;
  assert exists (select 1 from public.catalog_review_flags where entity_key = 'item:crema-cebo'
                   and field = 'sale_price' and reason = 'conflicto' and observed = '[300, 920]'::jsonb), 'conflicto sebo';
  assert not exists (select 1 from public.item_prices p join public.items i on i.id = p.item_id
                      where i.source_key = 'item:crema-cebo'), 'sebo sin precio';
  -- Repetir la carga no duplica ni cambia nada.
  assert (second #>> '{items,inserted}')::int = 0 and (second #>> '{items,updated}')::int = 0, 'idempotencia: ' || second::text;
  assert (second #>> '{item_prices,inserted}')::int = 0 and (second #>> '{review_flags,inserted}')::int = 0, 'idempotencia 2';
  assert (select count(*) from public.items) = 21 and (select count(*) from public.item_prices) = 7, 'sin duplicados';
end $$;
rollback;
SQL
  then
    echo "✓ contrato importador ↔ admin_import_catalog"
  else
    echo "✗ contrato importador ↔ admin_import_catalog"
    status=1
  fi
fi

# Concurrencia real (dos conexiones) en una base exclusiva, porque sus datos quedan confirmados.
"${PSQL[@]}" -c "create database concurrencia"
CON=("$PG_BIN/psql" -h "$WORK" -p "$PORT" -U postgres -d concurrencia -q -X)
grep -v "^create role " "$ROOT/supabase/tests/shim_supabase.sql" | "${CON[@]}" -v ON_ERROR_STOP=1
for f in "$ROOT"/supabase/migrations/*.sql; do "${CON[@]}" -v ON_ERROR_STOP=1 -f "$f"; done
if bash "$ROOT/supabase/tests/concurrencia_caja.sh" "${CON[@]}"; then
  echo "✓ concurrencia de caja"
else
  echo "✗ concurrencia de caja"
  status=1
fi
if bash "$ROOT/supabase/tests/concurrencia_planilla.sh" "${CON[@]}"; then
  echo "✓ concurrencia de planilla"
else
  echo "✗ concurrencia de planilla"
  status=1
fi

# Limpieza selectiva de datos de prueba, en otra base desechable.
"${PSQL[@]}" -c "create database limpieza"
LIM=("$PG_BIN/psql" -h "$WORK" -p "$PORT" -U postgres -d limpieza -q -X)
grep -v "^create role " "$ROOT/supabase/tests/shim_supabase.sql" | "${LIM[@]}" -v ON_ERROR_STOP=1
for f in "$ROOT"/supabase/migrations/*.sql; do "${LIM[@]}" -v ON_ERROR_STOP=1 -f "$f"; done
mkdir -p "$WORK/limpieza" && chmod 777 "$WORK/limpieza"
if "${RUN_AS[@]}" env PATH="$PG_BIN:$PATH" PGOPTIONS="$PGOPTIONS" \
  LIMPIEZA_URL="host=$WORK port=$PORT user=postgres dbname=limpieza" \
  bash "$ROOT/supabase/tests/limpieza_test.sh" "$WORK/limpieza" "${LIM[@]}"; then
  echo "✓ limpieza selectiva"
else
  echo "✗ limpieza selectiva"
  status=1
fi

# Actualización de la nube: base con solo las migraciones ya aplicadas en producción y un catálogo
# cargado; se aplican las pendientes y cada tabla existente debe quedar idéntica (misma huella).
if command -v node >/dev/null 2>&1; then
  "${PSQL[@]}" -c "create database actualizacion"
  UPG=("$PG_BIN/psql" -h "$WORK" -p "$PORT" -U postgres -d actualizacion -v ON_ERROR_STOP=1 -q -X)
  ok=1
  # Los roles son del clúster y ya existen: solo se crean los esquemas y funciones del entorno.
  grep -v "^create role " "$ROOT/supabase/tests/shim_supabase.sql" | "${UPG[@]}" || ok=0
  for f in "$ROOT"/supabase/migrations/2026122[01]*.sql; do "${UPG[@]}" -f "$f" || ok=0; done
  "${UPG[@]}" -v payload="$(cat "$WORK/payload.json")" <<'SQL' || ok=0
select set_config('app.payload', :'payload', false) is not null as cargado \gset
set role service_role;
select public.admin_import_catalog(current_setting('app.payload')::jsonb) is not null as importado \gset
reset role;
create schema verif;
create table verif.huellas as
  select c.relname as tabla,
         (xpath('/row/h/text()', query_to_xml(format(
           'select md5(coalesce(string_agg(t::text, %L order by t::text), %L)) as h from public.%I t', '|', '', c.relname),
           false, true, '')))[1]::text as huella
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind = 'r';
SQL
  for f in "$ROOT"/supabase/migrations/2026122[23]*.sql; do "${UPG[@]}" -f "$f" || ok=0; done
  "${UPG[@]}" <<'SQL' || ok=0
do $$
declare
  r record;
  v text;
  n int := 0;
begin
  for r in select * from verif.huellas loop
    execute format('select md5(coalesce(string_agg(t::text, %L order by t::text), %L)) from public.%I t', '|', '', r.tabla)
      into v;
    assert v = r.huella, 'la tabla ' || r.tabla || ' cambió al aplicar las migraciones pendientes';
    n := n + 1;
  end loop;
  assert (select count(*) from public.items) > 0, 'catálogo cargado';
  raise notice 'tablas existentes intactas: %', n;
end $$;
SQL
  # Segunda actualización: con una caja ya cerrada (cierre histórico con faltante) y pacientes, se aplican
  # las migraciones de controles y roles; ninguna fila existente cambia (cash_sessions: columnas originales).
  "${UPG[@]}" <<'SQL' || ok=0
insert into auth.users (id, email) values ('00000000-0000-4000-8000-0000000000a1', 'admin@ejemplo.test');
insert into public.app_admins (user_id) values ('00000000-0000-4000-8000-0000000000a1');
insert into public.branches (id, code, name) values ('71000000-0000-4000-8000-000000000001', 'QA-UP', 'Sucursal UP');
insert into public.patients (full_name) values ('Paciente histórico');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000a1';
select public.close_cash_session(public.open_cash_session('71000000-0000-4000-8000-000000000001', 1000), 900) is not null as cerrada \gset
reset role;
create table verif.huellas2 as
  select c.relname as tabla,
         (xpath('/row/h/text()', query_to_xml(format(
           'select md5(coalesce(string_agg(to_jsonb(t)::text, %L order by to_jsonb(t)::text), %L)) as h from public.%I t', '|', '', c.relname),
           false, true, '')))[1]::text as huella
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind = 'r';
SQL
  for f in "$ROOT"/supabase/migrations/2026122[45]*.sql; do "${UPG[@]}" -f "$f" || ok=0; done
  "${UPG[@]}" <<'SQL' || ok=0
do $$
declare
  r record;
  v text;
  n int := 0;
begin
  for r in select * from verif.huellas2 loop
    execute format('select md5(coalesce(string_agg((to_jsonb(t) - %L::text[])::text, %L order by (to_jsonb(t) - %L::text[])::text), %L)) from public.%I t',
      case when r.tabla = 'cash_sessions' then '{close_kind,authorized_by,authorized_at,exception_note,final_denominations,self_authorized}' else '{}' end,
      '|', case when r.tabla = 'cash_sessions' then '{close_kind,authorized_by,authorized_at,exception_note,final_denominations,self_authorized}' else '{}' end, '', r.tabla)
      into v;
    assert v = r.huella, 'la tabla ' || r.tabla || ' cambió al aplicar los controles y roles';
    n := n + 1;
  end loop;
  assert (select difference from public.cash_sessions) = -100 and (select close_kind from public.cash_sessions) is null,
    'el cierre histórico con faltante se conserva tal cual';
  assert (select count(*) from public.patients) = 1, 'pacientes conservados';
  raise notice 'tablas intactas tras controles y roles: %', n;
end $$;
SQL
  # Tercera actualización: operación del día en curso (caja en negativo como CJ-000002, conteo con alerta,
  # gasto, adelanto y planilla aprobada con pago parcial) antes de fondos, asistencia y reportes. Se
  # comparan todas las tablas en las columnas que ya existían.
  "${UPG[@]}" <<'SQL' || ok=0
insert into public.payment_methods (id, code, name, kind) values
  ('73000000-0000-4000-8000-000000000001', 'QA-UP-EF', 'Efectivo UP', 'efectivo'),
  ('73000000-0000-4000-8000-000000000002', 'QA-UP-TR', 'Transferencia UP', 'transferencia');
insert into public.staff_members (id, full_name, role_title) values ('74000000-0000-4000-8000-000000000001', 'Persona UP', 'Apoyo');
insert into public.staff_compensation (staff_id, valid_from, monthly_base_salary, salary_day_divisor)
values ('74000000-0000-4000-8000-000000000001', public.clinic_today(), 9000, 30);
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000a1';
select public.open_cash_session('71000000-0000-4000-8000-000000000001', 0) as caja \gset
select public.record_cash_movement(gen_random_uuid(), :'caja', 'ingreso', 880, 'Ingreso histórico') is not null as m1,
       public.record_cash_movement(gen_random_uuid(), :'caja', 'egreso', 900, 'Egreso histórico') is not null as m2 \gset
select public.submit_cash_count(gen_random_uuid(), :'caja', 0) is not null as conteo \gset
select public.record_expense(gen_random_uuid(), jsonb_build_object('branch_id', '71000000-0000-4000-8000-000000000001',
  'category', 'Servicios', 'description', 'Gasto histórico', 'amount', 75,
  'payment_method_id', '73000000-0000-4000-8000-000000000002')) is not null as gasto \gset
select public.record_advance(gen_random_uuid(), jsonb_build_object('branch_id', '71000000-0000-4000-8000-000000000001',
  'staff_id', '74000000-0000-4000-8000-000000000001', 'amount', 100,
  'payment_method_id', '73000000-0000-4000-8000-000000000002')) is not null as adelanto \gset
select public.approve_payroll(gen_random_uuid(), jsonb_build_object('period_start', public.clinic_today(), 'period_end', public.clinic_today(),
  'lines', jsonb_build_array(jsonb_build_object('staff_id', '74000000-0000-4000-8000-000000000001', 'days', 1,
    'extras', 40, 'extras_note', 'Horas extras', 'advance_deduction', 60)))) as planilla \gset
select public.record_payroll_payment(gen_random_uuid(), l.id, '73000000-0000-4000-8000-000000000002', 200,
  '71000000-0000-4000-8000-000000000001') is not null as pago from public.payroll_lines l where l.run_id = :'planilla' \gset
reset role;
create function verif.huella(p_tabla text, p_columnas text[]) returns text language plpgsql as $$
declare v text;
begin
  execute format('select md5(coalesce(string_agg(f, %L order by f), %L)) from (
      select (select jsonb_object_agg(e.key, e.value) from jsonb_each(to_jsonb(t)) e where e.key = any (%L::text[]))::text as f
        from public.%I t) x', '|', '', p_columnas, p_tabla) into v;
  return v;
end $$;
create table verif.huellas3 as
  select c.tabla, c.columnas, verif.huella(c.tabla, c.columnas) as huella,
         (xpath('/row/n/text()', query_to_xml(format('select count(*) as n from public.%I', c.tabla), false, true, '')))[1]::text::int as filas
    from (select r.relname::text as tabla, array_agg(a.attname::text) as columnas
            from pg_class r join pg_attribute a on a.attrelid = r.oid and a.attnum > 0 and not a.attisdropped
           where r.relnamespace = 'public'::regnamespace and r.relkind = 'r' group by 1) c;
SQL
  for f in "$ROOT"/supabase/migrations/20261226*.sql; do "${UPG[@]}" -f "$f" || ok=0; done
  "${UPG[@]}" <<'SQL' || ok=0
do $$
declare
  r record;
begin
  for r in select * from verif.huellas3 loop
    assert verif.huella(r.tabla, r.columnas) = r.huella, 'la tabla ' || r.tabla || ' cambió al aplicar fondos y asistencia';
    assert (xpath('/row/n/text()', query_to_xml(format('select count(*) as n from public.%I', r.tabla), false, true, '')))[1]::text::int = r.filas,
      'la tabla ' || r.tabla || ' cambió de filas';
  end loop;
  assert (select count(*) from verif.huellas3 where filas > 0 and tabla in ('cash_sessions', 'cash_movements', 'cash_count_attempts',
    'cash_alerts', 'expenses', 'payroll_advances', 'payroll_runs', 'payroll_lines', 'payroll_payments')) = 9, 'historial sembrado';
  assert (select kind from public.cash_alerts) = 'sobrante', 'la alerta histórica no se reclasifica';
  assert (select net_amount from public.payroll_lines) = 280, 'la planilla aprobada no cambia';
end $$;
SQL
  # Cuarta actualización: usuarios ya creados. Los permisos individuales no cambian ninguna fila ni lo que
  # cada perfil puede hacer (se anota lo permitido antes y después con la sesión de cada persona).
  "${UPG[@]}" <<'SQL' || ok=0
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000000c3', 'recepcion@ejemplo.test'), ('00000000-0000-4000-8000-0000000000d4', 'tecnico@ejemplo.test');
update public.staff_members set is_technician = true where id = '74000000-0000-4000-8000-000000000001';
insert into public.app_users (user_id, role, display_name, staff_id) values
  ('00000000-0000-4000-8000-0000000000c3', 'recepcion', 'Recepción UP', null),
  ('00000000-0000-4000-8000-0000000000d4', 'tecnico', 'Técnico UP', '74000000-0000-4000-8000-000000000001');
create table verif.accesos as
  select u.user_id, u.role, (select array_agg(permission order by permission) from public.role_permissions r where r.role = u.role) as antes
    from public.app_users u;
create table verif.huellas4 as
  select c.tabla, c.columnas, verif.huella(c.tabla, c.columnas) as huella
    from (select r.relname::text as tabla, array_agg(a.attname::text) as columnas
            from pg_class r join pg_attribute a on a.attrelid = r.oid and a.attnum > 0 and not a.attisdropped
           where r.relnamespace = 'public'::regnamespace and r.relkind = 'r' group by 1) c;
SQL
  for f in "$ROOT"/supabase/migrations/20261227*.sql; do "${UPG[@]}" -f "$f" || ok=0; done
  "${UPG[@]}" <<'SQL' || ok=0
do $$
declare
  r record;
begin
  for r in select * from verif.huellas4 where tabla <> 'role_permissions' loop
    assert verif.huella(r.tabla, r.columnas) = r.huella, 'la tabla ' || r.tabla || ' cambió al aplicar los permisos individuales';
  end loop;
  for r in select * from verif.accesos loop
    perform set_config('request.jwt.claim.sub', r.user_id::text, true);
    assert public.my_access() ->> 'role' = r.role and not (public.my_access() ->> 'customized')::boolean;
    assert (select array_agg(p order by p) from jsonb_array_elements_text(public.my_access() -> 'permissions') p) = r.antes,
      'cambió el acceso de ' || r.role;
  end loop;
  assert (select count(*) from verif.accesos) = 2 and not exists (select 1 from public.app_user_permissions);
end $$;
SQL
  # Quinta actualización: planillas ya aprobadas con comisiones de servicios, de productos y de períodos
  # anteriores, y un comprobante cuyo importe no coincide con lo liquidado (la carrera que corrige esta
  # actualización). La actualización comercial no cambia ningún importe ni fila existente: solo desglosa.
  "${UPG[@]}" <<'SQL' || ok=0
select set_config('app.importing', 'on', false);
insert into public.staff_members (id, full_name, is_technician) values
  ('74000000-0000-4000-8000-000000000002', 'Técnica UP', true),
  ('74000000-0000-4000-8000-000000000003', 'Técnica UP2', true);
insert into public.staff_compensation (staff_id, valid_from, monthly_base_salary, salary_day_divisor) values
  ('74000000-0000-4000-8000-000000000002', public.clinic_today(), 6000, 30),
  ('74000000-0000-4000-8000-000000000003', public.clinic_today(), 6000, 30);
insert into public.services (id, name) values ('75000000-0000-4000-8000-000000000001', 'Servicio UP');
insert into public.commission_rules (source_key, name, applies_to, rate, staff_id, valid_from) values
  ('up:servicio', 'Servicios UP', 'servicio', 0.15, '74000000-0000-4000-8000-000000000002', public.clinic_today()),
  ('up2:servicio', 'Servicios UP2', 'servicio', 0.15, '74000000-0000-4000-8000-000000000003', public.clinic_today());
select set_config('app.importing', 'off', false);
create function pg_temp.venta(p_staff uuid, p_prices numeric[]) returns uuid language sql as $f$
  select public.confirm_sale(gen_random_uuid(), jsonb_build_object('branch_id', '71000000-0000-4000-8000-000000000001',
    'lines', (select jsonb_agg(jsonb_build_object('kind', 'servicio', 'service_id', '75000000-0000-4000-8000-000000000001',
                'staff_id', p_staff, 'quantity', 1, 'unit_price', p)) from unnest(p_prices) p),
    'payments', jsonb_build_array(jsonb_build_object('payment_method_id', '73000000-0000-4000-8000-000000000002',
                'amount', (select sum(p) from unnest(p_prices) p)))))
$f$;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000a1';
select pg_temp.venta('74000000-0000-4000-8000-000000000002', array[580, 400, 200]) is not null as venta \gset
select pg_temp.venta('74000000-0000-4000-8000-000000000003', array[580]) is not null as venta2 \gset
reset role;
-- Escenario histórico: la comisión de la 2.ª línea fue de un producto y la de la 3.ª, de un período anterior
-- (antes, los productos y los arrastres se liquidaban juntos sin desglose).
set session_replication_role = replica;
update public.commission_entries c set applies_to = 'producto'
  from public.sale_lines sl where sl.id = c.sale_line_id and sl.unit_price = 400
   and c.staff_id = '74000000-0000-4000-8000-000000000002';
update public.commission_entries c set business_date = public.clinic_today() - 20
  from public.sale_lines sl where sl.id = c.sale_line_id and sl.unit_price = 200
   and c.staff_id = '74000000-0000-4000-8000-000000000002';
set session_replication_role = origin;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000a1';
select public.approve_payroll(gen_random_uuid(), jsonb_build_object('period_start', public.clinic_today(), 'period_end', public.clinic_today(),
  'lines', jsonb_build_array(jsonb_build_object('staff_id', '74000000-0000-4000-8000-000000000002', 'days', 1),
                             jsonb_build_object('staff_id', '74000000-0000-4000-8000-000000000003', 'days', 1)))) is not null as planilla5 \gset
select pg_temp.venta('74000000-0000-4000-8000-000000000003', array[200]) is not null as venta3 \gset
reset role;
-- Comprobante descuadrado: una comisión quedó liquidada sin estar incluida en el importe (la carrera anterior).
set session_replication_role = replica;
update public.commission_entries set payroll_settlement_id =
       (select id from public.payroll_lines where staff_id = '74000000-0000-4000-8000-000000000003')
 where staff_id = '74000000-0000-4000-8000-000000000003' and payroll_settlement_id is null;
set session_replication_role = origin;
reset role;
create table verif.huellas5 as
  select c.tabla, c.columnas, verif.huella(c.tabla, c.columnas) as huella
    from (select r.relname::text as tabla, array_agg(a.attname::text) as columnas
            from pg_class r join pg_attribute a on a.attrelid = r.oid and a.attnum > 0 and not a.attisdropped
           where r.relnamespace = 'public'::regnamespace and r.relkind = 'r' group by 1) c;
SQL
  for f in "$ROOT"/supabase/migrations/20261228*.sql; do "${UPG[@]}" -f "$f" || ok=0; done
  "${UPG[@]}" <<'SQL' || ok=0
do $$
declare
  r record;
begin
  -- service_categories recibe las tres categorías predeterminadas; nada más cambia.
  for r in select * from verif.huellas5 where tabla <> 'service_categories' loop
    assert verif.huella(r.tabla, r.columnas) = r.huella, 'la tabla ' || r.tabla || ' cambió con la actualización comercial';
  end loop;
  assert (select count(*) from public.service_categories) = 3;
  -- Desglose reconstruido desde las comisiones liquidadas: servicios 87, productos 60, anteriores 30.
  assert (select commissions_amount = 177 and commissions_services = 87 and commissions_products = 60 and commissions_prior = 30
            and loan_amount = 0 and pay_mode = 'salario_comision'
            from public.payroll_lines where staff_id = '74000000-0000-4000-8000-000000000002'), 'desglose de la comisión liquidada';
  -- Importe distinto de lo liquidado: se conserva íntegro como servicios (sin inventar un reparto).
  assert (select commissions_amount = 87 and commissions_services = 87 and commissions_products = 0 and commissions_prior = 0
            from public.payroll_lines where staff_id = '74000000-0000-4000-8000-000000000003'), 'comprobante descuadrado';
  assert not exists (select 1 from public.payroll_lines
                      where commissions_amount <> commissions_services + commissions_products + commissions_prior);
  assert (select net_amount from public.payroll_lines where staff_id = '74000000-0000-4000-8000-000000000001') = 280;
  assert (select count(*) from public.staff_compensation where pay_mode <> 'salario_comision') = 0;
end $$;
SQL
  if [ "$ok" = 1 ]; then
    echo "✓ actualización: las migraciones pendientes preservan datos y catálogos"
  else
    echo "✗ actualización: las migraciones pendientes alteran datos existentes"
    status=1
  fi
fi

# Respaldo de ida y vuelta de la base actualizada (con un cierre histórico con faltante, anterior a los
# controles): se restaura con el mismo script que usa el respaldo diario y se compara con la original.
if command -v node >/dev/null 2>&1; then
  "${PSQL[@]}" -c "create database restauracion"
  mkdir -p "$WORK/respaldo"
  "$PG_BIN/pg_dump" -h "$WORK" -p "$PORT" -U postgres --schema-only actualizacion >"$WORK/respaldo/esquema.sql"
  "$PG_BIN/pg_dump" -h "$WORK" -p "$PORT" -U postgres --data-only actualizacion >"$WORK/respaldo/datos.sql" 2>/dev/null
  verificar() { PATH="$PG_BIN:$PATH" bash "$ROOT/scripts/respaldo/verificar-restauracion.sh" "$1" "host=$WORK port=$PORT user=postgres dbname=$2"; }
  # Restricciones (definición y validación), disparadores, políticas y contenido de cada tabla.
  inventario() {
    "${PSQL[@]}" -At -d "$1" -c "
      select 'r ' || conrelid::regclass || ' ' || conname || ' ' || convalidated || ' ' ||
             translate(pg_get_constraintdef(oid), '()', '') -- al recrearla, PostgreSQL quita paréntesis redundantes
        from pg_constraint where conrelid <> 0 and connamespace = 'public'::regnamespace
      union all select 't ' || tgrelid::regclass || ' ' || tgname || ' ' || tgenabled::text from pg_trigger where not tgisinternal
      union all select 'p ' || tablename || ' ' || policyname || ' ' || coalesce(qual, '') || coalesce(with_check, '') from pg_policies
      union all select 'd ' || c.relname || ' ' || c.relrowsecurity || ' ' || (xpath('/row/h/text()', query_to_xml(format(
          'select md5(coalesce(string_agg(x::text, %L order by x::text), %L)) as h from public.%I x', '|', '', c.relname),
          false, true, '')))[1]::text
        from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
      order by 1"
  }
  if verificar "$WORK/respaldo" restauracion && [ "$(inventario actualizacion)" = "$(inventario restauracion)" ] &&
    [ "$("${PSQL[@]}" -At -d restauracion -c "select difference from public.cash_sessions where close_kind is null")" = "-100.00" ]; then
    echo "✓ respaldo y restauración: reglas, disparadores, políticas y datos históricos idénticos"
  else
    echo "✗ respaldo y restauración: la base restaurada no es idéntica"
    status=1
  fi
  # Una fila que incumple una regla vigente se rechaza, y el error no imprime su contenido (registro público).
  "${PSQL[@]}" -c "create database restauracion_mala"
  mkdir -p "$WORK/malo" && cp "$WORK/respaldo/esquema.sql" "$WORK/malo/"
  sed 's/^\(.*\)QA-UP\(.*\)$/&\n&/' "$WORK/respaldo/datos.sql" >"$WORK/malo/datos.sql"
  if salida="$(verificar "$WORK/malo" restauracion_mala 2>&1)"; then
    echo "✗ se aceptó un respaldo con filas inválidas"
    status=1
  elif printf '%s' "$salida" | grep -qE 'DETAIL|CONTEXT|QA-UP' || ! printf '%s' "$salida" | grep -q 'ERROR'; then
    echo "✗ el error del respaldo imprime contenido o no se reconoce"
    status=1
  else
    echo "✓ un respaldo inválido se rechaza sin imprimir su contenido"
  fi
fi

exit $status
