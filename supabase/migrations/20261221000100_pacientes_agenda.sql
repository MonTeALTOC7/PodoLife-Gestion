-- Podo Life Gestión — Fase 2: pacientes, agenda, horarios de técnicos y recordatorios internos.
--
-- Principios:
-- - Las citas no registran importes: el cobro es una operación separada (fase 3) que se vinculará
--   a la cita por appointment_id, sin duplicar movimientos financieros.
-- - Ningún técnico puede tener dos citas activas solapadas: lo garantiza una restricción de
--   exclusión de PostgreSQL, también ante altas simultáneas desde varios dispositivos.
-- - Las citas solo cambian mediante funciones (RPC) que validan disponibilidad, transiciones de
--   estado y versión (concurrencia optimista), y registran cada cambio en appointment_events.
-- - Zona horaria de la clínica: America/Managua.

create extension if not exists btree_gist with schema extensions;

-- Fecha civil de la clínica.
create or replace function public.clinic_today()
returns date
language sql
stable
set search_path = ''
as $$
  select (now() at time zone 'America/Managua')::date;
$$;

-- Normalización para búsquedas: minúsculas y sin acentos (equivalente a normalizeSearch del cliente).
create or replace function public.normalize_search(p_text text)
returns text
language sql
immutable
set search_path = ''
as $$
  select trim(regexp_replace(
    translate(lower(coalesce(p_text, '')), 'áàäâãéèëêíìïîóòöôõúùüûñç', 'aaaaaeeeeiiiiooooouuuunc'),
    '\s+', ' ', 'g'));
$$;

-- ---------------------------------------------------------------------------
-- Pacientes.
-- ---------------------------------------------------------------------------
create sequence public.patient_code_seq;

create table public.patients (
  id               uuid primary key default gen_random_uuid(),
  code             text not null unique default ('P-' || lpad(nextval('public.patient_code_seq')::text, 6, '0')),
  full_name        text not null check (length(trim(full_name)) between 2 and 160),
  phone            text check (phone is null or phone ~ '^\+?[0-9 ()-]{6,24}$'),
  phone_alt        text check (phone_alt is null or phone_alt ~ '^\+?[0-9 ()-]{6,24}$'),
  email            text check (email is null or email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  national_id      text check (national_id is null or national_id ~ '^[A-Z0-9-]{4,24}$'),
  birth_date       date check (birth_date is null or birth_date >= date '1900-01-01'),
  address          text check (address is null or length(trim(address)) between 1 and 300),
  notes            text check (notes is null or length(notes) <= 2000),
  whatsapp_consent boolean not null default false,
  is_active        boolean not null default true,
  search_text      text not null default '',
  created_by       uuid default auth.uid(),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

comment on table public.patients is
  'Registro único de pacientes. Datos de contacto y observaciones administrativas; el expediente clínico es una ampliación posterior.';
comment on column public.patients.notes is 'Observaciones administrativas o de atención. No es expediente clínico.';

create unique index patients_national_id_key on public.patients (national_id) where national_id is not null;
create index patients_search_idx on public.patients (search_text);
create index patients_phone_digits_idx on public.patients ((regexp_replace(coalesce(phone, ''), '\D', '', 'g')));

create or replace function public.patients_before_write()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.birth_date is not null and new.birth_date > public.clinic_today() then
    raise exception 'La fecha de nacimiento no puede ser futura.' using errcode = 'check_violation';
  end if;
  new.full_name := regexp_replace(trim(new.full_name), '\s+', ' ', 'g');
  new.national_id := nullif(upper(trim(new.national_id)), '');
  new.search_text := public.normalize_search(
    concat_ws(' ', new.full_name, new.code, new.phone, regexp_replace(coalesce(new.phone, ''), '\D', '', 'g'),
              new.phone_alt, new.email, new.national_id));
  return new;
end;
$$;

create trigger patients_before_write
  before insert or update on public.patients
  for each row execute function public.patients_before_write();
create trigger patients_updated_at
  before update on public.patients
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Técnicos habilitados por servicio.
-- ---------------------------------------------------------------------------
create table public.service_staff (
  service_id uuid not null references public.services (id) on delete cascade,
  staff_id   uuid not null references public.staff_members (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (service_id, staff_id)
);

create index service_staff_staff_idx on public.service_staff (staff_id);

-- ---------------------------------------------------------------------------
-- Jornadas semanales por técnico y sucursal, con descanso opcional.
-- weekday: 1 = lunes … 7 = domingo (ISO). Sin solapamientos para un mismo técnico y día.
-- ---------------------------------------------------------------------------
create table public.staff_schedules (
  id          uuid primary key default gen_random_uuid(),
  staff_id    uuid not null references public.staff_members (id) on delete cascade,
  branch_id   uuid not null references public.branches (id) on delete restrict,
  weekday     smallint not null check (weekday between 1 and 7),
  start_time  time not null,
  end_time    time not null,
  break_start time,
  break_end   time,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint staff_schedules_order check (end_time > start_time),
  constraint staff_schedules_break check (
    (break_start is null and break_end is null)
    or (break_start is not null and break_end is not null
        and break_start >= start_time and break_end <= end_time and break_end > break_start)
  ),
  constraint staff_schedules_no_overlap exclude using gist (
    staff_id with =,
    weekday with =,
    tsrange(date '2000-01-03' + start_time, date '2000-01-03' + end_time, '[)') with &&
  )
);

create index staff_schedules_branch_idx on public.staff_schedules (branch_id);

create trigger staff_schedules_updated_at
  before update on public.staff_schedules
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Ausencias del personal (vacaciones, permisos, incapacidad…): bloquean la agenda.
-- ---------------------------------------------------------------------------
create table public.staff_time_off (
  id         uuid primary key default gen_random_uuid(),
  staff_id   uuid not null references public.staff_members (id) on delete cascade,
  starts_at  timestamptz not null,
  ends_at    timestamptz not null,
  kind       text not null check (kind in ('vacaciones', 'permiso', 'incapacidad', 'capacitacion', 'otro')),
  notes      text check (notes is null or length(notes) <= 500),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint staff_time_off_order check (ends_at > starts_at)
);

create index staff_time_off_staff_range_idx on public.staff_time_off using gist (staff_id, tstzrange(starts_at, ends_at, '[)'));

create trigger staff_time_off_updated_at
  before update on public.staff_time_off
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Citas.
-- Estados: programada → confirmada → en_atencion → finalizada; cancelada y no_asistio son finales.
-- No contienen importes: el cobro se registra aparte (fase 3) y referencia la cita.
-- ---------------------------------------------------------------------------
create table public.appointments (
  id                uuid primary key default gen_random_uuid(),
  branch_id         uuid not null references public.branches (id) on delete restrict,
  staff_id          uuid not null references public.staff_members (id) on delete restrict,
  patient_id        uuid not null references public.patients (id) on delete restrict,
  service_id        uuid not null references public.services (id) on delete restrict,
  starts_at         timestamptz not null,
  ends_at           timestamptz not null,
  status            text not null default 'programada'
                      check (status in ('programada', 'confirmada', 'en_atencion', 'finalizada', 'cancelada', 'no_asistio')),
  channel           text not null default 'presencial' check (channel in ('presencial', 'telefono', 'whatsapp', 'otro')),
  notes             text check (notes is null or length(notes) <= 1000),
  outside_schedule  boolean not null default false,
  status_reason     text check (status_reason is null or length(status_reason) <= 500),
  confirmed_at      timestamptz,
  started_at        timestamptz,
  finished_at       timestamptz,
  cancelled_at      timestamptz,
  version           integer not null default 1,
  client_request_id uuid unique,
  created_by        uuid default auth.uid(),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint appointments_order check (ends_at > starts_at and ends_at - starts_at <= interval '10 hours'),
  -- Un técnico no puede tener dos citas activas que se solapen (intervalos semiabiertos [inicio, fin)).
  constraint appointments_no_overlap exclude using gist (
    staff_id with =,
    tstzrange(starts_at, ends_at, '[)') with &&
  ) where (status in ('programada', 'confirmada', 'en_atencion', 'finalizada'))
);

comment on table public.appointments is
  'Citas. Se modifican solo mediante las funciones schedule_appointment, reschedule_appointment, set_appointment_status y update_appointment_details.';

create index appointments_starts_idx on public.appointments (starts_at);
create index appointments_patient_idx on public.appointments (patient_id, starts_at desc);
create index appointments_branch_idx on public.appointments (branch_id, starts_at);
create index appointments_service_idx on public.appointments (service_id);

create trigger appointments_updated_at
  before update on public.appointments
  for each row execute function public.set_updated_at();

-- Historial inmutable de cada cita.
create table public.appointment_events (
  id             bigint generated always as identity primary key,
  appointment_id uuid not null references public.appointments (id) on delete restrict,
  event          text not null check (event in (
                   'creada', 'confirmada', 'reprogramada', 'iniciada', 'finalizada', 'cancelada', 'no_asistio', 'editada')),
  from_status    text,
  to_status      text,
  reason         text check (reason is null or length(reason) <= 500),
  details        jsonb not null default '{}'::jsonb,
  actor          uuid default auth.uid(),
  created_at     timestamptz not null default now()
);

create index appointment_events_appointment_idx on public.appointment_events (appointment_id, id);

-- ---------------------------------------------------------------------------
-- Recordatorios internos (sin proveedores externos). La aplicación muestra los vencidos y
-- prepara un mensaje de WhatsApp para envío manual.
-- ---------------------------------------------------------------------------
create table public.reminder_settings (
  id                smallint primary key default 1 check (id = 1),
  enabled           boolean not null default true,
  offsets_minutes   integer[] not null default '{1440,120}'
                      check (cardinality(offsets_minutes) between 0 and 5
                             and 0 < all (offsets_minutes) and 20160 >= all (offsets_minutes)),
  whatsapp_template text not null default
    'Hola {paciente}, le recordamos su cita de {servicio} en {clinica} el {fecha} a las {hora} con {tecnico}. Sucursal: {sucursal}. Responda para confirmar o reprogramar.'
    check (length(whatsapp_template) between 10 and 1000),
  country_code      text not null default '505' check (country_code ~ '^[0-9]{1,4}$'),
  updated_at        timestamptz not null default now()
);

insert into public.reminder_settings (id) values (1);

create trigger reminder_settings_updated_at
  before update on public.reminder_settings
  for each row execute function public.set_updated_at();

create table public.appointment_reminders (
  id             uuid primary key default gen_random_uuid(),
  appointment_id uuid not null references public.appointments (id) on delete restrict,
  offset_minutes integer not null check (offset_minutes > 0),
  for_starts_at  timestamptz not null,
  due_at         timestamptz not null,
  status         text not null default 'pendiente' check (status in ('pendiente', 'enviado', 'descartado', 'anulado')),
  channel        text check (channel is null or channel in ('whatsapp', 'llamada', 'otro')),
  handled_at     timestamptz,
  handled_by     uuid,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

-- Identidad: un recordatorio por cita, hora de la cita y anticipación, en cualquier estado.
-- Un recordatorio enviado o descartado nunca vuelve a quedar pendiente para la misma hora; la
-- reprogramación a otra hora crea los nuevos y conserva los anteriores en el historial.
create unique index appointment_reminders_identity
  on public.appointment_reminders (appointment_id, for_starts_at, offset_minutes);
create index appointment_reminders_due_idx on public.appointment_reminders (due_at) where status = 'pendiente';

create trigger appointment_reminders_updated_at
  before update on public.appointment_reminders
  for each row execute function public.set_updated_at();

-- Genera los recordatorios que faltan para una cita activa en su hora actual.
-- Solo crea los que aún no vencen; reactiva los anulados (p. ej. reprogramación de ida y vuelta o
-- reactivación de los recordatorios) y nunca toca los enviados o descartados.
create or replace function public._ensure_appointment_reminders(p_appointment_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_settings public.reminder_settings;
  v_appt public.appointments;
  v_offset integer;
  v_due timestamptz;
begin
  select * into v_settings from public.reminder_settings where id = 1;
  select * into v_appt from public.appointments where id = p_appointment_id;
  if v_appt.id is null or v_appt.status not in ('programada', 'confirmada') or not coalesce(v_settings.enabled, false) then
    return;
  end if;
  -- Anticipaciones que ya no están configuradas: se anulan solo las pendientes.
  update public.appointment_reminders
     set status = 'anulado'
   where appointment_id = v_appt.id and status = 'pendiente'
     and not (offset_minutes = any (v_settings.offsets_minutes));
  foreach v_offset in array v_settings.offsets_minutes loop
    v_due := v_appt.starts_at - make_interval(mins => v_offset);
    continue when v_due <= now();
    insert into public.appointment_reminders (appointment_id, offset_minutes, for_starts_at, due_at)
    values (v_appt.id, v_offset, v_appt.starts_at, v_due)
    on conflict (appointment_id, for_starts_at, offset_minutes)
    do update set status = 'pendiente', handled_at = null, handled_by = null, channel = null
     where public.appointment_reminders.status = 'anulado';
  end loop;
end;
$$;

-- Sincroniza los recordatorios con los cambios de la cita, distinguiendo el tipo de cambio:
-- - Alta: genera los recordatorios que aún no vencen.
-- - Confirmación (programada → confirmada): no cambia nada; un pendiente vencido sigue pendiente
--   hasta que se atienda, y uno enviado sigue enviado.
-- - Cancelación, inasistencia, inicio o fin: anula solo los pendientes.
-- - Reprogramación (cambio de hora): anula los pendientes de la hora anterior y genera los de la nueva.
create or replace function public.sync_appointment_reminders()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status not in ('programada', 'confirmada') then
    update public.appointment_reminders
       set status = 'anulado'
     where appointment_id = new.id and status = 'pendiente';
    return new;
  end if;
  if tg_op = 'INSERT' then
    perform public._ensure_appointment_reminders(new.id);
  elsif new.starts_at is distinct from old.starts_at then
    update public.appointment_reminders
       set status = 'anulado'
     where appointment_id = new.id and status = 'pendiente' and for_starts_at <> new.starts_at;
    perform public._ensure_appointment_reminders(new.id);
  end if;
  return new;
end;
$$;

create trigger appointments_sync_reminders
  after insert or update of starts_at, status on public.appointments
  for each row execute function public.sync_appointment_reminders();

-- Cambios de configuración con efecto visible y coherente sobre las citas futuras activas:
-- al desactivar se anulan los pendientes; al activar o cambiar anticipaciones se generan los que
-- falten y se anulan los de anticipaciones retiradas. Los enviados y descartados se conservan.
create or replace function public.resync_reminders_on_settings()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if new.enabled is not distinct from old.enabled and new.offsets_minutes is not distinct from old.offsets_minutes then
    return new;
  end if;
  if not new.enabled then
    update public.appointment_reminders r
       set status = 'anulado'
      from public.appointments a
     where a.id = r.appointment_id and r.status = 'pendiente' and a.starts_at > now();
    return new;
  end if;
  for v_id in
    select a.id from public.appointments a
     where a.status in ('programada', 'confirmada') and a.starts_at > now()
  loop
    perform public._ensure_appointment_reminders(v_id);
  end loop;
  return new;
end;
$$;

create trigger reminder_settings_resync
  after update on public.reminder_settings
  for each row execute function public.resync_reminders_on_settings();

-- Fin de una jornada como timestamp del día: 23:59:59 representa la medianoche siguiente.
create or replace function public._schedule_end(p_day timestamp, p_end time)
returns timestamp
language sql
immutable
set search_path = ''
as $$
  select case when p_end = time '23:59:59' then p_day + interval '1 day' else p_day + p_end end
$$;

-- ---------------------------------------------------------------------------
-- Disponibilidad: problemas de una cita propuesta.
-- blocking = true: no se puede agendar. blocking = false: requiere confirmación (sobreturno).
-- ---------------------------------------------------------------------------
create or replace function public.appointment_issues(
  p_staff_id uuid,
  p_branch_id uuid,
  p_service_id uuid,
  p_patient_id uuid,
  p_starts_at timestamptz,
  p_ends_at timestamptz,
  p_exclude_id uuid default null
)
returns table (code text, message text, blocking boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_start timestamp := p_starts_at at time zone 'America/Managua';
  v_end timestamp := p_ends_at at time zone 'America/Managua';
  v_dow smallint := extract(isodow from (p_starts_at at time zone 'America/Managua'))::smallint;
  -- Día civil de la cita: jornadas y descansos se comparan como intervalos de timestamps completos
  -- de ese día (una jornada que termina 23:59:59 llega hasta la medianoche siguiente).
  v_day timestamp := date_trunc('day', p_starts_at at time zone 'America/Managua');
  v_staff public.staff_members;
  v_service public.services;
  v_branch public.branches;
  v_patient public.patients;
  v_block public.staff_schedules;
begin
  if not public.is_admin() then
    raise exception 'Su usuario no tiene permiso para esta operación.' using errcode = '42501';
  end if;

  if p_starts_at is null or p_ends_at is null or p_ends_at <= p_starts_at then
    code := 'intervalo'; message := 'La hora de fin debe ser posterior al inicio.'; blocking := true; return next;
    return;
  end if;
  if v_end::date <> v_start::date and v_end::time <> time '00:00' then
    code := 'mismo_dia'; message := 'La cita debe iniciar y terminar el mismo día.'; blocking := true; return next;
  end if;

  select * into v_staff from public.staff_members where id = p_staff_id;
  if v_staff.id is null or not v_staff.is_active then
    code := 'tecnico_inactivo'; message := 'El técnico no existe o está inactivo.'; blocking := true; return next;
  elsif not v_staff.is_technician then
    code := 'no_tecnico'; message := 'La persona seleccionada no está marcada como técnico.'; blocking := true; return next;
  end if;

  select * into v_service from public.services where id = p_service_id;
  if v_service.id is null or not v_service.is_active then
    code := 'servicio_inactivo'; message := 'El servicio no existe o está inactivo.'; blocking := true; return next;
  elsif not exists (select 1 from public.service_staff ss where ss.service_id = p_service_id and ss.staff_id = p_staff_id) then
    code := 'no_habilitado'; message := 'El técnico no está habilitado para este servicio (Servicios → técnicos habilitados).';
    blocking := true; return next;
  end if;

  select * into v_branch from public.branches where id = p_branch_id;
  if v_branch.id is null or not v_branch.is_active then
    code := 'sucursal_inactiva'; message := 'La sucursal no existe o está inactiva.'; blocking := true; return next;
  end if;

  if p_patient_id is not null then
    select * into v_patient from public.patients where id = p_patient_id;
    if v_patient.id is null or not v_patient.is_active then
      code := 'paciente_inactivo'; message := 'El paciente no existe o está inactivo.'; blocking := true; return next;
    end if;
  end if;

  -- Ausencias registradas.
  if exists (
    select 1 from public.staff_time_off t
     where t.staff_id = p_staff_id
       and tstzrange(t.starts_at, t.ends_at, '[)') && tstzrange(p_starts_at, p_ends_at, '[)')
  ) then
    code := 'ausencia'; message := 'El técnico tiene una ausencia registrada en ese horario.'; blocking := true; return next;
  end if;

  -- Otra cita activa del técnico.
  if exists (
    select 1 from public.appointments a
     where a.staff_id = p_staff_id
       and a.status in ('programada', 'confirmada', 'en_atencion', 'finalizada')
       and (p_exclude_id is null or a.id <> p_exclude_id)
       and tstzrange(a.starts_at, a.ends_at, '[)') && tstzrange(p_starts_at, p_ends_at, '[)')
  ) then
    code := 'solapada'; message := 'El técnico ya tiene una cita en ese horario.'; blocking := true; return next;
  end if;

  -- Jornada en otra sucursal a esa hora.
  if exists (
    select 1 from public.staff_schedules s
     where s.staff_id = p_staff_id and s.weekday = v_dow and s.branch_id <> p_branch_id
       and tsrange(v_day + s.start_time, public._schedule_end(v_day, s.end_time), '[)') && tsrange(v_start, v_end, '[)')
  ) then
    code := 'otra_sucursal'; message := 'En ese horario el técnico trabaja en otra sucursal.'; blocking := true; return next;
  end if;

  -- Jornada y descanso.
  select * into v_block from public.staff_schedules s
   where s.staff_id = p_staff_id and s.branch_id = p_branch_id and s.weekday = v_dow
     and v_day + s.start_time <= v_start
     and public._schedule_end(v_day, s.end_time) >= v_end
   limit 1;
  if v_block.id is null then
    code := 'fuera_horario'; message := 'Fuera de la jornada registrada del técnico en esta sucursal.';
    blocking := false; return next;
  elsif v_block.break_start is not null
        and tsrange(v_day + v_block.break_start, v_day + v_block.break_end, '[)') && tsrange(v_start, v_end, '[)') then
    code := 'descanso'; message := 'Coincide con el descanso del técnico.'; blocking := false; return next;
  end if;

  -- Paciente con otra cita a la misma hora (posible, p. ej. dos servicios en paralelo).
  if p_patient_id is not null and exists (
    select 1 from public.appointments a
     where a.patient_id = p_patient_id
       and a.status in ('programada', 'confirmada', 'en_atencion')
       and (p_exclude_id is null or a.id <> p_exclude_id)
       and tstzrange(a.starts_at, a.ends_at, '[)') && tstzrange(p_starts_at, p_ends_at, '[)')
  ) then
    code := 'paciente_ocupado'; message := 'El paciente ya tiene otra cita a esa hora.'; blocking := false; return next;
  end if;
end;
$$;

-- Valida y devuelve si la cita queda como sobreturno (avisos aceptados).
create or replace function public._assert_appointment_available(
  p_staff_id uuid, p_branch_id uuid, p_service_id uuid, p_patient_id uuid,
  p_starts_at timestamptz, p_ends_at timestamptz, p_exclude_id uuid, p_force boolean
)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_blocking text;
  v_warnings text;
begin
  select string_agg(i.message, ' ') filter (where i.blocking),
         string_agg(i.message, ' ') filter (where not i.blocking)
    into v_blocking, v_warnings
    from public.appointment_issues(p_staff_id, p_branch_id, p_service_id, p_patient_id,
                                   p_starts_at, p_ends_at, p_exclude_id) i;
  if v_blocking is not null then
    raise exception '%', v_blocking using errcode = 'P0001', hint = 'agenda_no_disponible';
  end if;
  if v_warnings is not null and not coalesce(p_force, false) then
    raise exception '% Confirme para agendar de todas formas.', v_warnings
      using errcode = 'P0001', hint = 'agenda_requiere_confirmacion';
  end if;
  return v_warnings is not null;
end;
$$;

-- Huella canónica de una solicitud de cita: todo lo que el cliente envía, normalizado igual que al
-- guardar. `duration_minutes` null significa «usar la duración del servicio» y se conserva así (no se
-- sustituye por el valor resuelto), de modo que null y una duración explícita son solicitudes distintas.
-- El inicio se guarda como época para que la comparación no dependa de la zona horaria de la sesión.
create or replace function public._appointment_request_fingerprint(
  p_patient_id uuid, p_service_id uuid, p_staff_id uuid, p_branch_id uuid, p_starts_at timestamptz,
  p_duration_minutes integer, p_channel text, p_notes text, p_force boolean
)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object(
    'patient_id', p_patient_id, 'service_id', p_service_id, 'staff_id', p_staff_id, 'branch_id', p_branch_id,
    'starts_at_epoch', extract(epoch from p_starts_at), 'duration_minutes', p_duration_minutes,
    'channel', coalesce(p_channel, 'presencial'), 'notes', nullif(trim(p_notes), ''),
    'force', coalesce(p_force, false))
$$;

-- Contrato de idempotencia de schedule_appointment. Con el mismo identificador de solicitud:
--   * misma huella (ver _appointment_request_fingerprint) → devuelve la cita ya creada, aunque después
--     se haya reprogramado, confirmado o cancelado (la huella se toma del evento «creada», inmutable);
--   * huella distinta → se rechaza: un identificador no puede describir dos solicitudes distintas.
create or replace function public._appointment_for_request(p_request_id uuid, p_fingerprint jsonb)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_request jsonb;
begin
  select a.id into v_id from public.appointments a where a.client_request_id = p_request_id;
  if v_id is null then
    return null;
  end if;
  select e.details -> 'request' into v_request from public.appointment_events e
   where e.appointment_id = v_id and e.event = 'creada' order by e.id limit 1;
  if v_request is distinct from p_fingerprint then
    raise exception 'El identificador de la solicitud ya se usó para otra cita con datos distintos.'
      using errcode = 'P0001', hint = 'agenda_solicitud_distinta';
  end if;
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Agendar (idempotente por p_request_id: un reintento devuelve la misma cita).
-- ---------------------------------------------------------------------------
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

-- Bloquea la cita y verifica la versión esperada (concurrencia optimista entre dispositivos).
create or replace function public._lock_appointment(p_id uuid, p_expected_version integer)
returns public.appointments
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.appointments;
begin
  if not public.is_admin() then
    raise exception 'Su usuario no tiene permiso para esta operación.' using errcode = '42501';
  end if;
  select * into v from public.appointments where id = p_id for update;
  if v.id is null then
    raise exception 'No se encontró la cita.' using errcode = 'P0002';
  end if;
  if p_expected_version is not null and v.version <> p_expected_version then
    raise exception 'La cita fue modificada en otro dispositivo. Se actualizó la agenda; revise y vuelva a intentar.'
      using errcode = 'P0001', hint = 'agenda_version';
  end if;
  return v;
end;
$$;

-- ---------------------------------------------------------------------------
-- Reprogramar (fecha, hora, técnico, sucursal o duración). Vuelve a «programada».
-- ---------------------------------------------------------------------------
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

-- ---------------------------------------------------------------------------
-- Cambiar estado: confirmar, iniciar, finalizar, cancelar o registrar ausencia del paciente.
-- ---------------------------------------------------------------------------
create or replace function public.set_appointment_status(
  p_id uuid,
  p_expected_version integer,
  p_status text,
  p_reason text default null
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.appointments;
  v_event text;
  v_allowed boolean;
  v_reason text := nullif(trim(p_reason), '');
begin
  v := public._lock_appointment(p_id, p_expected_version);
  v_allowed := case p_status
    when 'confirmada' then v.status = 'programada'
    when 'en_atencion' then v.status in ('programada', 'confirmada')
    when 'finalizada' then v.status = 'en_atencion'
    when 'cancelada' then v.status in ('programada', 'confirmada')
    when 'no_asistio' then v.status in ('programada', 'confirmada')
    else false
  end;
  if not v_allowed then
    raise exception 'Cambio de estado no permitido: de «%» a «%».', v.status, p_status using errcode = 'P0001';
  end if;
  if p_status = 'cancelada' and v_reason is null then
    raise exception 'Indique el motivo de la cancelación.' using errcode = 'P0001';
  end if;
  if p_status = 'en_atencion' and (v.starts_at at time zone 'America/Managua')::date > public.clinic_today() then
    raise exception 'Solo se inicia la atención el día de la cita.' using errcode = 'P0001';
  end if;
  if p_status = 'no_asistio' and now() < v.starts_at then
    raise exception 'La inasistencia se registra a partir de la hora de la cita.' using errcode = 'P0001';
  end if;

  update public.appointments
     set status = p_status,
         status_reason = coalesce(v_reason, status_reason),
         confirmed_at = case when p_status = 'confirmada' then now() else confirmed_at end,
         started_at = case when p_status = 'en_atencion' then now() else started_at end,
         finished_at = case when p_status = 'finalizada' then now() else finished_at end,
         cancelled_at = case when p_status = 'cancelada' then now() else cancelled_at end,
         version = version + 1
   where id = v.id;

  v_event := case p_status
    when 'confirmada' then 'confirmada' when 'en_atencion' then 'iniciada' when 'finalizada' then 'finalizada'
    when 'cancelada' then 'cancelada' else 'no_asistio' end;
  insert into public.appointment_events (appointment_id, event, from_status, to_status, reason)
  values (v.id, v_event, v.status, p_status, v_reason);
  return v.version + 1;
end;
$$;

-- Editar notas y canal de contacto (sin cambiar horario).
create or replace function public.update_appointment_details(
  p_id uuid,
  p_expected_version integer,
  p_channel text,
  p_notes text
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.appointments;
begin
  v := public._lock_appointment(p_id, p_expected_version);
  if v.status in ('cancelada', 'no_asistio') then
    raise exception 'La cita está cerrada y no se modifica.' using errcode = 'P0001';
  end if;
  update public.appointments
     set channel = coalesce(p_channel, channel), notes = nullif(trim(p_notes), ''), version = version + 1
   where id = v.id;
  insert into public.appointment_events (appointment_id, event, from_status, to_status, details)
  values (v.id, 'editada', v.status, v.status, jsonb_build_object(
    'channel', jsonb_build_object('from', v.channel, 'to', coalesce(p_channel, v.channel)),
    'notes_changed', v.notes is distinct from nullif(trim(p_notes), '')));
  return v.version + 1;
end;
$$;

-- Marcar un recordatorio como enviado (manualmente) o descartado.
create or replace function public.set_reminder_status(p_id uuid, p_status text, p_channel text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Su usuario no tiene permiso para esta operación.' using errcode = '42501';
  end if;
  if p_status not in ('enviado', 'descartado') then
    raise exception 'Estado de recordatorio no válido.' using errcode = 'P0001';
  end if;
  update public.appointment_reminders
     set status = p_status, channel = case when p_status = 'enviado' then coalesce(p_channel, 'whatsapp') end,
         handled_at = now(), handled_by = auth.uid()
   where id = p_id and status = 'pendiente';
  if not found then
    raise exception 'El recordatorio ya fue atendido o anulado.' using errcode = 'P0001', hint = 'agenda_version';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- RLS y privilegios.
-- ---------------------------------------------------------------------------
revoke execute on function public.clinic_today() from public;
revoke execute on function public.normalize_search(text) from public;
revoke execute on function public.patients_before_write() from public;
revoke execute on function public.sync_appointment_reminders() from public;
revoke execute on function public._ensure_appointment_reminders(uuid) from public;
revoke execute on function public.resync_reminders_on_settings() from public;
revoke execute on function public._schedule_end(timestamp, time) from public;
revoke execute on function public.appointment_issues(uuid, uuid, uuid, uuid, timestamptz, timestamptz, uuid) from public;
revoke execute on function public._assert_appointment_available(uuid, uuid, uuid, uuid, timestamptz, timestamptz, uuid, boolean) from public;
revoke execute on function public._appointment_request_fingerprint(uuid, uuid, uuid, uuid, timestamptz, integer, text, text, boolean) from public;
revoke execute on function public._appointment_for_request(uuid, jsonb) from public;
revoke execute on function public.schedule_appointment(uuid, uuid, uuid, uuid, timestamptz, integer, text, text, boolean, uuid) from public;
revoke execute on function public._lock_appointment(uuid, integer) from public;
revoke execute on function public.reschedule_appointment(uuid, integer, timestamptz, uuid, uuid, integer, text, boolean) from public;
revoke execute on function public.set_appointment_status(uuid, integer, text, text) from public;
revoke execute on function public.update_appointment_details(uuid, integer, text, text) from public;
revoke execute on function public.set_reminder_status(uuid, text, text) from public;

grant execute on function public.clinic_today() to authenticated, service_role;
grant execute on function public.normalize_search(text) to authenticated, service_role;
grant execute on function public.appointment_issues(uuid, uuid, uuid, uuid, timestamptz, timestamptz, uuid) to authenticated;
grant execute on function public.schedule_appointment(uuid, uuid, uuid, uuid, timestamptz, integer, text, text, boolean, uuid) to authenticated;
grant execute on function public.reschedule_appointment(uuid, integer, timestamptz, uuid, uuid, integer, text, boolean) to authenticated;
grant execute on function public.set_appointment_status(uuid, integer, text, text) to authenticated;
grant execute on function public.update_appointment_details(uuid, integer, text, text) to authenticated;
grant execute on function public.set_reminder_status(uuid, text, text) to authenticated;

grant usage on sequence public.patient_code_seq to authenticated, service_role;

-- ACL explícitas. En Supabase, las funciones nuevas del esquema public reciben EXECUTE para anon y
-- authenticated por privilegios predeterminados del proyecto: revocar solo de PUBLIC no basta.
-- Funciones internas (disparadores y auxiliares de las RPC SECURITY DEFINER): nadie las invoca directamente.
revoke execute on function public.patients_before_write() from anon, authenticated;
revoke execute on function public.sync_appointment_reminders() from anon, authenticated;
revoke execute on function public._ensure_appointment_reminders(uuid) from anon, authenticated;
revoke execute on function public.resync_reminders_on_settings() from anon, authenticated;
revoke execute on function public._schedule_end(timestamp, time) from anon, authenticated;
revoke execute on function public._assert_appointment_available(uuid, uuid, uuid, uuid, timestamptz, timestamptz, uuid, boolean) from anon, authenticated;
revoke execute on function public._appointment_request_fingerprint(uuid, uuid, uuid, uuid, timestamptz, integer, text, text, boolean) from anon, authenticated;
revoke execute on function public._appointment_for_request(uuid, jsonb) from anon, authenticated;
revoke execute on function public._lock_appointment(uuid, integer) from anon, authenticated;
-- Funciones expuestas a la aplicación: solo authenticated (cada una exige is_admin() o se apoya en RLS).
revoke execute on function public.clinic_today() from anon;
revoke execute on function public.normalize_search(text) from anon;
revoke execute on function public.appointment_issues(uuid, uuid, uuid, uuid, timestamptz, timestamptz, uuid) from anon;
revoke execute on function public.schedule_appointment(uuid, uuid, uuid, uuid, timestamptz, integer, text, text, boolean, uuid) from anon;
revoke execute on function public.reschedule_appointment(uuid, integer, timestamptz, uuid, uuid, integer, text, boolean) from anon;
revoke execute on function public.set_appointment_status(uuid, integer, text, text) from anon;
revoke execute on function public.update_appointment_details(uuid, integer, text, text) from anon;
revoke execute on function public.set_reminder_status(uuid, text, text) from anon;

-- CRUD directo para el administrador.
do $$
declare
  t text;
begin
  foreach t in array array['patients', 'service_staff', 'staff_schedules', 'staff_time_off'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format(
      'create policy %1$I_admin_all on public.%1$I for all to authenticated '
      'using ((select public.is_admin())) with check ((select public.is_admin()))', t);
  end loop;
end;
$$;

-- Solo lectura: las escrituras pasan por las funciones anteriores.
do $$
declare
  t text;
begin
  foreach t in array array['appointments', 'appointment_events', 'appointment_reminders'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format(
      'create policy %1$I_admin_select on public.%1$I for select to authenticated using ((select public.is_admin()))', t);
  end loop;
end;
$$;

alter table public.reminder_settings enable row level security;
revoke all on public.reminder_settings from anon, authenticated;
grant select, update on public.reminder_settings to authenticated;
grant all on public.reminder_settings to service_role;
create policy reminder_settings_admin_select on public.reminder_settings
  for select to authenticated using ((select public.is_admin()));
create policy reminder_settings_admin_update on public.reminder_settings
  for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

-- Sincronización entre dispositivos.
do $$
declare
  t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    raise notice 'Publicación supabase_realtime inexistente (entorno sin Realtime): se omite.';
    return;
  end if;
  foreach t in array array[
    'patients', 'service_staff', 'staff_schedules', 'staff_time_off', 'appointments',
    'appointment_events', 'reminder_settings', 'appointment_reminders'
  ] loop
    if not exists (
      select 1 from pg_publication_tables
       where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end;
$$;
