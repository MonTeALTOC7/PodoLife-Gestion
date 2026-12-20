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
| Pruebas | Vitest, Playwright (+ axe), SQL sobre PostgreSQL local, integración con la pila local de Supabase | `src/**/*.test.*`, `tests/e2e/`, `tests/integration/`, `supabase/tests/` |
| Sincronización | Supabase Realtime (`postgres_changes`) → invalidación de consultas | `src/layout/useRealtimeSync.ts` |
| CI | GitHub Actions (sin despliegue); flujo manual para la nube | `.github/workflows/` |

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
| Servicios, Inventario, Personal | Catálogos precargados **editables**: alta y edición, precio/tarifa/base salarial versionados desde hoy, pendientes de la fuente identificados con los valores observados |
| Configuración → Comisiones | Reglas de comisión configurables (servicio, productos, equipo); porcentajes como datos |
| Configuración → Pendientes de carga | Valores ausentes, contradictorios o inferidos de la fuente, con enlace a su edición y «Marcar revisado» |
| Pacientes, Ventas, Caja, Compras, Gastos, Planilla, Reportes | Estado vacío útil, alcance según plan y requisitos reales |

## Esquema base (`supabase/migrations`)

1. `fundacion`: `app_admins`, `is_admin()`, `clinic_settings` (NIO, America/Managua), `branches`,
   `warehouses`, `payment_methods`.
2. `catalogos_base`: `units`, `staff_members`, `staff_compensation`, `service_categories`, `services`,
   `service_prices` (versionadas), `items` (producto/suministro), `item_prices`, `commission_rules`
   (tasas como datos), `import_runs`. Columnas `source_key` y `user_edited` para la carga inicial.
3. `revision_catalogo`: `catalog_review_flags` (pendientes de la fuente) y disparadores que los resuelven
   cuando el administrador guarda el valor.
4. `carga_inicial`: `admin_import_catalog(jsonb)`, idempotente, transaccional, solo `service_role`;
   no reabre pendientes resueltos ni sobrescribe ediciones.
5. `seguridad`: RLS en todas las tablas, sin acceso anónimo, CRUD solo para administradores registrados,
   bajas limitadas por claves foráneas (`on delete restrict`).
6. `sincronizacion`: catálogos y configuración en la publicación `supabase_realtime`.

Las migraciones se verifican de dos formas: PostgreSQL local con un entorno mínimo compatible
(`npm run test:db`) y la pila local oficial de Supabase en Docker, PostgreSQL 17 (`npm run test:supabase`).
**Estado en la nube (informado por el propietario tras la fusión de la fase 1, commit `f8b4983`):** el
proyecto Supabase cloud se inicializó con estas seis migraciones y su historial quedó registrado; se precargó
el catálogo real (8 productos, 13 insumos, 4 servicios, 4 empleados, 3 bases salariales y 6 reglas de
comisión), se creó el usuario administrador maestro y se verificaron sus permisos. No hay transacciones
históricas. La fuente Excel ya no se procesa ni se solicita. Estas migraciones no se modifican: los cambios
de esquema posteriores se agregan como migraciones nuevas (ver `docs/FASE_2.md`).

## Ejecutar

```bash
npm install
npm run dev:qa        # interfaz con datos ficticios, sin Supabase
npm run dev           # requiere .env con VITE_SUPABASE_URL y VITE_SUPABASE_PUBLISHABLE_KEY
npm run typecheck && npm run lint && npm test && npm run build
npm run test:db       # migraciones + pruebas SQL en PostgreSQL local efímero
npm run test:supabase # pila local de Supabase (Docker): auth, RLS, carga repetida, Realtime
npm run test:e2e      # Playwright sobre el build de QA (escritorio, tablet, teléfono)
```

Modo QA: credenciales visibles en la pantalla de ingreso. Escenarios: `/?qa=demo`, `/?qa=vacio`,
`/?qa=error`.

## Puesta en marcha con Supabase (realizada; nuevas acciones requieren autorización del propietario)

Todo se automatiza con el flujo manual **Supabase en la nube** (`.github/workflows/supabase-nube.yml`),
que solo se ejecuta a mano, en el entorno protegido `supabase-nube`, y exige escribir el identificador del
proyecto para las acciones que escriben. No imprime claves, nombres ni montos (los registros del
repositorio público son públicos).

1. Secretos del entorno: `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD`, `PODOLIFE_ADMIN_EMAIL`,
   `PODOLIFE_ADMIN_PASSWORD` y `PODOLIFE_CARGA_DOCUMENTO_B64` (documento revisado, en base64). La clave
   secreta de servicio no se guarda: se obtiene en cada ejecución y se enmascara.
2. `verificar`: migraciones pendientes (simulación) y diferencias de configuración.
3. `aplicar-migraciones` → `configurar-auth` (registro público desactivado, URL del sitio en GitHub Pages)
   → `crear-admin` (idempotente) → `carga-inicial` (idempotente).
4. Clave publishable en `.env` local o en el entorno de build (ver `.env.example`).

Equivalente manual: `scripts/supabase/admin.ts` y `scripts/import/cli.ts` con `--destino nube`.

## Decisiones

- **Logo**: el logo oficial (`public/brand/podolife-logo.webp`, 1200 × 1200) y los iconos PWA se
  incorporaron en el commit 5cf7646 con su trazabilidad en `public/brand/origen.json` (huellas SHA-256
  verificadas). Por ser una marca cuadrada, se muestra a 44 px en la navegación y a 96–112 px en el
  ingreso (antes 36 px, ilegible), sin alterar el archivo. Evidencia en escritorio, tablet y teléfono:
  `docs/evidencia/fase-1-auditoria-2/`.
- **Medios de pago, sucursales y almacenes** no se precargan: los define el administrador.
- **Servicios** se crean sin tarifa ni duración; los importes observados se informan para confirmar.
- **Técnicos** se infieren por cargo o por la agenda de la fuente y quedan marcados para confirmar.
- **Precios contradictorios** (mismo producto con importes distintos entre el encabezado y las fórmulas,
  p. ej. crema de sebo 920 / 300) no se resuelven: quedan pendientes con los valores observados como sugerencia.
- **Comisiones**: productos 20 % se carga activa (verificada en varias celdas de R). Las comisiones de
  servicio de Q son variables (15 / 40 / 50 %): no se activa ninguna regla uniforme; quedan pendientes. La
  regla de equipo del 4 % (P148, sobre agregados de P) se carga como **propuesta inactiva** hasta que el
  propietario confirme su base de cálculo; al activarla en Configuración se resuelve su pendiente.
  Ver la estructura reconocida en `scripts/import/README.md`.
- **Divisor salarial**: se detecta de las fórmulas de la planilla; si no se encuentra, 30 y pendiente de confirmar.
- **Sesión**: Supabase Auth con correo y contraseña; el restablecimiento lo gestiona el propietario
  desde el panel en esta fase.
- **Caché PWA**: solo recursos estáticos; las respuestas de Supabase no se almacenan en caché.
