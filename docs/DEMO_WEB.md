# Demo web (QA, datos ficticios)

Demostración navegable para que el propietario pruebe la aplicación desde cualquier computadora o
teléfono, sin iniciar sesión en ChatGPT, Claude ni GitHub.

| Aspecto | Valor |
| --- | --- |
| Alojamiento | GitHub Pages (gratuito, parte del repositorio público). No se usa Cloudflare (AGENTS.md) |
| Dirección esperada | `https://montealtoc7.github.io/PodoLife-Gestion/` (solo existe después de publicar) |
| Acceso | Correo `admin@qa.podolife.test` · contraseña `qa-podolife` (ficticias, solo para la demo) |
| Datos | Ficticios, en la pestaña del navegador: se reinician al cerrarla y no se comparten entre dispositivos |
| Supabase | Sin conexión: el paquete QA no contiene la URL, la clave ni el cliente de Supabase; el flujo falla si aparecen |

## Cómo se publica (requiere autorización)

1. Una sola vez: en GitHub, **Settings → Pages → Build and deployment → Source: GitHub Actions**.
2. Fusionar en `main` el PR que agrega `.github/workflows/demo-pages.yml` (GitHub solo ofrece
   «Run workflow» para flujos que están en la rama principal).
3. **Actions → «Demo web (QA, datos ficticios)» → Run workflow**. El campo `ref` indica qué rama se
   publica (por defecto, la de la fase 3). Al terminar, el resumen muestra la URL.

Cada nueva publicación es manual. Para retirar la demo: Settings → Pages → Unpublish site.

## Uso

- Escenarios: agregar `?qa=demo` (datos de ejemplo, restablece), `?qa=vacio` o `?qa=error` a la URL.
- Los cambios hechos en la demo solo duran mientras la pestaña esté abierta.
- Se puede instalar desde Chrome o Edge (icono de instalar en la barra de direcciones) o, en el
  teléfono, con «Agregar a la pantalla de inicio».
