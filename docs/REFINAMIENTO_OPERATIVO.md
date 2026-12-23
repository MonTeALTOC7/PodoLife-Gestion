# Refinamiento operativo y controles administrativos

Rama `claude/refinamiento-operativo-controles`. Un solo PR consolidado. **No** se ejecutó ninguna migración en producción, no se tocaron datos reales y no hay secretos ni datos de pacientes/personal en Git. Todas las pruebas usan datos ficticios.

## 1. Caja y arqueo (controles en el backend)

Migración propuesta: `supabase/migrations/20261225000100_caja_controles_roles.sql` (aditiva; no modifica filas existentes).

| Requisito | Dónde se aplica |
| --- | --- |
| Fondo, ingresos, egresos, esperado, contado, diferencia | `cash_session_summary` + `submit_cash_count` |
| Efectivo / tarjeta / transferencia | `cash_session_summary.by_kind` |
| Conteo por denominaciones (opcional) | `_check_denominations`: la suma debe ser igual al contado |
| Bloqueo del cierre normal con faltante/sobrante | `close_cash_session` (pista `diferencia_caja`); restricción `cash_sessions_close_control` |
| Reconteo obligatorio y justificación (≥ 10 caracteres) | `submit_cash_count` (`reconteo_requerido` → `pendiente_autorizacion`, pista `justificacion_requerida`) |
| Alertas persistentes para el administrador | tabla `cash_alerts` + `pending_cash_alerts()`; aviso en Inicio y en Caja |
| Cierre excepcional con diferencia real conservada | `authorize_cash_exception_close` (solo `cash.authorize`); `close_kind = 'excepcional'` |
| Responsables, fechas, autorizaciones | `cash_count_attempts`, `cash_audit_log` (inmutables), columnas `authorized_by/at`, `exception_note` |
| Arqueos cerrados no se modifican | `guard_cash_session` + tablas de solo inserción |
| Conteo desactualizado | si cambia el esperado tras contar, se exige contar de nuevo (`conteo_desactualizado`) |
| Texto de caja cerrada | explica que los movimientos de efectivo requieren caja abierta |

Caso real (CJ-000001): fondo C$1,000.00 + ingresos C$2,110.00 = esperado C$3,110.00; contado C$3,000.00 → faltante C$110.00. Antes cerraba directo; ahora no cierra, exige reconteo y justificación y queda pendiente de autorización de un administrador. Verificado en SQL (`test_caja_controles.sql`), en modo QA (`qa-caja-controles.test.ts`) y en e2e (`caja-controles.spec.ts`).

La firma antigua `close_cash_session(uuid, numeric, text)` queda solo como aviso: rechaza siempre (pista `version_desactualizada`) y no cierra nada. Ver §5.

### Separación entre arqueo y autorización

| Situación | Quién puede autorizar la diferencia |
| --- | --- |
| Quien autoriza no contó | cualquier administrador |
| Quien autoriza contó (o recontó) y hay más de un administrador activo | **no puede** (pista `separacion_funciones`) |
| Quien autoriza contó y es el único administrador activo | puede, por el procedimiento excepcional |

«Activo» es un administrador con cuenta habilitada: los desactivados o bloqueados no cuentan. Si todos los administradores activos contaron, se crea otro desde Usuarios y permisos y ese autoriza.

**Límite conocido:** la cuenta administradora original puede desactivar a los demás administradores y quedar como única. La caja queda marcada `self_authorized`, pero la desactivación en sí no se anota en la bitácora de caja. No desactivar a un administrador para destrabar un cierre.

**Procedimiento excepcional (un solo administrador):**
1. Contar, recontar y justificar la diferencia.
2. Revisar los movimientos del arqueo (y el efectivo con quien haya estado en caja).
3. Autorizar marcando la confirmación expresa y escribiendo un motivo de al menos 30 caracteres.
4. Imprimir el arqueo: indica «Procedimiento excepcional: autorizó quien participó en el arqueo». Firmarlo con un segundo testigo y archivarlo.

Queda `self_authorized = true` en la caja y en la bitácora inmutable, para poder revisar después todos estos casos. Recomendación: crear un segundo administrador elimina la excepción.

### Concurrencia

Todo lo que mueve dinero toma la caja abierta con bloqueo compartido; el conteo, el reconteo, el cierre y la autorización la toman con bloqueo exclusivo. `supabase/tests/concurrencia_caja.sh` prueba con dos conexiones reales 14 intercalados (cobro, movimiento, reconteo, cierre y doble envío): ningún movimiento queda fuera del arqueo y ninguna caja se cierra con un conteo desactualizado. La prueba de integración repite cobro y cierre simultáneos por la API. Se corrigió el doble envío simultáneo de un movimiento manual (bloqueo por `request_id`).

## 2. Documentos PDF

- `DocumentKpis` ajusta el tamaño de cada monto al ancho real de su tarjeta (`cqw`, `tabular-nums`, sin saltos de línea); mismo código en pantalla, teléfono y PDF. Medición en teléfono (390 px): antes el monto de C$98,765,432.10 medía 153 px en una caja útil de 139 px; ahora 139/139.
- Encabezado del documento apilado en pantallas angostas (antes el nombre de la clínica se montaba con la fecha); en papel conserva el diseño de dos columnas.
- Arqueo: seis cifras (fondo, ingresos, egresos, esperado, contado, diferencia), conteos con autor y justificación, denominaciones, bloque de autorización excepcional y banda «CIERRE EXCEPCIONAL».
- Auditoría con el PDF real de Chromium en papel Carta (`tests/e2e/pdf-documentos.spec.ts`): montos extremos (grande, mínimo, negativo), páginas, texto exacto con `pdftotext` y sin elementos fuera del documento. Muestras en `docs/evidencia/refinamiento-operativo/pdf/`.
- Documentos revisados: comprobante de venta (corto, largo y anulado), arqueo (cuadrado y excepcional), comprobante salarial (uno y todos), kárdex, ventas, compras y gastos, comisiones, existencias, movimientos y rotación. Exportaciones a Excel sin cambios.

## 3. Usuarios y permisos

Tres perfiles. La autoridad es la base de datos (RLS y funciones `has_permission`); la interfaz oculta lo que no se puede usar. La cuenta administradora original (`app_admins`) sigue siendo «administrador» y no se modifica desde la aplicación. Se pueden asignar otros administradores.

**Alta, perfil y baja desde la aplicación** (Configuración → Usuarios y permisos, solo administrador):
- *Nuevo usuario*: correo, nombre, perfil y contraseña temporal (≥ 10 caracteres, letras y números). *Cuenta existente* solo asigna el perfil.
- *Perfil* cambia el perfil; *Desactivar* corta el acceso a los datos de inmediato y bloquea el inicio de sesión. Nadie puede cambiarse ni desactivarse a sí mismo.
- La creación usa la función Edge `supabase/functions/admin-usuarios` (incluida en el plan gratuito). La clave `service_role` vive solo en el servidor de Supabase: no está en el repositorio ni en el navegador. La función comprueba `users.manage` con la sesión de quien llama y, si asignar el perfil falla, borra la cuenta recién creada. El registro público sigue desactivado.
- Si la función aún no está publicada, la aplicación lo avisa; asignar y desactivar perfiles sigue funcionando.

**Alcance del técnico:** cada usuario técnico se vincula a una ficha de personal. «Paciente asignado» es el que tiene al menos una cita no cancelada con esa ficha. El técnico ve solo su ficha, su horario, sus citas y sus pacientes asignados (con las notas de esos pacientes, también las de otros autores, para continuidad clínica); puede cambiar el estado de sus citas y escribir notas. No crea ni edita citas o pacientes y no ve ventas, caja, finanzas ni salarios. Lo aplica RLS, así que vale igual para consultas directas a la API.

**Notas clínicas:** el autor y la fecha los fija el servidor (no se aceptan desde el cliente). Si la nota enlaza una cita, esa cita debe ser del mismo paciente (pista `cita_de_otro_paciente`), y una cita con notas no puede cambiar de paciente.

| Permiso | Administrador | Recepción / caja | Técnico |
| --- | :-: | :-: | :-: |
| Catálogo: consultar | ✔ | ✔ | ✔ |
| Catálogo: modificar | ✔ | – | – |
| Datos de la clínica: consultar | ✔ | ✔ | ✔ |
| Configuración sensible (`settings.write`) | ✔ | – | – |
| Usuarios y perfiles (`users.manage`) | ✔ | – | – |
| Agenda: consultar | ✔ | ✔ | solo la suya |
| Agenda: registrar / modificar | ✔ | ✔ | – |
| Agenda: atender (cambiar estado) | ✔ | ✔ | ✔ |
| Pacientes: consultar | ✔ | ✔ | solo asignados |
| Pacientes: registrar / modificar | ✔ | ✔ | – |
| Notas clínicas: consultar / registrar | ✔ | – | ✔ |
| Ventas: consultar / registrar | ✔ | ✔ | – |
| Ventas: anular | ✔ | – | – |
| Inventario: consultar | ✔ | ✔ | – |
| Caja: consultar / operar | ✔ | ✔ | – |
| Caja: autorizar diferencias | ✔ | – | – |
| Consulta financiera (reportes, compras, gastos) | ✔ | – | – |
| Planilla y salarios | ✔ | – | – |

Verificado: RLS por tabla, funciones `report_*`/`payroll_preview` con guardia explícita (antes dependían solo de RLS), acceso directo por URL (e2e) y por API (SQL `test_permisos_roles.sql`, incluido el intento de suplantar al autor de una nota).

## 4. Ficha integral del paciente

Una sola pantalla: datos personales, cobros pendientes, pagos y saldo (calculados de las ventas, sin duplicar datos), recomendaciones y seguimiento pactado, observaciones clínicas, atenciones y citas, historial de ventas con comprobante, próxima cita y agenda rápida. Las notas clínicas son de **solo adición** (autor y fecha por trigger; una corrección es una nota nueva) y se protegen con `clinical.read/write`.

## 5. Transición desde la versión publicada

El entorno `supabase-nube` **solo admite ejecuciones desde `main`** (comprobado: GitHub rechazó una ejecución lanzada desde una rama). No se cambia esa protección: se fusiona primero y se retiene la publicación en Netlify. La versión publicada sigue abierta en los equipos hasta que se cierre o se actualice. **Cada paso con autorización**, preferiblemente con la clínica cerrada y la caja del día cerrada:

1. **Respaldo previo:** flujo «Respaldo de la base de datos» desde `main`; debe terminar en verde.
2. **Verificar:** «Supabase (nube)» → `verificar`; la simulación debe listar solo `20261225000100_caja_controles_roles.sql`.
3. **Retener Netlify:** en Deploys, «Lock to stop auto publishing» sobre la publicación actual (incluido en el plan gratuito).
4. **Fusionar el PR.** El sitio sigue igual.
5. **Migrar:** «Supabase (nube)» desde `main` → `aplicar-migraciones` (vuelve a respaldar; si el respaldo falla, no migra).
6. **Función:** mismo flujo → `publicar-funciones`.
7. **Publicar:** en Netlify, publicar el despliegue del commit fusionado y volver a permitir la publicación automática.
8. **Equipos:** aceptar «Actualizar» o cerrar y volver a abrir la aplicación.
9. Crear los usuarios de recepción y técnicos (y, recomendado, un segundo administrador).

Si falla el paso 5, el sitio publicado sigue siendo el anterior con la base anterior. La migración es transaccional por archivo: no queda a medias.

Qué pasa en cada ventana:
- **App anterior + base migrada:** se puede seguir cobrando y registrando movimientos, pero **no cerrar la caja**: muestra «Esta versión de la aplicación quedó desactualizada» (captura `transicion-app-anterior.png`, probada con el código de `main`). No hay forma de cerrar evadiendo el conteo.
- **App nueva + base sin migrar** (si no se retuviera Netlify): el administrador conserva el acceso; las funciones nuevas de arqueo y usuarios fallan hasta migrar.
- La versión nueva busca actualizaciones cada 15 minutos y al volver a la pestaña. La versión anterior no lo hace: hay que cerrarla y abrirla.

No hay paso automático de reversa de la migración. Ante un fallo, se corrige hacia adelante; el respaldo previo permite restaurar.

## 6. Pruebas ejecutadas

| Prueba | Resultado |
| --- | --- |
| Tipos, ESLint, Prettier, `npm run build` | OK |
| `npm test` (Vitest, incluye la función de usuarios) | 40 archivos / 256 pruebas OK |
| `npm run test:db` (PostgreSQL efímero: migraciones, 13 archivos SQL, importador, actualización con datos históricos, concurrencia 14/14) | OK |
| `npm run test:supabase` (pila **local** real: GoTrue, PostgREST, Edge Runtime; perfiles con ingreso real y consultas directas) | 5 archivos / 76 pruebas OK |
| Playwright (escritorio, tablet, teléfono), incluido axe | 181 OK, 8 omitidas a propósito (PDF solo en escritorio) |

Nada se probó contra producción.

## 7. Riesgos y decisiones pendientes

1. **Un solo administrador:** la separación de funciones depende de crear el segundo.
2. **Contraseñas temporales:** se entregan en persona; la aplicación no obliga a cambiarlas en el primer ingreso ni envía correos (evita servicios de pago).
3. **Técnico y pacientes nuevos:** no ve a un paciente hasta que tenga una cita con él; las altas las hace recepción o administración.
4. **Cajas ya cerradas** con diferencia antes de esta migración quedan como están.
5. `cash_sessions_close_control` es `NOT VALID` para no tocar históricos.
6. Recepción no ve reportes financieros (`finance.read`).
7. Bloqueo de inicio de sesión: si fallara al desactivar, la app lo avisa; los datos quedan igualmente cerrados por RLS.

## 8. Evidencia

En `docs/evidencia/refinamiento-operativo/`: `pdf/` (15 documentos con datos ficticios, revisados página por página), `conciliacion-pdf.txt` (18 importes contra la base, todos exactos), `transicion-app-anterior.png`, `usuarios-nuevo-tecnico.png`, `caja-unico-administrador.png`, `tecnico-agenda.png`, `tecnico-pacientes.png` y las capturas `antes/` y `despues/` de la ronda anterior.

En la revisión visual se corrigió que los números de documento y las fechas se partían en los reportes (Movimientos pasó de 9 a 7 páginas).
