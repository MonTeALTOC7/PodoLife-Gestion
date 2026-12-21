# Puesta en producción

Netlify (plan gratuito) sirve la aplicación desde `main`; Supabase (proyecto `ahovrulqrbrsrwsflqfs`) guarda los datos. Costo: US$0.

Cada paso marcado con 🔒 requiere la autorización del propietario.

## 1. Secretos y variables (una sola vez)

GitHub → Settings → Environments → `supabase-nube`:

| Secreto | Uso |
| --- | --- |
| `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD` | ya configurados (fase 2) |
| `RESPALDO_FRASE` | **nuevo**: frase de 20+ caracteres para cifrar los respaldos. Guárdela fuera de GitHub: sin ella no se puede restaurar. |

GitHub → Settings → Variables → Actions: `PODOLIFE_SITE_URL` = URL del sitio en Netlify (p. ej. `https://podolife.netlify.app`).

## 2. Base de datos 🔒

1. Actions → «Supabase en la nube» → `verificar`: lista las 5 migraciones pendientes (fase 3: `20261222000100/200/300`; fases 4–5: `20261223000100/200`) sin aplicar nada.
2. Actions → «Supabase en la nube» → `aplicar-migraciones`, `confirmar` = `ahovrulqrbrsrwsflqfs`. Antes de migrar se guarda un respaldo cifrado; si el respaldo falla, no se migra. Cada migración es transaccional: si una falla, la base queda como estaba.
3. `configurar-auth` (con el mismo `confirmar`): fija la URL del sitio y el destino de recuperación de contraseña en Netlify. El registro público sigue desactivado.

## 3. Netlify 🔒

1. app.netlify.com → Add new site → Import from GitHub → `MonTeALTOC7/PodoLife-Gestion`, rama `main`. `netlify.toml` define la compilación, las rutas y las cabeceras de seguridad.
2. Site configuration → Environment variables:
   - `VITE_SUPABASE_URL` = `https://ahovrulqrbrsrwsflqfs.supabase.co`
   - `VITE_SUPABASE_PUBLISHABLE_KEY` = la clave **publishable** (nunca la secreta).
3. Deploy. Cada fusión en `main` vuelve a publicar sola. Desactive las vistas previas de PR (Site configuration → Build & deploy → Deploy Previews: None) para que solo `main` se publique.

## 4. Verificación en el sitio publicado

- Ingresar con el administrador; cerrar sesión; recuperar contraseña (el correo debe llevar a `…/restablecer` del dominio de Netlify).
- Abrir el sitio en dos dispositivos: registrar un gasto en uno y verlo aparecer en el otro sin recargar.
- Instalar la aplicación (Chrome/Edge: icono de instalar; iPhone: Compartir → Agregar a inicio).
- Probar con un usuario no administrador (si existe): no debe ver ni escribir datos.

## Respaldos

- `Respaldo de la base de datos` corre todos los días a las 03:17 (Managua). También se puede ejecutar a mano. Guarda el esquema, los datos y los usuarios en un archivo cifrado con AES-256. El archivo se conserva 30 días como artefacto de Actions.
- Restaurar: descargue el artefacto y ejecute `gpg -d respaldo.tar.gz.gpg | tar xz`. Cargue `esquema.sql`, `usuarios.sql` y `datos.sql` con `psql` en un proyecto vacío.
- El plan gratuito de Supabase no incluye restauración a un punto en el tiempo, y Supabase pausa los proyectos gratuitos que pasan 7 días sin actividad. Que el respaldo diario evite esa pausa no está verificado: si el proyecto se pausa, se reactiva desde el panel de Supabase sin perder datos.

## Decisiones de alcance (fases 4–5)

- **Planilla:** no calcula INSS, IR ni préstamos. Las retenciones legales se escriben en «Otras deducciones» con su concepto. No hay reglas aprobadas en la fuente, así que no se inventan.
- **Planilla aprobada:** es definitiva. Solo se anula mientras no tenga pagos, y al anularla sus comisiones y adelantos vuelven a quedar pendientes.
- **Caja:** todo movimiento en efectivo (cobro, devolución, gasto, pago a proveedor, adelanto, pago de planilla) exige caja abierta en la sucursal y queda en su arqueo. Tarjeta y transferencia no la exigen.
- **Gastos:** la categoría es texto libre, con sugerencias tomadas de los gastos anteriores.
- **Compras al crédito:** quedan como cuentas por pagar y se saldan con abonos.
