#!/usr/bin/env bash
# Concurrencia real en caja: dos conexiones que se cruzan. La primera deja su transacción abierta un
# momento; la segunda llega mientras tanto. La llama run-local.sh con el comando psql de una base
# exclusiva ya migrada (los datos quedan confirmados).
set -uo pipefail
PSQL=("$@")
BRANCH='b1000000-0000-4000-8000-000000000001'
METHOD='b3000000-0000-4000-8000-000000000001'
ADMIN="set role authenticated; set request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000a1';"
failures=0
out="$(mktemp -d)"
trap 'rm -rf "$out"' EXIT

q() { "${PSQL[@]}" -At -v ON_ERROR_STOP=1 -c "$1"; }
as_admin() { "${PSQL[@]}" -At -v ON_ERROR_STOP=1 -c "$ADMIN $1" 2>&1; }
# hold <sql>: ejecuta y confirma 1,5 s después (en segundo plano).
hold() { as_admin "begin; $1; select pg_sleep(1.5); commit;" >"$out/a" & HOLDER=$!; sleep 0.5; }
check() { # check <descripción> <obtenido> <esperado (patrón)>
  if [[ "$2" == *"$3"* ]]; then echo "  ✓ $1"; else echo "  ✗ $1 — obtenido: $2"; failures=$((failures + 1)); fi
}

q "insert into auth.users (id, email) values ('00000000-0000-4000-8000-0000000000a1', 'admin@ejemplo.test');
   insert into public.app_admins (user_id) values ('00000000-0000-4000-8000-0000000000a1');
   set app.importing = 'on';
   insert into public.branches (id, code, name) values ('$BRANCH', 'QA-CC', 'Concurrencia');
   insert into public.payment_methods (id, code, name, kind) values ('$METHOD', 'QA-CC-EF', 'Efectivo CC', 'efectivo');
   insert into public.staff_members (id, full_name, is_technician) values ('b4000000-0000-4000-8000-000000000001', 'Técnica CC', true);
   insert into public.services (id, name, duration_minutes) values ('b5000000-0000-4000-8000-000000000001', 'Servicio CC', 45);" >/dev/null

open_cash() { as_admin "select public.open_cash_session('$BRANCH', $1);" | tail -1; }
sale() { # cobro en efectivo de C$<importe>
  echo "select public.confirm_sale(gen_random_uuid(), jsonb_build_object('branch_id', '$BRANCH',
    'lines', jsonb_build_array(jsonb_build_object('kind', 'servicio', 'service_id', 'b5000000-0000-4000-8000-000000000001',
      'staff_id', 'b4000000-0000-4000-8000-000000000001', 'quantity', 1, 'unit_price', $1, 'discount', 0)),
    'payments', jsonb_build_array(jsonb_build_object('payment_method_id', '$METHOD', 'amount', $1))))"
}
count() { echo "select public.submit_cash_count(gen_random_uuid(), '$1', $2) ->> 'expected_cash'"; }
state() { q "select status || ' ' || coalesce(expected_cash::text, '-') || ' ' || coalesce(difference::text, '-') from public.cash_sessions where id = '$1';"; }
# Lo registrado al cerrar coincide con los movimientos ligados a la caja: nada entró después.
consistent() { q "select (s.expected_cash = s.opening_cash + coalesce((select sum(amount) from public.cash_flows f where f.session_id = s.id), 0))::text from public.cash_sessions s where s.id = '$1';"; }

echo "Concurrencia de caja:"

c=$(open_cash 100)
hold "$(sale 50)"
check "el conteo espera al cobro en curso y lo incluye" "$(as_admin "$(count "$c" 150)" | tail -1)" "150.00"
wait $HOLDER

hold "select public.record_cash_movement(gen_random_uuid(), '$c', 'ingreso', 20, 'Ingreso en curso')"
check "el cierre espera al movimiento en curso y exige contar de nuevo" "$(as_admin "select public.close_cash_session('$c')")" "Hubo movimientos después"
wait $HOLDER
check "la caja sigue abierta" "$(state "$c")" "abierta"

as_admin "$(count "$c" 170)" >/dev/null
hold "$(sale 30)"
check "un cobro en curso también invalida el conteo" "$(as_admin "select public.close_cash_session('$c')")" "Hubo movimientos después"
wait $HOLDER

as_admin "$(count "$c" 200)" >/dev/null
hold "select public.close_cash_session('$c')"
check "el cobro que llega durante el cierre se rechaza" "$(as_admin "$(sale 40)")" "está cerrada"
wait $HOLDER
check "cerrada y cuadrada" "$(state "$c")" "cerrada 200.00 0.00"
check "sin movimientos posteriores al cierre" "$(consistent "$c")" "true"

c=$(open_cash 100)
as_admin "$(count "$c" 100)" >/dev/null
hold "select public.close_cash_session('$c')"
check "el movimiento que llega durante el cierre se rechaza" "$(as_admin "select public.record_cash_movement(gen_random_uuid(), '$c', 'egreso', 5, 'Retiro tardío')")" "La caja no está abierta"
wait $HOLDER

c=$(open_cash 100)
as_admin "$(count "$c" 100)" >/dev/null
hold "select public.close_cash_session('$c')"
check "el reconteo que llega durante el cierre se rechaza" "$(as_admin "$(count "$c" 90)")" "ya está cerrada"
wait $HOLDER
check "el cierre no cambia" "$(state "$c")" "cerrada 100.00 0.00"

c=$(open_cash 100)
as_admin "$(count "$c" 100)" >/dev/null
hold "select public.submit_cash_count(gen_random_uuid(), '$c', 90, null, 'Reconteo con faltante')"
check "el cierre espera al reconteo en curso y ve la diferencia" "$(as_admin "select public.close_cash_session('$c')")" "no se puede cerrar de forma normal"
wait $HOLDER
check "dos conteos quedan numerados sin choque" "$(q "select string_agg(attempt_no::text, ',' order by attempt_no) from public.cash_count_attempts where session_id = '$c';")" "1,2"

id='b9000000-0000-4000-8000-000000000001'
hold "select public.record_cash_movement('$id', '$c', 'ingreso', 7, 'Mismo envío')"
check "el reintento simultáneo de un movimiento no falla" "$(as_admin "select public.record_cash_movement('$id', '$c', 'ingreso', 7, 'Mismo envío')" | tail -1)" "-"
wait $HOLDER
check "y se registra una sola vez" "$(q "select count(*) from public.cash_movements where client_request_id = '$id';")" "1"

c2=$(q "select id from public.cash_sessions where branch_id = '$BRANCH' and status = 'abierta';")
disp=$(q "select s.opening_cash + coalesce((select sum(amount) from public.cash_flows f where f.session_id = s.id), 0) from public.cash_sessions s where s.id = '$c2';")
hold "select public.record_cash_movement(gen_random_uuid(), '$c2', 'egreso', $disp, 'Primer retiro total')"
check "dos egresos simultáneos: el segundo no encuentra fondos" "$(as_admin "select public.record_cash_movement(gen_random_uuid(), '$c2', 'egreso', 1, 'Segundo retiro')")" "No hay efectivo suficiente"
wait $HOLDER
check "la caja no queda en negativo" "$(q "select s.opening_cash + coalesce((select sum(amount) from public.cash_flows f where f.session_id = s.id), 0) from public.cash_sessions s where s.id = '$c2';")" "0.00"

[[ $failures == 0 ]]
