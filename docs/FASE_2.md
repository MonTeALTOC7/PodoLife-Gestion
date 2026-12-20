# Fase 2 — Agenda, Pacientes y Servicios

Fase desarrollada sobre `main` en `f8b4983`, que tiene la fase 1 aprobada. Mantiene la misma arquitectura:
React + TypeScript + Vite (PWA), Supabase como única fuente de datos y GitHub Actions. No usa
Cloudflare ni servicios de pago y no publica nada en producción.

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
   - Recordatorios sincronizados por disparador: se anulan al cancelar o atender la cita y se
     recalculan al reprogramar.
   - RLS en todas las tablas, solo para el administrador registrado. Se agregan a la publicación en
     tiempo real.
2. `20261221000200_vigencias.sql`
   - Protege el historial de precios y salarios: las versiones pasadas son inmutables y las nuevas
     empiezan hoy o después.
   - Protege el historial de reglas de comisión: una regla vigente solo cambia nombre, notas, estado
     y cierre.
   - `new_commission_rule_version` cierra la regla actual el día anterior y crea la nueva.
   - La carga inicial (`app.importing`) conserva su comportamiento.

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
- Cambiar la configuración de recordatorios afecta a las citas nuevas o reprogramadas, no a las ya
  creadas.
- Si un número local tiene 8 dígitos o menos, se le antepone el código de país configurado (505 por
  defecto).
- Un solo administrador. No se agregan roles.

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
| Unitarias (Vitest) | `npm test` | 19 archivos, 124 pruebas ✓ |
| SQL (PostgreSQL local) | `npm run test:db` | `test_agenda`, `test_vigencias`, `test_carga_inicial`, `test_revision`, `test_seguridad` y el contrato del importador ✓ |
| Integración (pila local de Supabase en Docker) | `npm run test:supabase` | 26 pruebas ✓ (ver detalle) |
| Extremo a extremo y accesibilidad (Playwright + axe) | `npm run test:e2e` | 100 ✓, 2 omitidas por diseño (atajos de teclado en teléfono), en escritorio 1440×900, tablet 820×1180 y teléfono Pixel 7 |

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

1. **Aplicar a la nube** las dos migraciones nuevas y la configuración de autenticación, solo con
   autorización. Se usa el flujo manual `supabase-nube.yml`: primero `verificar`, luego
   `aplicar-migraciones` y `configurar-auth`.
   - `supabase/config.jsonc` agrega como redirecciones permitidas
     `https://montealtoc7.github.io/PodoLife-Gestion/**` y las direcciones locales; el enlace de
     recuperación lo necesita.
   - Supabase incluye la extensión `btree_gist`.
2. **Envío de correos de recuperación.** El servicio de correo integrado de Supabase tiene un límite
   bajo de envíos por hora. Para producción conviene configurar SMTP propio, sin costo si se usa el
   correo de la clínica.
3. **Datos operativos que el propietario debe completar en la aplicación** (la carga inicial no los
   trae y no se inventan):
   - duración de cada servicio;
   - técnicos habilitados por servicio;
   - jornadas y descansos de cada técnico.

   Mientras falten, la agenda bloquea o marca como sobreturno, según la regla correspondiente.
4. **Plantilla de recordatorio y anticipaciones.** Los valores por defecto (24 h y 2 h) son una
   propuesta que el propietario puede ajustar en Configuración → Recordatorios.
5. **Cierre por inactividad.** Está fijado en 30 minutos; se puede cambiar si el propietario lo pide.
6. **Validación posterior a la fusión.** CI debe pasar sobre `main` y, después de aplicar a la nube,
   hay que hacer una prueba manual con datos ficticios del propietario que luego se eliminen.
