# Entrega comercial: publicación y lista de comprobación

La sección 2 se ejecutó el 24 de diciembre hasta el paso 6 (PR #19, `03ba62c`). Estado y pendientes actuales:
[entrega/ACEPTACION_FINAL.md](entrega/ACEPTACION_FINAL.md).

## 1. Respaldos

Resuelto el 24 de diciembre con el PR #21, ya en `main`: la copia diaria vuelve a verificarse. Antes de cada
paso de producción, confirmar que haya una copia del día en verde y ninguna alerta abierta.

## 2. Orden de puesta en producción

| # | Paso | Cómo se comprueba | Si falla |
| --- | --- | --- | --- |
| 1 | Elegir momento sin atención (idealmente después del 27, ciclo nuevo de Netlify) y caja cerrada | Caja sin sesión abierta | Posponer |
| 2 | Netlify → fijar publicaciones (lock) | El panel muestra la publicación fijada | No fusionar |
| 3 | Fusionar el PR | `main` con los cuatro controles en verde | No continuar |
| 4 | Actions → Supabase nube → `aplicar-migraciones` desde `main` (respalda y verifica antes) | Ejecución en verde y copia `respaldo-*` | La migración es transaccional: nada queda a medias. Revisar el registro |
| 5 | Netlify → publicar la versión nueva y quitar el bloqueo | El sitio abre y se actualiza en cada equipo | Volver a publicar la anterior (funciona con la base nueva) |
| 6 | `verificar-produccion` | En verde | Revisar antes de atender |
| 7 | Prueba de humo: ingresar, abrir caja, cobrar, anular esa venta, arquear y cerrar | Caja cuadrada | Anotar y avisar a soporte |

La versión nueva **necesita** la migración: no publicar el sitio antes del paso 4.

Después, por separado y cada uno con su autorización:

- **Existencias de prueba:** `existencias-revisar`, luego `existencias-aplicar` (respalda antes);
  `existencias-retirar` las quita si no hubo otros movimientos.
- **Limpieza de registros de prueba:** [LIMPIEZA_SELECTIVA.md](LIMPIEZA_SELECTIVA.md), sobre una lista que
  Carlos marque.
- **Usuarios desde la aplicación:** hecho; la función ya está publicada.

## 3. Lista de entrega comercial

Marcar solo lo comprobado en producción.

- [ ] Datos de la clínica (nombre, dirección, teléfono, pie del comprobante) correctos.
- [ ] Una sucursal y un almacén activos; no aparecen selectores al cobrar.
- [ ] Medios de pago reales (efectivo, tarjeta, transferencias por banco).
- [ ] Precios de servicios y productos confirmados por la clínica; ninguno «a definir» entre los que se venden.
- [ ] Existencias contadas físicamente (no las de prueba) antes de operar.
- [ ] Salarios vigentes y comisiones confirmadas.
- [ ] Horarios de técnicos cargados.
- [ ] Un usuario por persona con su perfil; nadie comparte el de administrador.
- [ ] Registros de prueba limpiados o anulados.
- [ ] Respaldo del día en verde y sin alertas abiertas.
- [ ] Comprobante impreso en la impresora de la clínica.
- [ ] Aplicación instalada en la computadora, la tablet y el teléfono.
- [ ] La clínica sabe: abrir caja, cobrar, anular, arquear, agendar y a quién llamar.

## 4. Pendientes y riesgos

- `admin-usuarios`: publicada; Carlos confirmó el alta y el ingreso de un usuario de recepción.
- Permisos individuales: migración `20261227000100`; se aplica antes de publicar el sitio
  ([ACEPTACION_FINAL.md](entrega/ACEPTACION_FINAL.md)).
- INSS, IR y descuentos por faltas: manuales, sin reglas legales confirmadas.
- No se pudo inspeccionar la base de producción desde el desarrollo: comprobar allí que haya una sola
  sucursal y un solo almacén activos antes de publicar.
- Si CJ-000002 sigue abierta, al contarla pedirá el cierre excepcional.
- Netlify: al agotar los créditos el sitio se pausa; contingencia en
  [CONTINGENCIA_ALOJAMIENTO.md](CONTINGENCIA_ALOJAMIENTO.md) (requiere cambiar la regla «sin Cloudflare»).
- Supabase gratuito no tiene respaldos propios y se pausa tras una semana sin uso.
- Productos con lotes: la carga de prueba los omite.
