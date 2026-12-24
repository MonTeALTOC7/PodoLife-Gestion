# Puesta en producción

Netlify (plan gratuito) sirve la aplicación desde `main`; Supabase (proyecto `ahovrulqrbrsrwsflqfs`) guarda los datos. Costo: US$0.

Cada paso marcado con 🔒 requiere la autorización del propietario.

## Intervenciones del propietario (una sola vez, ~15 minutos)

1. **GitHub → Settings → Environments → `supabase-nube` → secreto `RESPALDO_FRASE`:** frase de 20 caracteres o más. Guárdela también fuera de GitHub: sin ella los respaldos no se pueden abrir.
2. **Netlify** (cuenta gratuita):
   - app.netlify.com → Add new site → Import from GitHub → `MonTeALTOC7/PodoLife-Gestion`, rama `main`. `netlify.toml` define la compilación, las rutas y las cabeceras.
   - Site configuration → Environment variables:
     - `VITE_SUPABASE_URL` = `https://ahovrulqrbrsrwsflqfs.supabase.co`
     - `VITE_SUPABASE_PUBLISHABLE_KEY` = la clave **publishable** (nunca la secreta).
   - Desactive Deploy Previews (Build & deploy → Deploy Previews: None).
   - Opcional: cambie el nombre del sitio (Site configuration → Change site name), por ejemplo `podolife`.
3. **GitHub → Settings → Variables → Actions:**
   - `PODOLIFE_SITE_URL` = la URL del sitio en Netlify, por ejemplo `https://podolife.netlify.app`;
   - `PODOLIFE_PUBLISHABLE_KEY` = la misma clave publishable.

## Puesta en marcha 🔒 (cada paso con autorización expresa)

1. **Fusionar** el PR #5 y luego el PR #7 en `main`. Netlify publica `main` sola. Las pantallas de ventas, caja, compras y planilla funcionan en cuanto se aplica el paso 2.
2. Actions → «Supabase en la nube» → **`aplicar-migraciones`**, con `confirmar` = `ahovrulqrbrsrwsflqfs`. Este paso:
   - hace primero un respaldo cifrado y lo restaura en una base aislada para verificarlo; si algo falla, no se migra;
   - aplica las 5 migraciones, cada una en una transacción.
3. Mismo flujo → **`configurar-auth`**: fija la URL del sitio y el destino de recuperación. El registro público sigue desactivado.
4. Actions → **«Verificar producción»** (con «recuperación» marcado una vez). Comprueba, sin crear datos:
   - HTTPS, cabeceras y PWA;
   - RLS sin sesión y rechazo de una contraseña incorrecta;
   - ingreso real y sesión persistente;
   - catálogos precargados (solo conteos);
   - sincronización en tiempo real entre dos sesiones.
   - Sin los secretos `PODOLIFE_ADMIN_EMAIL`/`PODOLIFE_ADMIN_PASSWORD` solo corre las comprobaciones públicas (sitio, cabeceras, PWA, RLS sin sesión) y marca las demás como omitidas.

## Costo cero en Netlify (plan gratuito: 300 créditos al mes, límite estricto)

Al agotarse los créditos, Netlify **pausa el sitio** hasta el siguiente ciclo: el plan gratuito no permite comprar más. Avisa por correo al 50 %, 75 % y 100 %.

| Concepto | Créditos | Uso normal estimado de la clínica (1 sucursal, 2–4 equipos) |
|---|---|---|
| Publicación de producción (cada fusión a `main` que construye) | 15 c/u | 1–2 al mes → 15–30 |
| Vistas previas de PR y ramas | 0 | 0 |
| Peticiones web | 2 por 10 000 | ~15 000/mes (aperturas de la app, `index.html`, `sw.js`) → ~3 |
| Ancho de banda | 20 por GB | ~0,7 MB por equipo y actualización + revalidaciones → < 0,1 GB → ≤ 2 |
| Función programada del vigía (cada 3 h) | 10 por GB-hora | ~240 ejecuciones de < 1 s → < 1 |
| **Total estimado** | | **≈ 20–40 créditos/mes (7–13 %)** |

Los datos de la clínica viajan directo entre el navegador y Supabase: no pasan por Netlify ni consumen sus créditos.

Controles:

- **Build omitido sin cambios del sitio:** `scripts/netlify/omitir-build.sh` (en `netlify.toml`, `[build] ignore`) no construye ni publica cuando solo cambian documentación, pruebas, `supabase/`, `scripts/`, `.github/` o archivos `.md`. Ante la duda, construye.
- **Publicaciones agrupadas:** fusionar a `main` solo versiones completas y probadas; las correcciones pequeñas se acumulan en un PR. Las vistas previas no cuestan créditos.
- **Caché PWA más liviana:** no se precargan la librería de Excel ni las tipografías de alfabetos que la clínica no usa; se descargan solo si se necesitan. Cada actualización baja de ~1,1 MB a ~0,7 MB por equipo.
- **Margen:** con 300 créditos caben hasta 19 publicaciones al mes; el uso normal deja más de 85 % libre.

**Contingencia gratuita (no activada):** GitHub Pages del mismo repositorio. La configuración ya admite subruta (`BASE_PATH`, ver `demo-pages.yml`). Limitaciones: no permite cabeceras propias (CSP, `X-Frame-Options`), requiere copiar `index.html` a `404.html` para las rutas de la SPA, no tiene funciones programadas, exige agregar la nueva URL en la autenticación de Supabase, y sus condiciones de uso restringen sitios orientados a comercio o software como servicio, por lo que solo sirve como respaldo temporal. Cloudflare queda excluido por las reglas del proyecto.

## Tareas del propietario del repositorio (no de la clínica)

1. **Reloj del vigía:** GitHub → Settings → Developer settings → Fine-grained tokens → nuevo token, solo el repositorio `PodoLife-Gestion`, permiso «Actions: Read and write», vencimiento de hasta un año. Guardarlo en Netlify → Site configuration → Environment variables como `RESPALDO_GITHUB_TOKEN` (alcance «Functions») y volver a publicar el último despliegue. Comprobar en Netlify → Logs → Functions que `vigia-respaldo` registra «Vigía de respaldos solicitado.» y en Actions una ejecución `workflow_dispatch` del vigía. Renovar el token antes de que venza.
2. **Al entregar:** cambiar la contraseña del administrador desde la aplicación y borrar de GitHub los secretos `PODOLIFE_ADMIN_EMAIL` y `PODOLIFE_ADMIN_PASSWORD`. Los respaldos y la verificación pública siguen funcionando sin ellos.
3. **Opcional:** dar al token `SUPABASE_ACCESS_TOKEN` permiso de lectura de configuración para que «Diferencias de configuración» deje de mostrar advertencia. No afecta migraciones ni respaldos.
4. Mantener activas las notificaciones del repositorio para recibir la alerta de respaldo.
5. **Recomendado:** Settings → Branches → regla para `main`: exigir pull request y las cuatro verificaciones de la CI, sin force push ni borrado. Evita publicar por error un cambio sin pruebas.

## Primer día en la clínica

Abrir caja → cobrar una cita → registrar un gasto → revisar existencias → cerrar caja contando el efectivo. Desde otro dispositivo, abrir el sitio y confirmar que todo aparece sin recargar. Para instalar la aplicación: Chrome/Edge, icono de instalar; iPhone, Compartir → Agregar a inicio.

## Respaldos

- `Respaldo de la base de datos` guarda el esquema, los datos y los usuarios en un archivo cifrado con AES-256, después de restaurarlo en una base aislada y comprobar las filas de cada tabla. El archivo se conserva 30 días como artefacto de Actions y el resumen de cada ejecución muestra «Restauración verificada», tablas, filas y nombre del archivo.
- Se intenta cuatro veces al día (03:17, 07:47, 13:23 y 19:41 en Managua). El primer intento que encuentra el día sin copia la hace; los demás terminan en segundos sin duplicarla. A mano (`Run workflow`) siempre respalda; antes de aplicar migraciones también.
- `Vigía de respaldos` no depende de un único horario: corre cada 3 h, con cada cambio en `main` y al terminar la CI o un respaldo.
  - Si falta la copia de hoy, la lanza, salvo antes de las 04:00, con un respaldo en curso o con un intento en las 6 h anteriores.
  - Si el último respaldo falló o pasan más de 26 h sin copia verificada, abre la alerta «Alerta: respaldo de la base de datos» en Issues. GitHub la notifica por correo a quien vigila el repositorio, y se cierra sola cuando vuelve a haber copia.
  - Reactiva los flujos programados, que GitHub desactiva en repositorios públicos tras 60 días sin actividad.
  - En un pull request solo simula.
- **Reloj independiente (Netlify).** Hasta el 21-12-2026 GitHub no había ejecutado ningún horario (`schedule`) de este repositorio; el vigía solo corrió por cambios en `main` y al terminar la CI o un respaldo. Para no depender de esos horarios, la función programada gratuita `netlify/functions/vigia-respaldo.ts` despierta al vigía cada 3 h (minuto 13). Necesita la variable `RESPALDO_GITHUB_TOKEN` en Netlify (ver «Tareas del propietario»). Sin ella la función no hace nada y lo deja registrado en el log de funciones de Netlify.
- La clínica no tiene que hacer nada. Quien administra el repositorio debe tener activas las notificaciones de GitHub (Watch → All activity, que es lo predeterminado para el dueño).
- Restaurar: descargue el artefacto y ejecute `gpg -d respaldo.tar.gz.gpg | tar xz`. Cargue la copia en un proyecto vacío con el mismo script que la verifica: `scripts/respaldo/verificar-restauracion.sh <carpeta> <url-postgres>`. Cargar los `.sql` a mano falla si hay cierres de caja anteriores a los controles (el script retira las reglas `NOT VALID` mientras entran los datos y las repone).
- El plan gratuito de Supabase no incluye restauración a un punto en el tiempo, y Supabase pausa los proyectos gratuitos que pasan 7 días sin actividad. Que el respaldo diario evite esa pausa no está verificado: si el proyecto se pausa, se reactiva desde el panel de Supabase sin perder datos.

## Decisiones de alcance (fases 4–5)

- **Planilla:** no calcula INSS, IR ni préstamos. Las retenciones legales se escriben en «Otras deducciones» con su concepto. No hay reglas aprobadas en la fuente, así que no se inventan.
- **Planilla aprobada:** es definitiva. Solo se anula mientras no tenga pagos, y al anularla sus comisiones y adelantos vuelven a quedar pendientes.
- **Caja:** todo movimiento en efectivo (cobro, devolución, gasto, pago a proveedor, adelanto, pago de planilla) exige caja abierta en la sucursal y queda en su arqueo. Tarjeta y transferencia no la exigen.
- **Gastos:** la categoría es texto libre, con sugerencias tomadas de los gastos anteriores.
- **Compras al crédito:** quedan como cuentas por pagar y se saldan con abonos.
