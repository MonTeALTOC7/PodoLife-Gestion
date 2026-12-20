# Podo Life — Decisiones de arranque y requisitos operativos V1.1

## Decisión de arquitectura

El Excel histórico se usa una sola vez como fuente de arranque. La base operativa es Supabase. No se publica el libro, un payload de datos reales ni credenciales en GitHub. No se crea una pantalla que obligue al propietario a subir el Excel. El documento privado, generado y validado por Codex desde la fuente original, respeta el contrato `admin_import_catalog(jsonb)` de la fase 1. La precarga se ejecuta directamente contra el proyecto oficial, por un canal administrativo. No es necesaria otra ronda de rediseño del extractor genérico.

Resultado reconciliado: 8 productos comerciales con 8 precios, 13 insumos clínicos, 4 servicios y 4 referencias de precio, 4 empleados con 3 bases salariales registradas, 6 reglas de comisión (5 activas, 1 propuesta inactiva). Sin citas, cobros, ventas, gastos, saldos ni pagos históricos. No hay precios o salarios personales en este documento.

- Precios comerciales: precedencia de los valores unitarios explícitos repetidos en las cuatro cabeceras originales; fórmulas históricas inconsistentes no invalidan el resto del catálogo. Un precio con discrepancia queda precargado con el de cabecera y señalado para revisión.
- Tarifas: referencias editables basadas en importes individuales observados, con marca de provisionalidad. Si existieron varios importes, se conserva la evidencia y no se presume tarifa oficial; confirmar el importe al cobrar. Duraciones no registradas quedan pendientes, sin bloquear el resto de la aplicación.
- Salario faltante: null, nunca cero. Regla de comisión individual por empleado y vigencia, más regla general de productos. Comisión de equipo inactiva hasta confirmar base de cálculo, exclusiones y beneficiarios.
- Insumos y mercancías: entidades independientes aun si comparten descripción. Unidades según presentación explícita, o unidad de presentación editable. Existencia inicial por conteo físico y movimiento de apertura, nunca por inferencia de saldos antiguos.
- Catálogos: crear, editar, desactivar/reactivar y eliminar cuando no hay dependencias. Precio, salario y comisión tienen vigencia. Los comprobantes y transacciones finalizados guardan sus valores históricos; nunca se recalculan por una edición posterior.

## Flujos operativos objetivo

1. Agenda: día/semana/mes, técnico, servicio, paciente, duración, estado, recordatorio configurable. Prevenir citas solapadas y conservar historial de reprogramación/cancelación. Al finalizar atención se registra servicio realizado, importe efectivo y consumos.
2. Venta/cobro: servicio y productos en un comprobante, descuentos autorizados, medios de pago mixtos, responsable, sucursal y caja. Cierre transaccional e idempotente con existencias y movimientos; evitar duplicados si se reintenta por mala conexión. Devoluciones/anulaciones mediante reversa identificable, no borrado silencioso.
3. Compras/gastos: proveedor, comprobante, concepto, fecha, costo, medio de pago, centro de costo/sucursal. Compra inventariable genera entrada y costo; gasto no inventariable no genera stock. Evitar doble conteo de una misma salida de caja.
4. Inventario: libro de movimientos por producto/insumo, almacén y sucursal. Apertura, compra, venta, consumo de atención, transferencia entrada/salida, devolución, ajuste justificado, merma, reversa. Transferencia atómica entre dos almacenes. Existencia calculada por movimientos; validación del stock disponible en servidor para ventas y salidas. Trazabilidad por usuario, fecha efectiva, fecha de creación, documento, motivo, antes/después. Gestión de lote/expiración cuando aplique. No alterar movimientos contabilizados.
5. Caja: apertura/arqueo/cierre, ingresos y egresos por medio de pago, diferencia entre efectivo esperado y contado, conciliación con transacciones registradas.
6. Planilla: periodos configurables, salarios por vigencia, días/retribución ordinaria, extras, comisión por operación elegible (no duplicar), anticipos, préstamos, otras deducciones, bruto, neto y pagos parciales/totales. Vista previa, revisión, aprobación, cierre inmutable y reversa/control de correcciones. No automatizar deducciones legales sin validar la normativa y los parámetros aplicables. Nunca descontar un adelanto dos veces.

## Centro de reportes — requisitos obligatorios

Diseño desktop-first, tablas con totales, búsqueda, filtros combinables, ordenamiento, comparación por período, división por sucursal/almacén y técnico. En móvil filtros colapsables y resumen legible. Todos los totales en córdobas NIO, zona horaria de clínica, períodos por fecha efectiva. Evitar dashboards con cifras inventadas o sumar stock de unidades incompatibles.

| Reporte | Contenido y conciliación |
|---|---|
| Ventas del día y periodo | bruto, descuentos, devoluciones, neto, costo vendible, margen cuando hay costo, cobrado vs pendiente, medios de pago, número de operaciones; por producto, servicio, técnico, sucursal, caja y día. |
| Ventas por producto | unidades, ingreso neto, costo y margen; distinguir precio de catálogo y precio efectivo de operación. |
| Existencias | saldos a fecha por producto, unidad, almacén y sucursal, mínimos, stock bajo, lotes/expiración; costo y valorización cuando la fuente lo permite (definir método de costeo). |
| Kardex / movimientos | fecha, producto, tipo, origen, destino, referencia, entradas, salidas, saldo acumulado, usuario; apertura + entradas - salidas = cierre; filtro de día/período y exportación. |
| Compras y gastos | categoría, proveedor, sucursal, concepto, monto, medio de pago, documento; separar inventariable de gasto directo. |
| Caja por día | apertura, cobros, depósitos/egresos, devoluciones, efectivo esperado/contado, diferencia y responsable. |
| Producción y citas | reservadas, atendidas, canceladas, no asistidas, ocupación, ingresos y servicios efectivamente realizados por técnico; no mezclar cita con venta confirmada. |
| Comisiones | operación de origen, cálculo y regla/rate vigentes, beneficiario, estado devengada/pagada/reversada, periodo y conciliación. |
| Planilla mensual y por periodo | trabajador, bases, días, ordinario, extras, comisiones, deducciones, adelantos, bruto, neto, pagado, saldo, estado; conciliación con comprobantes y caja. |
| Exportaciones | PDF profesional imprimible y XLSX/CSV descargable según reporte, filtros y moneda en encabezado, fecha/hora de generación; exportaciones solo de la información autorizada al usuario. |

## Comprobante de pago individual (slip)

Diseño propio de Podo Life; usar el logo oficial, no otro negocio ni datos reales de ejemplo. Generar PDF desde la planilla aprobada, también vista imprimible y opción de descarga. Encabezado: clínica/sucursal, número único de comprobante, periodo, fecha de pago, empleado/código interno, cargo, salario mensual y periodo. Tabla de conceptos: detalle, unidades/días cuando aplique, base/tarifa, ingreso (+), deducción (-), totales devengado/deducciones y neto. Sección de anticipos, préstamos, pago efectuado, pendiente si aplica, medio/referencia de pago y espacio de firma/recibí. Saldo de vacaciones solo si existe un módulo y regla validada; no inventar datos. El PDF permanece reproducible con los valores del cierre; no modificar documentos ya emitidos al cambiar catálogos.

## Aceptación y secuencia de desarrollo

- Cerrar fase 1 con migraciones revisadas, catálogo inicial precargado y prueba de permisos/autenticación/sincronización cloud. Mantener RLS, no incluir el payload real en build o QA ni en logs públicos.
- Claude desarrolla en ramas/PR posteriores: agenda/pacientes -> atención y venta/caja -> inventario/compras/gastos -> planilla/comisiones -> reportes y exportaciones, con reportes parciales desde cada módulo. Mantener el centro de reportes visible sin mostrar indicadores ficticios.
- Cada módulo exige pruebas de integridad (reintento, concurrencia, reversa, cambios de precios no retrospectivos), RLS, conciliación de totales, exportaciones y E2E desktop/tablet/móvil. El app no se considera listo para operación comercial por solo mostrar navegación o datos de catálogo.
- GitHub seguirá siendo repositorio y CI. GitHub Pages puede considerarse para una demostración de desarrollo; para uso comercial real verificar límites oficiales de alojamiento y elegir frontend estático compatible, sin Cloudflare, antes de publicar. La base y datos privados permanecen en Supabase.
