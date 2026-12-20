# Logo oficial

La aplicación usa **solo** el logo oficial aportado por el propietario de Podo Life. No se recrea,
redibuja ni aproxima. Mientras no se incorpore, se muestra el nombre comercial en texto.

**Estado**: incorporado (commit 5cf7646). `podolife-logo.webp` (1200 × 1200) e iconos 192 / 512 /
maskable 512 coinciden con las huellas de `origen.json`. Al ser una marca cuadrada, la interfaz lo
muestra a 44 px en la barra lateral y el menú móvil, y a 96–112 px en la pantalla de ingreso.

## Incorporación (formato WebP)

1. Guardar la imagen original recibida del propietario **fuera del repositorio** o en `private/`
   (carpeta ignorada por Git), por ejemplo `private/logo-original.png`. Se admite PNG, JPG, WebP o SVG;
   preferir la de mayor resolución y con fondo transparente.
2. Ejecutar:

   ```bash
   node scripts/brand/prepare-logo.ts private/logo-original.png
   ```

   El script:
   - genera `public/brand/podolife-logo.webp` (sin recorte, sin deformación ni cambio de color; solo
     reduce a 1200 px como máximo y conserva la transparencia; sin pérdida si el original es PNG/SVG);
   - reemplaza los iconos PWA provisionales de `public/icons/` (192, 512 y «maskable» 512) con el logo
     completo, centrado y proporcional sobre fondo blanco (`--fondo #RRGGBB` para otro color de marca);
   - registra en `public/brand/origen.json` la huella SHA-256 del original y de cada archivo generado.

3. Revisar visualmente los archivos generados y compilar (`npm run build`). La aplicación detecta
   `podolife-logo.webp` al compilar (también admite `.svg` o `.png`) y lo muestra en la barra lateral,
   el menú móvil y la pantalla de ingreso. Sobre fondos oscuros se presenta en una placa blanca para
   conservar sus colores originales.

4. Versionar solo los derivados (`podolife-logo.webp`, `origen.json`, `public/icons/*.png`), nunca el original.

Identidad gráfica de la interfaz: azul oscuro, turquesa, verde y blanco (tokens en `src/styles.css`).
