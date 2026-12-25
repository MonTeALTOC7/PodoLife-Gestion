# Aceptación final

Estado al 24 de diciembre de 2026 (Managua). Versión publicada: `03ba62c`.

- **Producción:** comprobado en el sitio o la base reales.
- **Entorno de pruebas:** comprobado con datos ficticios sobre el mismo código (pruebas SQL, integración con
  Supabase local y navegador en escritorio, tablet y teléfono, todas en verde en `main`). Los 39 archivos
  publicados son idénticos a los que genera ese código.
- **Pendiente:** requiere una sesión en producción.

## Plataforma

| Control | Producción |
| --- | --- |
| Sitio, HTTPS, cabeceras, instalación | Comprobado |
| Sin sesión no se leen datos | Comprobado (cinco tablas) |
| Migraciones | Aplicadas, ninguna pendiente |
| Respaldo cifrado y restaurado | Comprobado: 85 tablas, 280 filas idénticas, antes de la migración |
| Respaldo automático del día siguiente | Pendiente: 25 de diciembre |
| Costo | US$0; una sola construcción de Netlify para esta versión |

## Módulos

| Módulo | Entorno de pruebas | Falta comprobar en producción |
| --- | --- | --- |
| Agenda | Citas, choques de horario, reprogramar, finalizar, recordatorios | Crear y finalizar una cita |
| Expediente y seguimiento | Notas clínicas, historial, próxima cita, acceso por perfil | Abrir una ficha y leer su historial |
| Ventas y comprobantes | Cobro mixto, descuento, anulación, comprobante | Una venta y su anulación; imprimir |
| Caja y arqueos | Fondos insuficientes, conteo, cierre normal y excepcional | Abrir, arquear y cerrar |
| Compras y gastos | Pago total, parcial, anulación, proveedores | Registrar y anular un gasto |
| Inventario | Entradas, salidas, conteo, costo promedio, lotes | Diagnóstico y conteo físico real |
| Planilla | Días, comisiones, extras, adelantos, INSS/IR manual, pagos | Calcular sin aprobar |
| Reportes | Conciliación, PDF, Excel | Abrir el reporte gerencial |
| Permisos | Tres perfiles, accesos denegados, desactivación | Ingresar con cada perfil |
| Alta de usuarios | Función en un archivo: tres perfiles, rechazo y desactivación | Publicar la función |

## Pasos en Supabase (con la sesión del propietario)

1. **Diagnóstico** (solo lectura): SQL Editor → pegar `scripts/entrega/1-diagnostico.sql` → Run. Las filas
   «REVISAR» indican qué atender. No muestra nombres ni importes.
2. **Alta de usuarios:** generar el archivo con `scripts/entrega/funcion-unica.sh`. Edge Functions → Deploy a
   new function → Via Editor → nombre `admin-usuarios` → pegar → Deploy. Después, en la configuración de la
   función, desactivar la verificación de JWT: la función verifica por su cuenta la sesión y el permiso.
   Alternativa sin función: Authentication → Users → Add user (con «Auto Confirm User») y, en la aplicación,
   Configuración → Usuarios y permisos → «Cuenta existente».
3. **Existencias de prueba:** `2-existencias-lista.sql` muestra la propuesta. `3-existencias-carga.sql` no hace
   nada hasta escribir la cantidad autorizada. Omite insumos con existencia y los controlados por lote.
4. **Limpieza:** [LIMPIEZA_SELECTIVA.md](../LIMPIEZA_SELECTIVA.md). Las existencias de prueba se quitan antes
   del conteo real, seleccionando sus documentos de inventario.

## Orden recomendado

Diagnóstico → usuarios → existencias de prueba (si se autorizan) → recorrido de prueba → limpieza autorizada →
conteo físico real → entrega con la [guía de uso](GUIA_DE_USO.pdf).
