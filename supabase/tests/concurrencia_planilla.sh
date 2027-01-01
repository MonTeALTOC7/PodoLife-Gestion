#!/usr/bin/env bash
# Concurrencia real entre ventas y aprobación de planilla (dos conexiones). Garantiza que lo que se
# liquida en un comprobante es exactamente lo que sus importes suman: una venta confirmada mientras se
# aprueba la planilla queda pendiente para la siguiente, nunca liquidada sin pagarse.
# La llama run-local.sh con el psql de una base exclusiva ya migrada (los datos quedan confirmados).
set -uo pipefail
PSQL=("$@")
BRANCH='c1000000-0000-4000-8000-000000000001'
METHOD='c3000000-0000-4000-8000-000000000001'
SERVICE='c5000000-0000-4000-8000-000000000001'
P='c4000000-0000-4000-8000-000000000001'
Q='c4000000-0000-4000-8000-000000000002'
ADMIN="set role authenticated; set request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000a1';"
failures=0
out="$(mktemp -d)"
trap 'rm -rf "$out"' EXIT

q() { "${PSQL[@]}" -At -v ON_ERROR_STOP=1 -c "$1"; }
as_admin() { "${PSQL[@]}" -At -v ON_ERROR_STOP=1 -c "$ADMIN $1" 2>&1; }
check() { # check <descripción> <obtenido> <esperado (patrón)>
  if [[ "$2" == *"$3"* ]]; then echo "  ✓ $1"; else echo "  ✗ $1 — obtenido: $2"; failures=$((failures + 1)); fi
}
sale() { # sale <persona> <importe>
  echo "select public.confirm_sale(gen_random_uuid(), jsonb_build_object('branch_id', '$BRANCH',
    'lines', jsonb_build_array(jsonb_build_object('kind', 'servicio', 'service_id', '$SERVICE',
      'staff_id', '$1', 'quantity', 1, 'unit_price', $2, 'discount', 0)),
    'payments', jsonb_build_array(jsonb_build_object('payment_method_id', '$METHOD', 'amount', $2))))"
}
approve() { # approve <persona>
  echo "select public.approve_payroll(gen_random_uuid(), jsonb_build_object('period_start', public.clinic_today(),
    'period_end', public.clinic_today(), 'frequency', 'personalizado',
    'lines', jsonb_build_array(jsonb_build_object('staff_id', '$1', 'days', 1))))"
}
# Para una persona: comisión del comprobante | lo liquidado en él | lo que quedó pendiente.
ledger() {
  q "select l.commissions_amount || '|' ||
            (select coalesce(sum(amount), 0)::numeric(12,2) from public.commission_entries where payroll_settlement_id = l.id) || '|' ||
            (select coalesce(sum(amount), 0)::numeric(12,2) from public.commission_entries where staff_id = '$1' and payroll_settlement_id is null)
       from public.payroll_lines l where l.staff_id = '$1' order by l.slip_number desc limit 1;"
}

q "set app.importing = 'on';
   insert into auth.users (id, email) values ('00000000-0000-4000-8000-0000000000a1', 'admin@ejemplo.test') on conflict do nothing;
   insert into public.app_admins (user_id) values ('00000000-0000-4000-8000-0000000000a1') on conflict do nothing;
   insert into public.branches (id, code, name) values ('$BRANCH', 'QA-CP', 'Concurrencia planilla');
   insert into public.payment_methods (id, code, name, kind) values ('$METHOD', 'QA-CP-EF', 'Efectivo CP', 'efectivo');
   insert into public.services (id, name, duration_minutes) values ('$SERVICE', 'Servicio CP', 30);
   insert into public.staff_members (id, full_name, is_technician) values ('$P', 'Técnica CP 1', true), ('$Q', 'Técnica CP 2', true);
   insert into public.staff_compensation (staff_id, valid_from, monthly_base_salary, salary_day_divisor, pay_mode) values
     ('$P', public.clinic_today() - 30, 3000, 30, 'salario_comision'), ('$Q', public.clinic_today() - 30, 3000, 30, 'salario_comision');
   insert into public.commission_rules (source_key, name, applies_to, rate, staff_id, valid_from) values
     ('cp:p', 'CP 1', 'servicio', 0.10, '$P', public.clinic_today() - 30),
     ('cp:q', 'CP 2', 'servicio', 0.10, '$Q', public.clinic_today() - 30);" >/dev/null
as_admin "select public.open_cash_session('$BRANCH', 0);" >/dev/null

echo "Concurrencia de planilla:"

# 1) La venta se confirma DENTRO de la aprobación, entre el cálculo y la liquidación. Para abrir esa
#    ventana de forma reproducible, la prueba demora 1,5 s cada comprobante después de insertarlo.
as_admin "$(sale "$P" 100)" >/dev/null
q "create function pg_temp_demora() returns trigger language plpgsql as \$\$ begin perform pg_sleep(1.5); return new; end \$\$;
   create trigger zz_demora_prueba after insert on public.payroll_lines for each row execute function pg_temp_demora();" >/dev/null
as_admin "$(approve "$P")" >"$out/a" &
holder=$!
sleep 0.5
as_admin "$(sale "$P" 200)" >"$out/s"
wait $holder
q "drop trigger zz_demora_prueba on public.payroll_lines; drop function pg_temp_demora();" >/dev/null
check "la aprobación terminó sin error" "$(cat "$out/a")" "-"
check "la venta simultánea se confirmó" "$(cat "$out/s")" "-"
check "comprobante = liquidado; la venta simultánea queda pendiente" "$(ledger "$P")" "10.00|10.00|20.00"

# 2) La venta está en curso (sin confirmar) cuando se aprueba: no entra ni queda liquidada.
as_admin "begin; $(sale "$Q" 300); select pg_sleep(1.5); commit;" >"$out/b" &
holder=$!
sleep 0.5
as_admin "$(approve "$Q")" >"$out/a"
wait $holder
check "aprobación con venta en curso" "$(cat "$out/a")" "-"
check "sin comisión liquidada de la venta en curso; queda pendiente" "$(ledger "$Q")" "0.00|0.00|30.00"

# 3) En toda la base: ningún comprobante liquida más ni menos de lo que suma.
check "todos los comprobantes cuadran con sus comisiones liquidadas" "$(q "select count(*) from public.payroll_lines l
   where l.commissions_amount <> (select coalesce(sum(amount), 0) from public.commission_entries c where c.payroll_settlement_id = l.id);")" "0"

[[ $failures == 0 ]]
