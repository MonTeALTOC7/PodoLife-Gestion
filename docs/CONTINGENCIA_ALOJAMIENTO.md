# Contingencia de alojamiento: Cloudflare Pages (plan gratuito)

**Solo plan. No se creó ninguna cuenta ni proyecto, no se desplegó nada.**

> **Requiere una decisión previa del propietario:** `AGENTS.md` y `docs/PLAN_MAESTRO.md` dicen «No utilizar
> Cloudflare». Activar este plan exige que Carlos cambie esa regla por escrito.

## Cuándo usarlo

Solo si Netlify pausa el sitio (créditos agotados) o deja de ofrecer un plan gratuito, y la clínica no puede
esperar al ciclo siguiente. Los datos no se mueven: Supabase sigue siendo la única fuente.

## Límites consultados (diciembre de 2026)

| | Cloudflare Pages gratuito | Netlify gratuito (actual) |
| --- | --- | --- |
| Publicaciones | 500 construcciones al mes | 15 créditos cada una, de 300 |
| Archivos | 20,000 por sitio, 25 MiB cada uno | — |
| Tráfico | la página de límites no fija un tope | 20 créditos por GB; 2 por 10,000 solicitudes |
| Al agotarse | — | todos los sitios se pausan |

La aplicación compilada pesa unos 3 MB: cabe de sobra.

Fuentes: <https://developers.cloudflare.com/pages/platform/limits/>,
<https://developers.cloudflare.com/pages/configuration/serving-pages/>,
<https://docs.netlify.com/manage/accounts-and-billing/billing/billing-for-credit-based-plans/how-credits-work/>.
Las páginas leídas no dicen si Cloudflare pide un medio de pago para el plan gratuito: si lo pidiera,
**detenerse** (regla de costo cero).

## Pasos (unos 30 a 60 minutos, por soporte)

1. Construir desde `main`, con las dos variables públicas (`VITE_SUPABASE_URL` y
   `VITE_SUPABASE_PUBLISHABLE_KEY`): `npm ci` y `npm run build`.
2. Añadir `dist/_headers` con las mismas cabeceras de `netlify.toml` (política de contenido, `X-Frame-Options`,
   HSTS y caché). Sin esto el sitio quedaría menos protegido.
3. No añadir `404.html`: así Pages devuelve `index.html` en cualquier ruta.
4. Subir `dist/` por carga directa (`npx wrangler pages deploy dist`), sin conectar el repositorio.
5. En Supabase → Authentication → URL, añadir la dirección nueva (la recuperación de contraseña depende de
   ella) y actualizar la variable `PODOLIFE_SITE_URL` de GitHub.
6. Probar ingreso, caja, una venta de consulta e impresión antes de avisar a la clínica.
7. En cada equipo, abrir la dirección nueva y **volver a instalar** la aplicación (la instalada apunta a la
   dirección anterior).

## Lo que no se traslada

La función de Netlify que despierta al vigía de respaldos (`netlify/functions/vigia-respaldo.ts`). Los
horarios de GitHub Actions siguen activos, pero se retrasan: revisar a diario que haya copia del día.

## Volver

Cuando Netlify se reactive: publicar allí, restaurar la dirección en Supabase y en `PODOLIFE_SITE_URL`, y
reinstalar en los equipos.
