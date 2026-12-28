import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js'
import type { SupabaseClientConfig } from '@/config/env'
import { ROLE_PERMISSIONS, type Access, type AppUser } from '@/types/access'
import { clinicDateKey } from '@/lib/format'
import type {
  Branch,
  BranchInput,
  ClinicSettings,
  CommissionRule,
  ImportRun,
  PaymentMethod,
  PaymentMethodInput,
  PayMode,
  ReviewFlag,
  SessionUser,
  Warehouse,
  WarehouseInput,
} from '@/types/domain'
import { pickCurrentPrice } from './current-price'
import { AppError, toAppError } from './errors'
import type { CrudRepository, DataGateway } from './gateway'
import { createSupabaseAgenda, createSupabasePatients } from './supabase-agenda'
import { createSupabaseCommerce } from './supabase-commerce'
import { createSupabaseOperations } from './supabase-operations'

/** Tabla, columna de referencia y columna de valor de cada historial con vigencias. */
const VERSIONED = {
  item: { table: 'item_prices', key: 'item_id', value: 'sale_price' },
  service: { table: 'service_prices', key: 'service_id', value: 'price' },
  salary: { table: 'staff_compensation', key: 'staff_id', value: 'monthly_base_salary' },
} as const

type Row = Record<string, unknown>

function toSessionUser(user: User | null | undefined): SessionUser | null {
  if (!user) return null
  return { id: user.id, email: user.email ?? '' }
}

/** RPC sin valor de retorno (void). */
async function call(promise: PromiseLike<{ data: unknown; error: unknown }>): Promise<void> {
  let result: { data: unknown; error: unknown }
  try {
    result = await promise
  } catch (error) {
    throw toAppError(error)
  }
  if (result.error) throw toAppError(result.error)
}

async function run<T>(promise: PromiseLike<{ data: T | null; error: unknown }>): Promise<T> {
  let result: { data: T | null; error: unknown }
  try {
    result = await promise
  } catch (error) {
    throw toAppError(error)
  }
  if (result.error) throw toAppError(result.error)
  if (result.data === null) throw new AppError('not_found', 'No se encontró el registro solicitado.')
  return result.data
}

const settingsFromRow = (r: Row): ClinicSettings => ({
  tradeName: r.trade_name as string,
  legalName: (r.legal_name as string | null) ?? null,
  taxId: (r.tax_id as string | null) ?? null,
  phone: (r.phone as string | null) ?? null,
  email: (r.email as string | null) ?? null,
  address: (r.address as string | null) ?? null,
  receiptFooter: (r.receipt_footer as string | null) ?? null,
  currencyCode: 'NIO',
  timeZone: 'America/Managua',
  updatedAt: r.updated_at as string,
})

const branchFromRow = (r: Row): Branch => ({
  id: r.id as string,
  code: r.code as string,
  name: r.name as string,
  address: (r.address as string | null) ?? null,
  phone: (r.phone as string | null) ?? null,
  isActive: r.is_active as boolean,
})
const branchToRow = (i: Partial<BranchInput>): Row =>
  stripUndefined({ code: i.code, name: i.name, address: i.address, phone: i.phone, is_active: i.isActive })

const warehouseFromRow = (r: Row): Warehouse => ({
  id: r.id as string,
  branchId: r.branch_id as string,
  code: r.code as string,
  name: r.name as string,
  purpose: r.purpose as Warehouse['purpose'],
  isActive: r.is_active as boolean,
})
const warehouseToRow = (i: Partial<WarehouseInput>): Row =>
  stripUndefined({ branch_id: i.branchId, code: i.code, name: i.name, purpose: i.purpose, is_active: i.isActive })

const paymentMethodFromRow = (r: Row): PaymentMethod => ({
  id: r.id as string,
  code: r.code as string,
  name: r.name as string,
  kind: r.kind as PaymentMethod['kind'],
  requiresReference: r.requires_reference as boolean,
  sortOrder: r.sort_order as number,
  isActive: r.is_active as boolean,
})
const paymentMethodToRow = (i: Partial<PaymentMethodInput>): Row =>
  stripUndefined({
    code: i.code,
    name: i.name,
    kind: i.kind,
    requires_reference: i.requiresReference,
    sort_order: i.sortOrder,
    is_active: i.isActive,
  })

/** Alta o edición de una fila; devuelve su id. */
async function save(client: SupabaseClient, table: string, id: string | null, row: Row): Promise<string> {
  const query = id
    ? client.from(table).update(row).eq('id', id).select('id').single()
    : client.from(table).insert(row).select('id').single()
  const saved = await run<Row>(query)
  return saved.id as string
}

function stripUndefined(row: Row): Row {
  return Object.fromEntries(Object.entries(row).filter(([, v]) => v !== undefined))
}

function crud<T, I>(
  client: SupabaseClient,
  table: string,
  order: { column: string; ascending?: boolean }[],
  fromRow: (r: Row) => T,
  toRow: (i: Partial<I>) => Row,
): CrudRepository<T, I> {
  return {
    async list() {
      let query = client.from(table).select('*')
      for (const o of order) query = query.order(o.column, { ascending: o.ascending ?? true })
      const rows = await run<Row[]>(query)
      return rows.map(fromRow)
    },
    async create(input) {
      const row = await run<Row>(client.from(table).insert(toRow(input)).select('*').single())
      return fromRow(row)
    },
    async update(id, input) {
      const row = await run<Row>(client.from(table).update(toRow(input)).eq('id', id).select('*').single())
      return fromRow(row)
    },
    async remove(id) {
      const result = await client.from(table).delete({ count: 'exact' }).eq('id', id)
      if (result.error) throw toAppError(result.error)
      if (result.count === 0) throw new AppError('not_found', 'No se encontró el registro a eliminar.')
    },
  }
}

/** Clave de almacenamiento predeterminada de supabase-js (`sb-<ref>-auth-token`). */
export function defaultStorageKey(url: string) {
  return `sb-${new URL(url).hostname.split('.')[0]}-auth-token`
}

export function createSupabaseGateway(
  config: SupabaseClientConfig,
  options: { /** Tamaño de página de las lecturas (pruebas). */ pageSize?: number } = {},
): DataGateway {
  // El enlace de recuperación llega con `type=recovery` en el fragmento; el cliente lo consume al
  // iniciar y emite PASSWORD_RECOVERY antes de que la página /restablecer se suscriba: se recuerda aquí.
  let recoveryPending =
    typeof window !== 'undefined' && /(^|[#&])type=recovery(&|$)/.test(window.location.hash.replace(/^#/, '&'))
  const recoveryListeners = new Set<() => void>()
  const client = createClient(config.url, config.publishableKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  })
  /** Función Edge «admin-usuarios»: la clave de servicio vive solo en el servidor. */
  async function adminFunction(body: Record<string, unknown>): Promise<Row | 'unavailable'> {
    const { data, error } = await client.functions.invoke<Row>('admin-usuarios', { body })
    if (!error) return data ?? {}
    const response = (error as { context?: unknown }).context
    if (!(response instanceof Response) || response.status === 404) return 'unavailable'
    const payload = (await response.json().catch(() => ({}))) as { error?: string }
    const kind = response.status === 403 ? 'forbidden' : response.status === 409 ? 'duplicate' : 'invalid'
    throw new AppError(kind, payload.error ?? 'No se pudo completar la operación.')
  }
  client.auth.onAuthStateChange((event) => {
    if (event !== 'PASSWORD_RECOVERY') return
    recoveryPending = true
    for (const listener of recoveryListeners) setTimeout(listener, 0)
  })

  return {
    kind: 'supabase',
    auth: {
      async getSession() {
        const { data, error } = await client.auth.getSession()
        if (error) throw toAppError(error)
        return toSessionUser(data.session?.user)
      },
      onChange(listener) {
        const { data } = client.auth.onAuthStateChange((_event, session) => listener(toSessionUser(session?.user)))
        return () => data.subscription.unsubscribe()
      },
      async signIn(email, password) {
        const { data, error } = await client.auth.signInWithPassword({ email, password })
        if (error) throw toAppError(error)
        const user = toSessionUser(data.user)
        if (!user) throw new AppError('auth', 'No fue posible iniciar sesión.')
        return user
      },
      async signOut() {
        // Solo este dispositivo: la sesión local se elimina antes de la solicitud de red, que únicamente
        // revoca el token de renovación de esta sesión. Las demás sesiones siguen activas
        // («Cerrar sesión en otros dispositivos» usa el alcance `others`).
        recoveryPending = false
        const { error } = await client.auth.signOut({ scope: 'local' })
        if (!error) return
        const { data } = await client.auth.getSession().catch(() => ({ data: { session: null } }))
        if (data.session) {
          // Último recurso sin red: retirar la sesión guardada en este navegador.
          try {
            localStorage.removeItem(defaultStorageKey(config.url))
          } catch {
            /* sin almacenamiento */
          }
        }
        // Un fallo de red al revocar no impide salir de este equipo; el token de acceso emitido
        // caduca por sí solo y el de renovación ya no está en este dispositivo.
      },
      async isAdmin() {
        const value = await run<boolean>(client.rpc('is_admin'))
        return value === true
      },
      async access() {
        const { data, error } = await client.rpc('my_access')
        if (error) {
          // La aplicación se publicó antes de actualizar la base: solo entra el administrador, como antes.
          if (error.code !== 'PGRST202') throw toAppError(error)
          if ((await run<boolean>(client.rpc('is_admin'))) !== true) return null
          const { data: session } = await client.auth.getSession()
          return {
            userId: session.session?.user.id ?? '',
            role: 'administrador',
            displayName: 'Administrador',
            permissions: ROLE_PERMISSIONS.administrador,
          }
        }
        const r = data as Row
        if (!r.role) return null
        return {
          userId: String(r.user_id),
          role: r.role as Access['role'],
          displayName: String(r.display_name ?? ''),
          permissions: (r.permissions as Access['permissions']) ?? [],
          staffId: r.staff_id ? String(r.staff_id) : null,
          customized: r.customized === true,
        }
      },
      async requestPasswordReset(email, redirectTo) {
        const { error } = await client.auth.resetPasswordForEmail(email, { redirectTo })
        if (error) throw toAppError(error)
      },
      async updatePassword(newPassword) {
        const { error } = await client.auth.updateUser({ password: newPassword })
        if (error) {
          if (/should be different/i.test(error.message)) {
            throw new AppError('invalid', 'La nueva contraseña debe ser distinta de la anterior.', error.message)
          }
          if (/password/i.test(error.message) && /(least|weak|short|character)/i.test(error.message)) {
            throw new AppError('invalid', 'La contraseña no cumple los requisitos mínimos.', error.message)
          }
          throw toAppError(error)
        }
        recoveryPending = false
      },
      async signOutOthers() {
        const { error } = await client.auth.signOut({ scope: 'others' })
        if (error) throw toAppError(error)
      },
      onPasswordRecovery(listener) {
        recoveryListeners.add(listener)
        if (recoveryPending) setTimeout(listener, 0)
        return () => recoveryListeners.delete(listener)
      },
    },
    patients: createSupabasePatients(client, options.pageSize),
    agenda: createSupabaseAgenda(client, options.pageSize),
    commerce: createSupabaseCommerce(client, options.pageSize),
    operations: createSupabaseOperations(client),
    users: {
      async list() {
        const rows = await run<Row[]>(client.rpc('list_app_users'))
        return rows.map(
          (u): AppUser => ({
            userId: String(u.user_id),
            email: u.email ? String(u.email) : null,
            role: u.role as AppUser['role'],
            displayName: String(u.display_name),
            isActive: u.is_active === true,
            staffId: u.staff_id ? String(u.staff_id) : null,
            protected: u.protected === true,
            permissions:
              (u.permissions as AppUser['permissions'] | undefined) ?? ROLE_PERMISSIONS[u.role as AppUser['role']],
            customized: u.customized === true,
            permissionsChangedAt: u.permissions_changed_at ? String(u.permissions_changed_at) : null,
            permissionsChangedBy: u.permissions_changed_by ? String(u.permissions_changed_by) : null,
          }),
        )
      },
      async create(input) {
        const failed = await adminFunction({ action: 'create', ...input })
        if (failed === 'unavailable') {
          throw new AppError(
            'unknown',
            'La función de alta de usuarios todavía no está publicada en el servidor. Use «Cuenta existente».',
          )
        }
      },
      async assign(input) {
        await run(
          client.rpc('assign_app_user', {
            p_email: input.email,
            p_role: input.role,
            p_display_name: input.displayName,
            p_staff_id: input.staffId ?? null,
          }),
        )
      },
      async setActive(userId, active) {
        const result = await adminFunction({ action: 'set-active', userId, active })
        if (result !== 'unavailable') return { loginUpdated: result.loginUpdated === true }
        // Sin la función, la base igualmente corta (o devuelve) el acceso a los datos.
        await run(client.rpc('set_app_user_active', { p_user_id: userId, p_active: active }))
        return { loginUpdated: false }
      },
      async setPermissions(userId, permissions) {
        await run(
          client.rpc('set_app_user_permissions', {
            p_user_id: userId,
            p_permissions: permissions ? [...permissions] : null,
          }),
        )
      },
    },
    settings: {
      async get() {
        return settingsFromRow(await run<Row>(client.from('clinic_settings').select('*').eq('id', 1).single()))
      },
      async update(input) {
        const row = await run<Row>(
          client
            .from('clinic_settings')
            .update({
              trade_name: input.tradeName,
              legal_name: input.legalName,
              tax_id: input.taxId,
              phone: input.phone,
              email: input.email,
              address: input.address,
              receipt_footer: input.receiptFooter,
            })
            .eq('id', 1)
            .select('*')
            .single(),
        )
        return settingsFromRow(row)
      },
    },
    branches: crud(client, 'branches', [{ column: 'name' }], branchFromRow, branchToRow),
    warehouses: crud(client, 'warehouses', [{ column: 'name' }], warehouseFromRow, warehouseToRow),
    paymentMethods: crud(
      client,
      'payment_methods',
      [{ column: 'sort_order' }, { column: 'name' }],
      paymentMethodFromRow,
      paymentMethodToRow,
    ),
    catalog: {
      async staff() {
        const today = clinicDateKey()
        const rows = await run<Row[]>(
          client
            .from('staff_members')
            .select(
              'id, full_name, role_title, is_technician, is_active, phone, hire_date, source_key, staff_compensation(valid_from, monthly_base_salary)',
            )
            .order('full_name'),
        )
        return rows.map((r) => {
          const comp = (r.staff_compensation as { valid_from: string; monthly_base_salary: string | null }[]) ?? []
          return {
            id: r.id as string,
            fullName: r.full_name as string,
            roleTitle: (r.role_title as string | null) ?? null,
            isTechnician: r.is_technician as boolean,
            isActive: r.is_active as boolean,
            phone: (r.phone as string | null) ?? null,
            hireDate: (r.hire_date as string | null) ?? null,
            hasBaseSalary: pickCurrentPrice(comp, (c) => c.monthly_base_salary, today) !== null,
            fromInitialLoad: r.source_key !== null,
            sourceKey: (r.source_key as string | null) ?? null,
          }
        })
      },
      async services() {
        const today = clinicDateKey()
        const rows = await run<Row[]>(
          client
            .from('services')
            .select(
              'id, name, description, category_id, duration_minutes, is_active, source_key, service_categories(name), service_prices(valid_from, price), service_staff(staff_id)',
            )
            .order('name'),
        )
        return rows.map((r) => ({
          id: r.id as string,
          name: r.name as string,
          categoryId: (r.category_id as string | null) ?? null,
          categoryName: (r.service_categories as { name: string } | null)?.name ?? null,
          description: (r.description as string | null) ?? null,
          staffIds: ((r.service_staff as { staff_id: string }[]) ?? []).map((x) => x.staff_id),
          durationMinutes: (r.duration_minutes as number | null) ?? null,
          currentPrice: pickCurrentPrice(
            (r.service_prices as { valid_from: string; price: string }[]) ?? [],
            (p) => p.price,
            today,
          ),
          isActive: r.is_active as boolean,
          fromInitialLoad: r.source_key !== null,
          sourceKey: (r.source_key as string | null) ?? null,
        }))
      },
      async items() {
        const today = clinicDateKey()
        const rows = await run<Row[]>(
          client
            .from('items')
            .select(
              'id, sku, name, kind, unit_code, min_stock, is_active, source_key, units(name), item_prices(valid_from, sale_price)',
            )
            .order('name'),
        )
        return rows.map((r) => ({
          id: r.id as string,
          sku: (r.sku as string | null) ?? null,
          name: r.name as string,
          kind: r.kind as 'producto' | 'suministro',
          unitCode: r.unit_code as string,
          unitName: (r.units as { name: string } | null)?.name ?? '—',
          minStock: r.min_stock === null ? null : String(r.min_stock),
          currentPrice: pickCurrentPrice(
            (r.item_prices as { valid_from: string; sale_price: string }[]) ?? [],
            (p) => p.sale_price,
            today,
          ),
          isActive: r.is_active as boolean,
          fromInitialLoad: r.source_key !== null,
          sourceKey: (r.source_key as string | null) ?? null,
        }))
      },
      async units() {
        const rows = await run<Row[]>(client.from('units').select('code, name').eq('is_active', true).order('name'))
        return rows.map((r) => ({ code: r.code as string, name: r.name as string }))
      },
      async importRuns() {
        const rows = await run<Row[]>(
          client
            .from('import_runs')
            .select('id, source_name, created_at, summary')
            .order('created_at', { ascending: false }),
        )
        return rows.map(
          (r): ImportRun => ({
            id: r.id as string,
            sourceName: r.source_name as string,
            createdAt: r.created_at as string,
            summary: (r.summary as ImportRun['summary']) ?? {},
          }),
        )
      },
      async saveItem(id, input, extra) {
        const fields = {
          name: input.name,
          sku: input.sku,
          kind: input.kind,
          unit_code: input.unitCode,
          min_stock: input.minStock,
          is_active: input.isActive,
        }
        // Una sola transacción (save_item): artículo y precio, o nada.
        return run<string>(
          client.rpc('save_item', {
            p_id: id ?? extra?.draftId ?? crypto.randomUUID(),
            p_create: id === null,
            p_fields: fields,
            p_price: extra?.price?.amount ?? null,
            p_valid_from: extra?.price ? (extra.price.validFrom ?? clinicDateKey()) : null,
          }),
        )
      },
      async setItemPrice(itemId, price, validFrom) {
        await run(
          client
            .from('item_prices')
            .upsert(
              { item_id: itemId, valid_from: validFrom ?? clinicDateKey(), sale_price: price },
              { onConflict: 'item_id,valid_from' },
            )
            .select('id'),
        )
      },
      async saveService(id, input, extra) {
        const row: Record<string, unknown> = {
          name: input.name,
          duration_minutes: input.durationMinutes,
          is_active: input.isActive,
        }
        if (input.categoryId !== undefined) row.category_id = input.categoryId
        if (input.description !== undefined) row.description = input.description
        // Una sola transacción (save_service): servicio, técnicos habilitados y precio.
        return run<string>(
          client.rpc('save_service', {
            p_id: id ?? extra?.draftId ?? crypto.randomUUID(),
            p_create: id === null,
            p_fields: row,
            p_staff_ids: extra?.staffIds ? [...new Set(extra.staffIds)] : null,
            p_price: extra?.price?.amount ?? null,
            p_valid_from: extra?.price ? (extra.price.validFrom ?? clinicDateKey()) : null,
          }),
        )
      },
      async serviceCategories() {
        const rows = await run<Row[]>(
          client.from('service_categories').select('id, name').eq('is_active', true).order('sort_order').order('name'),
        )
        return rows.map((r) => ({ id: r.id as string, name: r.name as string }))
      },
      async setServiceStaff(serviceId, staffIds) {
        // Reemplazo atómico del conjunto (antes eran solicitudes separadas).
        await call(client.rpc('set_service_staff', { p_service_id: serviceId, p_staff_ids: [...new Set(staffIds)] }))
      },
      async versions(target, id) {
        const t = VERSIONED[target]
        const rows = await run<Row[]>(
          client
            .from(t.table)
            .select(`valid_from, ${t.value}, notes`)
            .eq(t.key, id)
            .order('valid_from', { ascending: false }),
        )
        return rows.map((r) => ({
          validFrom: r.valid_from as string,
          value: r[t.value] === null ? null : String(r[t.value]),
          notes: (r.notes as string | null) ?? null,
        }))
      },
      async removeVersion(target, id, validFrom) {
        const t = VERSIONED[target]
        const result = await client.from(t.table).delete({ count: 'exact' }).eq(t.key, id).eq('valid_from', validFrom)
        if (result.error) throw toAppError(result.error)
        if (result.count === 0) throw new AppError('not_found', 'No se encontró la vigencia a eliminar.')
      },
      async setServicePrice(serviceId, price, validFrom) {
        await run(
          client
            .from('service_prices')
            .upsert(
              { service_id: serviceId, valid_from: validFrom ?? clinicDateKey(), price },
              { onConflict: 'service_id,valid_from' },
            )
            .select('id'),
        )
      },
      async saveStaff(id, input, extra) {
        const fields = {
          full_name: input.fullName,
          role_title: input.roleTitle,
          is_technician: input.isTechnician,
          is_active: input.isActive,
          ...(input.phone !== undefined ? { phone: input.phone } : {}),
          ...(input.hireDate !== undefined ? { hire_date: input.hireDate } : {}),
        }
        const comp = extra?.compensation
        // Una sola transacción (save_staff): empleado y base salarial.
        return run<string>(
          client.rpc('save_staff', {
            p_id: id ?? extra?.draftId ?? crypto.randomUUID(),
            p_create: id === null,
            p_fields: fields,
            p_compensation: comp
              ? {
                  valid_from: comp.validFrom ?? clinicDateKey(),
                  monthly_base_salary: comp.monthlyBaseSalary,
                  salary_day_divisor: comp.salaryDayDivisor,
                  pay_mode: comp.payMode ?? 'salario_comision',
                }
              : null,
          }),
        )
      },
      async compensation(staffId) {
        const rows = await run<Row[]>(
          client
            .from('staff_compensation')
            .select('valid_from, monthly_base_salary, salary_day_divisor, pay_mode')
            .eq('staff_id', staffId)
            .lte('valid_from', clinicDateKey())
            .order('valid_from', { ascending: false })
            .limit(1),
        )
        const r = rows[0]
        return r
          ? {
              validFrom: r.valid_from as string,
              monthlyBaseSalary: r.monthly_base_salary === null ? null : String(r.monthly_base_salary),
              salaryDayDivisor: r.salary_day_divisor as number,
              payMode: ((r.pay_mode as PayMode | null) ?? 'salario_comision') as PayMode,
            }
          : null
      },
      async setCompensation(staffId, input) {
        await run(
          client
            .from('staff_compensation')
            .upsert(
              {
                staff_id: staffId,
                valid_from: input.validFrom ?? clinicDateKey(),
                monthly_base_salary:
                  input.payMode === 'solo_comision' ? (input.monthlyBaseSalary ?? 0) : input.monthlyBaseSalary,
                salary_day_divisor: input.salaryDayDivisor,
                pay_mode: input.payMode ?? 'salario_comision',
              },
              { onConflict: 'staff_id,valid_from' },
            )
            .select('id'),
        )
      },
      async commissionRules() {
        const rows = await run<Row[]>(
          client
            .from('commission_rules')
            .select(
              'id, name, applies_to, rate, service_id, item_id, staff_id, valid_from, valid_to, notes, is_active, source_key, services(name), items(name), staff_members(full_name)',
            )
            .order('applies_to')
            .order('name'),
        )
        return rows.map(
          (r): CommissionRule => ({
            id: r.id as string,
            name: r.name as string,
            appliesTo: r.applies_to as CommissionRule['appliesTo'],
            rate: String(r.rate),
            serviceId: (r.service_id as string | null) ?? null,
            serviceName: (r.services as { name: string } | null)?.name ?? null,
            itemId: (r.item_id as string | null) ?? null,
            itemName: (r.items as { name: string } | null)?.name ?? null,
            staffId: (r.staff_id as string | null) ?? null,
            staffName: (r.staff_members as { full_name: string } | null)?.full_name ?? null,
            validFrom: r.valid_from as string,
            validTo: (r.valid_to as string | null) ?? null,
            notes: (r.notes as string | null) ?? null,
            isActive: r.is_active as boolean,
            fromInitialLoad: r.source_key !== null,
            sourceKey: (r.source_key as string | null) ?? null,
          }),
        )
      },
      async saveCommissionRule(id, input) {
        await save(client, 'commission_rules', id, {
          name: input.name,
          applies_to: input.appliesTo,
          rate: input.rate,
          service_id: input.appliesTo === 'servicio' ? input.serviceId : null,
          item_id: input.appliesTo === 'producto' ? (input.itemId ?? null) : null,
          ...(input.staffId !== undefined ? { staff_id: input.staffId } : {}),
          valid_from: input.validFrom,
          ...(input.validTo !== undefined ? { valid_to: input.validTo } : {}),
          notes: input.notes,
          is_active: input.isActive,
        })
      },
      async newCommissionVersion(id, validFrom, rate, notes) {
        const newId = await run<string>(
          client.rpc('new_commission_rule_version', {
            p_id: id,
            p_valid_from: validFrom,
            p_rate: rate,
            p_notes: notes,
          }),
        )
        return newId
      },
      async reviewFlags() {
        const rows = await run<Row[]>(
          client
            .from('catalog_review_flags')
            .select('id, entity, entity_key, field, reason, message, observed, resolved_at, resolution')
            .order('entity')
            .order('created_at'),
        )
        return rows.map(
          (r): ReviewFlag => ({
            id: r.id as string,
            entity: r.entity as ReviewFlag['entity'],
            entityKey: (r.entity_key as string | null) ?? null,
            field: r.field as string,
            reason: r.reason as ReviewFlag['reason'],
            message: r.message as string,
            observed: ((r.observed as unknown[]) ?? []).map(Number),
            resolvedAt: (r.resolved_at as string | null) ?? null,
            resolution: (r.resolution as ReviewFlag['resolution']) ?? null,
          }),
        )
      },
      async resolveReviewFlag(id, resolution) {
        const { data } = await client.auth.getUser()
        await run(
          client
            .from('catalog_review_flags')
            .update({ resolved_at: new Date().toISOString(), resolved_by: data.user?.id ?? null, resolution })
            .eq('id', id)
            .select('id')
            .single(),
        )
      },
    },
    subscribe(onChange) {
      const channel = client
        .channel('podolife-sincronizacion')
        .on('postgres_changes', { event: '*', schema: 'public' }, (payload) => onChange(payload.table))
        .subscribe()
      return () => {
        void client.removeChannel(channel)
      }
    },
    async ping() {
      await run(
        client
          .from('clinic_settings')
          .select('id', { head: true, count: 'exact' })
          .then((r) => ({ ...r, data: r.error ? null : true })),
      )
    },
  }
}
