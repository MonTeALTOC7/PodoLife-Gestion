# Podo Life Gestión — Plan maestro de desarrollo V1.0

## Objetivo

Aplicación administrativa para una clínica podológica: desde la agenda y atención hasta ventas, compras, caja, inventario, comisiones y planilla. Una operación se registra una vez y genera los movimientos asociados. Diseño original, con prioridad de escritorio, responsive para tablet y teléfono. Utilizar exclusivamente el logo oficial aportado por el propietario; no recrearlo ni utilizar la marca del Excel histórico.

## Base tecnológica

React + TypeScript + Vite; Tailwind CSS; TanStack Query; PWA; Supabase PostgreSQL, Auth, Storage y Realtime; GitHub Actions para typecheck, lint, pruebas, build y publicación aprobada; Vitest y Playwright. Sin Cloudflare. GitHub Pages es una opción para la interfaz estática solo si su uso administrativo interno es compatible con los términos de GitHub; no incorporar pasarela de pago ni tratarlo como servidor de backend. Si no es compatible, proponer alternativa sin Cloudflare antes de producir. Usar rutas compatibles con despliegue en subruta, manifest e iconos adecuados, HTTPS y gestión cuidadosa de caché; no almacenar datos clínicos sensibles en caché pública.

## Datos de arranque

Fuente: Excel histórico de cinco hojas (CITAS JUNIO, CONTROL DE GASTOS, PRODUCTOS VENTA, PLANILLA, INVENTARIO PODOLOGIA), período 15–29 de junio de 2026. No versionar el Excel ni publicar datos personales reales. El proceso de configuración privada automatizado extrae y crea productos, suministros, servicios, personal, salarios y reglas de comisión directamente en la base independiente. Cargar una sola vez con identificadores estables y reconciliación; nunca restaurar valores antiguos sobre ediciones nuevas. No cargar citas, pacientes, cobros, ventas, gastos, pagos, saldos de inventario ni planillas históricas. Existencia inicial por conteo y movimiento documentado. Todos los datos se pueden editar, agregar y desactivar; eliminar solo registros sin dependencias.

Catálogo de referencia monetaria NIO: yodo 160; benzatol 250; urea 300; triple antibiótico 150; crema hidratante 200; spray pequeño 110; talco 150; crema de sebo precio indicado 920, fórmula alternativa 300: pendiente de confirmación. Servicios observados: podología 420–700 (580 frecuente), manicura/pedicura 150 y 600, esmaltado gel 150 y 360, masajes 800. No inferir que importes observados representan tarifas únicas o definitivas. Insumos: acetona, guantes M y S, mascarillas, crema lubricante, lidocaína, limas cilíndricas y podadiscos, triple antibiótico para uso, removedor gel, algodón, papel toalla y yodo litro. Diferenciar producto comercial del suministro clínico.

Planilla: salario mensual/día, días trabajados, salario devengado, comisión, extras, bruto, adelantos, préstamos, deducciones, neto y pago. La fuente utiliza divisor 30, comisiones de servicios variables, productos 20% y una regla adicional de equipo del 4%; validar excepciones y base salarial faltante, sin fijar los porcentajes en el código. Las reglas laborales, fiscales y de seguridad social aplicables se validan antes de automatizarlas.

## UX y navegación

Marca propuesta: azul profundo #102C40, turquesa #08A6AA, verde #58AA73 y fondo #F4F8F8, derivados del logo. Menú lateral PC; navegación adaptable tablet/móvil; búsqueda, filtros, atajos, tablas legibles, estado de conexión y feedback de guardado. Dashboard real sin numeración decorativa ni cifras inventadas. Acciones rápidas: nueva cita, nuevo cobro, compra, gasto, entrada de inventario. Diseño funcional clínico, no clon visual de Treinta.

## Módulos y flujos

| Módulo | Funcionalidades esenciales |
|---|---|
| Inicio | Indicadores reales del día: agenda, atenciones, ventas/cobros, gastos, stock bajo, comisiones; filtros de período |
| Agenda | Calendario diario/semanal/mensual, columnas por técnico, duración de servicios, jornadas y descansos, disponibilidad, conflicto de horario, reprogramación, cancelación, ausencias, recordatorios |
| Pacientes | Registro único, búsqueda, contactos, historial de citas/servicios/ventas, seguimiento; expediente clínico y fotos privados como ampliación |
| Servicios | Categorías, catálogo, duración, tarifas versionadas, personal habilitado, insumos asociados, estado |
| Ventas | Servicio/producto directo o desde cita, descuento autorizado, pagos parciales/mixtos, crédito/abonos, comprobante interno y anulación |
| Inventario | SKU/unidades, almacenes configurables, entradas, venta, consumo, traslados, devolución, ajuste y apertura; kardex, mínimos, lotes/vencimiento, conteo físico, costo promedio sujeto a aprobación |
| Compras | Proveedores, pedidos/recepción, líneas y costos, contado/crédito, facturas, pagos pendientes; ingreso al almacén una vez |
| Gastos | Categorías, conceptos, fecha, monto, comprobantes y pagos; no duplicar compra o adelanto |
| Caja | Apertura/cierre, medios de pago, cobros, pagos, arqueos y diferencias; separar ingresos devengados del efectivo |
| Personal | Empleados/técnicos, horarios, especialidades, contratos/salarios, asistencia; altas y bajas |
| Planilla | Períodos, salario, extras, comisiones configurables, adelantos, préstamos, deducciones, aprobación y pago; historial y comprobantes |
| Reportes | Servicios/ventas por técnico y período, caja, compras/gastos, kardex, cuentas por cobrar/pagar, planilla, rentabilidad solo si costos completos, exportaciones PDF/Excel |
| Configuración | Administrador inicial, marca, sucursales, medios de pago, reglas, catálogos, datos de respaldo |

Flujo de consulta: recepción → cita programada → confirmada → recibida/en atención → finalizada → cobro separado. Alternativas: cancelación, ausencia, reprogramación. Al finalizar visita, registrar servicios/insumos realmente utilizados, historial y próxima cita opcional. Al confirmar venta, registrar productos, pagos, salidas, comisiones aplicables y comprobante en una transacción. Una venta de producto puede existir sin cita.

Flujo de compra: proveedor → compra → recepción/entrada de stock → pago o cuenta por pagar. Flujo de gasto: concepto → registro → pago. Planilla: período → devengados y comisiones → aplicar adelantos/préstamos una sola vez → aprobar → pagar → comprobante. No duplicar movimientos ni borrar operaciones contabilizadas; reversión documentada.

Notificaciones: internas primero; recordatorios configurables (ejemplo 24 h/2 h), cola duradera, reintentos con idempotencia, evitar recordatorios de citas canceladas/reprogramadas; WhatsApp manual preparado al inicio, automatización oficial solo tras configuración y aprobación.

## Integridad de datos

PostgreSQL con claves estables, relaciones, constraints, moneda NIO usando numeric, zona horaria America/Managua, precios y comisiones históricos congelados por línea. Registro de movimientos no sobrescribible; stock = entradas - salidas. Prevención de dobles ventas y conflictos de técnicos incluso concurrentes mediante transacciones/RPC y reglas de BD. RLS y Auth para que el administrador autorizado sea único acceso operativo; sin acceso anónimo a datos. Archivos privados, URLs temporales cuando necesario. Backups periódicos y verificación de restauración. Online-first; sin transacciones offline mientras no exista reconciliación demostrada.

## Fases y criterios de aceptación

1. Fundación: identidad, navegación responsive desktop-first, páginas funcionales con estados vacíos y datos ficticios únicamente en QA, configuración inicial, esquema base, autenticar administrador. Verificar build, navegar todos los módulos y ver que el logo oficial se conserva.
2. Agenda/pacientes/servicios: alta y edición, disponibilidad, estados, conflictos horarias, agenda por técnico, recordatorios internos, historial.
3. Ventas/inventarios: precio congelado, transacción atómica, kardex, consumo versus venta, reversión, bloqueo de venta sin stock, idempotencia y ventas simultáneas.
4. Compras/gastos/caja: compras al crédito/contado, pagos parciales, cierre/arqueo, conciliación sin duplicación.
5. Personal/planilla: comisiones por regla y período, adelantos y préstamos sin duplicación, cálculo, aprobación, pago; validar con casos de ejemplo de la fuente.
6. Reportes/notificaciones: filtros y exportaciones verificadas, cola de avisos, indicadores derivados de datos reales.
7. Puesta en producción: migraciones y carga inicial automatizadas, revisión de permisos, backups, pruebas de dos dispositivos y reconciliación. Sin ventas/citas históricas. Activar despliegue solo después de autorización y éxito en QA.

## Primer mandato para Claude Code

Implementar la fase 1, empezando por la UX operativa y arquitectura de base. Leer la fuente privada aprobada cuando esté disponible, preparar el importador y parametrización sin cargar datos reales durante pruebas. Diseñar estados vacíos útiles y navegación real. No resolver una ambigüedad con datos inventados ni esconder errores con mocks. Crear rama de implementación desde la rama oficial vigente tras aprobación; incluir pruebas de escritorio, tablet y teléfono, accesibilidad y errores de datos. Al terminar, abrir PR con archivos, decisiones, capturas o evidencia de navegabilidad, pruebas y pendientes de configuración externa. No activar producción ni contratar servicios.
