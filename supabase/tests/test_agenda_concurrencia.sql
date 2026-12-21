-- Agenda: serialización por técnico de altas y reprogramaciones (migración 20261224000100).
-- La carrera real (dos conexiones simultáneas) se prueba en tests/integration/auditoria.int.test.ts;
-- aquí se comprueban el contrato de permisos y que ambas RPC toman el bloqueo antes de validar.
begin;

do $$
declare
  f regprocedure;
begin
  -- El bloqueo es interno: nadie lo invoca directamente desde la API.
  f := 'public._lock_staff_agenda(uuid)'::regprocedure;
  assert not has_function_privilege('anon', f, 'execute'), 'anon ejecuta ' || f;
  assert not has_function_privilege('authenticated', f, 'execute'), 'authenticated ejecuta ' || f;

  -- Las RPC redefinidas conservan sus permisos y su modo SECURITY DEFINER.
  foreach f in array array[
    'public.schedule_appointment(uuid, uuid, uuid, uuid, timestamptz, integer, text, text, boolean, uuid)'::regprocedure,
    'public.reschedule_appointment(uuid, integer, timestamptz, uuid, uuid, integer, text, boolean)'::regprocedure
  ] loop
    assert not has_function_privilege('anon', f, 'execute'), 'anon ejecuta ' || f;
    assert has_function_privilege('authenticated', f, 'execute'), 'authenticated no ejecuta ' || f;
    assert (select prosecdef from pg_proc where oid = f), 'debe ser SECURITY DEFINER: ' || f;
    -- El bloqueo se toma antes de la comprobación de disponibilidad.
    assert (select position('_lock_staff_agenda' in prosrc) between 1 and position('_assert_appointment_available' in prosrc)
              from pg_proc where oid = f),
      'el bloqueo por técnico debe preceder a la validación en ' || f;
  end loop;
end $$;

-- El bloqueo es de transacción: se libera al terminar y no queda retenido.
do $$
begin
  perform public._lock_staff_agenda('20000000-0000-4000-8000-000000000001');
  assert (select count(*) from pg_locks where locktype = 'advisory' and pid = pg_backend_pid()) = 1,
    'debe existir un bloqueo consultivo en la transacción';
end $$;

rollback;

do $$
begin
  assert (select count(*) from pg_locks where locktype = 'advisory' and pid = pg_backend_pid()) = 0,
    'el bloqueo consultivo debe liberarse al terminar la transacción';
end $$;
