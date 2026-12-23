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

La firma antigua `close_cash_session(uuid, numeric, text)` se elimina a propósito: permitía cerrar con diferencia desde la API.

## 2. Documentos PDF

- `DocumentKpis` ajusta el tamaño de cada monto al ancho real de su tarjeta (`cqw`, `tabular-nums`, sin saltos de línea); mismo código en pantalla, teléfono y PDF. Medición en teléfono (390 px): antes el monto de C$98,765,432.10 medía 153 px en una caja útil de 139 px; ahora 139/139.
- Encabezado del documento apilado en pantallas angostas (antes el nombre de la clínica se montaba con la fecha); en papel conserva el diseño de dos columnas.
- Arqueo: seis cifras (fondo, ingresos, egresos, esperado, contado, diferencia), conteos con autor y justificación, denominaciones, bloque de autorización excepcional y banda «CIERRE EXCEPCIONAL».
- Auditoría con el PDF real de Chromium en papel Carta (`tests/e2e/pdf-documentos.spec.ts`): montos extremos (grande, mínimo, negativo), páginas, texto exacto con `pdftotext` y sin elementos fuera del documento. Muestras en `docs/evidencia/refinamiento-operativo/pdf/`.
- Documentos revisados (usan la misma plantilla corregida): arqueo, comprobante de venta, comprobante de planilla, kárdex, reporte de comisiones y reportes generales. Exportaciones existentes sin cambios.

## 3. Usuarios y permisos

Tres perfiles iniciales. La autoridad es la base de datos (RLS y funciones `has_permission`); la interfaz solo oculta lo que no se puede usar. La cuenta administradora existente (`app_admins`) sigue siendo «administrador» y no se modifica desde la aplicación. No hay registro público: las cuentas se crean en Supabase Auth y luego se asigna el perfil en Configuración → Usuarios y permisos.

| Permiso | Administrador | Recepción / caja | Técnico |
| --- | :-: | :-: | :-: |
| Catálogo: consultar | ✔ | ✔ | ✔ |
| Catálogo: modificar | ✔ | – | – |
| Datos de la clínica: consultar | ✔ | ✔ | ✔ |
| Configuración sensible (`settings.write`) | ✔ | – | – |
| Usuarios y perfiles (`users.manage`) | ✔ | – | – |
| Agenda: consultar | ✔ | ✔ | ✔ |
| Agenda: registrar / modificar | ✔ | ✔ | – |
| Agenda: atender (cambiar estado) | ✔ | ✔ | ✔ |
| Pacientes: consultar | ✔ | ✔ | ✔ |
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

## 5. Pruebas ejecutadas

| Prueba | Resultado |
| --- | --- |
| `npm run typecheck`, `npm run lint`, `npm run format:check` | OK |
| `npm test` (Vitest) | 39 archivos / 248 pruebas OK |
| `npm run test:db` (PostgreSQL 16 efímero: todas las migraciones + 15 archivos SQL + contrato del importador + actualización con datos históricos) | OK |
| Playwright (escritorio, tablet, teléfono), incluido axe | 181 OK, 8 omitidas a propósito (auditoría de PDF solo en escritorio), 0 fallos |
| `npm run build` | OK |

**No ejecutado:** `npm run test:supabase` (integración con la pila local de Supabase; requiere Docker, no disponible en este entorno) y cualquier prueba contra producción. La política de seguridad se probó con PostgreSQL real y los roles `authenticated`/`anon` simulados, no con GoTrue/PostgREST.

## 6. Riesgos y decisiones pendientes

1. **Alta de usuarios:** la aplicación no puede crear cuentas de Auth (sin `service_role` en el navegador y sin registro público). Cada cuenta nueva la crea el propietario en Supabase Auth y luego se le asigna un perfil. Alternativa: una Edge Function con invitación (requiere decisión).
2. **El técnico ve toda la agenda** (no solo sus citas); acotarlo exige vincular cada usuario con su ficha de personal.
3. **Cajas ya cerradas** con diferencia antes de esta migración quedan como están (`close_kind` nulo); no se reclasifican.
4. **Aplicar la migración en producción:** requiere respaldo previo y autorización; después, asignar perfiles a los usuarios de recepción/técnico. Hasta entonces nadie salvo el administrador original tiene acceso.
5. La restricción `cash_sessions_close_control` es `NOT VALID` para no tocar históricos; solo rige para cierres nuevos.
6. Reportes con permiso `finance.read`: recepción ya no los ve; si se desea un reporte de ventas del día para recepción, se agregaría un permiso específico.

## 7. Evidencia

`docs/evidencia/refinamiento-operativo/antes|despues|pdf` (capturas comparativas de escritorio, tablet y teléfono; PDF de muestra).
