// @vitest-environment node
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const script = resolve(__dirname, 'omitir-build.sh')

/** Repositorio temporal con un commit base y otro que cambia los archivos indicados. */
function repo(changed: string[]) {
  const dir = mkdtempSync(join(tmpdir(), 'omitir-build-'))
  const git = (...args: string[]) =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: dir })
      .toString()
      .trim()
  git('init', '-q')
  writeFileSync(join(dir, 'base.txt'), 'base')
  git('add', '.')
  git('commit', '-qm', 'base')
  const base = git('rev-parse', 'HEAD')
  for (const f of changed) {
    mkdirSync(dirname(join(dir, f)), { recursive: true })
    writeFileSync(join(dir, f), 'cambio')
  }
  git('add', '.')
  git('commit', '-qm', 'cambio', '--allow-empty')
  return { dir, base, head: git('rev-parse', 'HEAD') }
}

function decide(changed: string[], env: Record<string, string> = {}) {
  const r = repo(changed)
  const out = spawnSync('bash', [script], {
    cwd: r.dir,
    env: { ...process.env, CACHED_COMMIT_REF: r.base, COMMIT_REF: r.head, ...env },
  })
  return out.status === 0 ? 'omitir' : 'construir'
}

describe('omisión de builds en Netlify', () => {
  it('omite cambios de documentación, pruebas, base de datos, respaldos y flujos', () => {
    expect(
      decide([
        'docs/PRODUCCION.md',
        'README.md',
        'tests/e2e/x.spec.ts',
        'supabase/migrations/1.sql',
        '.github/workflows/respaldo.yml',
        'scripts/respaldo/estado.ts',
        'src/lib/format.test.ts',
        'netlify/tests/vigia-respaldo.test.ts',
      ]),
    ).toBe('omitir')
  })

  it('construye si cambia algo del sitio', () => {
    for (const f of [
      'src/App.tsx',
      'public/icons/icon-192.png',
      'index.html',
      'package.json',
      'package-lock.json',
      'vite.config.ts',
      'netlify.toml',
      'netlify/functions/vigia-respaldo.ts',
    ])
      expect(decide(['docs/x.md', f]), f).toBe('construir')
  })

  it('construye ante la duda: sin build anterior o con historial incompleto', () => {
    expect(decide(['docs/x.md'], { CACHED_COMMIT_REF: '' })).toBe('construir')
    expect(decide(['docs/x.md'], { CACHED_COMMIT_REF: 'f'.repeat(40) })).toBe('construir')
  })
})
