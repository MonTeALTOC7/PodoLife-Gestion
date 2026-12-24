/// <reference types="vitest/config" />
import { existsSync } from 'node:fs'
import { fileURLToPath, URL } from 'node:url'
import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'

// La ruta base se define en tiempo de build para admitir despliegue en subruta
// (por ejemplo GitHub Pages: BASE_PATH=/PodoLife-Gestion/). Por defecto, raíz.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const base = normalizeBase(env.BASE_PATH ?? '/')

  return {
    base,
    define: {
      // Logo oficial: solo se usa el archivo aportado por el propietario en public/brand/.
      __BRAND_LOGO_FILE__: JSON.stringify(findBrandLogo()),
    },
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'prompt',
        injectRegister: false,
        includeAssets: ['favicon.svg', 'icons/*.png', 'brand/*.{webp,svg,png}'],
        manifest: {
          name: 'Podo Life Gestión',
          short_name: 'Podo Life',
          description: 'Gestión administrativa de Podo Life Clínica Podológica.',
          lang: 'es-NI',
          start_url: base,
          scope: base,
          display: 'standalone',
          orientation: 'any',
          background_color: '#F4F8F8',
          theme_color: '#102C40',
          icons: [
            { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
            { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
            { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          ],
        },
        workbox: {
          // Solo se almacenan en caché los recursos estáticos de la aplicación.
          // Las respuestas de Supabase (datos operativos y clínicos) nunca se cachean.
          globPatterns: ['**/*.{js,css,html,svg,png,webp,woff2}'],
          // Menos descarga por dispositivo en cada actualización: la exportación a Excel y las
          // tipografías de alfabetos que no usa la clínica se descargan solo si se necesitan.
          globIgnores: ['**/exceljs*.js', '**/*-{cyrillic,cyrillic-ext,greek,greek-ext,vietnamese,latin-ext}-*.woff2'],
          navigateFallback: 'index.html',
          navigateFallbackDenylist: [/^\/auth\//, /^\/rest\//],
          runtimeCaching: [],
          cleanupOutdatedCaches: true,
        },
        devOptions: { enabled: false },
      }),
    ],
    resolve: {
      alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
    },
    server: { port: 5173, strictPort: true },
    preview: { port: 4173, strictPort: true },
    test: {
      environment: 'jsdom',
      globals: false,
      setupFiles: ['./src/test/setup.ts'],
      include: [
        'src/**/*.test.{ts,tsx}',
        'scripts/**/*.test.ts',
        'netlify/**/*.test.ts',
        'supabase/functions/**/*.test.ts',
      ],
      css: false,
    },
  }
})

function findBrandLogo(): string | null {
  for (const name of ['podolife-logo.webp', 'podolife-logo.svg', 'podolife-logo.png']) {
    if (existsSync(fileURLToPath(new URL(`./public/brand/${name}`, import.meta.url)))) return `brand/${name}`
  }
  return null
}

function normalizeBase(value: string): string {
  let base = value.trim() || '/'
  if (!base.startsWith('/')) base = `/${base}`
  if (!base.endsWith('/')) base = `${base}/`
  return base
}
