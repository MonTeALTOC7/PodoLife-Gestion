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
| Reportes | — | Nueva pestaña **Rentabilidad**: venta neta, costo real de inventario, comisiones y contribución por producto y servicio, y los costos de referencia vigentes. Se agrega **Por servicios / Por productos** al reporte de comisiones |
| Costos | Solo costo promedio de inventario | **Costo de referencia** con historial (fabricación o adquisición) y precio mayorista. Es informativo: la rentabilidad usa siempre el costo real de la salida de inventario |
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

Caso de aceptación (prueba automatizada `src/data/qa-comercial.test.ts` y `supabase/tests/test_comercial.sql`):
servicio 580 × 15 % = 87 (persona A) + producto 250 × 20 % = 50 (persona B) → venta 830, comisiones 137, cada
una en la planilla de su responsable.

## 3. Conciliación de la primera quincena (referencia)

| Concepto | Excel | Cálculo correcto | Diferencia |
|---|---:|---:|---:|
| Ordinarios | 16,174 | 16,174 | 0 |
| Comisiones | 10,033 | ≈ 9,729 | −304 |
| Bruto | 26,207 | ≈ 25,903 | −304 |
| Deducciones | 500 | 500 | 0 |
| Neto | 25,707 | ≈ 25,403 | −304 |

Los ordinarios coinciden: salario ÷ 30 × 15 días.

La diferencia en comisiones viene de un producto calculado en el Excel con un precio de 920 cuando su
precio de venta es 160. Eso sumó 152 de comisión de más a cada una de dos personas. La aplicación calcula
sobre el precio real de la línea, así que no reproduce ese error.

La matriz privada registra además:
- un subtotal que omite una venta;
- una promoción que la fórmula no sumaba;
- una columna insertada que corre las referencias;
- existencias negativas;
- archivos de la segunda quincena rotulados como «1–15».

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
  - Las planillas aprobadas reciben un relleno compatible: todo su monto de comisión queda como «servicios» y nada cambia en sus totales.
  - `payroll_preview` y `approve_payroll` incorporan el desglose y el préstamo.
  - Nueva función `payroll_line_commissions` para el detalle de la colilla.
- **Costos.**
  - Nueva tabla `item_costs`: costo de referencia con historial no retroactivo, y RLS con permisos de finanzas y catálogo.
  - Nuevas columnas y funciones: `items.is_manufactured`, `current_item_cost()`, `report_profitability()`.
  - `admin_import_item_costs()` está restringida a la clave de servicio.
- **Otros.**
  - `report_commissions` devuelve también si la comisión es de servicio o de producto.
  - Se crean las categorías de servicio (sin servicios).

Pruebas: la suite SQL completa (`npm run test:db`) aplica todas las migraciones sobre una base limpia. Después
verifica:
- `test_comercial.sql`;
- que la actualización desde la versión de producción conserva datos y catálogos;
- que el respaldo y la restauración quedan idénticos.

## 6. Plan de producción (cada paso requiere autorización)

1. Confirmar que no hay operaciones en curso: caja cerrada y nadie usando el sistema.
2. Actions → «Supabase en la nube» → `aplicar-migraciones` (confirmar = id del proyecto). El flujo:
   - hace un respaldo cifrado;
   - lo restaura en una base aislada para verificarlo y se detiene si falla;
   - aplica solo `20261228000100_comisiones_planilla_costos.sql`.
3. Verificar en producción, sin crear datos:
   - que la migración quedó registrada;
   - los conteos de tablas antes y después;
   - los permisos de `item_costs`;
   - que las planillas aprobadas conservan sus totales.
4. Fusionar el PR en `main`. Netlify construye y deja el despliegue listo, con la publicación automática bloqueada.
5. Publicar el despliegue en una sola publicación, con autorización final (≈ 15 créditos).
6. Carga comercial, con autorización y una vez resueltas las decisiones del punto 4. Se hace por el proceso automatizado (`admin_import_catalog` y `admin_import_item_costs`) o desde la interfaz:
   - servicios de estética y masajes con sus precios;
   - modalidades y salarios con vigencia;
   - reglas de comisión por persona;
   - costos de fabricación.

   No toca existencias ni transacciones, y no repite la carga de inventario ficticio.
