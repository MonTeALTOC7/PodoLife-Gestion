// Punto de entrada en Supabase Edge (Deno). Las variables las provee la plataforma; no hay secretos en Git.
import { handle } from './handler.ts'

declare const Deno: {
  env: { get(name: string): string | undefined }
  serve(handler: (req: Request) => Promise<Response>): void
}

const env = (name: string) => Deno.env.get(name) ?? ''

Deno.serve((req) =>
  handle(req, {
    url: env('SUPABASE_URL'),
    publishableKey: env('SUPABASE_ANON_KEY'),
    serviceKey: env('SUPABASE_SERVICE_ROLE_KEY'),
  }),
)
