#!/usr/bin/env bash
# Limpieza selectiva sobre una base desechable con datos ficticios «reales» y de «prueba».
# Uso: limpieza_test.sh <carpeta de trabajo> <comando psql de la base ya migrada…>
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
WORK="$1"
shift
PSQL=("$@" -v ON_ERROR_STOP=1 -At)
URL="${LIMPIEZA_URL:?}"

"${PSQL[@]}" >/dev/null <<'SQL'
insert into auth.users (id, email) values ('00000000-0000-4000-8000-0000000000a1', 'admin@ejemplo.test');
insert into public.app_admins (user_id) values ('00000000-0000-4000-8000-0000000000a1');
select set_config('app.importing', 'on', false);
insert into public.branches (id, code, name) values ('d1000000-0000-4000-8000-000000000001', 'QA-LP', 'Limpieza QA');
insert into public.warehouses (id, branch_id, code, name, purpose) values
  ('d2000000-0000-4000-8000-000000000001', 'd1000000-0000-4000-8000-000000000001', 'QA-LP-A', 'Central', 'general');
insert into public.payment_methods (id, code, name, kind) values
  ('d3000000-0000-4000-8000-000000000001', 'QA-LP-EF', 'Efectivo LP', 'efectivo');
insert into public.items (id, name, sku, kind) values ('d7000000-0000-4000-8000-000000000001', 'Producto LP', 'QA-LP-P', 'producto');
insert into public.item_prices (item_id, valid_from, sale_price) values
  ('d7000000-0000-4000-8000-000000000001', public.clinic_today() - 1, 100);
select set_config('app.importing', 'off', false);
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000a1';
insert into public.patients (full_name) values ('Paciente real');
insert into public.patients (full_name) values ('Paciente de prueba');
select public.post_inventory_document(gen_random_uuid(), 'apertura', 'd2000000-0000-4000-8000-000000000001',
  '[{"item_id":"d7000000-0000-4000-8000-000000000001","quantity":10,"unit_cost":40}]');
-- Caja REAL con un gasto real.
select public.open_cash_session('d1000000-0000-4000-8000-000000000001', 500);
select public.record_expense(gen_random_uuid(), jsonb_build_object('branch_id', 'd1000000-0000-4000-8000-000000000001',
  'category', 'Servicios', 'description', 'Gasto real', 'amount', 50,
  'payment_method_id', 'd3000000-0000-4000-8000-000000000001'));
select public.submit_cash_count(gen_random_uuid(), id, 450) from public.cash_sessions;
select public.close_cash_session(id, null) from public.cash_sessions;
-- Caja de PRUEBA con una venta y un gasto de prueba.
select public.open_cash_session('d1000000-0000-4000-8000-000000000001', 100);
select public.confirm_sale(gen_random_uuid(), jsonb_build_object('branch_id', 'd1000000-0000-4000-8000-000000000001',
  'warehouse_id', 'd2000000-0000-4000-8000-000000000001',
  'patient_id', (select id from public.patients where full_name = 'Paciente de prueba'),
  'lines', jsonb_build_array(jsonb_build_object('kind', 'producto', 'item_id', 'd7000000-0000-4000-8000-000000000001',
    'quantity', 3, 'unit_price', 100, 'discount', 0)),
  'payments', jsonb_build_array(jsonb_build_object('payment_method_id', 'd3000000-0000-4000-8000-000000000001', 'amount', 300))));
select public.record_expense(gen_random_uuid(), jsonb_build_object('branch_id', 'd1000000-0000-4000-8000-000000000001',
  'category', 'Prueba', 'description', 'Gasto de prueba', 'amount', 20,
  'payment_method_id', 'd3000000-0000-4000-8000-000000000001'));
SQL

q() { "${PSQL[@]}" -c "$1"; }
huella() {
  q "select string_agg(format('%s=%s', t, (xpath('/row/h/text()', query_to_xml(format(
      'select md5(coalesce(string_agg(x::text, %L order by x::text), %L)) as h from public.%I x', '|', '', t),
      false, true, '')))[1]::text), ',' order by t)
     from (select c.relname as t from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'public' and c.relkind = 'r') r"
}
limpiar() { DATABASE_URL="$URL" bash "$ROOT/scripts/limpieza/limpiar.sh" "$@"; }
fail() { echo "  ✗ $1"; exit 1; }

venta=$(q "select number from public.sales")
caja=$(q "select number from public.cash_sessions where status = 'abierta'")
gasto=$(q "select number from public.expenses where description = 'Gasto de prueba'")
paciente=$(q "select code from public.patients where full_name = 'Paciente de prueba'")
antes=$(huella)

printf 'tipo,numero\ncaja,%s\n' "$caja" >"$WORK/incompleta.csv"
printf 'tipo,numero\nventa,%s\ngasto,%s\ncaja,%s\npaciente,%s\n' "$venta" "$gasto" "$caja" "$paciente" >"$WORK/prueba.csv"
printf 'tipo,numero\nventa,V-999999\n' >"$WORK/errada.csv"
chmod a+r "$WORK"/*.csv

"${PSQL[@]}" -f "$ROOT/scripts/limpieza/vista-previa.sql" >"$WORK/vista.txt"
grep -q "^venta|$venta|.*Paciente de prueba|300" "$WORK/vista.txt" || fail "la vista previa no lista la venta"
[ "$(huella)" = "$antes" ] || fail "la vista previa cambió datos"
limpiar --seleccion "$WORK/prueba.csv" | grep -q 'SIMULACIÓN' || fail "la simulación no se reconoció"
[ "$(huella)" = "$antes" ] || fail "la simulación cambió datos"
echo "  ✓ la simulación no cambia nada"
! limpiar --seleccion "$WORK/incompleta.csv" >/dev/null 2>&1 || fail "aceptó una selección incompleta"
! limpiar --seleccion "$WORK/errada.csv" >/dev/null 2>&1 || fail "aceptó un número inexistente"
! echo no | limpiar --seleccion "$WORK/prueba.csv" --ejecutar >/dev/null 2>&1 || fail "borró sin confirmación"
[ "$(huella)" = "$antes" ] || fail "un intento rechazado cambió datos"
echo "  ✓ rechaza selecciones incompletas, números errados y falta de confirmación"

echo 'BORRAR 4' | limpiar --seleccion "$WORK/prueba.csv" --ejecutar | grep -q 'BORRADO CONFIRMADO' || fail "no ejecutó"
[ "$(q 'select count(*) from public.sales')" = 0 ] || fail "quedó la venta"
[ "$(q 'select count(*) from public.expenses')" = 1 ] || fail "debía quedar solo el gasto real"
[ "$(q 'select count(*) from public.cash_sessions')" = 1 ] || fail "debía quedar la caja real"
[ "$(q "select string_agg(full_name, ',') from public.patients")" = 'Paciente real' ] || fail "pacientes"
[ "$(q 'select quantity::numeric(10,0) || $$/$$ || avg_unit_cost::numeric(10,0) from public.stock_balances')" = '10/40' ] ||
  fail "existencias no restauradas"
[ "$(q 'select count(*) from public.items')" = 1 ] || fail "catálogo"
[ "$(q "select count(*) from pg_trigger t join pg_class c on c.oid = t.tgrelid where not t.tgisinternal and t.tgenabled = 'D'")" = 0 ] ||
  fail "quedaron protecciones suspendidas"
echo "  ✓ borra solo lo elegido, reconstruye existencias y conserva lo real"

# Consultas de entrega para el editor SQL de Supabase: se envían completas en un solo texto, como allí.
E="$ROOT/scripts/entrega"
"${PSQL[@]}" >/dev/null <<'SQL'
select set_config('app.importing', 'on', false);
insert into public.items (id, name, kind, tracks_lots) values
  ('d7000000-0000-4000-8000-0000000000b1', 'Insumo B1', 'suministro', false),
  ('d7000000-0000-4000-8000-0000000000b2', 'Insumo B2', 'suministro', false),
  ('d7000000-0000-4000-8000-0000000000b3', 'Insumo con lote', 'suministro', true),
  ('d7000000-0000-4000-8000-0000000000b4', 'Insumo contado', 'suministro', false);
select set_config('app.importing', 'off', false);
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000a1';
select public.post_inventory_document(gen_random_uuid(), 'apertura', 'd2000000-0000-4000-8000-000000000001',
  '[{"item_id":"d7000000-0000-4000-8000-0000000000b4","quantity":25}]');
SQL
antes=$(huella)
q "$(cat "$E/1-diagnostico.sql")" >"$WORK/diagnostico.txt"
[ "$(wc -l <"$WORK/diagnostico.txt")" = 27 ] || fail "diagnóstico incompleto"
! grep -E '\(debe ser [01]\)' "$WORK/diagnostico.txt" | grep -q REVISAR || fail "diagnóstico: control en falso"
q "$(cat "$E/2-existencias-lista.sql")" >"$WORK/lista.txt"
[ "$(grep -c 'Se carga$' "$WORK/lista.txt")" = 2 ] && [ "$(grep -c 'Se omite' "$WORK/lista.txt")" = 2 ] || fail "lista de existencias"
! q "$(cat "$E/3-existencias-carga.sql")" >/dev/null 2>&1 || fail "la carga no exigió autorización"
carga() { sed "s/v_autorizados int := 0;/v_autorizados int := $1;/" "$E/3-existencias-carga.sql"; }
! q "$(carga 3)" >/dev/null 2>&1 || fail "la carga aceptó una cantidad distinta de la autorizada"
[ "$(huella)" = "$antes" ] || fail "una consulta de entrega cambió datos"
q "$(carga 2)" >"$WORK/carga.txt"
[ "$(cut -d'|' -f2,3 "$WORK/carga.txt" | sed 's/\.000//' | sort)" = "$(grep 'Se carga$' "$WORK/lista.txt" | cut -d'|' -f2,5 | sort)" ] ||
  fail "lo cargado difiere de la lista"
awk -F'|' '$4 < 1 || $4 > 10 { exit 1 }' "$WORK/carga.txt" || fail "existencia fuera de 1 a 10"
! q "$(carga 2)" >/dev/null 2>&1 || fail "la carga se duplicó"
[ "$(q "select count(*) from public.inventory_documents where reference = 'PRUEBA-EXISTENCIAS'")" = 2 ] || fail "documentos de carga"
echo "  ✓ existencias de prueba: lista = carga, de 1 a 10, con candado y sin duplicar"

{ echo tipo,numero; cut -d'|' -f1 "$WORK/carga.txt" | sed 's/^/inventario,/'; } >"$WORK/editor.csv"
cargado=$(huella)
G="$ROOT/scripts/limpieza/para-editor.sh"
q "$(bash "$G" "$WORK/editor.csv")" >"$WORK/simulacion.txt" 2>&1 && fail "la simulación del editor debía terminar deshecha"
grep -q 'SIMULACIÓN CORRECTA.*inventory_documents 2' "$WORK/simulacion.txt" || fail "simulación del editor"
[ "$(huella)" = "$cargado" ] || fail "la simulación del editor cambió datos"
q "$(bash "$G" "$WORK/editor.csv" --ejecutar)" | grep -q '^inventory_documents|2$' || fail "ejecución del editor"
[ "$(q "select count(*) from public.stock_balances b join public.items i on i.id = b.item_id where i.name like 'Insumo B%'")" = 0 ] ||
  fail "quedaron existencias ficticias"
[ "$(q "select quantity::int from public.stock_balances b join public.items i on i.id = b.item_id where i.name = 'Insumo contado'")" = 25 ] ||
  fail "se tocó un insumo contado"
[ "$(q "select count(*) from pg_trigger t join pg_class c on c.oid = t.tgrelid where not t.tgisinternal and t.tgenabled = 'D'")" = 0 ] ||
  fail "quedaron protecciones suspendidas (editor)"
printf 'tipo,numero\nventa,V-1); drop table x;--\n' >"$WORK/mala.csv"
! bash "$G" "$WORK/mala.csv" >/dev/null 2>&1 || fail "aceptó una selección con código"
echo "  ✓ limpieza desde el editor: simula sin cambios, ejecuta solo lo elegido y conserva lo contado"
