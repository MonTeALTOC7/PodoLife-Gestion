# Entrega comercial: publicación y lista de comprobación

Nada de esto se ha ejecutado en producción. Cada paso de la sección 2 requiere autorización de Carlos.

## 1. Urgente: respaldos

Desde el 24 de diciembre a las 07:51 UTC el respaldo diario falla al verificar la restauración (la regla de
cierre de caja rechazaba los cierres históricos). La corrección está en este PR
(`scripts/respaldo/verificar-restauracion.sh`) y toca solo scripts, pruebas y documentación.

Opciones, de la más rápida a la más lenta:

1. Ejecutar «Respaldo de la base de datos» desde la rama del PR (solo lee producción; deja una copia cifrada).
2. Llevar el commit del respaldo a `main` en un PR aparte: no publica el sitio ni consume créditos.
3. Esperar a la publicación completa (el respaldo previo a la migración ya usará la corrección).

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
- **Usuarios desde la aplicación:** falta un token de Supabase con permiso de Edge Functions en
  `SUPABASE_ACCESS_TOKEN`; después, `publicar-funciones`.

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

- Respaldos (sección 1) hasta que la corrección llegue a `main`.
- `admin-usuarios` sin publicar.
- INSS, IR y descuentos por faltas: manuales, sin reglas legales confirmadas.
- No se pudo inspeccionar la base de producción desde el desarrollo: comprobar allí que haya una sola
  sucursal y un solo almacén activos antes de publicar.
- Si CJ-000002 sigue abierta, al contarla pedirá el cierre excepcional.
- Netlify: al agotar los créditos el sitio se pausa; contingencia en
  [CONTINGENCIA_ALOJAMIENTO.md](CONTINGENCIA_ALOJAMIENTO.md) (requiere cambiar la regla «sin Cloudflare»).
- Supabase gratuito no tiene respaldos propios y se pausa tras una semana sin uso.
- Productos con lotes: la carga de prueba los omite.
