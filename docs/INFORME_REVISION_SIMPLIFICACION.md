# Informe para revisión — Simplificación operativa de Podo Life Gestión

- **PR:** https://github.com/MonTeALTOC7/PodoLife-Gestion/pull/15. Rama `claude/simplificacion-operativa`, creada desde `main` (4f5e410).
- **Commits:** 3 (ff7a4fd, 6dac982 y bf00e63), con 43 archivos y +1341/−393 líneas.
- **Estado:** CI en verde (4 de 4 tareas) y vista previa de Netlify construida. **No se fusionó ni se publicó.**

## Qué revisar

1. **Navegación** (`src/navigation/modules.ts`, `src/layout/*`).
   - El menú tiene 6 secciones más Configuración, con pestañas por sección y un botón «Volver».
   - La barra del teléfono es Inicio · Agenda · Cobrar · Pacientes · Más.
   - Las 13 rutas y los atajos no cambian.
2. **Agenda** (`src/features/agenda/*`).
   - Abre en la vista del día: columnas por técnico en computadora y tablet, lista cronológica en el teléfono.
   - Nuevo botón «Cobrar» en la cita del día, que abre `/ventas?cita=<id>` con la cita ya cargada en el punto de venta.
   - «Nueva cita» muestra 5 campos; duración, canal y notas quedan en «Más opciones».
3. **Inicio** (`src/features/dashboard/DashboardPage.tsx`).
   - Muestra citas de hoy, cobros pendientes, ventas del día, caja y productos por reponer, con 3 accesos grandes.
   - Los indicadores por período se conservan, plegados.
4. **Punto de venta** (`src/features/ventas/PosScreen.tsx`, `VentasPage.tsx`).
   - Carga la cita indicada en la URL mediante la función existente `loadAppointment`.
   - El cobro no cambia: las mismas validaciones, la misma idempotencia y las mismas funciones RPC.
5. **Defecto corregido:** «Nueva compra» y «Nuevo gasto» no abrían el formulario (`ComprasPage.tsx`, `GastosPage.tsx`).

No se tocan la base de datos, las migraciones, las RLS, la autenticación, los respaldos, la sincronización ni los cálculos financieros.

## Evidencia

- **Tipos, lint, formato y build:** sin errores.
- **Pruebas unitarias:** 191 pasan.
- **E2E en QA, tres dispositivos:** 145 pasan y 2 se omiten (las mismas de antes). Incluyen `tests/e2e/simplificacion.spec.ts`:
  - navegación;
  - el recorrido cita → atención → cobro → comprobante → caja;
  - los accesos del Inicio.
- **Jornada aislada:** build de producción contra Supabase local vacío, con datos ficticios y sin fugas a la nube. Pasaron 4 de 4 etapas. La caja cuadró en C$1,200.00, y se verificaron compras, cuentas por pagar, gastos, reportes con Excel, historial del paciente y planilla con comprobante.
- **Capturas antes/después:** en `docs/evidencia/simplificacion/` (computadora, tablet y teléfono).
- **Conteo de pasos:** en `docs/SIMPLIFICACION_OPERATIVA.md`. Por ejemplo:
  - cobrar la cita del día pasa de 5 a 3 acciones;
  - «Nueva cita» pasa de 8 a 5 campos a la vista;
  - el menú lateral pasa de 13 a 6 opciones.

## Riesgos para evaluar

- Caja, Compras, Gastos y Planilla quedan a 2 clics desde el menú lateral, antes 1. Se compensa con los accesos del Inicio, el menú «Nuevo», Ctrl+K y el menú «Más».
- El personal que ya conocía el menú anterior tiene que reubicarse; las rutas no cambian.
- «Cobros pendientes» lista solo las atenciones iniciadas o finalizadas.
- La primera vista previa de Netlify falló en 5 segundos, sin mensaje. Con el commit siguiente se construyó bien, sin cambios de configuración, así que se trató como un fallo pasajero.
- La vista previa está protegida con contraseña, por lo que no se revisó por fuera.

## Decisión pendiente

Autorizar la fusión y la publicación: una sola actualización de producción, que consume 15 créditos de Netlify.
