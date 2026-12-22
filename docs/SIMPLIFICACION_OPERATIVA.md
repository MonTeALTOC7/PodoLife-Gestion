# Simplificación operativa

Objetivo: que el personal de la clínica trabaje con menos opciones a la vista y menos pasos, conservando todas las funciones, rutas, validaciones y la lógica financiera. No se modificaron la base de datos, las migraciones, la seguridad, la sincronización ni los respaldos.

## Qué cambió

### Navegación

- El menú lateral tiene seis secciones: Inicio, Agenda, Caja y ventas, Inventario, Personal y Reportes. Configuración queda aparte, al pie del menú.
- Cada sección muestra pestañas con sus pantallas:

  | Sección | Pantallas |
  | --- | --- |
  | Agenda | Agenda · Pacientes · Servicios |
  | Caja y ventas | Ventas · Caja · Gastos |
  | Inventario | Inventario · Compras |
  | Personal | Personal · Planilla |

- Las 13 pantallas conservan sus rutas (`/caja`, `/compras`, `/planilla`, etc.), sus atajos `g + tecla` y la búsqueda Ctrl+K.
- El botón «Volver» regresa a la pantalla anterior. Si se entró directo por un enlace, va a la pantalla de entrada de la sección.
- En el teléfono, la barra inferior es Inicio · Agenda · Cobrar · Pacientes · Más. «Más» abre la lista completa, agrupada por sección.

### Inicio operativo

- Tres accesos grandes: Nueva cita, Cobrar y Registrar gasto.
- Debajo:
  - Citas de hoy, con su estado.
  - Cobros pendientes: atenciones en curso o finalizadas que todavía no tienen venta, con un botón «Cobrar».
  - Ventas de hoy, desglosadas por medio de pago.
  - Estado de la caja, con el efectivo esperado.
  - Productos por reponer.
- La configuración inicial muestra solo lo que falta y desaparece cuando todo está completo.
- El resumen por semana y mes (citas, atenciones, ventas, gastos, stock y comisiones) sigue disponible, plegado.

### Agenda

- Abre siempre en la vista del día.
- En computadora y tablet se muestra en columnas por técnico; en el teléfono, como lista cronológica.
- Las vistas de semana y mes se mantienen.
- En la cita del día, «Cobrar» lleva al punto de venta con el paciente, el servicio, el técnico y el precio ya cargados (`/ventas?cita=…`). La cita cobrada se marca «Cobrada» y ya no ofrece el cobro.
- Desde la cita siguen disponibles confirmar, iniciar y finalizar la atención, reprogramar, cancelar, registrar la inasistencia, enviar el mensaje de WhatsApp y consultar el historial.
- «Nueva cita» muestra solo lo esencial: paciente (con búsqueda y alta inmediata), servicio, técnico, fecha y hora con los horarios libres.
- La duración sale del servicio. Duración, canal y notas quedan en «Más opciones»; la duración aparece sola si el servicio no la tiene.
- El técnico y la sucursal se asignan solos cuando hay una única opción. El filtro de técnico se oculta si hay uno solo.
- Se mantienen la verificación de solapamientos en PostgreSQL, el sobreturno con confirmación y la idempotencia.

### Una sucursal y un almacén

Con una sola opción habilitada, la sucursal y el almacén se asignan solos. Quedan ocultos:

- los selectores en la agenda, la cita, las ventas, las compras, la caja, los gastos, los horarios y los reportes;
- las transferencias entre almacenes.

Todo reaparece automáticamente si se habilita una segunda sucursal o un segundo almacén.

### Defecto corregido

«Nueva compra» y «Nuevo gasto», del menú «Nuevo», llevaban a la pantalla sin abrir el formulario. Ahora lo abren directamente.

### Textos

- Se quitaron o acortaron las descripciones largas de los encabezados.
- «Nuevo cobro» pasó a llamarse «Cobrar» y «Nuevo gasto», «Registrar gasto».

## Pasos y campos: antes y después

Conteo hecho sobre la aplicación, con una sucursal y un almacén.

| Tarea | Antes | Después |
| --- | --- | --- |
| Opciones del menú lateral | 13 pantallas en 6 grupos | 6 secciones + Configuración |
| Barra del teléfono | Inicio, Agenda, Pacientes, Ventas, Más | Inicio, Agenda, **Cobrar**, Pacientes, Más |
| «Nueva cita»: campos a la vista | 8 (paciente, servicio, técnico, fecha, hora, duración, canal, notas) | 5 (paciente, servicio, técnico, fecha, hora); los 3 restantes, a pedido |
| «Nueva cita»: datos a elegir con un solo técnico habilitado | paciente, servicio, técnico, hora | paciente, servicio, hora (el técnico se asigna solo, como antes) |
| Cobrar la cita del día desde la agenda | 5 acciones: cerrar la cita → ir a Ventas → buscar la cita entre las pendientes → medio de pago → Cobrar | 3 acciones: **Cobrar** en la cita → medio de pago → Cobrar |
| Registrar un gasto desde el Inicio | 2 clics hasta el formulario (acción rápida → «Registrar gasto») | 1 clic |
| Nueva compra desde «Nuevo» | 3 clics (Nuevo → Nueva compra → «Registrar compra») | 2 clics; el formulario abre solo |
| Saber qué atenciones faltan por cobrar | Entrar a Ventas | A la vista en el Inicio |
| Abrir Caja, Compras, Gastos o Planilla desde el menú lateral | 1 clic | 2 clics (sección → pestaña); Caja también con 1 clic desde el Inicio |
| Indicadores al entrar al Inicio | 6 indicadores + 10 puntos de configuración + selector de período | 5 bloques del día; el resto, plegado o solo si falta |

Los campos obligatorios que valida la base de datos no cambiaron. Lo que cambió es cuántos se muestran y cuántos se completan solos.

## Funciones que se conservan

- Los 13 módulos y sus rutas.
- Atajos, búsqueda global, menú «Nuevo», recordatorios, historial de citas y comprobantes.
- Impresión, PDF y Excel, anulaciones con motivo, kárdex, transferencias (con más de un almacén), planilla y comisiones.
- La prueba de navegación recorre los 13 módulos en computadora, tablet y teléfono, sin errores de consola, sin desbordes y con verificación de accesibilidad (axe, WCAG 2.1 AA).

## Pruebas

| Suite | Resultado |
| --- | --- |
| Tipos, lint, formato | sin errores |
| Unitarias (Vitest) | 191; incluye 6 nuevas del menú por secciones y 2 nuevas de la aplicación |
| Extremo a extremo (QA, datos ficticios) | 145 pasan, 2 omitidas (las mismas de antes); incluye `tests/e2e/simplificacion.spec.ts` en los tres dispositivos |
| Jornada aislada (build de producción contra Supabase local vacío) | 4 de 4 etapas, sin fugas hacia producción |

La jornada aislada recorre:

1. Preparación desde cero: clínica, sucursal, almacén, medios de pago, personal, horario, servicio, producto y comisión.
2. Escritorio:
   - abrir la caja y registrar una compra al crédito con abono;
   - registrar un paciente y agendar su cita eligiendo un horario libre, con el técnico asignado solo;
   - confirmar la cita y cobrarla desde la propia cita, con un producto y pago combinado;
   - verificar el Inicio (venta del día y caja abierta);
   - registrar un gasto desde el Inicio;
   - cerrar la caja desde el menú «Caja y ventas → Caja», cuadrando en C$1,200.00;
   - revisar los reportes de ventas, compras y gastos, con exportación a Excel;
   - revisar el historial de ventas del paciente;
   - calcular la planilla y emitir el comprobante con logo y cargo.
3. Tablet y teléfono: recorrido de todas las pantallas y un cobro, con «Cobrar» desde el Inicio en la tablet y desde la barra inferior en el teléfono.

## Evidencia visual

Láminas antes/después, con datos ficticios de QA, en `docs/evidencia/simplificacion/`:

- **Computadora:** Inicio, Agenda, Nueva cita y Caja.
- **Tablet:** Inicio y Agenda.
- **Teléfono:** menú «Más», Inicio, Agenda y Cobrar.
- **Jornada aislada:** Inicio operativo y cita con «Cobrar».

## Riesgos y decisiones pendientes

1. **Caja, Compras, Gastos y Planilla quedan a un clic más desde el menú lateral.** Es el costo de pasar de 13 opciones a 6. Se compensa con los accesos del Inicio y del menú «Nuevo».
2. **Cobros pendientes** muestra solo las citas en atención o finalizadas sin venta. Las citas programadas o confirmadas se pueden cobrar igual, desde la cita o desde Ventas.
3. **Cambio de hábito.** Quien ya usaba la versión anterior va a encontrar el menú reorganizado. Las rutas y los atajos de teclado no cambiaron.
4. **Pendiente de autorización.** No se fusionó ni se publicó nada. La publicación en Netlify consumirá 15 créditos.
