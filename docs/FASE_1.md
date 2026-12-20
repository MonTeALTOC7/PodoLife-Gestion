# Fase 1 — Fundación

Estado de la fase 1 del plan maestro: identidad, navegación responsive, páginas funcionales con estados
vacíos, configuración inicial, esquema base y autenticación del administrador.

## Arquitectura

| Capa | Elección | Ubicación |
|---|---|---|
| Interfaz | React 19 + TypeScript + Vite 8, Tailwind CSS 4 | `src/` |
| Navegación | React Router (rutas en español, compatibles con subruta vía `BASE_PATH`) | `src/app/router.tsx` |
| Estado de servidor | TanStack Query (caché en memoria, reintentos solo en fallos transitorios) | `src/data/queries.ts` |
| Acceso a datos | Interfaz `DataGateway` con dos implementaciones | `src/data/` |
| Base de datos | Supabase PostgreSQL con RLS y GRANT explícitos | `supabase/migrations/` |
| PWA | `vite-plugin-pwa`, actualización a pedido del usuario | `vite.config.ts` |
| Pruebas | Vitest, Playwright (+ axe), pruebas SQL sobre PostgreSQL local | `src/**/*.test.*`, `tests/e2e/`, `supabase/tests/` |
| CI | GitHub Actions (sin despliegue) | `.github/workflows/ci.yml` |

- **Una sola fuente de verdad de módulos** (`src/navigation/modules.ts`): menú lateral, barra móvil, búsqueda
  (Ctrl/⌘+K), atajos y acciones rápidas se generan desde ahí.
- **`DataGateway`**: la interfaz nunca llama a Supabase directamente. `supabase-gateway.ts` usa la clave
  publishable y RLS; `qa-gateway.ts` contiene datos ficticios en memoria y **solo se compila con
  `--mode qa`** (el build de producción no los incluye; se verifica buscando rastros en `dist/`).
- **Requisitos de configuración** (`src/features/readiness.ts`): Inicio y cada módulo muestran qué falta
  para operar, calculado con datos reales. Los indicadores operativos muestran «Sin datos» hasta que su
  módulo exista: no hay cifras de ejemplo.

## Módulos

| Módulo | Estado en fase 1 |
|---|---|
| Inicio | Indicadores sin cifras inventadas, filtro de período, avance de configuración real, acciones rápidas |
| Configuración | **Funcional**: datos de la clínica, sucursales, almacenes, medios de pago (alta, edición, activar/desactivar, baja sin dependencias), historial de carga inicial, administrador |
| Agenda | Calendario día/semana/mes navegable, columnas por técnico activo; registro de citas en fase 2 |
| Servicios, Inventario, Personal | Consulta de catálogos cargados (búsqueda y filtros); valores pendientes marcados; edición en sus fases |
| Pacientes, Ventas, Caja, Compras, Gastos, Planilla, Reportes | Estado vacío útil, alcance según plan y requisitos reales |

## Esquema base (`supabase/migrations`)

1. `fundacion`: `app_admins`, `is_admin()`, `clinic_settings` (NIO, America/Managua), `branches`,
   `warehouses`, `payment_methods`.
2. `catalogos_base`: `units`, `staff_members`, `staff_compensation`, `service_categories`, `services`,
   `service_prices` (versionadas), `items` (producto/suministro), `item_prices`, `commission_rules`
   (tasas como datos), `import_runs`. Columnas `source_key` y `user_edited` para la carga inicial.
3. `carga_inicial`: `admin_import_catalog(jsonb)`, idempotente, transaccional, solo `service_role`.
4. `seguridad`: RLS en todas las tablas, sin acceso anónimo, CRUD solo para administradores registrados,
   bajas limitadas por claves foráneas (`on delete restrict`).

Las migraciones se probaron en PostgreSQL 16 local con un entorno mínimo compatible con Supabase
(`supabase/tests/shim_supabase.sql`). **No se aplicaron al proyecto cloud.**

## Ejecutar

```bash
npm install
npm run dev:qa        # interfaz con datos ficticios, sin Supabase
npm run dev           # requiere .env con VITE_SUPABASE_URL y VITE_SUPABASE_PUBLISHABLE_KEY
npm run typecheck && npm run lint && npm test && npm run build
npm run test:db       # migraciones + pruebas SQL en PostgreSQL local efímero
npm run test:e2e      # Playwright sobre el build de QA (escritorio, tablet, teléfono)
```

Modo QA: credenciales visibles en la pantalla de ingreso. Escenarios: `/?qa=demo`, `/?qa=vacio`,
`/?qa=error`.

## Puesta en marcha con Supabase (requiere autorización del propietario)

1. Aplicar las cuatro migraciones en orden al proyecto `ahovrulqrbrsrwsflqfs`.
2. En Authentication: desactivar el registro público y crear el usuario administrador.
3. Autorizarlo (SQL Editor):

   ```sql
   insert into public.app_admins (user_id, display_name)
   select id, 'Administración' from auth.users where email = '<correo del administrador>';
   ```

4. Crear `.env` local con la clave publishable (ver `.env.example`).
5. Ejecutar la carga inicial según `scripts/import/README.md`.

## Decisiones

- **Logo**: no hay logo oficial en el repositorio. La app detecta `public/brand/podolife-logo.{svg,png,webp}`
  al compilar; mientras no exista muestra solo el nombre en texto. Los iconos PWA son provisionales y
  genéricos.
- **Medios de pago, sucursales y almacenes** no se precargan: los define el administrador.
- **Servicios** se crean sin tarifa ni duración; los importes observados se informan para confirmar.
- **Técnicos** se infieren por cargo en la carga y deben verificarse.
- **Comisiones**: no se extraen del Excel; se cargan desde un archivo de reglas aprobado.
- **Divisor salarial**: 30 por defecto (según la fuente), configurable en la carga y almacenado por registro.
- **Sesión**: Supabase Auth con correo y contraseña; el restablecimiento lo gestiona el propietario
  desde el panel en esta fase.
- **Caché PWA**: solo recursos estáticos; las respuestas de Supabase no se almacenan en caché.
