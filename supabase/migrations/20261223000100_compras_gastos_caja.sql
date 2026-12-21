-- =============================================================================
-- Podo Life Gestión — Fase 4: compras, gastos y caja.
--
-- Principios:
-- - Cada operación es UNA transacción idempotente (client_request_id + huella del contenido).
-- - Compra inventariable = entrada de inventario con costo, en la misma transacción. Gasto no
--   inventariable = sin stock. Una salida de dinero se registra una sola vez.
-- - Caja por sucursal: una sola caja abierta a la vez. Las ventas, anulaciones, gastos, pagos de
--   compras y (fase 5) adelantos y pagos de planilla quedan ligados a la caja abierta en el momento
--   de registrarse. El cierre bloquea la caja (FOR UPDATE) y las operaciones la leen con FOR SHARE:
--   ninguna operación queda a medias entre dos cajas. El efectivo esperado se deriva de esos
--   registros, sin duplicarlos.
-- - Nada se elimina: los errores se anulan con motivo y su contramovimiento.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Proveedores.
-- ---------------------------------------------------------------------------
create table public.suppliers (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (length(trim(name)) between 1 and 160),
  phone      text check (phone is null or length(trim(phone)) between 1 and 40),
  tax_id     text check (tax_id is null or length(trim(tax_id)) between 1 and 40),
  notes      text check (notes is null or length(notes) <= 500),
  is_active  boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index suppliers_name_key on public.suppliers (lower(trim(name)));

create or replace function public.save_supplier(
  p_id uuid, p_name text, p_phone text default null, p_tax_id text default null, p_notes text default null,
  p_is_active boolean default true
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not public.is_admin() then
    raise exception 'Su usuario no tiene permiso para esta operación.' using errcode = '42501';
  end if;
  if length(coalesce(trim(p_name), '')) = 0 then
    raise exception 'Escriba el nombre del proveedor.' using errcode = 'P0001';
  end if;
  begin
    if p_id is null then
      insert into public.suppliers (name, phone, tax_id, notes, is_active)
      values (trim(p_name), nullif(trim(p_phone), ''), nullif(trim(p_tax_id), ''), nullif(trim(p_notes), ''),
              coalesce(p_is_active, true))
      returning id into v_id;
    else
      update public.suppliers
         set name = trim(p_name), phone = nullif(trim(p_phone), ''), tax_id = nullif(trim(p_tax_id), ''),
             notes = nullif(trim(p_notes), ''), is_active = coalesce(p_is_active, true), updated_at = now()
       where id = p_id
      returning id into v_id;
      if v_id is null then
        raise exception 'No se encontró el proveedor.' using errcode = 'P0002';
      end if;
    end if;
  exception when unique_violation then
    raise exception 'Ya existe un proveedor con ese nombre.' using errcode = 'P0001', hint = 'duplicado';
  end;
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Caja.
-- ---------------------------------------------------------------------------
create table public.cash_sessions (
  id            uuid primary key default gen_random_uuid(),
  number        text not null unique,
  branch_id     uuid not null references public.branches (id) on delete restrict,
  status        text not null default 'abierta' check (status in ('abierta', 'cerrada')),
  opened_at     timestamptz not null default now(),
  opened_by     uuid default auth.uid() references auth.users (id) on delete set null,
  opening_cash  numeric(12, 2) not null check (opening_cash >= 0),
  closed_at     timestamptz,
  closed_by     uuid references auth.users (id) on delete set null,
  expected_cash numeric(12, 2),
  counted_cash  numeric(12, 2) check (counted_cash is null or counted_cash >= 0),
  difference    numeric(12, 2),
  summary       jsonb,
  notes         text check (notes is null or length(notes) <= 500),
  constraint cash_sessions_state check (
    (status = 'abierta' and closed_at is null and counted_cash is null and expected_cash is null and difference is null)
    or (status = 'cerrada' and closed_at is not null and counted_cash is not null and expected_cash is not null
        and difference = counted_cash - expected_cash)
  )
);
create unique index cash_sessions_one_open on public.cash_sessions (branch_id) where status = 'abierta';
create index cash_sessions_branch_idx on public.cash_sessions (branch_id, opened_at desc);

-- Caja abierta de la sucursal, bloqueada en modo compartido hasta el fin de la transacción.
create or replace function public._open_cash_session(p_branch_id uuid)
returns uuid
language sql
security definer
set search_path = ''
as $$
  select id from public.cash_sessions where branch_id = p_branch_id and status = 'abierta' for share
$$;


-- Caja a la que se liga un movimiento. El efectivo exige caja abierta en la sucursal: así todo el
-- efectivo que entra o sale queda en un arqueo. Los demás medios se ligan si hay caja (resumen por medio).
create or replace function public._cash_link(p_branch_id uuid, p_method_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_session uuid := public._open_cash_session(p_branch_id);
begin
  if v_session is null
     and exists (select 1 from public.payment_methods where id = p_method_id and kind = 'efectivo') then
    raise exception 'La caja de la sucursal está cerrada: ábrala para registrar efectivo.'
      using errcode = 'P0001', hint = 'caja_cerrada';
  end if;
  return v_session;
end;
$$;

create table public.cash_movements (
  id                uuid primary key default gen_random_uuid(),
  session_id        uuid not null references public.cash_sessions (id) on delete restrict,
  kind              text not null check (kind in ('ingreso', 'egreso')),
  amount            numeric(12, 2) not null check (amount > 0),
  reason            text not null check (length(trim(reason)) between 3 and 200),
  client_request_id uuid not null unique,
  created_by        uuid default auth.uid() references auth.users (id) on delete set null,
  created_at        timestamptz not null default now()
);
create index cash_movements_session_idx on public.cash_movements (session_id);

-- Las ventas (fase 3) se ligan a la caja abierta al confirmarse y al anularse.
alter table public.sales
  add column cash_session_id uuid references public.cash_sessions (id) on delete restrict,
  add column void_cash_session_id uuid references public.cash_sessions (id) on delete restrict;
create index sales_cash_session_idx on public.sales (cash_session_id);
create index sales_void_cash_session_idx on public.sales (void_cash_session_id);

create or replace function public.link_sale_cash_session()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.cash_session_id := public._open_cash_session(new.branch_id);
  else
    new.cash_session_id := old.cash_session_id;
    new.void_cash_session_id := old.void_cash_session_id;
    if old.status = 'confirmada' and new.status = 'anulada' then
      new.void_cash_session_id := public._open_cash_session(old.branch_id);
      if new.void_cash_session_id is null and exists (
           select 1 from public.sale_payments sp join public.payment_methods pm on pm.id = sp.payment_method_id
            where sp.sale_id = old.id and pm.kind = 'efectivo') then
        raise exception 'La caja de la sucursal está cerrada: ábrala para devolver el efectivo.'
          using errcode = 'P0001', hint = 'caja_cerrada';
      end if;
    end if;
  end if;
  return new;
end;
$$;
-- Se ejecuta antes que sales_guard_change (orden alfabético de los disparadores).
create trigger sales_a_cash_link before insert or update on public.sales
  for each row execute function public.link_sale_cash_session();

-- Un cobro en efectivo solo se acepta si la venta quedó ligada a una caja abierta.
create or replace function public.require_cash_session_for_cash_payment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.payment_methods where id = new.payment_method_id and kind = 'efectivo')
     and (select cash_session_id from public.sales where id = new.sale_id) is null then
    raise exception 'La caja de la sucursal está cerrada: ábrala para cobrar en efectivo.'
      using errcode = 'P0001', hint = 'caja_cerrada';
  end if;
  return new;
end;
$$;
create trigger sale_payments_cash_required before insert on public.sale_payments
  for each row execute function public.require_cash_session_for_cash_payment();

-- ---------------------------------------------------------------------------
-- Inmutabilidad común: solo se permite la transición de anulación.
-- ---------------------------------------------------------------------------
create or replace function public.guard_void_only()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_void_fields text[] := array['status', 'void_reason', 'voided_at', 'voided_by', 'void_cash_session_id',
                                'void_inventory_document_id'];
begin
  if tg_op = 'DELETE' then
    raise exception 'Los registros no se eliminan: anúlelos con un motivo.' using errcode = 'P0001';
  end if;
  if old.status not in ('registrado', 'registrada') then
    raise exception 'El registro ya está anulado.' using errcode = 'P0001';
  end if;
  if (to_jsonb(new) - v_void_fields) is distinct from (to_jsonb(old) - v_void_fields)
     or new.status not in ('anulado', 'anulada') then
    raise exception 'Un registro confirmado solo puede anularse.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create or replace function public.forbid_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Los registros confirmados no se modifican ni se eliminan.' using errcode = 'P0001';
end;
$$;

-- ---------------------------------------------------------------------------
-- Gastos (no inventariables).
-- ---------------------------------------------------------------------------
create table public.expenses (
  id                   uuid primary key default gen_random_uuid(),
  number               text not null unique,
  branch_id            uuid not null references public.branches (id) on delete restrict,
  business_date        date not null,
  category             text not null check (length(trim(category)) between 1 and 80),
  description          text not null check (length(trim(description)) between 1 and 300),
  amount               numeric(12, 2) not null check (amount > 0),
  payment_method_id    uuid not null references public.payment_methods (id) on delete restrict,
  reference            text check (reference is null or length(reference) <= 80),
  supplier_id          uuid references public.suppliers (id) on delete restrict,
  cash_session_id      uuid references public.cash_sessions (id) on delete restrict,
  status               text not null default 'registrado' check (status in ('registrado', 'anulado')),
  void_reason          text,
  voided_at            timestamptz,
  voided_by            uuid references auth.users (id) on delete set null,
  void_cash_session_id uuid references public.cash_sessions (id) on delete restrict,
  client_request_id    uuid not null unique,
  request_fingerprint  jsonb not null,
  created_by           uuid default auth.uid() references auth.users (id) on delete set null,
  created_at           timestamptz not null default now(),
  constraint expenses_void check (
    (status = 'registrado' and voided_at is null and void_reason is null)
    or (status = 'anulado' and voided_at is not null and length(trim(void_reason)) >= 5)
  )
);
create index expenses_date_idx on public.expenses (business_date);
create index expenses_cash_idx on public.expenses (cash_session_id);
create trigger expenses_guard before update or delete on public.expenses
  for each row execute function public.guard_void_only();

create or replace function public.record_expense(p_request_id uuid, p jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_existing public.expenses;
  v_branch public.branches;
  v_method public.payment_methods;
  v_date date := coalesce(nullif(p ->> 'business_date', '')::date, public.clinic_today());
  v_amount numeric := nullif(p ->> 'amount', '')::numeric;
  v_id uuid;
begin
  if not public.is_admin() then
    raise exception 'Su usuario no tiene permiso para esta operación.' using errcode = '42501';
  end if;
  if p_request_id is null or p is null then
    raise exception 'Solicitud incompleta.' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('gasto:' || p_request_id::text, 0));
  select * into v_existing from public.expenses where client_request_id = p_request_id;
  if v_existing.id is not null then
    if v_existing.request_fingerprint is distinct from p then
      raise exception 'El identificador ya se usó para otro gasto.' using errcode = 'P0001', hint = 'solicitud_distinta';
    end if;
    return v_existing.id;
  end if;

  select * into v_branch from public.branches where id = nullif(p ->> 'branch_id', '')::uuid;
  if v_branch.id is null or not v_branch.is_active then
    raise exception 'Seleccione una sucursal activa.' using errcode = 'P0001';
  end if;
  if v_date > public.clinic_today() then
    raise exception 'La fecha del gasto no puede ser futura.' using errcode = 'P0001';
  end if;
  if length(coalesce(trim(p ->> 'category'), '')) = 0 then
    raise exception 'Indique la categoría del gasto.' using errcode = 'P0001';
  end if;
  if length(coalesce(trim(p ->> 'description'), '')) = 0 then
    raise exception 'Describa el gasto.' using errcode = 'P0001';
  end if;
  if v_amount is null or v_amount <= 0 or v_amount <> round(v_amount, 2) then
    raise exception 'Indique un monto válido.' using errcode = 'P0001';
  end if;
  select * into v_method from public.payment_methods where id = nullif(p ->> 'payment_method_id', '')::uuid;
  if v_method.id is null or not v_method.is_active then
    raise exception 'Seleccione un medio de pago activo.' using errcode = 'P0001';
  end if;
  if v_method.requires_reference and length(coalesce(trim(p ->> 'reference'), '')) = 0 then
    raise exception '«%» requiere referencia.', v_method.name using errcode = 'P0001';
  end if;
  if nullif(p ->> 'supplier_id', '') is not null
     and not exists (select 1 from public.suppliers where id = (p ->> 'supplier_id')::uuid) then
    raise exception 'No se encontró el proveedor.' using errcode = 'P0001';
  end if;

  insert into public.expenses (number, branch_id, business_date, category, description, amount, payment_method_id,
                               reference, supplier_id, cash_session_id, client_request_id, request_fingerprint)
  values (public._next_document_number('gasto', 'G'), v_branch.id, v_date, trim(p ->> 'category'),
          trim(p ->> 'description'), v_amount, v_method.id, nullif(trim(p ->> 'reference'), ''),
          nullif(p ->> 'supplier_id', '')::uuid,
          -- El dinero sale de la caja abierta ahora, aunque el comprobante sea de otra fecha.
          public._cash_link(v_branch.id, v_method.id),
          p_request_id, p)
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.void_expense(p_id uuid, p_reason text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.expenses;
begin
  if not public.is_admin() then
    raise exception 'Su usuario no tiene permiso para esta operación.' using errcode = '42501';
  end if;
  select * into v from public.expenses where id = p_id for update;
  if v.id is null then
    raise exception 'No se encontró el gasto.' using errcode = 'P0002';
  end if;
  if v.status = 'anulado' then
    return v.id;
  end if;
  if length(coalesce(trim(p_reason), '')) < 5 then
    raise exception 'Indique el motivo de la anulación (mínimo 5 caracteres).' using errcode = 'P0001';
  end if;
  update public.expenses
     set status = 'anulado', void_reason = trim(p_reason), voided_at = now(), voided_by = auth.uid(),
         void_cash_session_id = case when v.cash_session_id is not null
                                     then public._cash_link(v.branch_id, v.payment_method_id) end
   where id = v.id;
  return v.id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Compras (inventariables): entrada al almacén con costo + pagos (contado o crédito).
-- ---------------------------------------------------------------------------
create table public.purchases (
  id                         uuid primary key default gen_random_uuid(),
  number                     text not null unique,
  supplier_id                uuid not null references public.suppliers (id) on delete restrict,
  branch_id                  uuid not null references public.branches (id) on delete restrict,
  warehouse_id               uuid not null references public.warehouses (id) on delete restrict,
  business_date              date not null,
  invoice_ref                text check (invoice_ref is null or length(invoice_ref) <= 80),
  notes                      text check (notes is null or length(notes) <= 500),
  total                      numeric(12, 2) not null check (total >= 0),
  inventory_document_id      uuid not null references public.inventory_documents (id) on delete restrict,
  status                     text not null default 'registrada' check (status in ('registrada', 'anulada')),
  void_reason                text,
  voided_at                  timestamptz,
  voided_by                  uuid references auth.users (id) on delete set null,
  void_inventory_document_id uuid references public.inventory_documents (id) on delete restrict,
  client_request_id          uuid not null unique,
  request_fingerprint        jsonb not null,
  created_by                 uuid default auth.uid() references auth.users (id) on delete set null,
  created_at                 timestamptz not null default now(),
  constraint purchases_void check (
    (status = 'registrada' and voided_at is null and void_reason is null and void_inventory_document_id is null)
    or (status = 'anulada' and voided_at is not null and length(trim(void_reason)) >= 5)
  )
);
create index purchases_date_idx on public.purchases (business_date);
create index purchases_supplier_idx on public.purchases (supplier_id);
create trigger purchases_guard before update or delete on public.purchases
  for each row execute function public.guard_void_only();

create table public.purchase_lines (
  id          uuid primary key default gen_random_uuid(),
  purchase_id uuid not null references public.purchases (id) on delete restrict,
  line_no     integer not null check (line_no > 0),
  item_id     uuid not null references public.items (id) on delete restrict,
  quantity    numeric(14, 3) not null check (quantity > 0),
  unit_cost   numeric(14, 4) not null check (unit_cost >= 0),
  line_total  numeric(12, 2) not null check (line_total >= 0),
  unique (purchase_id, line_no)
);
create trigger purchase_lines_immutable before update or delete on public.purchase_lines
  for each row execute function public.forbid_change();

create table public.purchase_payments (
  id                uuid primary key default gen_random_uuid(),
  purchase_id       uuid not null references public.purchases (id) on delete restrict,
  entry_type        text not null check (entry_type in ('pago', 'reversa')),
  reverses_id       uuid unique references public.purchase_payments (id) on delete restrict,
  payment_method_id uuid not null references public.payment_methods (id) on delete restrict,
  amount            numeric(12, 2) not null,
  paid_on           date not null,
  reference         text check (reference is null or length(reference) <= 80),
  cash_session_id   uuid references public.cash_sessions (id) on delete restrict,
  client_request_id uuid unique,
  created_by        uuid default auth.uid() references auth.users (id) on delete set null,
  created_at        timestamptz not null default now(),
  constraint purchase_payments_sign check (
    (entry_type = 'pago' and amount > 0 and reverses_id is null)
    or (entry_type = 'reversa' and amount < 0 and reverses_id is not null)
  )
);
create index purchase_payments_purchase_idx on public.purchase_payments (purchase_id);
create index purchase_payments_cash_idx on public.purchase_payments (cash_session_id);
create trigger purchase_payments_immutable before update or delete on public.purchase_payments
  for each row execute function public.forbid_change();

-- Pago de una compra (interno: valida medio y saldo; la compra debe estar bloqueada).
create or replace function public._pay_purchase(
  p_purchase public.purchases, p_request_id uuid, p_method_id uuid, p_amount numeric, p_reference text, p_paid_on date
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_method public.payment_methods;
  v_balance numeric;
  v_id uuid;
begin
  select * into v_method from public.payment_methods where id = p_method_id;
  if v_method.id is null or not v_method.is_active then
    raise exception 'Seleccione un medio de pago activo.' using errcode = 'P0001';
  end if;
  if p_amount is null or p_amount <= 0 or p_amount <> round(p_amount, 2) then
    raise exception 'Indique un monto de pago válido.' using errcode = 'P0001';
  end if;
  if v_method.requires_reference and length(coalesce(trim(p_reference), '')) = 0 then
    raise exception '«%» requiere referencia.', v_method.name using errcode = 'P0001';
  end if;
  select p_purchase.total - coalesce(sum(amount), 0) into v_balance
    from public.purchase_payments where purchase_id = p_purchase.id;
  if p_amount > v_balance then
    raise exception 'El pago (C$ %) supera el saldo pendiente (C$ %).',
      to_char(p_amount, 'FM999G999G990D00'), to_char(v_balance, 'FM999G999G990D00') using errcode = 'P0001';
  end if;
  insert into public.purchase_payments (purchase_id, entry_type, payment_method_id, amount, paid_on, reference,
                                        cash_session_id, client_request_id)
  values (p_purchase.id, 'pago', v_method.id, p_amount, coalesce(p_paid_on, public.clinic_today()),
          nullif(trim(p_reference), ''),
          public._cash_link(p_purchase.branch_id, v_method.id),
          p_request_id)
  returning id into v_id;
  return v_id;
end;
$$;

-- p: { supplier_id, warehouse_id, business_date?, invoice_ref?, notes?,
--      lines: [{ item_id, quantity, unit_cost }], payments: [{ payment_method_id, amount, reference? }] }
-- Lo no pagado queda como cuenta por pagar (crédito).
create or replace function public.record_purchase(p_request_id uuid, p jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_existing public.purchases;
  v_purchase public.purchases;
  v_wh public.warehouses;
  v_date date := coalesce(nullif(p ->> 'business_date', '')::date, public.clinic_today());
  v_line jsonb;
  v_n integer := 0;
  v_item public.items;
  v_qty numeric;
  v_cost numeric;
  v_total numeric := 0;
  v_lines jsonb := '[]'::jsonb;
  v_doc uuid;
  v_id uuid := gen_random_uuid();
  v_number text;
begin
  if not public.is_admin() then
    raise exception 'Su usuario no tiene permiso para esta operación.' using errcode = '42501';
  end if;
  if p_request_id is null or p is null then
    raise exception 'Solicitud incompleta.' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('compra:' || p_request_id::text, 0));
  select * into v_existing from public.purchases where client_request_id = p_request_id;
  if v_existing.id is not null then
    if v_existing.request_fingerprint is distinct from p then
      raise exception 'El identificador ya se usó para otra compra.' using errcode = 'P0001', hint = 'solicitud_distinta';
    end if;
    return v_existing.id;
  end if;

  if not exists (select 1 from public.suppliers where id = nullif(p ->> 'supplier_id', '')::uuid and is_active) then
    raise exception 'Seleccione un proveedor activo.' using errcode = 'P0001';
  end if;
  select * into v_wh from public.warehouses where id = nullif(p ->> 'warehouse_id', '')::uuid;
  if v_wh.id is null or not v_wh.is_active then
    raise exception 'Seleccione un almacén activo.' using errcode = 'P0001';
  end if;
  if v_date > public.clinic_today() then
    raise exception 'La fecha de la compra no puede ser futura.' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p -> 'lines') is distinct from 'array' or jsonb_array_length(p -> 'lines') = 0 then
    raise exception 'Agregue al menos un artículo.' using errcode = 'P0001';
  end if;

  for v_line in select value from jsonb_array_elements(p -> 'lines') loop
    v_n := v_n + 1;
    select * into v_item from public.items where id = nullif(v_line ->> 'item_id', '')::uuid;
    if v_item.id is null then
      raise exception 'Línea %: artículo no encontrado.', v_n using errcode = 'P0001';
    end if;
    v_qty := nullif(v_line ->> 'quantity', '')::numeric;
    v_cost := nullif(v_line ->> 'unit_cost', '')::numeric;
    if v_qty is null or v_qty <= 0 then
      raise exception 'Línea %: la cantidad debe ser mayor que cero.', v_n using errcode = 'P0001';
    end if;
    if v_cost is null or v_cost < 0 then
      raise exception 'Línea %: indique el costo unitario de compra de «%».', v_n, v_item.name using errcode = 'P0001';
    end if;
    v_total := v_total + round(v_qty * v_cost, 2);
    v_lines := v_lines || jsonb_build_object('item_id', v_item.id, 'quantity', v_qty, 'unit_cost', v_cost);
  end loop;

  v_number := public._next_document_number('compra', 'C');
  -- Entrada al almacén en la misma transacción (valida tipo de almacén y aplica costo promedio).
  v_doc := public.post_inventory_document(
    md5('compra:' || p_request_id::text)::uuid, 'entrada', v_wh.id, v_lines, null, null, null, v_number,
    'Compra ' || v_number);

  insert into public.purchases (id, number, supplier_id, branch_id, warehouse_id, business_date, invoice_ref, notes,
                                total, inventory_document_id, client_request_id, request_fingerprint)
  values (v_id, v_number, (p ->> 'supplier_id')::uuid, v_wh.branch_id, v_wh.id, v_date,
          nullif(trim(p ->> 'invoice_ref'), ''), nullif(trim(p ->> 'notes'), ''), v_total, v_doc, p_request_id, p)
  returning * into v_purchase;

  v_n := 0;
  for v_line in select value from jsonb_array_elements(v_lines) loop
    v_n := v_n + 1;
    insert into public.purchase_lines (purchase_id, line_no, item_id, quantity, unit_cost, line_total)
    values (v_id, v_n, (v_line ->> 'item_id')::uuid, (v_line ->> 'quantity')::numeric,
            (v_line ->> 'unit_cost')::numeric,
            round((v_line ->> 'quantity')::numeric * (v_line ->> 'unit_cost')::numeric, 2));
  end loop;

  v_n := 0;
  for v_line in select value from jsonb_array_elements(coalesce(p -> 'payments', '[]'::jsonb)) loop
    v_n := v_n + 1;
    perform public._pay_purchase(v_purchase, md5('compra-pago:' || p_request_id::text || ':' || v_n)::uuid,
                                 nullif(v_line ->> 'payment_method_id', '')::uuid,
                                 nullif(v_line ->> 'amount', '')::numeric, v_line ->> 'reference', v_date);
  end loop;
  return v_id;
end;
$$;

create or replace function public.record_purchase_payment(
  p_request_id uuid, p_purchase_id uuid, p_payment_method_id uuid, p_amount numeric, p_reference text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.purchases;
  v_existing uuid;
begin
  if not public.is_admin() then
    raise exception 'Su usuario no tiene permiso para esta operación.' using errcode = '42501';
  end if;
  select * into v from public.purchases where id = p_purchase_id for update;
  if v.id is null then
    raise exception 'No se encontró la compra.' using errcode = 'P0002';
  end if;
  select id into v_existing from public.purchase_payments where client_request_id = p_request_id;
  if v_existing is not null then
    return v_existing;
  end if;
  if v.status <> 'registrada' then
    raise exception 'La compra está anulada.' using errcode = 'P0001';
  end if;
  return public._pay_purchase(v, p_request_id, p_payment_method_id, p_amount, p_reference, null);
end;
$$;

-- Anulación: devuelve al proveedor lo ingresado (requiere existencia) y revierte los pagos.
create or replace function public.void_purchase(p_id uuid, p_reason text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.purchases;
  v_doc uuid;
  v_lines jsonb;
  r record;
begin
  if not public.is_admin() then
    raise exception 'Su usuario no tiene permiso para esta operación.' using errcode = '42501';
  end if;
  select * into v from public.purchases where id = p_id for update;
  if v.id is null then
    raise exception 'No se encontró la compra.' using errcode = 'P0002';
  end if;
  if v.status = 'anulada' then
    return v.id;
  end if;
  if length(coalesce(trim(p_reason), '')) < 5 then
    raise exception 'Indique el motivo de la anulación (mínimo 5 caracteres).' using errcode = 'P0001';
  end if;
  select jsonb_agg(jsonb_build_object('item_id', item_id, 'quantity', qty) order by item_id) into v_lines
    from (select item_id, sum(quantity) as qty from public.purchase_lines where purchase_id = v.id group by item_id) l;
  v_doc := public.post_inventory_document(
    md5('anula-compra:' || v.id::text)::uuid, 'devolucion_proveedor', v.warehouse_id, v_lines, null, null,
    'Anulación de la compra ' || v.number || ': ' || trim(p_reason), v.number, null);

  for r in
    select pp.* from public.purchase_payments pp
     where pp.purchase_id = v.id and pp.entry_type = 'pago'
       and not exists (select 1 from public.purchase_payments x where x.reverses_id = pp.id)
  loop
    insert into public.purchase_payments (purchase_id, entry_type, reverses_id, payment_method_id, amount, paid_on,
                                          reference, cash_session_id)
    values (v.id, 'reversa', r.id, r.payment_method_id, -r.amount, public.clinic_today(), r.reference,
            case when r.cash_session_id is not null then public._cash_link(v.branch_id, r.payment_method_id) end);
  end loop;

  update public.purchases
     set status = 'anulada', void_reason = trim(p_reason), voided_at = now(), voided_by = auth.uid(),
         void_inventory_document_id = v_doc
   where id = v.id;
  return v.id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Flujos de caja: vista única de todo lo que entra y sale de cada caja (se amplía en la fase 5).
-- Importe con signo: + entra, − sale. payment_method_id null = efectivo (movimiento manual).
-- ---------------------------------------------------------------------------
create or replace view public.cash_flows with (security_invoker = true) as
  select s.cash_session_id as session_id, 'venta'::text as source, s.number as reference, s.sold_at as at,
         sp.payment_method_id, sp.amount
    from public.sales s join public.sale_payments sp on sp.sale_id = s.id
   where s.cash_session_id is not null
  union all
  select s.void_cash_session_id, 'anulacion_venta', s.number, s.voided_at, sp.payment_method_id, -sp.amount
    from public.sales s join public.sale_payments sp on sp.sale_id = s.id
   where s.void_cash_session_id is not null
  union all
  select e.cash_session_id, 'gasto', e.number, e.created_at, e.payment_method_id, -e.amount
    from public.expenses e where e.cash_session_id is not null
  union all
  select e.void_cash_session_id, 'anulacion_gasto', e.number, e.voided_at, e.payment_method_id, e.amount
    from public.expenses e where e.void_cash_session_id is not null
  union all
  select pp.cash_session_id, case pp.entry_type when 'pago' then 'pago_compra' else 'reversa_compra' end, pu.number,
         pp.created_at, pp.payment_method_id, -pp.amount
    from public.purchase_payments pp join public.purchases pu on pu.id = pp.purchase_id
   where pp.cash_session_id is not null
  union all
  select m.session_id, case m.kind when 'ingreso' then 'ingreso_manual' else 'egreso_manual' end, m.reason, m.created_at,
         null, case m.kind when 'ingreso' then m.amount else -m.amount end
    from public.cash_movements m;

-- Resumen de una caja: por medio de pago y por origen; efectivo esperado.
create or replace function public.cash_session_summary(p_session_id uuid)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with s as (select * from public.cash_sessions where id = p_session_id),
  f as (
    select f.source, f.amount, f.payment_method_id,
           coalesce(pm.kind, 'efectivo') as method_kind, coalesce(pm.name, 'Efectivo (manual)') as method_name
      from public.cash_flows f left join public.payment_methods pm on pm.id = f.payment_method_id
     where f.session_id = p_session_id
  )
  select jsonb_build_object(
    'opening_cash', (select opening_cash from s),
    'cash_in', coalesce((select sum(amount) from f where method_kind = 'efectivo' and amount > 0), 0),
    'cash_out', coalesce((select -sum(amount) from f where method_kind = 'efectivo' and amount < 0), 0),
    'expected_cash', (select opening_cash from s) + coalesce((select sum(amount) from f where method_kind = 'efectivo'), 0),
    'by_method', coalesce((
      select jsonb_agg(jsonb_build_object('method', method_name, 'kind', method_kind, 'in', inflow, 'out', outflow,
                                          'net', net) order by method_name)
        from (select method_name, method_kind,
                     coalesce(sum(amount) filter (where amount > 0), 0) as inflow,
                     coalesce(-sum(amount) filter (where amount < 0), 0) as outflow,
                     sum(amount) as net
                from f group by method_name, method_kind) m), '[]'::jsonb),
    'by_source', coalesce((
      select jsonb_agg(jsonb_build_object('source', source, 'count', n, 'amount', total) order by source)
        from (select source, count(*) as n, sum(amount) as total from f group by source) x), '[]'::jsonb)
  )
  from s
$$;

create or replace function public.open_cash_session(p_branch_id uuid, p_opening_cash numeric, p_notes text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not public.is_admin() then
    raise exception 'Su usuario no tiene permiso para esta operación.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.branches where id = p_branch_id and is_active) then
    raise exception 'Seleccione una sucursal activa.' using errcode = 'P0001';
  end if;
  if p_opening_cash is null or p_opening_cash < 0 or p_opening_cash <> round(p_opening_cash, 2) then
    raise exception 'Indique el efectivo inicial (puede ser 0).' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('caja:' || p_branch_id::text, 0));
  if exists (select 1 from public.cash_sessions where branch_id = p_branch_id and status = 'abierta') then
    raise exception 'Ya hay una caja abierta en esta sucursal.' using errcode = 'P0001', hint = 'caja_abierta';
  end if;
  insert into public.cash_sessions (number, branch_id, opening_cash, notes)
  values (public._next_document_number('caja', 'CJ'), p_branch_id, p_opening_cash, nullif(trim(p_notes), ''))
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.record_cash_movement(
  p_request_id uuid, p_session_id uuid, p_kind text, p_amount numeric, p_reason text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text;
  v_id uuid;
begin
  if not public.is_admin() then
    raise exception 'Su usuario no tiene permiso para esta operación.' using errcode = '42501';
  end if;
  select id into v_id from public.cash_movements where client_request_id = p_request_id;
  if v_id is not null then
    return v_id;
  end if;
  select status into v_status from public.cash_sessions where id = p_session_id for share;
  if v_status is distinct from 'abierta' then
    raise exception 'La caja no está abierta.' using errcode = 'P0001';
  end if;
  if p_kind not in ('ingreso', 'egreso') then
    raise exception 'Tipo de movimiento no válido.' using errcode = 'P0001';
  end if;
  if p_amount is null or p_amount <= 0 or p_amount <> round(p_amount, 2) then
    raise exception 'Indique un monto válido.' using errcode = 'P0001';
  end if;
  if length(coalesce(trim(p_reason), '')) < 3 then
    raise exception 'Indique el motivo del movimiento.' using errcode = 'P0001';
  end if;
  insert into public.cash_movements (session_id, kind, amount, reason, client_request_id)
  values (p_session_id, p_kind, p_amount, trim(p_reason), p_request_id)
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.close_cash_session(p_session_id uuid, p_counted_cash numeric, p_notes text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.cash_sessions;
  v_summary jsonb;
  v_expected numeric;
begin
  if not public.is_admin() then
    raise exception 'Su usuario no tiene permiso para esta operación.' using errcode = '42501';
  end if;
  -- Espera a que terminen las operaciones en curso ligadas a esta caja (FOR SHARE).
  select * into v from public.cash_sessions where id = p_session_id for update;
  if v.id is null then
    raise exception 'No se encontró la caja.' using errcode = 'P0002';
  end if;
  if v.status = 'cerrada' then
    return v.id;
  end if;
  if p_counted_cash is null or p_counted_cash < 0 or p_counted_cash <> round(p_counted_cash, 2) then
    raise exception 'Indique el efectivo contado.' using errcode = 'P0001';
  end if;
  v_summary := public.cash_session_summary(v.id);
  v_expected := (v_summary ->> 'expected_cash')::numeric;
  update public.cash_sessions
     set status = 'cerrada', closed_at = now(), closed_by = auth.uid(), expected_cash = v_expected,
         counted_cash = p_counted_cash, difference = p_counted_cash - v_expected, summary = v_summary,
         notes = coalesce(nullif(trim(p_notes), ''), notes)
   where id = v.id;
  return v.id;
end;
$$;

create or replace function public.guard_cash_session()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' or old.status = 'cerrada' then
    raise exception 'Una caja cerrada no se modifica ni se elimina.' using errcode = 'P0001';
  end if;
  if (new.id, new.number, new.branch_id, new.opened_at, new.opened_by, new.opening_cash)
     is distinct from (old.id, old.number, old.branch_id, old.opened_at, old.opened_by, old.opening_cash) then
    raise exception 'La apertura de caja no se modifica.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger cash_sessions_guard before update or delete on public.cash_sessions
  for each row execute function public.guard_cash_session();
create trigger cash_movements_immutable before update or delete on public.cash_movements
  for each row execute function public.forbid_change();

-- ---------------------------------------------------------------------------
-- Reporte de compras y gastos del período (separa inventariable de gasto directo).
-- ---------------------------------------------------------------------------
create or replace function public.report_purchases_expenses(p_from date, p_to date, p_branch_id uuid default null)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with e as (
    select * from public.expenses
     where status = 'registrado' and business_date between p_from and p_to
       and (p_branch_id is null or branch_id = p_branch_id)
  ), c as (
    select * from public.purchases
     where status = 'registrada' and business_date between p_from and p_to
       and (p_branch_id is null or branch_id = p_branch_id)
  ), pay as (
    select purchase_id, sum(amount) as paid from public.purchase_payments group by purchase_id
  )
  select jsonb_build_object(
    'expenses_total', coalesce((select sum(amount) from e), 0),
    'expenses_count', (select count(*) from e),
    'purchases_total', coalesce((select sum(total) from c), 0),
    'purchases_count', (select count(*) from c),
    'by_category', coalesce((select jsonb_agg(jsonb_build_object('category', category, 'count', n, 'amount', amount)
                                              order by amount desc)
                               from (select category, count(*) as n, sum(amount) as amount from e group by category) x),
                            '[]'::jsonb),
    'by_supplier', coalesce((select jsonb_agg(jsonb_build_object('supplier', s.name, 'count', x.n, 'amount', x.amount)
                                              order by x.amount desc)
                               from (select supplier_id, count(*) as n, sum(total) as amount from c group by supplier_id) x
                               join public.suppliers s on s.id = x.supplier_id), '[]'::jsonb),
    -- Cuentas por pagar: saldo vigente de todas las compras (no solo del período).
    'payables', coalesce((select jsonb_agg(jsonb_build_object('purchase_id', pu.id, 'number', pu.number,
                                                              'supplier', s.name, 'date', pu.business_date,
                                                              'total', pu.total,
                                                              'balance', pu.total - coalesce(pay.paid, 0))
                                           order by pu.business_date)
                            from public.purchases pu
                            join public.suppliers s on s.id = pu.supplier_id
                            left join pay on pay.purchase_id = pu.id
                           where pu.status = 'registrada' and pu.total - coalesce(pay.paid, 0) > 0
                             and (p_branch_id is null or pu.branch_id = p_branch_id)), '[]'::jsonb)
  )
$$;

-- ---------------------------------------------------------------------------
-- RLS y privilegios: lectura para el administrador; escrituras solo por las funciones.
-- ---------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array[
    'suppliers', 'cash_sessions', 'cash_movements', 'expenses', 'purchases', 'purchase_lines', 'purchase_payments'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format(
      'create policy %1$I_admin_select on public.%1$I for select to authenticated using ((select public.is_admin()))', t);
  end loop;
end;
$$;
revoke all on public.cash_flows from anon, authenticated;
grant select on public.cash_flows to authenticated;

revoke execute on function public._open_cash_session(uuid) from public, anon, authenticated;
revoke execute on function public._cash_link(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.require_cash_session_for_cash_payment() from public, anon, authenticated;
revoke execute on function public.link_sale_cash_session() from public, anon, authenticated;
revoke execute on function public.guard_void_only() from public, anon, authenticated;
revoke execute on function public.forbid_change() from public, anon, authenticated;
revoke execute on function public.guard_cash_session() from public, anon, authenticated;
revoke execute on function public._pay_purchase(public.purchases, uuid, uuid, numeric, text, date)
  from public, anon, authenticated;
do $$
declare
  f text;
begin
  foreach f in array array[
    'public.save_supplier(uuid, text, text, text, text, boolean)',
    'public.record_expense(uuid, jsonb)',
    'public.void_expense(uuid, text)',
    'public.record_purchase(uuid, jsonb)',
    'public.record_purchase_payment(uuid, uuid, uuid, numeric, text)',
    'public.void_purchase(uuid, text)',
    'public.open_cash_session(uuid, numeric, text)',
    'public.record_cash_movement(uuid, uuid, text, numeric, text)',
    'public.close_cash_session(uuid, numeric, text)',
    'public.cash_session_summary(uuid)',
    'public.report_purchases_expenses(date, date, uuid)'
  ] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end;
$$;

-- Sincronización entre dispositivos.
do $$
declare
  t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    raise notice 'Publicación supabase_realtime inexistente (entorno sin Realtime): se omite.';
    return;
  end if;
  foreach t in array array['suppliers', 'cash_sessions', 'cash_movements', 'expenses', 'purchases', 'purchase_payments'] loop
    if not exists (
      select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end;
$$;
