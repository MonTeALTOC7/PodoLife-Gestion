import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vitest/config'
import { BaseSequencer, type TestSpecification } from 'vitest/node'

/** Orden fijo: la carga inicial (supabase.int) necesita la base recién reiniciada; luego el resto. */
class PhaseSequencer extends BaseSequencer {
  override async sort(files: TestSpecification[]) {
    const rank = (f: TestSpecification) => (f.moduleId.endsWith('supabase.int.test.ts') ? 0 : 1)
    return [...files].sort((x, y) => rank(x) - rank(y) || x.moduleId.localeCompare(y.moduleId))
  }
}

/**
 * Pruebas de integración contra la pila LOCAL de Supabase (npm run test:supabase).
 * Usan la misma capa de datos que la aplicación; nunca apuntan al proyecto en la nube.
 */
export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  test: {
    environment: 'node',
    include: ['tests/integration/**/*.int.test.ts'],
    fileParallelism: false,
    sequence: { concurrent: false, sequencer: PhaseSequencer },
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
})
