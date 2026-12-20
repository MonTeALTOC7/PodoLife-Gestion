# Conexión Supabase — Podo Life Gestión

Proyecto creado y verificado Healthy el 19 de diciembre de 2026 (hora local). Organización Podo Life, plan Free; instancia Nano; región us-west-2 (Oregon) elegida automáticamente por Supabase al seleccionar Americas. Base independiente. No se han ejecutado migraciones ni cargado datos; no se ha habilitado despliegue GitHub Pages ni integración de pago.

- URL del panel: https://supabase.com/dashboard/project/ahovrulqrbrsrwsflqfs
- Referencia de proyecto: `ahovrulqrbrsrwsflqfs`
- URL pública Data API: https://ahovrulqrbrsrwsflqfs.supabase.co
- Data API habilitada; concesión automática de permisos a nuevas tablas desactivada; RLS automático activado. Especificar GRANT y RLS apropiados en las migraciones.
- La contraseña de PostgreSQL se generó en Supabase. No guardarla en el repositorio, ni pedirla por chat. Si se requiere una conexión directa, el propietario puede gestionarla en el panel.
- La clave publishable es la única clave API que se integra en el frontend, con RLS y autenticación apropiados.

## Claude Code

El archivo `.mcp.json` ya configura un servidor HTTP MCP limitado al proyecto Podo Life, sin tokens ni contraseñas. Al abrir este repositorio/branch en Claude Code, permitir este servidor y ejecutar `/mcp` para autenticar `supabase-podolife` mediante la nueva cuenta de la clínica. La integración todavía no está autenticada en Claude; verificar acceso y proyecto antes de ejecutar operaciones. No utilizar proyectos de CASUR. Si se necesita Storage en una fase posterior, habilitar el grupo de herramientas correspondiente.

Al iniciar la Fase 1, leer AGENTS.md y PLAN_MAESTRO.md; verificar la URL y referencia antes de ejecutar SQL. Preparar migraciones versionadas, pruebas locales y datos sintéticos. No aplicar cambios al proyecto cloud sin autorización. Integrar la precarga desde el Excel aprobado directamente mediante proceso de configuración privado, sin publicar el archivo original.

Referencia oficial MCP: https://supabase.com/docs/guides/ai-tools/mcp
