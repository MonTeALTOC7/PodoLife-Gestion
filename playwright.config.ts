import { defineConfig, devices } from '@playwright/test'

/**
 * Pruebas de extremo a extremo sobre el build de QA (datos ficticios, sin Supabase).
 * Proyectos: escritorio, tablet y teléfono.
 */
const PORT = 4174

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    serviceWorkers: 'block',
    locale: 'es-NI',
    timezoneId: 'America/Managua',
    trace: 'off',
  },
  projects: [
    { name: 'escritorio', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
    {
      name: 'tablet',
      use: { ...devices['Desktop Chrome'], viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: false },
    },
    { name: 'telefono', use: { ...devices['Pixel 7'] } },
  ],
  webServer: {
    command: `npx vite build --mode qa --outDir dist-qa && npx vite preview --outDir dist-qa --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
})
