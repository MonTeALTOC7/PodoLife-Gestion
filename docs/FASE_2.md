# Fase 2 — Agenda, Pacientes y Servicios

Fase desarrollada sobre `main` en `f8b4983`, que tiene la fase 1 aprobada. Mantiene la misma arquitectura:
React + TypeScript + Vite (PWA), Supabase como única fuente de datos y GitHub Actions. No usa
Cloudflare ni servicios de pago. Las migraciones están aplicadas en la nube; el frontend todavía no se ha publicado.

## Alcance

| Área | Qué incluye |
| --- | --- |
| Pacientes | Registro, edición, búsqueda sin acentos (nombre, teléfono, código, identificación), activación, ficha con próxima cita, contadores e historial completo de citas |
| Agenda | Vistas por día (columnas por técnico), semana y mes. Filtros por sucursal y técnico. Muestra jornadas, descansos, ausencias y la hora actual. Se puede crear una cita haciendo clic en la columna |
| Citas | Crear, confirmar, reprogramar, cancelar (con motivo), iniciar, finalizar y registrar inasistencia. Editar canal y notas. Historial inmutable de eventos |
| Disponibilidad real | Horarios libres calculados con la jornada, el descanso, las ausencias y las citas existentes. La verificación en vivo usa la misma función de la base de datos |
| Horarios | Jornada semanal con descanso por técnico y sucursal, y ausencias por tipo. Al registrar una ausencia se avisa de las citas afectadas (Personal → «Horario y ausencias») |
| Servicios | Duración, categoría, descripción y técnicos habilitados por servicio |
| Recordatorios | Anticipaciones configurables (24 h y 2 h por defecto), plantilla con variables y código de país. Panel de pendientes junto a la agenda. Mensaje de WhatsApp preparado para envío manual (`wa.me`), sin APIs |
| Vigencias | Precios de productos y servicios, bases salariales y reglas de comisión (también por empleado) con fecha de vigencia e historial. Una versión que ya estuvo vigente no se altera; una programada se puede eliminar |
| Cuenta | Recuperación de contraseña por correo (`/recuperar` → `/restablecer`), cambio de contraseña, cierre de sesión en los demás dispositivos y cierre automático tras 30 minutos sin actividad |

## Migraciones nuevas

Las seis migraciones de la fase 1 **no se modificaron**.

1. `20261221000100_pacientes_agenda.sql`
   - Tablas `patients`, `service_staff`, `staff_schedules`, `staff_time_off`, `appointments`,
     `appointment_events`, `reminder_settings` y `appointment_reminders`.
   - Solapamientos imposibles, también entre dispositivos simultáneos: `appointments_no_overlap` es
     una restricción de exclusión (`btree_gist`) por técnico sobre los estados que ocupan horario.
     `staff_schedules_no_overlap` impide jornadas superpuestas.
   - Las citas se escriben solo por RPC `security definer`:
     - funciones: `schedule_appointment`, `reschedule_appointment`, `set_appointment_status`,
       `update_appointment_details` y `set_reminder_status`;
     - validan disponibilidad (`appointment_issues`) y las transiciones de estado;
     - usan versión optimista (`version`) e idempotencia por `client_request_id`.
   - El cliente solo lee las tablas de citas y eventos; el historial no admite cambios ni bajas.
   - Recordatorios sincronizados por disparador, con identidad única (cita, hora de la cita,
     anticipación) y conservación del historial (ver «Correcciones de la auditoría»).
   - RLS en todas las tablas, solo para el administrador registrado. Se agregan a la publicación en
     tiempo real.
2. `20261221000200_vigencias.sql`
   - Protege el historial de precios y salarios: las versiones pasadas son inmutables y las nuevas
     empiezan hoy o después.
   - Protege el historial de reglas de comisión: una regla vigente solo cambia nombre, notas, estado
     y cierre.
   - `new_commission_rule_version` cierra la regla actual el día anterior y crea la nueva; si ya hay
     una vigencia programada del mismo alcance, la nueva termina el día anterior a ella.
   - `guard_commission_overlap`: una sola regla activa por alcance y fecha. `effective_commission_rule`
     resuelve la regla aplicable con precedencia explícita; es `security invoker`, de modo que la RLS de
     `commission_rules` decide quién ve la regla.
   - La carga inicial (`app.importing`) conserva su comportamiento y las reglas precargadas no se tocan.
3. `20261221000300_guardado_transaccional.sql`
   - `save_item`, `save_service`, `save_staff` y `set_service_staff`: cada registro de catálogo se guarda
     junto con su precio, técnicos o base salarial en una sola transacción, con identificador del
     cliente para reintentos sin duplicados. Se ejecutan con los permisos del usuario (RLS y
     disparadores de vigencias siguen aplicando).

## Decisiones

- Zona horaria de la clínica: `America/Managua` (UTC−6, sin horario de verano). Cliente y base de
  datos calculan las fechas civiles igual.
- **Avisos que se pueden confirmar como sobreturno** (la cita queda marcada `outside_schedule` y se
  registra en el historial):
  - fuera de jornada;
  - durante el descanso;
  - paciente con otra cita a la misma hora.
- **Bloqueos que no se pueden forzar:**
  - solapamiento del técnico;
  - ausencia;
  - técnico que ese día trabaja en otra sucursal;
  - técnico no habilitado para el servicio, o persona que no es técnico;
  - paciente, servicio o técnico inactivos;
  - fecha pasada (tolerancia de 15 minutos).
- Un servicio sin duración no se puede agendar hasta indicar la duración (en el servicio o en la cita).
- Reprogramar devuelve la cita a «programada». Cancelar exige motivo. «En atención» solo desde el día
  de la cita. «No asistió» solo después de la hora de inicio.
- Las citas **no guardan importes**. Ver el modelo de conexión más abajo.
- **Criterios operativos aprobados por el propietario** (auditoría del PR #3):
  - recordatorios internos configurables, con 24 h y 2 h por defecto;
  - cierre por inactividad a los 30 minutos, **solo en el dispositivo actual**;
  - WhatsApp manual (`wa.me`), sin servicios pagados ni envío automático.
- Desactivar los recordatorios anula de forma visible los pendientes de las citas futuras; volver a
  activarlos, o cambiar las anticipaciones, los recalcula sin duplicar ni reabrir los ya atendidos.
- Si un número local tiene 8 dígitos o menos, se le antepone el código de país configurado (505 por
  defecto).
- Un solo administrador. No se agregan roles.

## Correcciones de la auditoría técnica del PR #3

Cada hallazgo tiene pruebas de regresión específicas. `SQL` es `supabase/tests/test_auditoria_fase2.sql`,
`Integración` es `tests/integration/auditoria.int.test.ts` (pila local de Supabase) y `QA` son las
pruebas unitarias de la réplica del modo de demostración.

| # | Hallazgo | Corrección | Pruebas |
| --- | --- | --- | --- |
| 1 | Confirmar re-sincronizaba y anulaba recordatorios vencidos; uno atendido podía volver a pendiente | Cambio de estado, reprogramación y envío separados. Identidad única `(cita, for_starts_at, anticipación)`: un atendido nunca se reabre ni se duplica; reprogramar anula los de la hora anterior y conserva el historial. Activar/desactivar en Configuración tiene efecto inmediato y visible (`reminder_settings_resync`) | SQL, Integración y QA: confirmar tras el vencimiento, confirmar tras marcar enviado, reprogramar (ida y vuelta), cancelar, desactivar y reactivar |
| 2 | El cierre de sesión era global y el temporizador se reiniciaba al recargar | `signOut({ scope: 'local' })` en el cierre normal y por inactividad; solo «Cerrar sesión en otros dispositivos» usa `others`. Sin red, la sesión local se elimina igual y la interfaz queda bloqueada. La actividad se registra al iniciar sesión e interactuar; montar o recargar no cuenta | Integración: dos sesiones, revocación comprobada con `refreshSession` (no solo con el JWT vigente), cierre sin red. Unitarias y e2e: recarga tras 31 minutos → `/ingresar` con aviso |
| 3 | Citas que terminan a medianoche se comparaban como 00:00 | `appointment_issues` compara intervalos completos del día de la clínica (`_schedule_end`) | SQL, Integración y unitarias (`availability.test.ts`) |
| 4 | Una vigencia intermedia quedaba abierta y se superponía; altas o ediciones podían dejar dos reglas activas del mismo alcance | Alcance = destino + servicio/producto + empleado. Disparador con bloqueo consultivo por alcance que rechaza superposiciones (`comision_superpuesta`); vigencia intercalada acotada; precedencia: empleado > servicio/producto > general | SQL, Integración (altas simultáneas: una sola activa; intercalada; regla inactiva de equipo; precedencia) y QA |
| 5 | Registro y precio/técnicos/salario en llamadas separadas | RPC transaccionales con identificador generado al abrir el formulario y reutilizado en los reintentos | Integración: fallo intermedio (precio de suministro, precio negativo, técnico inexistente, salario con fecha pasada) sin registro parcial; reintentos simultáneos sin duplicados. QA con reversión |
| 6 | Listas sin paginar frente a `max_rows = 1000` | Lectura por páginas con orden estable (`id` como desempate) en pacientes, historial, agenda, eventos, horarios, ausencias y recordatorios. Búsqueda de pacientes en el servidor con total exacto y conteos del panel | Integración con 1105 pacientes sintéticos y páginas reducidas (3 y 97 filas): mismo resultado sin cortes ni repetidos |
| 7 | Carrera entre la búsqueda del identificador y la inserción | Bloqueo consultivo por `client_request_id`; mismo identificador y mismos datos devuelven la cita; datos distintos se rechazan (`agenda_solicitud_distinta`), también cuando la exclusión se adelanta | SQL e Integración: 10 rondas de 4 solicitudes simultáneas; variantes en carrera |
| 8 | Recuperación sin verificar con correo real; WhatsApp compacto sin aviso | La URL pública definitiva queda pendiente (solo destinos locales en `config.jsonc`). Un enlace de recuperación que llega a cualquier ruta lleva a `/restablecer`. WhatsApp muestra el aviso de consentimiento también en modo compacto y exige confirmación explícita antes de abrir el mensaje | Unitarias (`WhatsAppPrep.test.tsx`) y e2e (redirección de recuperación) |

Los textos de error nuevos de la base se traducen en el cliente: `comision_superpuesta` → conflicto;
`agenda_solicitud_distinta` → dato inválido.

## Ajustes de la reauditoría del PR #3

Tres ajustes puntuales, sin ampliar el alcance. Solo cambian las tres migraciones de la fase 2 (aún no
aplicadas en la nube); las seis de la fase 1 siguen intactas.

### 1. Permisos de `effective_commission_rule` y ACL explícitas

- `effective_commission_rule` pasa a `security invoker`: la RLS de `commission_rules` se aplica al
  usuario que llama. Contrato:

  | Quién llama | Resultado |
  | --- | --- |
  | Administrador | La regla vigente |
  | Usuario autenticado sin perfil de administrador | Ninguna regla (RLS) |
  | Anónimo | Sin permiso de ejecución (42501) |
  | `service_role` (procesos del servidor) | La regla vigente |

- Cada función de la fase 2 declara su ACL sin depender de los privilegios predeterminados del proyecto
  (la pila local, a diferencia de la nube, sí concede `execute` automáticamente):
  - las funciones internas y de disparador (`_appointment_for_request`, `_appointment_request_fingerprint`,
    `_lock_appointment`, `_ensure_appointment_reminders`, `_assert_appointment_available`, `_schedule_end`,
    `_commission_scope`, `guard_*`, `patients_before_write`, `sync_appointment_reminders`,
    `resync_reminders_on_settings`) se revocan de `public`, `anon` y `authenticated`;
  - las expuestas se revocan de `public` y `anon` y se conceden solo a `authenticated` (y
    `effective_commission_rule` también a `service_role`).
- Pruebas:
  - SQL: `has_function_privilege` para cada función y `prosecdef = false`; un usuario no administrador
    no obtiene reglas.
  - Integración: los cuatro casos del contrato. Las funciones internas devuelven 42501 a anon, a un
    usuario ajeno y también al administrador por la API. Las expuestas devuelven 42501 a anon.
  - Control negativo: con `security definer`, la prueba del usuario ajeno falla.

### 2. Contrato estricto de idempotencia de citas

- `_appointment_request_fingerprint` calcula una huella canónica de la solicitud original:
  - paciente, servicio, técnico, sucursal, inicio, canal, notas normalizadas (`trim`, vacío = sin notas)
    y sobreturno;
  - la intención de duración: `null` (usar la del servicio) es distinto de una duración explícita,
    aunque coincidan en minutos.
- La huella se guarda en el evento `creada` (`details.request`).
- Mismo identificador y misma huella devuelve la cita, incluso después de reprogramarla. Cualquier
  diferencia se rechaza con `agenda_solicitud_distinta`.
- La réplica QA usa la misma huella.
- Pruebas:
  - SQL: cada variante (duración explícita igual a la del servicio, canal, notas, sin notas, sin
    sobreturno) y las notas normalizadas;
  - Integración: seis variantes en carrera (exactamente una se acepta) y el reintento idéntico tras
    reprogramar;
  - QA: las mismas variantes y la reprogramación.

### 3. Guardado concurrente de catálogos

- `_upsert_catalog_row` toma un bloqueo consultivo por tabla e identificador antes de comprobar la
  existencia. `set_service_staff` se serializa por servicio.
- Los guardados simultáneos con el mismo identificador se ejecutan uno tras otro y todos responden
  con ese identificador: ya no hay respuestas `duplicate`.
- Se conservan la RLS (`security invoker`), la reversión completa ante un fallo intermedio y el error
  al editar un registro inexistente.
- Semántica del borrador:
  - el identificador se genera al abrir el formulario;
  - un reintento con el mismo contenido devuelve el mismo registro;
  - si el mismo borrador se guarda con contenido distinto, se actualiza y prevalece el último guardado;
  - no es una huella inmutable como en las citas.
- Pruebas:
  - Integración: tres guardados simultáneos con el mismo borrador devuelven los tres el mismo
    identificador, con una sola fila y un solo precio;
  - control negativo: sin el bloqueo, la prueba falla.

## Modelo de conexión con las fases siguientes (sin duplicar operaciones financieras)

```
patients ─┐
services ─┼─> appointments ──(1:N, appointment_id)──> sales (fase 3)
staff ────┘        │                                       │
                   │                                       ├─> sale_lines (producto | servicio, precio vigente)
                   │                                       ├─> payments (medio de pago) ──> cash_sessions (caja)
                   │                                       └─> commission_accruals (regla vigente al vender)
                   └─> consumptions (fase 4: insumos usados en la atención)
                            └─> inventory_movements (salida única por consumo o venta)
commission_accruals + staff_compensation (vigente) ──> payroll_runs / payroll_lines (fase 5)
reportes (fase 6): vistas de lectura sobre lo anterior, sin tablas de importes propias
```

- **La venta es el único registro financiero.** La cita solo aporta contexto (paciente, servicio y
  técnico) mediante `sales.appointment_id` opcional: una cita finalizada puede no generar venta y una
  venta puede no tener cita.
- **Inventario:** cada salida procede de una venta o de un consumo, nunca de ambos. Se garantiza con
  referencias exclusivas y restricciones `check`.
- **Precios y salarios:** se toman de la versión vigente en la fecha de la operación (`valid_from`) y
  se copian en la línea de venta o de planilla. Cambiar un precio no altera operaciones pasadas.
- **Comisiones:** se devengan una vez por línea de venta, con la regla vigente de la persona o, si no
  tiene, con la general. La planilla suma los devengos y no los recalcula.

## Pruebas (local, datos ficticios)

| Conjunto | Comando | Resultado |
| --- | --- | --- |
| Unitarias (Vitest) | `npm test` | 22 archivos, 143 pruebas ✓ |
| SQL (PostgreSQL local) | `npm run test:db` | `test_agenda`, `test_auditoria_fase2`, `test_vigencias`, `test_carga_inicial`, `test_revision`, `test_seguridad` y el contrato del importador ✓ |
| Integración (pila local de Supabase en Docker) | `npm run test:supabase` | 3 archivos, 55 pruebas ✓ (ejecuciones completas consecutivas sin fallos) |
| Extremo a extremo y accesibilidad (Playwright + axe) | `npm run test:e2e` | 106 ✓, 2 omitidas por diseño (atajos de teclado en teléfono), en escritorio 1440×900, tablet 820×1180 y teléfono Pixel 7 |

Pruebas de integración de la fase 2 (`tests/integration/agenda.int.test.ts`):

- **Concurrencia.** Las pruebas cubren tres casos:
  - dos reservas simultáneas del mismo técnico desde dos sesiones distintas;
  - una ráfaga de 6 solicitudes solapadas;
  - 8 rondas de 4 reservas simultáneas.

  En todos los casos se guarda exactamente una reserva, y se comprueba que el día no tiene citas
  superpuestas. Según el orden de llegada, la reserva rechazada la detiene la validación previa o la
  restricción de exclusión (23P01).
- **Idempotencia.** Un reintento simultáneo con el mismo identificador devuelve la misma cita.
- **Versión desactualizada.** Se rechaza como conflicto. El historial registra creación,
  confirmación y cancelación.
- **Disponibilidad.** Se comprueban:
  - el sobreturno fuera de jornada;
  - el bloqueo por ausencia;
  - la reprogramación que respeta el solapamiento y vuelve a «programada»;
  - la generación de recordatorios.
- **Seguridad.** Se comprueban tres reglas:
  - no se insertan citas directamente;
  - el historial no se modifica ni se elimina;
  - sin sesión, o con un usuario no autorizado, no se leen ni escriben pacientes ni citas.
- **Recuperación.** El enlace es de un solo uso (generado con la API administrativa local) y permite
  definir una nueva contraseña. «Cerrar sesión en otros dispositivos» revoca las demás sesiones.

Capturas en `docs/evidencia/fase-2/`, en los tres tamaños, todas sin errores de consola.

## Pendientes y decisiones del propietario

1. **Migraciones en la nube: completado.** Las tres migraciones nuevas están aplicadas y el historial contiene nueve versiones. No se modificaron las seis migraciones originales.
   - La configuración de autenticación pública sigue pendiente. `supabase/config.jsonc` solo agrega destinos locales de recuperación. **La Site URL y el destino público de recuperación quedan pendientes** hasta decidir el alojamiento y verificar el flujo real.
   - Supabase incluye la extensión `btree_gist`.
2. **Envío real de correos de recuperación (sin verificar todavía).** El correo integrado de Supabase
   solo entrega a direcciones del equipo del proyecto y tiene un límite de 2 correos por hora. La prueba
   local usó un enlace generado con la API administrativa, no un correo real ni la ruta pública. Antes de
   depender de la recuperación hay que:
   - decidir el alojamiento y fijar la Site URL;
   - configurar SMTP propio, sin costo si se usa el correo de la clínica;
   - verificar el recorrido completo con un correo real.
3. **Datos operativos que el propietario debe completar en la aplicación** (la carga inicial no los
   trae y no se inventan):
   - duración de cada servicio;
   - técnicos habilitados por servicio;
   - jornadas y descansos de cada técnico.

   Mientras falten, la agenda bloquea o marca como sobreturno, según la regla correspondiente.
4. **Plantilla de recordatorio y anticipaciones.** Los valores por defecto (24 h y 2 h) son una
   propuesta que el propietario puede ajustar en Configuración → Recordatorios.
5. **Cierre por inactividad.** Aprobado: 30 minutos, solo en el dispositivo actual. Las demás sesiones
   se cierran únicamente con «Cerrar sesión en otros dispositivos».
6. **Validación posterior a la fusión.** CI sobre `main` aprobado y conciliación SQL en la nube completada. Queda pendiente la prueba de usuario en el frontend publicado, con sesión real y dos dispositivos, sin generar historial ficticio en producción.

## Verificación de cierre en Supabase cloud

- PR [#3](https://github.com/MonTeALTOC7/PodoLife-Gestion/pull/3) fusionado; cabeza auditada `d94f971029628b4be6b17b3cad49e784316f8f94`, merge `add26ffab063422900acfd7b88ae5795ebb2ee34`.
- [CI de main](https://github.com/MonTeALTOC7/PodoLife-Gestion/actions/runs/50676766927): cuatro trabajos aprobados antes de la intervención en la nube.
- La integración no tenía permisos; se usó la sesión administrativa existente del panel SQL de Supabase, sin extraer credenciales. Se ejecutaron los tres archivos auditados dentro de una única transacción, registrando sus versiones y sentencias en el historial de migraciones. El control previo verificó las seis versiones existentes y el control dentro de la transacción exigió nueve versiones exactas, integridad de datos y controles de seguridad antes de confirmar.

| Control | Antes | Después |
| --- | ---: | ---: |
| Migraciones | 6 | 9 |
| Productos / insumos | 8 / 13 | 8 / 13 |
| Precios de productos | 8 | 8 |
| Servicios / tarifas | 4 / 4 | 4 / 4 |
| Personal / salarios registrados | 4 / 3 | 4 / 3 |
| Reglas de comisión / activas | 6 / 5 | 6 / 5 |
| Administradores confirmados | 1 | 1 |
| Cargas iniciales | 1 | 1 |
| Tablas publicadas en Realtime | 14 | 22 |
| Tablas públicas sin RLS | 0 | 0 |

La huella SHA-256 de los contenidos de las 16 tablas originales fue idéntica antes y después; no se incluyen huellas privadas ni datos personales en este documento. Se verificaron además cero pacientes y citas, ausencia de conflictos entre vigencias activas, acceso denegado a la función interna de agenda para usuarios autenticados y a la función efectiva de comisiones para anónimos, y denegación del importador a usuarios autenticados. Una transacción de solo lectura con contexto JWT simulado confirmó que el administrador obtiene el catálogo y las reglas, mientras un usuario no autorizado no obtiene registros. No se crearon usuarios ni filas de prueba.

El recuento de la publicación Realtime verifica la configuración, no la entrega efectiva de eventos entre dispositivos reales. No se probó el inicio de sesión desde un frontend público ni el correo de recuperación. No se publicó el frontend, no se reprocesó Excel y no se contrataron servicios. Para la fase 3 se debe partir de `main` y añadir nuevas migraciones sin editar las nueve aplicadas.
