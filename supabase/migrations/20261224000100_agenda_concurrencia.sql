-- Agenda: concurrencia entre altas y reprogramaciones del mismo técnico.
--
-- Defecto comprobado: dos solicitudes simultáneas que reservan horarios solapados del mismo técnico
-- (con identificadores de solicitud distintos) insertan a la vez en el índice GiST de la restricción
-- de exclusión `appointments_no_overlap`. Cada transacción encuentra la fila aún no confirmada de la
-- otra y espera por ella; PostgreSQL detecta el ciclo y aborta una con `40P01 deadlock detected`.
-- La agenda nunca quedó con citas solapadas, pero quien perdía recibía «error inesperado» en lugar
-- del aviso de horario ocupado (entre 3 % y 8 % de las rondas en la reproducción local).
--
-- Corrección: antes de comprobar la disponibilidad se toma un bloqueo consultivo de transacción por
-- técnico. Las solicitudes del mismo técnico se ordenan; la segunda espera a que la primera confirme
-- o falle y, como cada sentencia de PL/pgSQL toma una instantánea nueva en READ COMMITTED, su
-- comprobación previa ya ve la cita confirmada y responde con el mensaje de horario ocupado.
-- La restricción de exclusión se mantiene como garantía final.
--
-- Orden de bloqueos (sin ciclos): solicitud → técnico en schedule_appointment; fila de la cita →
-- técnico destino en reschedule_appointment. Cada llamada toma un único bloqueo de técnico, y tras
-- tomarlo no espera por ningún otro bloqueo consultivo ni por filas de citas existentes.
--
-- Las migraciones ya aplicadas no se modifican: aquí se redefinen las dos funciones completas, con su
-- cuerpo original y la única adición del bloqueo.

create or replace function public._lock_staff_agenda(p_staff_id uuid)
returns void
language sql
volatile
set search_path = ''
as $$
  select pg_advisory_xact_lock(hashtextextended('agenda_staff:' || p_staff_id::text, 0))
$$;

comment on function public._lock_staff_agenda(uuid) is
  'Bloqueo consultivo de transacción por técnico: serializa altas y reprogramaciones de su agenda.';

revoke execute on function public._lock_staff_agenda(uuid) from public;
revoke execute on function public._lock_staff_agenda(uuid) from anon, authenticated;

create or replace function public.schedule_appointment(
  p_patient_id uuid,
  p_service_id uuid,
  p_staff_id uuid,
  p_branch_id uuid,
  p_starts_at timestamptz,
  p_duration_minutes integer default null,
  p_channel text default 'presencial',
  p_notes text default null,
  p_force boolean default false,
  p_request_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_duration integer;
  v_ends timestamptz;
  v_outside boolean;
  v_fingerprint jsonb := public._appointment_request_fingerprint(
    p_patient_id, p_service_id, p_staff_id, p_branch_id, p_starts_at, p_duration_minutes, p_channel, p_notes, p_force);
begin
  if not public.is_admin() then
    raise exception 'Su usuario no tiene permiso para esta operación.' using errcode = '42501';
  end if;
  if p_request_id is not null then
    -- Serializa las solicitudes con el mismo identificador: la segunda espera a que la primera
    -- confirme o falle, y luego ve su resultado (evita la carrera entre la comprobación y el alta).
    perform pg_advisory_xact_lock(hashtextextended('schedule_appointment:' || p_request_id::text, 0));
    v_id := public._appointment_for_request(p_request_id, v_fingerprint);
    if v_id is not null then
      return v_id;
    end if;
  end if;
  -- Serializa las altas y reprogramaciones del mismo técnico (ver _lock_staff_agenda).
  perform public._lock_staff_agenda(p_staff_id);
  if p_starts_at < now() - interval '15 minutes' then
    raise exception 'No se pueden agendar citas en el pasado.' using errcode = 'P0001';
  end if;
  select coalesce(p_duration_minutes, s.duration_minutes) into v_duration from public.services s where s.id = p_service_id;
  if v_duration is null then
    raise exception 'El servicio no tiene duración definida. Defínala en Servicios o indíquela para esta cita.'
      using errcode = 'P0001';
  end if;
  if v_duration not between 5 and 600 then
    raise exception 'La duración debe estar entre 5 y 600 minutos.' using errcode = 'P0001';
  end if;
  v_ends := p_starts_at + make_interval(mins => v_duration);
  v_outside := public._assert_appointment_available(
    p_staff_id, p_branch_id, p_service_id, p_patient_id, p_starts_at, v_ends, null, p_force);

  begin
    insert into public.appointments (branch_id, staff_id, patient_id, service_id, starts_at, ends_at, channel, notes,
                                     outside_schedule, client_request_id)
    values (p_branch_id, p_staff_id, p_patient_id, p_service_id, p_starts_at, v_ends,
            coalesce(p_channel, 'presencial'), nullif(trim(p_notes), ''), v_outside, p_request_id)
    returning id into v_id;
  exception
    when exclusion_violation then
      raise exception 'El técnico ya tiene una cita en ese horario (registrada desde otro dispositivo).'
        using errcode = '23P01';
    when unique_violation then
      -- Defensa adicional (el bloqueo consultivo ya serializa el mismo identificador).
      v_id := public._appointment_for_request(p_request_id, v_fingerprint);
      if v_id is null then
        raise;
      end if;
      return v_id;
  end;

  insert into public.appointment_events (appointment_id, event, to_status, details)
  values (v_id, 'creada', 'programada', jsonb_build_object(
    'starts_at', p_starts_at, 'ends_at', v_ends, 'staff_id', p_staff_id, 'branch_id', p_branch_id,
    'service_id', p_service_id, 'outside_schedule', v_outside, 'request', v_fingerprint));
  return v_id;
end;
$$;

create or replace function public.reschedule_appointment(
  p_id uuid,
  p_expected_version integer,
  p_starts_at timestamptz,
  p_staff_id uuid,
  p_branch_id uuid,
  p_duration_minutes integer,
  p_reason text,
  p_force boolean default false
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.appointments;
  v_ends timestamptz;
  v_outside boolean;
begin
  v := public._lock_appointment(p_id, p_expected_version);
  if v.status not in ('programada', 'confirmada') then
    raise exception 'Solo se reprograman citas programadas o confirmadas.' using errcode = 'P0001';
  end if;
  if p_starts_at < now() - interval '15 minutes' then
    raise exception 'No se puede reprogramar a una fecha pasada.' using errcode = 'P0001';
  end if;
  if p_duration_minutes is null or p_duration_minutes not between 5 and 600 then
    raise exception 'La duración debe estar entre 5 y 600 minutos.' using errcode = 'P0001';
  end if;
  v_ends := p_starts_at + make_interval(mins => p_duration_minutes);
  -- Serializa las altas y reprogramaciones del técnico destino (ver _lock_staff_agenda).
  perform public._lock_staff_agenda(p_staff_id);
  v_outside := public._assert_appointment_available(
    p_staff_id, p_branch_id, v.service_id, v.patient_id, p_starts_at, v_ends, v.id, p_force);
  begin
    update public.appointments
       set starts_at = p_starts_at, ends_at = v_ends, staff_id = p_staff_id, branch_id = p_branch_id,
           status = 'programada', confirmed_at = null, outside_schedule = v_outside,
           status_reason = nullif(trim(p_reason), ''), version = version + 1
     where id = v.id;
  exception
    when exclusion_violation then
      raise exception 'El técnico ya tiene una cita en ese horario (registrada desde otro dispositivo).'
        using errcode = '23P01';
  end;
  insert into public.appointment_events (appointment_id, event, from_status, to_status, reason, details)
  values (v.id, 'reprogramada', v.status, 'programada', nullif(trim(p_reason), ''), jsonb_build_object(
    'from', jsonb_build_object('starts_at', v.starts_at, 'ends_at', v.ends_at, 'staff_id', v.staff_id, 'branch_id', v.branch_id),
    'to', jsonb_build_object('starts_at', p_starts_at, 'ends_at', v_ends, 'staff_id', p_staff_id, 'branch_id', p_branch_id),
    'outside_schedule', v_outside));
  return v.version + 1;
end;
$$;
