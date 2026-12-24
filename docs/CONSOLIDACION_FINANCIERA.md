# Consolidación financiera y operativa

Cambios preparados para una sola publicación. **Nada de esto está aplicado en producción**: la migración
`20261226000100_fondos_asistencia_reportes.sql`, la publicación del sitio y la carga de demostración
requieren autorización.

## 1. Control de fondos

Causa del caso CJ-000002 (fondo C$0, ingresos C$880, egresos C$900): ninguna salida comprobaba el saldo,
y dos salidas simultáneas tampoco se esperaban entre sí.

La base de datos ahora rechaza toda salida **en efectivo** que deje la caja abierta en negativo: retiros,
gastos, pagos a proveedores (contado y abonos), adelantos, pagos de planilla y anulación de ventas cobradas
en efectivo. La comprobación es transaccional y con bloqueo por caja. Tarjeta y transferencia no se
bloquean (no salen de la caja).

- Obligaciones sin fondos: la compra puede quedar al crédito y la planilla pendiente de pago. **Un gasto
  no tiene estado «pendiente»**: se registra cuando se paga, con efectivo o con otro medio.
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
- Bono con concepto, además de extras, comisiones, adelantos y deducciones. Se conservan las reglas que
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

No se rediseñó la pantalla de cobro (punto de venta).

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

## 5. Parámetros pendientes de confirmación

- INSS, IR y otras deducciones de ley: no se calculan; se anotan a mano.
- Días de una quincena: la mitad del divisor (15 de 30).
- Descuento por faltas y permisos sin goce: manual.
- Semana: lunes a domingo, días calendario.
- Costos y precios de productos que la clínica aún no confirmó.
- Cuentas bancarias que se quieran distinguir.

## 6. Datos de demostración (preparados, sin ejecutar)

Mecanismo: flujo «Supabase en la nube», acciones `demo-inventario` (solo cuenta), `demo-aplicar` y
`demo-retirar`. Aplicar y retirar exigen el identificador del proyecto y **respaldo verificado previo**.
Código: `scripts/demo/`.

| Se crea (todo con «Zona DEMO») | Cantidad |
| --- | --- |
| Sucursal / almacenes (vitrina y clínico) | 1 / 2 |
| Colaboradora con salario ficticio C$9,000 | 1 |
| Proveedor / paciente | 1 / 1 |
| Compras al crédito (hasta 8 productos ×10 y 8 insumos ×20, costos ficticios) + abono C$100 | 2 |
| Consumo de insumos | 1 |
| Ventas (un servicio y, si hay producto con precio, un producto) | hasta 2 |
| Gasto C$150, adelanto C$200, planilla de un día con bono C$50 y pago parcial C$100 | 1 de cada uno |
| Caja: apertura C$2,000, arqueo cuadrado y cierre | 1 |

- **Registros originales modificados: ninguno** (probado en `tests/integration/demo.int.test.ts`). Los
  productos sin precio solo reciben existencias de demostración; un servicio sin tarifa se cobra a C$500
  solo en esa venta.
- Limpieza posterior: `demo-retirar` desactiva almacenes, sucursal, colaboradora y proveedor. El paciente y
  los movimientos **permanecen**: ventas, gastos, caja, inventario y planilla son historial inmutable y
  seguirán en los reportes generales. Borrarlos requeriría una intervención de base de datos con
  autorización aparte.
- Mientras la sucursal demo esté activa, las pantallas mostrarán el selector de sucursal.
- Alternativa sin huella en producción: la demostración web con datos ficticios ya existente.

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

**GitHub Actions** en repositorio público no tiene costo por minutos.

## 9. Orden de publicación (cuando se autorice)

1. Netlify: fijar publicaciones.
2. Fusionar el PR.
3. `aplicar-migraciones` desde `main` (hace respaldo verificado antes).
4. Publicar la nueva versión en Netlify y actualizar la aplicación en cada equipo.

La versión publicada hoy sigue funcionando con la migración aplicada (con el nuevo control de fondos). La
versión nueva **necesita** la migración.
Comprobado: las 76 pruebas de integración de `main` (cliente publicado) pasan contra el esquema nuevo.
