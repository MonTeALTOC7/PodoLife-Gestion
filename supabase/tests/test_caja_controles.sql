-- Caja con controles críticos en el backend. Datos ficticios.
-- Caso real de la clínica: fondo 1000, ingresos 2110 → esperado 3110; contado 3000 → faltante 110.
begin;

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000000a1', 'admin@ejemplo.test'),
  ('00000000-0000-4000-8000-0000000000c3', 'recepcion@ejemplo.test'),
  ('00000000-0000-4000-8000-0000000000d4', 'tecnico@ejemplo.test');
insert into public.app_admins (user_id, display_name) values ('00000000-0000-4000-8000-0000000000a1', 'Administradora');
insert into public.staff_members (id, full_name, is_technician) values
  ('84000000-0000-4000-8000-0000000000d4', 'Ficha técnico QA', true);
insert into public.app_users (user_id, role, display_name, staff_id) values
  ('00000000-0000-4000-8000-0000000000c3', 'recepcion', 'Recepción QA', null),
  ('00000000-0000-4000-8000-0000000000d4', 'tecnico', 'Técnico QA', '84000000-0000-4000-8000-0000000000d4');

select set_config('app.importing', 'on', true);
insert into public.branches (id, code, name) values ('81000000-0000-4000-8000-000000000001', 'QA-CJ', 'Caja QA');
insert into public.payment_methods (id, code, name, kind, requires_reference) values
  ('83000000-0000-4000-8000-000000000001', 'QA-CJ-EF', 'Efectivo CJ', 'efectivo', false),
  ('83000000-0000-4000-8000-000000000002', 'QA-CJ-TJ', 'Tarjeta CJ', 'tarjeta', true),
  ('83000000-0000-4000-8000-000000000003', 'QA-CJ-TR', 'Transferencia CJ', 'transferencia', true);
select set_config('app.importing', 'off', true);

create temporary table ids (k text primary key, v uuid) on commit drop;
grant all on ids to authenticated;
set local role authenticated;

-- ───────────── Recepción abre, mueve y cuenta; no puede autorizar.
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000c3';
do $$
declare
  v_cash uuid;
  v_r jsonb;
  v_hint text;
  v_sum jsonb;
begin
  v_cash := public.open_cash_session('81000000-0000-4000-8000-000000000001', 1000);
  assert (select number from public.cash_sessions where id = v_cash) = 'CJ-000001';
  insert into ids values ('caja1', v_cash);
  perform public.record_cash_movement(gen_random_uuid(), v_cash, 'ingreso', 2110, 'Ingresos del turno');
  v_sum := public.cash_session_summary(v_cash);
  assert (v_sum ->> 'opening_cash')::numeric = 1000 and (v_sum ->> 'cash_in')::numeric = 2110
     and (v_sum ->> 'expected_cash')::numeric = 3110, 'esperado 3110: ' || v_sum::text;
  assert exists (select 1 from jsonb_array_elements(v_sum -> 'by_kind') k where k ->> 'kind' = 'efectivo'), 'por tipo de medio';

  -- Cerrar sin contar: bloqueado.
  begin
    perform public.close_cash_session(v_cash);
    raise exception 'debió exigir el conteo';
  exception when raise_exception then
    get stacked diagnostics v_hint = pg_exception_hint;
    assert v_hint = 'conteo_requerido', 'sin conteo: ' || coalesce(v_hint, '');
  end;

  -- Conteo con faltante: no cierra; exige reconteo; crea alerta.
  v_r := public.submit_cash_count('c0000000-0000-4000-8000-000000000001', v_cash, 3000);
  assert v_r ->> 'status' = 'reconteo_requerido' and (v_r ->> 'difference')::numeric = -110, 'faltante 110: ' || v_r::text;
  -- Reintento idempotente: mismo identificador, mismo resultado, sin duplicar el intento.
  v_r := public.submit_cash_count('c0000000-0000-4000-8000-000000000001', v_cash, 3000);
  assert (select count(*) from public.cash_count_attempts where session_id = v_cash) = 1, 'idempotente';
  begin
    perform public.close_cash_session(v_cash);
    raise exception 'debió bloquear el cierre normal con faltante';
  exception when raise_exception then
    get stacked diagnostics v_hint = pg_exception_hint;
    assert v_hint = 'diferencia_caja', 'bloqueo del cierre: ' || coalesce(v_hint, '');
  end;
  -- Segundo conteo con la diferencia: exige justificación.
  begin
    perform public.submit_cash_count(gen_random_uuid(), v_cash, 3000);
    raise exception 'debió exigir justificación';
  exception when raise_exception then
    get stacked diagnostics v_hint = pg_exception_hint;
    assert v_hint = 'justificacion_requerida', 'justificación: ' || coalesce(v_hint, '');
  end;
  begin
    perform public.submit_cash_count(gen_random_uuid(), v_cash, 3000, null, 'corta');
    raise exception 'debió exigir 10 caracteres';
  exception when raise_exception then null;
  end;
  -- Denominaciones que no suman lo contado: rechazadas.
  begin
    perform public.submit_cash_count(gen_random_uuid(), v_cash, 3000, '[{"value":1000,"qty":2}]'::jsonb,
                                     'Justificación suficiente');
    raise exception 'debió validar denominaciones';
  exception when raise_exception then
    get stacked diagnostics v_hint = pg_exception_hint;
    assert v_hint = 'denominaciones', 'denominaciones: ' || coalesce(v_hint, '');
  end;
  v_r := public.submit_cash_count(gen_random_uuid(), v_cash, 3000,
    '[{"value":1000,"qty":2},{"value":500,"qty":1},{"value":100,"qty":5}]'::jsonb,
    'Entregué cambio sin registrar un retiro');
  assert v_r ->> 'status' = 'pendiente_autorizacion', 'pendiente: ' || v_r::text;
  -- Recepción no autoriza ni ve las alertas.
  begin
    perform public.authorize_cash_exception_close(v_cash, 'Intento de autorizarme a mí misma');
    raise exception 'recepción no debe autorizar';
  exception when insufficient_privilege then null;
  end;
  assert (select count(*) from public.cash_alerts) = 0, 'recepción no lee alertas';
  begin
    perform public.pending_cash_alerts();
    raise exception 'recepción no consulta alertas';
  exception when insufficient_privilege then null;
  end;
  assert (public.cash_session_detail(v_cash) -> 'alert') = 'null'::jsonb, 'detalle sin alerta para recepción';
  -- El cierre sigue bloqueado.
  begin
    perform public.close_cash_session(v_cash);
    raise exception 'sigue bloqueado';
  exception when raise_exception then null;
  end;
end $$;

-- ───────────── El administrador ve la alerta y autoriza el cierre excepcional.
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000a1';
do $$
declare
  v_cash uuid := (select v from ids where k = 'caja1');
  v_alerts jsonb;
  v_hint text;
  v_detail jsonb;
begin
  v_alerts := public.pending_cash_alerts();
  assert jsonb_array_length(v_alerts) = 1 and (v_alerts -> 0 ->> 'amount')::numeric = -110
     and v_alerts -> 0 ->> 'kind' = 'faltante', 'alerta visible: ' || v_alerts::text;
  -- Sin motivo de autorización no se cierra.
  begin
    perform public.authorize_cash_exception_close(v_cash, 'corto');
    raise exception 'debió exigir motivo';
  exception when raise_exception then
    get stacked diagnostics v_hint = pg_exception_hint;
    assert v_hint = 'autorizacion_requerida';
  end;
  perform public.authorize_cash_exception_close(v_cash, 'Autorizo el cierre: faltante real de C$110 en cambio entregado');
  assert (select status from public.cash_sessions where id = v_cash) = 'cerrada';
  assert (select expected_cash from public.cash_sessions where id = v_cash) = 3110
     and (select counted_cash from public.cash_sessions where id = v_cash) = 3000
     and (select difference from public.cash_sessions where id = v_cash) = -110, 'la diferencia real se conserva';
  assert (select close_kind from public.cash_sessions where id = v_cash) = 'excepcional';
  assert (select authorized_by from public.cash_sessions where id = v_cash) = '00000000-0000-4000-8000-0000000000a1';
  assert (select closed_by from public.cash_sessions where id = v_cash) = '00000000-0000-4000-8000-0000000000c3',
    'responsable del conteo = recepción';
  assert (select status from public.cash_alerts where session_id = v_cash) = 'autorizada', 'la alerta queda registrada';
  assert jsonb_array_length(public.pending_cash_alerts()) = 0;
  v_detail := public.cash_session_detail(v_cash);
  assert v_detail ->> 'opened_by' = 'Recepción QA' and v_detail ->> 'authorized_by' = 'Administradora', 'responsables';
  assert jsonb_array_length(v_detail -> 'attempts') = 2 and jsonb_array_length(v_detail -> 'audit') >= 5, 'trazabilidad';
  assert exists (select 1 from jsonb_array_elements(v_detail -> 'audit') e where e ->> 'event' = 'cierre_excepcional');
  -- Un arqueo cerrado no se modifica, ni siquiera por el administrador.
  begin
    perform public.close_cash_session(v_cash);
  exception when others then raise exception 'cerrar de nuevo debe ser idempotente: %', sqlerrm;
  end;
end $$;

reset role;
do $$
declare
  v_cash uuid := (select v from ids where k = 'caja1');
begin
  begin
    update public.cash_sessions set difference = 0, counted_cash = 3110 where id = v_cash;
    raise exception 'debió proteger el arqueo cerrado';
  exception when raise_exception then null;
  end;
  begin
    delete from public.cash_count_attempts where session_id = v_cash;
    raise exception 'los conteos no se eliminan';
  exception when raise_exception then null;
  end;
  begin
    update public.cash_audit_log set event = 'apertura' where session_id = v_cash;
    raise exception 'la bitácora es inmutable';
  exception when raise_exception then null;
  end;
  begin
    delete from public.cash_alerts where session_id = v_cash;
    raise exception 'las alertas no se eliminan';
  exception when raise_exception then null;
  end;
end $$;

-- ───────────── Caja cuadrada: cierre normal. Sobrante: bloqueado igual. Cambio posterior al conteo: bloqueado.
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000c3';
do $$
declare
  v_cash uuid;
  v_r jsonb;
  v_hint text;
begin
  v_cash := public.open_cash_session('81000000-0000-4000-8000-000000000001', 500);
  assert (select number from public.cash_sessions where id = v_cash) = 'CJ-000002', 'número 2: ' || (select number from public.cash_sessions where id = v_cash);
  insert into ids values ('caja2', v_cash);
  perform public.record_cash_movement(gen_random_uuid(), v_cash, 'ingreso', 250.50, 'Ventas del turno');
  -- Sobrante.
  v_r := public.submit_cash_count(gen_random_uuid(), v_cash, 760.50, '[{"value":100,"qty":7},{"value":50,"qty":1},{"value":10,"qty":1},{"value":0.5,"qty":1}]');
  assert v_r ->> 'status' = 'reconteo_requerido' and (v_r ->> 'difference')::numeric = 10, 'sobrante 10: ' || v_r::text;
  begin
    perform public.close_cash_session(v_cash);
    raise exception 'el sobrante también bloquea el cierre normal';
  exception when raise_exception then
    get stacked diagnostics v_hint = pg_exception_hint;
    assert v_hint = 'diferencia_caja';
  end;
  -- El reconteo cuadra: la alerta se resuelve y el cierre normal procede.
  v_r := public.submit_cash_count(gen_random_uuid(), v_cash, 750.50);
  assert v_r ->> 'status' = 'cuadra', 'cuadra en reconteo: ' || v_r::text;
  -- Un movimiento posterior al conteo invalida el conteo.
  perform public.record_cash_movement(gen_random_uuid(), v_cash, 'egreso', 20, 'Retiro tardío');
  begin
    perform public.close_cash_session(v_cash);
    raise exception 'conteo desactualizado';
  exception when raise_exception then
    get stacked diagnostics v_hint = pg_exception_hint;
    assert v_hint = 'conteo_desactualizado', 'desactualizado: ' || coalesce(v_hint, '');
  end;
  perform public.submit_cash_count(gen_random_uuid(), v_cash, 730.50);
  perform public.close_cash_session(v_cash, 'Turno de la mañana');
  assert (select close_kind from public.cash_sessions where id = v_cash) = 'normal'
     and (select difference from public.cash_sessions where id = v_cash) = 0, 'cierre normal cuadrado';
  -- Con la caja cerrada no se aceptan más conteos ni movimientos.
  begin
    perform public.submit_cash_count(gen_random_uuid(), v_cash, 1);
    raise exception 'caja cerrada';
  exception when raise_exception then null;
  end;
  begin
    perform public.record_cash_movement(gen_random_uuid(), v_cash, 'ingreso', 5, 'Tardío');
    raise exception 'caja cerrada';
  exception when raise_exception then null;
  end;
  -- El administrador no puede «autorizar» una caja cerrada ni una que cuadra.
end $$;

-- Cierre excepcional sin reconteo no se acepta aunque lo pida un administrador.
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000a1';
do $$
declare
  v_cash uuid;
  v_hint text;
begin
  assert (select kind from public.cash_alerts where session_id = (select v from ids where k = 'caja2')) = 'sobrante'
     and (select status from public.cash_alerts where session_id = (select v from ids where k = 'caja2')) = 'resuelta',
     'alerta del sobrante resuelta en el reconteo';
  v_cash := public.open_cash_session('81000000-0000-4000-8000-000000000001', 100);
  perform public.submit_cash_count(gen_random_uuid(), v_cash, 90);
  begin
    perform public.authorize_cash_exception_close(v_cash, 'Intento de saltar el reconteo exigido');
    raise exception 'debió exigir reconteo y justificación';
  exception when raise_exception then
    get stacked diagnostics v_hint = pg_exception_hint;
    assert v_hint = 'justificacion_requerida', 'reconteo exigido: ' || coalesce(v_hint, '');
  end;
  begin
    perform public.authorize_cash_exception_close(v_cash, 'Cuadra pero intento autorizar de todos modos');
  exception when raise_exception then null;
  end;
  -- Un sobrante se cierra de forma excepcional conservando su signo.
  perform public.submit_cash_count(gen_random_uuid(), v_cash, 130, null, 'Pago anticipado de un cliente sin recibo');
  perform public.authorize_cash_exception_close(v_cash,
    'Sin otro administrador: sobrante verificado con el cliente y su pago', true);
  assert (select difference from public.cash_sessions where id = v_cash) = 30, 'sobrante real conservado';
end $$;

rollback;
