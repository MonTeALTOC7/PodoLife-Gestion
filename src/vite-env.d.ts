/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string
  readonly VITE_SUPABASE_PUBLISHABLE_KEY?: string
  readonly VITE_BRAND_LOGO_URL?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}

/** Ruta relativa del logo oficial en public/brand/, o null si aún no se ha aportado. */
declare const __BRAND_LOGO_FILE__: string | null
