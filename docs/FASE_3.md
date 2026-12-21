# Fase 3 — Ventas e inventario

Fase desarrollada sobre `main` en `add26ff`, que tiene la fase 2 aprobada. Mantiene la misma
arquitectura: React + TypeScript + Vite (PWA), Supabase como única fuente de datos y GitHub Actions.
No usa Cloudflare ni servicios de pago y no publica nada en producción.

Por ajuste de alcance del cliente, la aplicación debe ser **muy sencilla**: sustituye al Excel original
y no pretende ser un ERP. Por eso toda la robustez (transacciones, bloqueos, idempotencia, costos,
lotes) está en la base de datos y la interfaz pide solo lo indispensable.

## Alcance

| Área | Qué incluye |
| --- | --- |
| Cobrar (punto de venta) | Una sola pantalla para buscar servicios y productos (F2), armar un carrito mixto, elegir paciente o cliente (opcional), quién atendió, técnico por servicio, descuento en C$ o % con motivo, uno o varios medios de pago, efectivo recibido con cambio y cobro (F9). Las citas de hoy aún no cobradas aparecen arriba y se cobran con un toque |
| Comprobante | Comprobante interno numerado (`V-000001`), imprimible o guardable como PDF desde el navegador. Indica «no válido como factura fiscal» |
| Ventas realizadas | Historial con períodos (Hoy, Esta semana, Este mes, Otro período), búsqueda por número, paciente o artículo y totales. Al abrir una venta se reimprime o se **anula con motivo**, lo que repone el inventario y revierte comisiones mediante contramovimientos |
| Inventario | Productos e insumos clínicos por almacén. Muestra existencia, mínimo, costo promedio, precio y estado (disponible, por reponer, agotado, sin conteo). Acciones: **Entrada** (compra o existencia inicial por conteo), **Salida** (uso en atención, dañado, vencido, perdido, devolución a proveedor u otro motivo), **Ajuste** por conteo físico y **Transferir** entre almacenes (solo si hay más de uno). Kárdex por artículo imprimible |
| Reportes | Ventas (por día, medio de pago, técnico o vendedor, servicio y producto), inventario (existencias y valoración, movimientos, rotación) y comisiones por empleado. Períodos rápidos, filtro por sucursal, totales, impresión o PDF y exportación a Excel. Lo que no tiene costo verificable aparece como «Pendiente» |
| Inicio | Los indicadores de ventas, comisiones y stock bajo usan datos reales |

Si solo existe una sucursal o un almacén apropiado, se selecciona automáticamente y el selector no
estorba. Moneda única: córdobas (C$, NIO). Zona horaria: `America/Managua`.

## Migraciones nuevas

Las nueve migraciones aplicadas en la nube (`20261220000100`–`500` y `20261221000100`–`300`) **no se
modificaron**. Las tres nuevas son incrementales y **no se aplicaron a la nube**.

1. `20261222000100_inventario.sql`
   - Tablas:
     - `document_counters`: numeración correlativa sin saltos;
     - `stock_lots`;
     - `stock_balances`: saldo por almacén y artículo, con `quantity >= 0`, costo promedio y estado
       del costo;
     - `stock_lot_balances`;
     - `inventory_documents` y `inventory_movements`.
   - `post_inventory_document` (RPC `security definer`, solo administrador). Registra en una
     transacción la apertura, entrada, consumo, salida, merma (dañado, vencido o perdido), devolución a
     proveedor, ajuste (por conteo o corrección) y transferencia.
     - Es idempotente por `client_request_id` y compara la huella del contenido.
     - Toma los bloqueos de fila en orden de artículo para evitar interbloqueos.
   - Costo promedio ponderado por artículo y almacén, **solo con costos verificables**. Si una unidad
     en existencia no tiene costo, el saldo queda con costo «pendiente» y no se valora.
   - Restricciones de producto comercial frente a suministro clínico: un almacén de venta admite solo
     productos y uno clínico solo suministros; el consumo en atención es solo para suministros.
   - Lotes y vencimiento para los artículos con `tracks_lots`. Las salidas sin lote se asignan por
     vencimiento más próximo (FEFO). Solo se gestiona en la base de datos; la interfaz no lo muestra.
   - Documentos y movimientos inmutables: los disparadores impiden cambiarlos o eliminarlos.
2. `20261222000200_ventas.sql`
   - Tablas `sales`, `sale_lines`, `sale_payments` y `commission_entries`.
   - `confirm_sale(p_request_id, p_sale)`. En **una transacción** hace todo lo siguiente:
     - valida precios vigentes, descuentos y pagos;
     - numera la venta;
     - inserta las líneas con el precio congelado;
     - registra los pagos;
     - descuenta el inventario (documento `venta` con sus movimientos);
     - devenga comisiones;
     - si la cita ya tenía venta, rechaza el cobro.

     Si algo falla, no queda nada registrado. El mismo `client_request_id` con el mismo contenido
     devuelve la misma venta (doble clic o reintento); con otro contenido se rechaza.
   - `void_sale(p_sale_id, p_reason)` anula con motivo. Crea el documento `anulacion_venta` con los
     mismos lotes y costos, y las reversas de comisión. La venta queda visible y marcada como anulada.
   - `current_item_price` y `current_service_price` dan el precio vigente a la fecha.
   - Sin escritura directa: las tablas solo se leen (RLS de administrador) y se escriben por RPC.
     Además se impide eliminar o editar ventas confirmadas.
3. `20261222000300_reportes.sql`
   - Funciones de lectura `report_sales`, `report_stock`, `report_movements`, `report_kardex`,
     `report_rotation` y `report_commissions`, filtradas por período y sucursal.
   - No hay tablas de importes propias: todo se deriva de las ventas y del kárdex.

Las tablas nuevas tienen RLS (solo el administrador lee) y revocaciones explícitas de privilegios.
Se agregan a la publicación en tiempo real, salvo `document_counters`. La aplicación se actualiza sola
cuando otro dispositivo vende o mueve inventario.

## Modelo de datos

```mermaid
erDiagram
  branches ||--o{ warehouses : tiene
  warehouses ||--o{ stock_balances : "saldo por artículo"
  items ||--o{ stock_balances : ""
  items ||--o{ stock_lots : "lotes (si aplica)"
  stock_lots ||--o{ stock_lot_balances : ""
  warehouses ||--o{ inventory_documents : origen
  inventory_documents ||--|{ inventory_movements : "líneas firmadas (+/−)"
  inventory_documents |o--o| inventory_documents : "revierte (anulación)"
  items ||--o{ inventory_movements : ""
  stock_lots |o--o{ inventory_movements : ""

  sales ||--|{ sale_lines : detalle
  sales ||--|{ sale_payments : pagos
  sales |o--o| inventory_documents : "documento venta / anulación"
  patients |o--o{ sales : "cliente opcional"
  appointments |o--o| sales : "cita cobrada (una)"
  sale_lines }o--|| items : "producto"
  sale_lines }o--|| services : "servicio"
  sale_lines }o--o| staff_members : "técnico o vendedor"
  payment_methods ||--o{ sale_payments : ""
  sale_lines ||--o{ commission_entries : "devengo y reversa"
  commission_rules ||--o{ commission_entries : "regla vigente (copiada)"
  staff_members ||--o{ commission_entries : beneficiario
```

Valores que nunca se mezclan:

| Concepto | Dónde vive |
| --- | --- |
| Precio de venta vigente | `item_prices` / `service_prices` (fase 2, con vigencias) |
| Precio cobrado | Se copia en `sale_lines.unit_price`, junto con `catalog_price` para los servicios |
| Costo de adquisición | `inventory_movements.unit_cost`, solo si es verificable |
| Costo promedio | `stock_balances.avg_unit_cost`, o `null` si está pendiente |
| Valor del inventario | Se calcula como existencia × costo promedio; queda «Pendiente» si falta el costo |

## Flujos operativos

**Cobrar.** Pasos:

1. Se toca un servicio o producto, o una cita de hoy.
2. Opcionalmente se elige el paciente; luego se indica quién atendió y el medio de pago.
3. Se pulsa «Cobrar C$ X».

La interfaz genera un identificador de solicitud que se mantiene mientras el contenido no cambie.
`confirm_sale` bloquea los saldos de los productos y verifica la existencia: con ventas simultáneas
nunca queda negativa. Luego numera la venta, guarda todo y devuelve el comprobante. Si falta
existencia, la venta se rechaza completa y se explica el motivo.

**Anular.** En «Ventas realizadas» se abre la venta, se pulsa «Anular» y se escribe un motivo de al
menos 5 caracteres. Se registran contramovimientos de inventario y de comisiones. No hay eliminación
física, y dos anulaciones simultáneas de la misma venta producen una sola reversión.

**Existencia inicial.** Se usa Entrada → «Existencia inicial (conteo)», con la cantidad contada
físicamente. El costo es opcional: si no se conoce, la existencia queda con costo pendiente.

**Entrada y salida.** La entrada suma existencia y recalcula el costo promedio solo si hay costo. La
salida exige un motivo; las mermas (dañado, vencido o perdido) quedan identificadas en el kárdex.

**Ajuste por conteo.** Se escribe la cantidad contada y el sistema registra la diferencia como
movimiento.

**Transferencia.** Es una salida y una entrada del mismo documento en una transacción, al mismo costo
y lote. Respeta el tipo de almacén.

## Comisiones

- Para cada línea con técnico (servicio) o vendedor (producto) se busca la regla activa con
  `effective_commission_rule` (fase 2). La búsqueda usa el día de la venta y respeta la precedencia por
  empleado, servicio, producto o general.
- Se guardan: regla (identificador, nombre y versión `valid_from`), porcentaje, base, importe,
  beneficiario y fecha.
- La base es el importe neto de la línea después de su parte del descuento, repartido
  proporcionalmente con céntimos exactos.
- **No se recalcula nunca.** Un cambio posterior de reglas no altera ventas pasadas.
- La anulación genera una reversa por cada devengo, una sola vez.
- Sin regla activa no se devenga nada. No se activan reglas pendientes ni se inventan porcentajes.
- La regla de «equipo» no se devenga en esta fase, porque su base y sus beneficiarios están pendientes
  de confirmación (ver pendientes).
- `commission_entries.payroll_settlement_id` queda preparado para que la planilla (fase 5) marque los
  devengos liquidados sin duplicarlos.

## Decisiones

- **Sin crédito ni abonos.** Los pagos deben sumar exactamente el total; el PLAN contempla crédito y
  abonos, que quedan pendientes. La caja (apertura, cierre y arqueo) y la devolución de dinero
  corresponden a la fase 4 y conciliarán los pagos de esta fase sin duplicarlos.
- **Anulación total.** No hay devoluciones parciales de una venta. Para devolver parte de lo vendido se
  anula la venta y se registra una nueva.
- **Precio fijo para productos; editable en servicios.** El precio de un producto es el vigente del
  catálogo. En un servicio el precio se puede ajustar, y la línea guarda también el precio de
  catálogo. Un producto o servicio sin precio vigente no se puede cobrar: aparece como «Precio a
  definir».
- **Descuento autorizado.** Lo aplica el único usuario (administrador) con un motivo obligatorio, y se
  reparte entre las líneas. No hay límite de porcentaje porque no existe una regla de origen que lo
  fije.
- **Costo pendiente.** Sin costo verificable no se valora la existencia ni se calcula la ganancia. Los
  reportes muestran «Pendiente», nunca un cero ficticio.
- **Stock mínimo por artículo** (campo del catálogo). La alerta «Por reponer o agotados» lo usa en
  todos los almacenes.
- **Comprobante interno.** No es factura fiscal. La facturación fiscal no forma parte del alcance
  aprobado.
- **Lotes y vencimientos.** Solo en la base de datos (FEFO), por indicación del cliente. La interfaz se
  podrá ampliar cuando se necesite.
- **Exportación a Excel.** Se genera en el navegador con `exceljs`, que se carga solo al exportar.
  Para PDF se usa «Imprimir o PDF» del navegador.
- **«Registrar un gasto».** Es parte del criterio de éxito del cliente, pero corresponde a la fase 4
  (compras, gastos y caja). No se implementa en esta fase.

## Pruebas (local, datos ficticios)

| Conjunto | Comando | Resultado |
| --- | --- | --- |
| Tipos, lint y formato | `npm run typecheck`, `npm run lint`, `npm run format:check` | ✓ |
| Unitarias (Vitest) | `npm test` | 26 archivos, 162 pruebas ✓ |
| SQL (PostgreSQL local) | `npm run test:db` | Incluye `test_ventas_inventario` además de los conjuntos anteriores y el contrato del importador ✓ |
| Integración (Supabase local en Docker) | `npm run test:supabase` | 4 archivos, 66 pruebas ✓ (dos ejecuciones completas consecutivas) |
| Extremo a extremo y accesibilidad (Playwright + axe) | `npm run test:e2e` | 121 ✓ y 2 omitidas por diseño (atajos de teclado en teléfono), en escritorio 1440×900, tablet 820×1180 y teléfono Pixel 7 |

Pruebas de integración de la fase 3 (`tests/integration/ventas.int.test.ts`), contra la pila real de
Supabase:

- **Concurrencia.** 8 ventas simultáneas compiten por 5 unidades: se confirman exactamente 5 y la
  existencia termina en 0, nunca negativa. Dos anulaciones simultáneas producen una sola reversión.
- **Idempotencia.** Un doble clic con el mismo identificador devuelve la misma venta y el mismo
  número. El mismo identificador con otro contenido se rechaza.
- **Reversión.** Si falla una línea (por ejemplo, por existencia insuficiente), no queda venta, número,
  pago, movimiento ni comisión.
- **Pagos mixtos y precio congelado.** Un cambio posterior de precio no altera la venta.
- **Inventario.** Se prueban la transferencia atómica, el kárdex con saldo, el motivo obligatorio y el
  ajuste por conteo.
- **Reportes.** Los totales de ventas, pagos y comisiones cuadran con el detalle.
- **Seguridad.** Sin sesión o con un usuario no autorizado no se lee ni se escribe. No se puede
  escribir directamente en las tablas. Los catálogos y precios existentes se conservan.

Las pruebas SQL (`supabase/tests/test_ventas_inventario.sql`) cubren:

- costo promedio y costo pendiente;
- FEFO;
- inmutabilidad;
- numeración sin saltos tras una reversión;
- comisiones con regla vigente, sin regla y con reversa;
- restricciones de tipo de almacén;
- permisos.

Las pruebas de extremo a extremo (`tests/e2e/ventas.spec.ts`) recorren estos flujos:

- venta con descuento, cambio y comprobante;
- cobro de cita con pago combinado y referencia obligatoria;
- anulación desde el historial con reposición del inventario;
- entrada, salida (incluida la de existencia insuficiente), ajuste y kárdex;
- reportes con descarga de Excel.

Se ejecutan en los tres tamaños, sin desbordes horizontales y con verificación de accesibilidad.

Capturas en `docs/evidencia/fase-3/`, en escritorio, tablet y teléfono, todas sin errores de consola:

| N.º | Pantalla |
| --- | --- |
| 01 | Cobrar, vacío |
| 02 | Carrito listo para cobrar |
| 03 | Comprobante |
| 04 | Ventas realizadas |
| 05 | Inventario |
| 06 | Registrar entrada |
| 07 | Kárdex |
| 08 | Reporte de ventas |
| 09 | Reporte de inventario |
| 10 | Reporte de comisiones |

## Riesgos

- **Migraciones no aplicadas en la nube.** La aplicación publicada fallará en Ventas, Inventario y
  Reportes hasta que se apliquen las tres migraciones nuevas. Deben aplicarse antes de desplegar esta
  versión.
- **Existencias en cero al arrancar.** No hay existencias precargadas, porque no se inventan. Hasta que
  se registre el conteo inicial, los productos aparecen como «Sin conteo» y no se pueden vender.
- **Costos incompletos.** Mientras no se registren costos de compra, la valoración y la ganancia
  aparecerán como «Pendiente».
- **Comprobante impreso.** Depende del diálogo de impresión del navegador. No se probó con una
  impresora térmica real.
- **Sin modo sin conexión para ventas.** Un cobro requiere conexión, por diseño (PLAN: sin
  transacciones offline sin reconciliación).

## Pendientes y decisiones del propietario

1. **Aplicar a la nube**, solo con autorización, las tres migraciones nuevas
   (`20261222000100_inventario`, `20261222000200_ventas`, `20261222000300_reportes`), con el flujo
   manual `supabase-nube.yml`: primero `verificar` y luego `aplicar-migraciones`. En total el proyecto
   quedaría con doce migraciones.
2. **Conteo inicial.** El personal registra con «Entrada → Existencia inicial (conteo)» la cantidad
   física de cada producto e insumo y, si se conoce, su costo de compra.
3. **Regla de comisión de «equipo».** Confirmar la base y los beneficiarios para poder devengarla.
4. **Crédito y abonos a clientes.** Confirmar si se necesitan. Si se necesitan, se implementarían junto
   con la caja (fase 4).
5. **Límite de descuento.** Confirmar si existe un tope o si basta el motivo obligatorio.
6. **Gastos y caja.** Corresponden a la fase 4. El criterio «registrar un gasto» se cumplirá allí.
7. **Validación posterior a la fusión.** Después de aplicar a la nube, hacer una prueba manual con
   datos ficticios: una venta, su anulación, una entrada y un ajuste. Los datos de prueba se corrigen
   con contramovimientos.
