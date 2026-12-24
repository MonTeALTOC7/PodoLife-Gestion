# Consolidación financiera y operativa

Cambios preparados para una sola publicación. **Nada de esto está aplicado en producción**: la migración
`20261226000100_fondos_asistencia_reportes.sql`, la publicación del sitio y la carga de existencias de prueba
requieren autorización.

## 1. Control de fondos

Causa del caso CJ-000002 (fondo C$0, ingresos C$880, egresos C$900): ninguna salida comprobaba el saldo,
y dos salidas simultáneas tampoco se esperaban entre sí.

La base de datos ahora rechaza toda salida **en efectivo** que deje la caja abierta en negativo: retiros,
gastos, pagos a proveedores (contado y abonos), adelantos, pagos de planilla y anulación de ventas cobradas
en efectivo. La comprobación es transaccional y con bloqueo por caja. Tarjeta y transferencia no se
bloquean (no salen de la caja).

- Obligaciones sin fondos: la compra puede quedar al crédito, la planilla pendiente de pago y un gasto como
  **pendiente de pago** (no mueve dinero; al pagarlo se crea el gasto con sus controles, y si ese gasto se
  anula vuelve a pendiente).
- Una caja cuyo efectivo esperado es negativo se muestra como **inconsistencia financiera**, no como sobrante.
- Movimientos manuales clasificados: aporte del propietario, traslado o depósito, otro. Aporte y retiro del
  propietario exigen permiso de autorización.
- Los saldos históricos no se modifican. Una caja que ya está en negativo admite ingresos y no admite más
  salidas. Si CJ-000002 sigue abierta, contar C$0 registrará un sobrante de C$20 y exigirá el cierre
  excepcional autorizado (o registrar primero el ingreso real, si el dinero existió).
- Cuentas bancarias: no se creó contabilidad nueva. Cada cuenta puede darse de alta como un medio de pago
  («Transferencia — Banco X») y los reportes la separan.

## 2. Planilla y asistencia

- Períodos: semana, quincena, mes o fechas libres.
- Pestaña «Asistencia»: anotación por día (trabajado, falta, permisos, incapacidad, vacaciones, feriado,
  descanso) con historial; los días de una planilla aprobada no se modifican.
- «Días remunerados» se muestran aparte de programados y trabajados. **Las faltas no se descuentan solas.**
- INSS e IR tienen campos propios con importe **manual** (no se calculan). Enterarlos se registra como gasto
  en la categoría «Retenciones de planilla (INSS/IR)», que no vuelve a restar en el resultado.
- Bono con concepto, además de horas extras, comisiones, adelantos y deducciones. Se conservan las reglas que
  impiden períodos traslapados y liquidar dos veces comisiones o adelantos.
- Pago salarial: saldo adeudado, monto a la vista (total o parcial), origen del dinero, efectivo disponible
  y pendiente posterior. No admite pagar más de lo adeudado ni más efectivo del disponible.

## 3. Reportes

Nuevos: **Gerencial** (resultado operativo, flujo de dinero por concepto y medio, cuentas pendientes),
**Caja** y **Planilla**, con PDF Carta y Excel. La colilla salarial incluye bono, asistencia (si la hay),
total pagado y saldo pendiente. Ventas, inventario, compras/gastos y comisiones conservan la plantilla
común de la ronda anterior; se volvieron a auditar en PDF, sin rediseño.

PDF de muestra con datos ficticios: [antes](evidencia/consolidacion/antes) ·
[después](evidencia/consolidacion/despues).

El punto de venta, el expediente del paciente y el comprobante se rediseñaron en la segunda ronda (ver
[pantallas antes y después](evidencia/consolidacion/pantallas)).

### Cómo se calcula el resultado operativo

Ventas − costo de productos vendidos − insumos consumidos y mermas − gastos − salarios (ordinario, extras y
bonos de planillas cuyo período termina en el rango) − comisiones. Las compras no restan (son inventario) y
los aportes o retiros del propietario no son ingreso ni gasto. Si hay salidas sin costo registrado, el
reporte se rotula «incompleto»: no es una utilidad confirmada.

## 4. Conciliación probada

`supabase/tests/test_fondos_planilla.sql` (PostgreSQL), caso CJ-000002 con fondo C$0:

| Paso | Efectivo en caja |
| --- | --- |
| Venta en efectivo C$880 | 880.00 |
| Salida de C$900 (retiro, gasto, adelanto, compra o abono) | rechazada |
| Abono de C$100 por transferencia | 880.00 |
| Depósito al banco C$880 | 0.00 |
| Aporte C$1,000 + ingreso C$20 | 1,020.00 |
| Pago de planilla C$1,000 en efectivo | 20.00 |
| Pago de planilla C$500 por transferencia | 20.00 |

El reporte gerencial cuadra con la caja (suma del flujo en efectivo = 20.00), separa C$600 pagados por
transferencia, deja C$800 por pagar a proveedores y C$400 de salarios, y no resta la compra de C$900 como
gasto. `concurrencia_caja.sh` comprueba que de dos retiros simultáneos solo entra uno.

### Jornada integral

`tests/integration/jornada.int.test.ts` recorre un día completo contra Supabase local con las llamadas de la
aplicación. Los importes esperados se calculan a mano desde lo que se registra y la caja se recalcula además
sumando las tablas:

| Comprobación | Resultado |
| --- | --- |
| Efectivo: 500 + 600 + 180 − 150 − 80 + 1,000 − 300 − 100 − 200 | C$1,450, igual en caja, en tablas y al cierre |
| Arqueo: conteo 1,440 (faltante C$10, no cierra) y reconteo 1,450 | cerrada con diferencia 0 |
| Existencia: 10 − 2 − 1 + 1 (anulación) + 5 (compra) | 13 |
| Ventas netas (la anulada no cuenta) | C$980 |
| Compras / gastos pagados / salarios | C$550 / C$200 / C$350 |
| Pendiente: proveedores / salarios / adelantos / gastos / INSS-IR | C$300 / C$10 / C$40 / C$250 / C$30 |
| Flujo: efectivo / tarjeta / transferencia | +C$950 / +C$200 / −C$270 |

### Qué cambia la migración `20261226000100`

Solo agrega o reemplaza reglas; no modifica ni borra filas existentes (comprobado con la prueba de
actualización de `npm run test:db`):

- Disparadores que impiden sacar más efectivo del que hay (movimientos, gastos, compras, adelantos, planilla,
  anulaciones) y categoría en los movimientos manuales.
- Tabla `staff_attendance` y funciones de asistencia.
- Columnas nuevas en planilla (frecuencia, bono, asistencia, INSS, IR) y sus reglas de cálculo.
- Tabla `expense_obligations` (gastos pendientes) y sus funciones.
- Tipo de alerta «inconsistencia» y el reporte gerencial.
- Reemplaza `record_cash_movement` (cambia su firma): la versión publicada sigue funcionando con ella
  (76 de 76 pruebas de integración de `main` contra el esquema nuevo).

## 5. Parámetros pendientes de confirmación

- INSS, IR y otras deducciones de ley: no se calculan; se escriben a mano.
- Días de una quincena: la mitad del divisor (15 de 30).
- Descuento por faltas y permisos sin goce: manual.
- Semana: lunes a domingo, días calendario.
- Costos y precios de productos que la clínica aún no confirmó.
- Cuentas bancarias que se quieran distinguir.

## 6. Existencias ficticias de prueba (preparadas, sin ejecutar)

Mecanismo: flujo «Supabase en la nube», acciones `existencias-revisar` (solo cuenta), `existencias-aplicar`
y `existencias-retirar`. Aplicar y retirar exigen el identificador del proyecto y **respaldo cifrado previo**.
Código: `scripts/existencias-prueba/`.

- Solo productos e insumos activos **sin ningún movimiento**, en el almacén central existente. Si no se puede
  identificar un único almacén central, se detiene sin escribir.
- De 1 a 10 unidades por artículo (cantidad fija para cada artículo), **sin costos ni precios**. No crea
  artículos, sucursales, almacenes, personas, ventas ni gastos. Los artículos por lote se omiten y se cuentan.
- Un documento por artículo, referencia `PRUEBA-EXISTENCIAS`; repetir no duplica.
- Cada ejecución guarda la relación exacta (identificadores, cantidades y número de documento) como archivo
  adjunto del proceso, y puede reconstruirse desde el historial por la referencia.
- `existencias-retirar` saca lo cargado (referencia `PRUEBA-RETIRO`) solo de los artículos sin otro movimiento.
  Si hubo ventas, consumos o ingresos, el artículo se informa y se corrige con un ajuste por conteo físico.
- Los movimientos **no se borran**: quedan en el kárdex. Después de la prueba, el primer conteo real de esos
  artículos se registra como «ajuste por conteo físico» (no como apertura).
- Probado en `tests/integration/existencias-prueba.int.test.ts` (base local). No se ejecutó en producción.

## 7. Función `admin-usuarios`

Sigue sin publicarse: el token `SUPABASE_ACCESS_TOKEN` no tiene permiso de Edge Functions (HTTP 403,
`edge_functions_read`). Solo el propietario puede resolverlo:

1. Supabase → Account → Access Tokens: generar un token con lectura y escritura de Edge Functions, además
   de los permisos que usa hoy.
2. GitHub → Settings → Environments → `supabase-nube`: reemplazar el secreto `SUPABASE_ACCESS_TOKEN`.
   No pegarlo en chats ni archivos.
3. Ejecutar la acción `publicar-funciones` (ahora comprueba el permiso y lo dice con claridad).

Mientras tanto la aplicación permite asignar perfiles a cuentas existentes.

## 8. Planes gratuitos

Límites consultados en las páginas oficiales (diciembre de 2026). El consumo real de cada panel no es
visible desde el desarrollo; el dato de Netlify es el aviso recibido por el propietario.

**Netlify (300 créditos por ciclo).** 75 % consumido (≈225) en el ciclo que termina el 27 de diciembre.
Cada publicación de producción cuesta 15; las vistas previas de PR no cuestan por desplegar (sus visitas sí
cuentan: 2 créditos por 10,000 solicitudes); ancho de banda 20 por GB. Al 100 % el sitio se pausa.

- Publicar **después del 27** deja el ciclo nuevo completo. Antes, esta publicación llevaría a ≈240.
- Fijar (lock) las publicaciones antes de fusionar, para que no haya publicaciones automáticas.
- `omitir-build.sh` ya evita publicar por cambios de documentación, pruebas, base de datos o flujos.
- La función programada de respaldo (8 llamadas diarias) y el peso de la aplicación (≈1.5 MB por
  instalación o actualización) son marginales para el uso de una clínica.

**Supabase (gratuito).** 500 MB de base, 5 GB de egreso, 500,000 llamadas a funciones, 200 conexiones en
tiempo real y pausa tras una semana sin actividad. La base es muy pequeña hoy. El respaldo es una copia por
día; si la base creciera a más de ~100 MB, revisar el egreso mensual.

Supabase gratuito **no incluye respaldos automáticos**: la única copia es el flujo de GitHub.

**GitHub Actions** en repositorio público no tiene costo por minutos.

**Respaldos (revisados el 24 de diciembre).** El flujo falló desde las 07:51 UTC de ese día: al verificar la
restauración, la regla `NOT VALID` de cierre de caja rechazaba los cierres históricos. Última copia
verificada antes del arreglo: 04:30 UTC. El vigía abrió su alerta como debía. La corrección está en
`scripts/respaldo/verificar-restauracion.sh`, con prueba de ida y vuelta; hace efecto en los horarios
programados cuando llegue a `main`.

Contingencia de alojamiento: `docs/CONTINGENCIA_ALOJAMIENTO.md`.

## 9. Publicación

El orden, las comprobaciones y la lista de entrega están en [ENTREGA_COMERCIAL.md](ENTREGA_COMERCIAL.md).
