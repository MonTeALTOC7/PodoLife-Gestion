# Podo Life Gestión — instrucciones del proyecto

Este repositorio es exclusivo de Podo Life Clínica Podológica. No reutilizar datos ni infraestructura de CASUR.

## Dirección de desarrollo
- Claude Code / Opus: desarrollo principal. Codex: pruebas, implementación puntual y revisión. Carlos: validación y autorización.
- Consultar `docs/PLAN_MAESTRO.md` antes de cada cambio. Resolver incompatibilidades con el alcance aprobado.
- Verificar rama oficial y estado del repositorio. Trabajar en rama y pull request; no hacer push directo, merge ni publicación de producción sin autorización.
- Prioridad: exactitud, funcionalidad, trazabilidad, experiencia de usuario, estética.
- React + TypeScript + Vite, PWA desktop-first, responsive para tablet y móvil. Supabase como única fuente de datos operativos. GitHub Actions para automatización. No utilizar Cloudflare.
- El repositorio es público: mantener credenciales administrativas, archivos originales de pacientes/personal y datos reales fuera de Git y del bundle. Los datos de carga inicial se insertan por proceso automatizado autorizado directamente en Supabase.
- Iniciar sin transacciones históricas; precargar catálogos, personal, salarios y reglas desde la fuente aprobada, sin sobrescribir modificaciones del usuario al repetir una carga.
- Un usuario administrador al inicio; seguridad de acceso mínima a nivel de base de datos. No complicar la UX con roles adicionales hasta que sean necesarios.
- No inventar tarifas, cargos, existencias ni reglas. Señalar ambigüedades de origen; usar datos ficticios para pruebas.
- No declarar integración, funcionamiento, pruebas ni despliegue exitosos sin evidencia.
- Cada PR debe describir alcance, cambios, pruebas, riesgos, y decisiones pendientes.
