# Actualización comercial: comisiones por persona, planilla quincenal y costos

Alcance de esta actualización. Para que el repositorio público no guarde datos personales, aquí no hay
nombres, salarios, clientes ni cifras individuales. La matriz de conciliación con esos datos es privada y
se entrega fuera de GitHub.

## 1. Qué cambia para la clínica

| Área | Antes | Ahora |
|---|---|---|
| Modalidad de pago | Salario + comisión para todos | Por persona, con vigencia: **salario fijo** (no comisiona), **salario + comisión**, **solo comisión** (sin ordinario) |
| Comisión por producto | General del empleado o de todos | Además, **excepción por producto** (p. ej. 30 % solo en un artículo) que prevalece sobre la regla general del empleado |
| Venta | Una persona responsable por línea | Sin cambio: cada línea lleva su responsable. La comisión se calcula por línea sobre el neto, con la regla vigente de **esa** persona. Quien cobra no recibe la comisión por eso |
| Planilla | Una cifra de comisiones | Comisiones separadas en **servicios**, **productos** y **anteriores pendientes**. Se agrega la **cuota de préstamo** con su concepto. La planilla sugerida es la quincena en curso (1–15 o 16–fin de mes) |
| Colilla | Totales | Modalidad, desglose de comisiones, préstamo y **detalle por venta** (fecha, venta, concepto, base, %, comisión) |
| Reportes | — | Nueva pestaña **Rentabilidad**: por separado **venta neta**, **costo de inventario**, **margen comercial**, **comisiones**, **contribución**, gastos, salarios y **resultado final**, por producto y servicio, con los costos de referencia vigentes. Se agrega **Por servicios / Por productos** al reporte de comisiones |
| Costos | Solo costo promedio de inventario | **Costo de fabricación** y **costo de adquisición** del mismo producto, cada uno con su propio historial de vigencias, y precio mayorista. Son de referencia: la rentabilidad usa siempre el costo promedio real de la salida de inventario, que no cambia por registrarlos |
| Servicios | Sin categorías de origen | Categorías **Podología, Estética, Masajes**, creadas vacías: los servicios se cargan aparte, con autorización |

Lo que no cambia: el motor de ventas (precio congelado, idempotencia, concurrencia, anulación con
reversa de comisiones), caja, inventario, permisos individuales, respaldos y todo lo existente.

## 2. Reglas de cálculo

- **Comisión** = neto de la línea × % de la regla vigente en la fecha de la venta.
  - Prioridad: regla del empleado para ese producto o servicio > regla general del empleado > regla de todos para ese producto o servicio > regla general.
  - **0 %** explícito genera un registro de 0 que queda trazado. Si no hay regla, no hay comisión.
  - Con **salario fijo** no se genera comisión.
- **Ordinario** = salario mensual ÷ divisor × días remunerados. En «solo comisión» es 0.
- **Bruto** = ordinario + comisiones + extras + bonificaciones.
- **Neto** = bruto − (adelantos + préstamo + otras deducciones + INSS + IR).
  - INSS e IR se ingresan a mano: el sistema no aplica tasas legales.
  - Tampoco descuenta ausencias: los días remunerados los define quien prepara la planilla.
- **Historial.**
  - Un cambio de precio, salario, modalidad o regla rige desde su fecha.
  - Las ventas registradas, las comisiones devengadas y las planillas aprobadas no se recalculan.
  - Una comisión liquidada no vuelve a aparecer en otra planilla.
  - Anular una venta crea la reversa. Si la comisión ya estaba liquidada, la reversa queda pendiente para la siguiente planilla.
- **Pagos de planilla.** Pueden ser parciales. Se pagan desde caja o banco solo con fondos suficientes, y el gasto se reconoce una sola vez.
- **Aprobación simultánea con ventas.** `approve_payroll` bloquea primero las comisiones pendientes de cada
  persona, suma exactamente esas y liquida exactamente esas. Una venta confirmada durante la aprobación queda
  pendiente para la siguiente planilla; nunca queda liquidada sin estar incluida en el importe. Si algo no
  cuadra, la aprobación se deshace completa y pide recalcular. La vista previa puede diferir de lo aprobado si
  entra una venta entre ambas: el comprobante aprobado siempre coincide con lo que liquidó. Prueba real con dos
  conexiones: `supabase/tests/concurrencia_planilla.sh` (falla con la versión anterior del PR y pasa con esta).
- **Rentabilidad.**
  - Margen comercial = venta neta − costo de inventario (productos vendidos + insumos consumidos, al costo promedio real).
  - Contribución = margen comercial − comisiones. Resultado final = contribución − gastos − salarios del período.
  - Si alguna venta o consumo no tiene costo reconocido, margen comercial, contribución y resultado final se
    muestran como **incompletos** (no como ganancia). Aparte se informa el margen parcial de lo que sí tiene costo
    y el importe vendido sin costo.
- **Costos de referencia.** Se guardan junto con la clasificación del producto (fabricación propia o comprado)
  en una sola transacción (`save_item_cost`): o se guardan ambos o ninguno. El costo principal de referencia es
  el de fabricación para los productos de fabricación propia y el de adquisición para los demás.

Caso de aceptación (prueba automatizada `src/data/qa-comercial.test.ts` y `supabase/tests/test_comercial.sql`):
servicio 580 × 15 % = 87 (persona A) + producto 250 × 20 % = 50 (persona B) → venta 830, comisiones 137, cada
una en la planilla de su responsable.

## 3. Conciliación de la primera quincena: escenario condicionado, no liquidación definitiva

| Concepto | Excel (archivo final) | Escenario si se confirma el precio de 160 | Diferencia |
|---|---:|---:|---:|
| Ordinarios | 16,174 | 16,174 | 0 |
| Comisiones | 10,033 | ≈ 9,729 | −304 |
| Bruto | 26,207 | ≈ 25,903 | −304 |
| Deducciones | 500 | 500 | 0 |
| Neto | 25,707 | ≈ 25,403 | −304 |

Los ordinarios coinciden: salario ÷ 30 × 15 días.

**Esta tabla no es una liquidación.** La reducción de 304 solo aplica si se confirma que el ácido salicílico
se vende a 160: el Excel lo rotula 160 en el encabezado, pero la fórmula usa 920, lo que suma 152 de
comisión a cada una de dos personas. Mientras no se confirme, ninguna de las dos cifras se toma como
definitiva. Además, la quincena tiene otras inconsistencias que pueden mover los totales y que la tabla no
corrige:
- un subtotal que omite una venta;
- una promoción que la fórmula no sumaba y se ajustó a mano;
- una columna insertada que corre las referencias;
- la misma columna usada para productos distintos según la hoja;
- precios contradictorios de otros productos;
- una venta de producto sin comisión, y una persona cuya regla de comisión no está definida;
- existencias negativas, y archivos de la segunda quincena rotulados como «1–15».

La aplicación no reproduce estos errores porque calcula cada comisión sobre el precio real de la línea. La
liquidación de esa quincena la decide la clínica una vez confirmados los valores pendientes del punto 4. El
detalle por persona está en la matriz privada, que se entrega fuera de GitHub.

## 4. Inconsistencias del Excel que requieren decisión

1. Ácido salicílico: 160 en el encabezado y 920 en la fórmula. Además, la misma columna se usa para crema de sebo o hisopo según la hoja.
2. Builder gel: 650 o 600.
3. Gel de urea: 250, 300 o 400. Benzatol: 200 o 250.
4. Promoción de esmaltado: no estaba sumada en la fórmula.
5. Masajista: salario, modalidad y % sobre productos. El 50 % en masajes está confirmado.
6. % sobre productos de la técnica de estética y de la responsable de fórmulas.
7. Duraciones de los servicios de estética y masajes. El Excel no las trae y no se inventan.
8. Las participaciones de los socios de fabricación (incluida la clínica) son participaciones en la fabricación, no comisiones del personal. Hay que decidir si se registran, en un reporte aparte y fuera de este alcance.
9. Divisor 30 para todo el personal.
10. Costo de adquisición de los productos comprados: el Excel no lo trae; queda vacío hasta tener las facturas.

Hasta que se confirmen, esos valores no se cargan. La persona sin datos en el Excel se conserva tal cual.

## 5. Migración

`supabase/migrations/20261228000100_comisiones_planilla_costos.sql`. Solo agrega estructura, sin borrar ni
cambiar datos operativos:

- **Modalidad de pago.**
  - Nueva columna `staff_compensation.pay_mode`, con valor por defecto `salario_comision`, así que el comportamiento actual se mantiene.
  - Nueva función `staff_pay_mode()`. `save_staff` acepta la modalidad.
- **Reglas de comisión.** `effective_commission_rule` no devuelve regla para quien tiene salario fijo y reconoce las excepciones por producto.
- **Planilla.**
  - `payroll_lines` gana columnas: modalidad, comisiones por servicios / productos / anteriores, préstamo y su concepto.
  - Las planillas ya aprobadas se desglosan **a partir de las comisiones que liquidaron**, sin cambiar ningún
    importe: servicios y productos del período según el destino de cada comisión, y «anteriores» las de fecha
    previa al inicio del período.
  - Si la suma de lo liquidado no coincide con el importe de comisiones del comprobante (o no tiene comisiones
    vinculadas), el importe pagado se conserva íntegro como «servicios», sin inventar un reparto, y la migración
    informa cuántos comprobantes quedaron así. Antes de aplicarla en producción se cuenta con una consulta de
    solo lectura (punto 6) para saberlo de antemano.
  - `payroll_preview` y `approve_payroll` incorporan el desglose y el préstamo. `approve_payroll` liquida
    exactamente las comisiones que sumó (ver «Aprobación simultánea con ventas»).
  - Nueva función `payroll_line_commissions` para el detalle de la colilla.
- **Costos.**
  - Nueva tabla `item_costs`: costo de referencia con historial no retroactivo **por origen** (única por producto,
    origen y fecha), y RLS con permisos de finanzas y catálogo.
  - Nuevas columnas y funciones: `items.is_manufactured`, `current_item_cost()` (por origen o el principal),
    `save_item_cost()` (costo y clasificación en una transacción) y `report_profitability()` (con resumen).
  - `admin_import_item_costs()` está restringida a la clave de servicio.
- **Otros.**
  - `report_commissions` devuelve también si la comisión es de servicio o de producto.
  - Se crean las categorías de servicio (sin servicios).

Pruebas: la suite SQL completa (`npm run test:db`) aplica todas las migraciones sobre una base limpia. Después
verifica:
- `test_comercial.sql`: comisiones, planilla, rentabilidad completa e incompleta, costos de fabricación y de
  adquisición con vigencias propias, y atomicidad de costo + clasificación;
- `concurrencia_planilla.sh`: venta confirmada durante la aprobación y venta en curso al aprobar, con dos conexiones reales;
- la actualización desde la versión de producción con planillas aprobadas que tienen comisiones de servicios,
  de productos y de períodos anteriores, y un comprobante descuadrado: conserva datos, catálogos e importes;
- que el respaldo y la restauración quedan idénticos.

## 6. Plan de producción (cada paso requiere autorización; si una comprobación falla, se detiene)

1. **Respaldo verificado.** Actions → «Respaldo de la base de datos», ejecución manual: respaldo cifrado y restauración comprobada en una base
   aislada. Sin restauración comprobada no se sigue.
2. **Caja cerrada.** Confirmar que no hay cajas abiertas ni nadie usando el sistema.
3. **Publicación automática de Netlify bloqueada.** Confirmar que sigue bloqueada antes de fusionar, para que
   la fusión no publique nada.
4. **Fusionar el PR en `main`**, solo con autorización expresa. Netlify construye y deja el despliegue listo,
   sin publicarlo.
5. **Aplicar la migración desde `main`.** Actions → «Supabase en la nube (manual)» → `aplicar-migraciones` sobre `main`
   (confirmar = id del proyecto). El flujo vuelve a respaldar y verificar, y aplica solo
   `20261228000100_comisiones_planilla_costos.sql`. Antes, una consulta de solo lectura cuenta los
   comprobantes cuyo importe de comisiones no coincide con lo liquidado:

   ```sql
   select count(*) from public.payroll_lines l
    where l.commissions_amount <> coalesce((select sum(c.amount) from public.commission_entries c
                                             where c.payroll_settlement_id = l.id), 0);
   ```
6. **Verificar en producción**, sin crear datos: migración registrada; conteos de tablas antes y después;
   planillas aprobadas con los mismos totales y desglose que cuadra; permisos de `item_costs` y
   `save_item_cost`; reporte de rentabilidad y de comisiones.
7. **Publicar una sola vez** el despliegue ya construido, con autorización final (≈ 15 créditos).
8. **Carga comercial**, con autorización y una vez resueltas las decisiones del punto 4, por el proceso
   automatizado (`admin_import_catalog` y `admin_import_item_costs`):
   - servicios de estética y masajes con sus precios;
   - modalidades y salarios con vigencia;
   - reglas de comisión por persona;
   - costos de fabricación.

   La vista previa de esa carga (registros nuevos, actualizaciones y valores pendientes) se preparó en privado
   y no se ejecutó. No toca existencias ni transacciones, y no repite la carga de inventario ficticio.

Se mantienen: una sola clínica y un solo almacén, infraestructura en planes gratuitos (Netlify, Supabase y
GitHub, sin Cloudflare), permisos individuales, respaldo automático diario y todas las funcionalidades existentes.
