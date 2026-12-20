-- =============================================================================
-- Podo Life Gestión — Fase 3: inventario permanente.
--
-- Principios:
-- - La existencia es el resultado de los movimientos. `stock_balances` es el saldo vigente,
--   mantenido SOLO por las funciones de este archivo dentro de la misma transacción que el
--   movimiento; un CHECK (quantity >= 0) y el bloqueo de fila impiden existencias negativas
--   incluso con operaciones simultáneas.
-- - Los movimientos y documentos son inmutables: no se editan ni se eliminan. Un error se corrige
--   con otro documento (ajuste, anulación de venta) que queda en el kardex.
-- - Sin existencias ni costos inventados: la existencia inicial se registra por conteo físico
--   (documento «apertura») y el costo solo cuando hay un costo de adquisición verificable.
-- - Costo promedio ponderado por artículo y almacén. Si alguna unidad en existencia no tiene costo
--   verificable, el saldo queda con costo «pendiente» (avg_unit_cost null) y no se valora: no se
--   presentan valores ni utilidades ficticias. Al agotarse, el saldo vuelve a «sin existencia».
-- - Producto comercial (se vende) frente a suministro clínico (se consume en la atención):
--   un almacén «venta» solo admite productos, uno «clínico» solo suministros, «general» ambos.
-- - Lotes y vencimientos para los artículos con `tracks_lots`; las salidas sin lote indicado se
--   asignan por vencimiento más próximo (FEFO).
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Numeración correlativa sin saltos por serie (bloqueo de fila: dos transacciones simultáneas
-- obtienen números consecutivos; si una se revierte, su número no se consume).
-- ---------------------------------------------------------------------------
create table public.document_counters (
  series     text primary key check (series ~ '^[a-z_]{2,30}$'),
  last_value bigint not null default 0 check (last_value >= 0)
);

create or replace function public._next_document_number(p_series text, p_prefix text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v bigint;
begin
  insert into public.document_counters (series) values (p_series) on conflict (series) do nothing;
  update public.document_counters set last_value = last_value + 1 where series = p_series returning last_value into v;
  return p_prefix || '-' || lpad(v::text, 6, '0');
end;
$$;

-- ---------------------------------------------------------------------------
-- Lotes.
-- ---------------------------------------------------------------------------
create table public.stock_lots (
  id         uuid primary key default gen_random_uuid(),
  item_id    uuid not null references public.items (id) on delete restrict,
  lot_code   text not null check (lot_code ~ '^[A-Za-z0-9][A-Za-z0-9._/-]{0,39}$'),
  expires_on date,
  created_at timestamptz not null default now(),
  unique (item_id, lot_code)
);

-- ---------------------------------------------------------------------------
-- Saldos vigentes (derivados de los movimientos; solo los escriben las funciones).
-- ---------------------------------------------------------------------------
create table public.stock_balances (
  warehouse_id     uuid not null references public.warehouses (id) on delete restrict,
  item_id          uuid not null references public.items (id) on delete restrict,
  quantity         numeric(14, 3) not null default 0 check (quantity >= 0),
  avg_unit_cost    numeric(14, 4) check (avg_unit_cost is null or avg_unit_cost >= 0),
  cost_status      text not null default 'sin_existencia'
                     check (cost_status in ('sin_existencia', 'valorado', 'pendiente')),
  last_movement_at timestamptz,
  primary key (warehouse_id, item_id),
  constraint stock_balances_cost_state check (
    (cost_status = 'sin_existencia' and quantity = 0 and avg_unit_cost is null)
    or (cost_status = 'valorado' and quantity > 0 and avg_unit_cost is not null)
    or (cost_status = 'pendiente' and quantity > 0 and avg_unit_cost is null)
  )
);

create index stock_balances_item_idx on public.stock_balances (item_id);

create table public.stock_lot_balances (
  warehouse_id uuid not null references public.warehouses (id) on delete restrict,
  lot_id       uuid not null references public.stock_lots (id) on delete restrict,
  item_id      uuid not null references public.items (id) on delete restrict,
  quantity     numeric(14, 3) not null default 0 check (quantity >= 0),
  primary key (warehouse_id, lot_id)
);

-- ---------------------------------------------------------------------------
-- Documentos y movimientos (libro inmutable).
-- ---------------------------------------------------------------------------
create table public.inventory_documents (
  id                  uuid primary key default gen_random_uuid(),
  number              text not null unique,
  kind                text not null check (kind in (
                        'apertura', 'entrada', 'consumo', 'salida', 'ajuste', 'merma',
                        'devolucion_proveedor', 'transferencia', 'venta', 'anulacion_venta')),
  -- merma: danado | vencido | perdido; ajuste: conteo | correccion.
  subtype             text check (subtype in ('danado', 'vencido', 'perdido', 'conteo', 'correccion')),
  branch_id           uuid not null references public.branches (id) on delete restrict,
  warehouse_id        uuid not null references public.warehouses (id) on delete restrict,
  target_warehouse_id uuid references public.warehouses (id) on delete restrict,
  reason              text check (reason is null or length(trim(reason)) between 3 and 500),
  reference           text check (reference is null or length(trim(reference)) between 1 and 80),
  notes               text check (notes is null or length(notes) <= 1000),
  sale_id             uuid,
  reverses_id         uuid references public.inventory_documents (id) on delete restrict,
  client_request_id   uuid unique,
  request_fingerprint jsonb,
  business_date       date not null default public.clinic_today(),
  created_by          uuid default auth.uid() references auth.users (id) on delete set null,
  created_at          timestamptz not null default now(),
  constraint inventory_documents_transfer check (
    (kind = 'transferencia') = (target_warehouse_id is not null)
    and (target_warehouse_id is null or target_warehouse_id <> warehouse_id)
  ),
  constraint inventory_documents_subtype check (
    (kind = 'merma' and subtype in ('danado', 'vencido', 'perdido'))
    or (kind = 'ajuste' and subtype in ('conteo', 'correccion'))
    or (kind not in ('merma', 'ajuste') and subtype is null)
  ),
  constraint inventory_documents_reason check (
    kind not in ('ajuste', 'merma', 'salida', 'devolucion_proveedor', 'anulacion_venta') or reason is not null
  )
);

create index inventory_documents_date_idx on public.inventory_documents (business_date, kind);
create index inventory_documents_sale_idx on public.inventory_documents (sale_id) where sale_id is not null;

create table public.inventory_movements (
  id             bigint generated always as identity primary key,
  document_id    uuid not null references public.inventory_documents (id) on delete restrict,
  item_id        uuid not null references public.items (id) on delete restrict,
  warehouse_id   uuid not null references public.warehouses (id) on delete restrict,
  lot_id         uuid references public.stock_lots (id) on delete restrict,
  -- Positivo = entrada, negativo = salida.
  quantity       numeric(14, 3) not null check (quantity <> 0),
  -- Costo unitario: en entradas, el costo de adquisición verificable (null = no disponible);
  -- en salidas, el costo promedio del saldo en ese momento (null = pendiente).
  unit_cost      numeric(14, 4) check (unit_cost is null or unit_cost >= 0),
  balance_after  numeric(14, 3) not null check (balance_after >= 0),
  avg_cost_after numeric(14, 4),
  business_date  date not null default public.clinic_today(),
  created_at     timestamptz not null default now()
);

create index inventory_movements_kardex_idx on public.inventory_movements (item_id, warehouse_id, id);
create index inventory_movements_document_idx on public.inventory_movements (document_id);
create index inventory_movements_date_idx on public.inventory_movements (business_date);

comment on table public.inventory_movements is
  'Kardex inmutable. Existencia = suma de movimientos; stock_balances es su saldo vigente.';

-- Inmutabilidad (también frente al propietario de las tablas, salvo superusuario).
create or replace function public.forbid_ledger_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Los registros confirmados no se modifican ni se eliminan: registre una operación compensatoria.'
    using errcode = 'P0001';
end;
$$;

create trigger inventory_movements_immutable before update or delete on public.inventory_movements
  for each row execute function public.forbid_ledger_change();
create trigger inventory_documents_immutable before update or delete on public.inventory_documents
  for each row execute function public.forbid_ledger_change();
create trigger stock_lots_no_delete before delete on public.stock_lots
  for each row execute function public.forbid_ledger_change();

-- ---------------------------------------------------------------------------
-- Núcleo: aplica UN movimiento a un saldo bloqueado. Lo usan todas las operaciones.
-- Los llamadores procesan las líneas ordenadas por (almacén, artículo) para que los bloqueos se
-- tomen siempre en el mismo orden y dos operaciones simultáneas no se bloqueen mutuamente.
-- ---------------------------------------------------------------------------
create or replace function public._apply_stock(
  p_document_id uuid,
  p_item_id uuid,
  p_warehouse_id uuid,
  p_lot_id uuid,
  p_quantity numeric,
  p_unit_cost numeric
)
returns numeric
language plpgsql
security definer
set search_path = ''
as $$
declare
  b public.stock_balances;
  v_item public.items;
  v_lot_qty numeric;
  v_new_qty numeric;
  v_avg numeric;
  v_status text;
  v_cost numeric;
begin
  if p_quantity is null or p_quantity = 0 then
    raise exception 'La cantidad debe ser distinta de cero.' using errcode = 'P0001';
  end if;
  select * into v_item from public.items where id = p_item_id;
  if v_item.tracks_lots and p_lot_id is null then
    raise exception 'El artículo «%» se controla por lote: indique el lote.', v_item.name using errcode = 'P0001';
  end if;
  if not v_item.tracks_lots and p_lot_id is not null then
    raise exception 'El artículo «%» no se controla por lote.', v_item.name using errcode = 'P0001';
  end if;

  insert into public.stock_balances (warehouse_id, item_id) values (p_warehouse_id, p_item_id)
    on conflict do nothing;
  select * into b from public.stock_balances
   where warehouse_id = p_warehouse_id and item_id = p_item_id for update;

  v_new_qty := b.quantity + p_quantity;
  if v_new_qty < 0 then
    raise exception 'Existencia insuficiente de «%»: disponible %, solicitado %.',
      v_item.name, trim(to_char(b.quantity, 'FM999999990.###')), trim(to_char(-p_quantity, 'FM999999990.###'))
      using errcode = 'P0001', hint = 'inventario_insuficiente';
  end if;

  if p_quantity > 0 then
    v_cost := p_unit_cost;
    if b.quantity = 0 then
      v_avg := p_unit_cost;
      v_status := case when p_unit_cost is null then 'pendiente' else 'valorado' end;
    elsif b.cost_status = 'valorado' and p_unit_cost is not null then
      v_avg := round((b.quantity * b.avg_unit_cost + p_quantity * p_unit_cost) / v_new_qty, 4);
      v_status := 'valorado';
    else
      v_avg := null;
      v_status := 'pendiente';
    end if;
  else
    v_cost := b.avg_unit_cost;
    if v_new_qty = 0 then
      v_avg := null;
      v_status := 'sin_existencia';
    else
      v_avg := b.avg_unit_cost;
      v_status := b.cost_status;
    end if;
  end if;

  update public.stock_balances
     set quantity = v_new_qty, avg_unit_cost = v_avg, cost_status = v_status, last_movement_at = now()
   where warehouse_id = p_warehouse_id and item_id = p_item_id;

  if p_lot_id is not null then
    insert into public.stock_lot_balances (warehouse_id, lot_id, item_id) values (p_warehouse_id, p_lot_id, p_item_id)
      on conflict do nothing;
    select quantity into v_lot_qty from public.stock_lot_balances
     where warehouse_id = p_warehouse_id and lot_id = p_lot_id for update;
    if v_lot_qty + p_quantity < 0 then
      raise exception 'Existencia insuficiente del lote indicado de «%».', v_item.name
        using errcode = 'P0001', hint = 'inventario_insuficiente';
    end if;
    update public.stock_lot_balances set quantity = quantity + p_quantity
     where warehouse_id = p_warehouse_id and lot_id = p_lot_id;
  end if;

  insert into public.inventory_movements (document_id, item_id, warehouse_id, lot_id, quantity, unit_cost,
                                          balance_after, avg_cost_after)
  values (p_document_id, p_item_id, p_warehouse_id, p_lot_id, p_quantity, v_cost, v_new_qty, v_avg);
  return v_cost;
end;
$$;

-- Salida de un artículo: con lote indicado, de ese lote; sin lote y con control por lote, por
-- vencimiento más próximo (FEFO). Devuelve el costo total de la salida (null si algún tramo no
-- tiene costo verificable).
create or replace function public._issue_stock(
  p_document_id uuid,
  p_item_id uuid,
  p_warehouse_id uuid,
  p_lot_id uuid,
  p_quantity numeric
)
returns numeric
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item public.items;
  v_available numeric;
  v_remaining numeric := p_quantity;
  v_take numeric;
  v_unit numeric;
  v_total numeric := 0;
  v_known boolean := true;
  r record;
begin
  if p_quantity is null or p_quantity <= 0 then
    raise exception 'La cantidad debe ser mayor que cero.' using errcode = 'P0001';
  end if;
  select * into v_item from public.items where id = p_item_id;
  if not v_item.tracks_lots or p_lot_id is not null then
    v_unit := public._apply_stock(p_document_id, p_item_id, p_warehouse_id, p_lot_id, -p_quantity, null);
    return case when v_unit is null then null else round(v_unit * p_quantity, 4) end;
  end if;
  -- FEFO: bloquea primero el saldo del artículo (mismo orden que _apply_stock) y luego sus lotes.
  insert into public.stock_balances (warehouse_id, item_id) values (p_warehouse_id, p_item_id) on conflict do nothing;
  select quantity into v_available from public.stock_balances
   where warehouse_id = p_warehouse_id and item_id = p_item_id for update;
  if v_available < p_quantity then
    raise exception 'Existencia insuficiente de «%»: disponible %, solicitado %.',
      v_item.name, trim(to_char(v_available, 'FM999999990.###')), trim(to_char(p_quantity, 'FM999999990.###'))
      using errcode = 'P0001', hint = 'inventario_insuficiente';
  end if;
  for r in
    select lb.lot_id, lb.quantity from public.stock_lot_balances lb
      join public.stock_lots l on l.id = lb.lot_id
     where lb.warehouse_id = p_warehouse_id and lb.item_id = p_item_id and lb.quantity > 0
     order by l.expires_on nulls last, l.lot_code
       for update of lb
  loop
    exit when v_remaining <= 0;
    v_take := least(v_remaining, r.quantity);
    v_unit := public._apply_stock(p_document_id, p_item_id, p_warehouse_id, r.lot_id, -v_take, null);
    if v_unit is null then v_known := false; else v_total := v_total + v_unit * v_take; end if;
    v_remaining := v_remaining - v_take;
  end loop;
  if v_remaining > 0 then
    raise exception 'Existencia por lotes insuficiente de «%».', v_item.name
      using errcode = 'P0001', hint = 'inventario_insuficiente';
  end if;
  return case when v_known then round(v_total, 4) else null end;
end;
$$;

-- Lote existente o nuevo (el vencimiento de un lote ya registrado no cambia).
create or replace function public._resolve_lot(p_item_id uuid, p_lot_code text, p_expires_on date, p_create boolean)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.stock_lots;
  v_code text := nullif(trim(p_lot_code), '');
begin
  if v_code is null then
    return null;
  end if;
  select * into v from public.stock_lots where item_id = p_item_id and lot_code = v_code;
  if v.id is not null then
    if p_expires_on is not null and v.expires_on is distinct from p_expires_on then
      raise exception 'El lote % ya está registrado con otro vencimiento (%).', v_code,
        coalesce(to_char(v.expires_on, 'DD/MM/YYYY'), 'sin vencimiento') using errcode = 'P0001';
    end if;
    return v.id;
  end if;
  if not p_create then
    raise exception 'No existe el lote % para este artículo.', v_code using errcode = 'P0001';
  end if;
  insert into public.stock_lots (item_id, lot_code, expires_on) values (p_item_id, v_code, p_expires_on)
    on conflict (item_id, lot_code) do nothing;
  select * into v from public.stock_lots where item_id = p_item_id and lot_code = v_code;
  if p_expires_on is not null and v.expires_on is distinct from p_expires_on then
    raise exception 'El lote % ya está registrado con otro vencimiento.', v_code using errcode = 'P0001';
  end if;
  return v.id;
end;
$$;

-- El tipo de almacén admite el tipo de artículo y el documento.
create or replace function public._assert_item_fits(p_item public.items, p_warehouse public.warehouses, p_kind text)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if p_item.id is null then
    raise exception 'No se encontró el artículo.' using errcode = 'P0001';
  end if;
  if p_warehouse.purpose = 'venta' and p_item.kind <> 'producto' then
    raise exception 'El almacén «%» es de venta: no admite el suministro clínico «%».', p_warehouse.name, p_item.name
      using errcode = 'P0001';
  end if;
  if p_warehouse.purpose = 'clinico' and p_item.kind <> 'suministro' then
    raise exception 'El almacén «%» es clínico: no admite el producto comercial «%».', p_warehouse.name, p_item.name
      using errcode = 'P0001';
  end if;
  if p_kind = 'consumo' and p_item.kind <> 'suministro' then
    raise exception 'El consumo en atención es solo para suministros clínicos; «%» es un producto comercial.', p_item.name
      using errcode = 'P0001';
  end if;
  if p_kind = 'venta' and p_item.kind <> 'producto' then
    raise exception '«%» es un suministro clínico: no se vende.', p_item.name using errcode = 'P0001';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Operación pública: registra un documento de inventario completo en UNA transacción.
--
-- p_kind: apertura | entrada | consumo | salida | ajuste | merma | devolucion_proveedor | transferencia
-- p_lines: [{ item_id, quantity, lot_code?, expires_on?, unit_cost?, counted? }]
--   * apertura / entrada: quantity > 0; unit_cost opcional (solo si es verificable).
--   * consumo / salida / merma / devolucion_proveedor / transferencia: quantity > 0 (sale del almacén).
--   * ajuste (subtype correccion): quantity con signo (+ entrada, − salida); unit_cost opcional en +.
--   * ajuste (subtype conteo): counted = existencia contada; el sistema registra la diferencia.
-- Idempotente por p_request_id: el mismo identificador con el mismo contenido devuelve el mismo
-- documento; con contenido distinto se rechaza.
-- ---------------------------------------------------------------------------
create or replace function public.post_inventory_document(
  p_request_id uuid,
  p_kind text,
  p_warehouse_id uuid,
  p_lines jsonb,
  p_target_warehouse_id uuid default null,
  p_subtype text default null,
  p_reason text default null,
  p_reference text default null,
  p_notes text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_fp jsonb;
  v_existing public.inventory_documents;
  v_wh public.warehouses;
  v_target public.warehouses;
  v_doc uuid;
  v_number text;
  v_item public.items;
  v_line jsonb;
  v_qty numeric;
  v_cost numeric;
  v_lot uuid;
  v_total_cost numeric;
  v_current numeric;
  v_diff numeric;
  v_lines_done integer := 0;
  v_seen_opening uuid[] := '{}';
  r record;
  rl record;
begin
  if not public.is_admin() then
    raise exception 'Su usuario no tiene permiso para esta operación.' using errcode = '42501';
  end if;
  if p_request_id is null then
    raise exception 'Falta el identificador de la solicitud.' using errcode = 'P0001';
  end if;
  if p_kind not in ('apertura', 'entrada', 'consumo', 'salida', 'ajuste', 'merma', 'devolucion_proveedor', 'transferencia') then
    raise exception 'Tipo de documento no permitido: %.', p_kind using errcode = 'P0001';
  end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'Agregue al menos un artículo.' using errcode = 'P0001';
  end if;
  if jsonb_array_length(p_lines) > 200 then
    raise exception 'Máximo 200 líneas por documento.' using errcode = 'P0001';
  end if;

  v_fp := jsonb_build_object('kind', p_kind, 'warehouse_id', p_warehouse_id, 'target_warehouse_id', p_target_warehouse_id,
    'subtype', p_subtype, 'reason', nullif(trim(p_reason), ''), 'reference', nullif(trim(p_reference), ''),
    'notes', nullif(trim(p_notes), ''), 'lines', p_lines);
  perform pg_advisory_xact_lock(hashtextextended('inventario:' || p_request_id::text, 0));
  select * into v_existing from public.inventory_documents where client_request_id = p_request_id;
  if v_existing.id is not null then
    if v_existing.request_fingerprint is distinct from v_fp then
      raise exception 'El identificador de la solicitud ya se usó para otro documento con datos distintos.'
        using errcode = 'P0001', hint = 'solicitud_distinta';
    end if;
    return v_existing.id;
  end if;

  select * into v_wh from public.warehouses where id = p_warehouse_id;
  if v_wh.id is null or not v_wh.is_active then
    raise exception 'Seleccione un almacén activo.' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.branches where id = v_wh.branch_id and is_active) then
    raise exception 'La sucursal del almacén está inactiva.' using errcode = 'P0001';
  end if;
  if p_kind = 'transferencia' then
    select * into v_target from public.warehouses where id = p_target_warehouse_id;
    if v_target.id is null or not v_target.is_active or v_target.id = v_wh.id then
      raise exception 'Seleccione un almacén de destino activo y distinto del de origen.' using errcode = 'P0001';
    end if;
  elsif p_target_warehouse_id is not null then
    raise exception 'Solo las transferencias tienen almacén de destino.' using errcode = 'P0001';
  end if;
  if p_kind = 'ajuste' and coalesce(p_subtype, '') not in ('conteo', 'correccion') then
    raise exception 'Indique si el ajuste es por conteo físico o corrección.' using errcode = 'P0001';
  end if;
  if p_kind = 'merma' and coalesce(p_subtype, '') not in ('danado', 'vencido', 'perdido') then
    raise exception 'Indique si la merma es por producto dañado, vencido o perdido.' using errcode = 'P0001';
  end if;
  if p_kind in ('ajuste', 'merma', 'salida', 'devolucion_proveedor') and length(coalesce(trim(p_reason), '')) < 3 then
    raise exception 'Indique el motivo (mínimo 3 caracteres).' using errcode = 'P0001';
  end if;

  v_number := public._next_document_number('inventario', 'INV');
  insert into public.inventory_documents (number, kind, subtype, branch_id, warehouse_id, target_warehouse_id,
                                          reason, reference, notes, client_request_id, request_fingerprint)
  values (v_number, p_kind, case when p_kind in ('ajuste', 'merma') then p_subtype end, v_wh.branch_id, v_wh.id,
          v_target.id, nullif(trim(p_reason), ''), nullif(trim(p_reference), ''), nullif(trim(p_notes), ''),
          p_request_id, v_fp)
  returning id into v_doc;

  -- Líneas ordenadas por artículo (orden estable de bloqueos).
  for r in
    select l.value as line, (l.value ->> 'item_id')::uuid as item_id, l.ordinality as n
      from jsonb_array_elements(p_lines) with ordinality l
     order by (l.value ->> 'item_id'), l.ordinality
  loop
    v_line := r.line;
    select * into v_item from public.items where id = r.item_id;
    perform public._assert_item_fits(v_item, v_wh, p_kind);
    if p_kind = 'transferencia' then
      perform public._assert_item_fits(v_item, v_target, p_kind);
    end if;
    if not v_item.is_active and p_kind in ('apertura', 'entrada') then
      raise exception 'El artículo «%» está inactivo.', v_item.name using errcode = 'P0001';
    end if;
    v_cost := nullif(v_line ->> 'unit_cost', '')::numeric;
    if v_cost is not null and v_cost < 0 then
      raise exception 'El costo no puede ser negativo.' using errcode = 'P0001';
    end if;

    if p_kind = 'ajuste' and p_subtype = 'conteo' then
      v_qty := nullif(v_line ->> 'counted', '')::numeric;
      if v_qty is null or v_qty < 0 then
        raise exception 'Indique la existencia contada de «%».', v_item.name using errcode = 'P0001';
      end if;
      v_lot := public._resolve_lot(v_item.id, v_line ->> 'lot_code', nullif(v_line ->> 'expires_on', '')::date, true);
      if v_item.tracks_lots and v_lot is null then
        raise exception 'El artículo «%» se controla por lote: indique el lote contado.', v_item.name using errcode = 'P0001';
      end if;
      insert into public.stock_balances (warehouse_id, item_id) values (v_wh.id, v_item.id) on conflict do nothing;
      perform 1 from public.stock_balances where warehouse_id = v_wh.id and item_id = v_item.id for update;
      if v_lot is null then
        select quantity into v_current from public.stock_balances where warehouse_id = v_wh.id and item_id = v_item.id;
      else
        select coalesce(max(quantity), 0) into v_current from public.stock_lot_balances
         where warehouse_id = v_wh.id and lot_id = v_lot;
      end if;
      v_diff := v_qty - v_current;
      if v_diff <> 0 then
        perform public._apply_stock(v_doc, v_item.id, v_wh.id, v_lot, v_diff, case when v_diff > 0 then v_cost end);
        v_lines_done := v_lines_done + 1;
      end if;
      continue;
    end if;

    v_qty := nullif(v_line ->> 'quantity', '')::numeric;
    if v_qty is null or v_qty = 0 or (p_kind <> 'ajuste' and v_qty < 0) then
      raise exception 'Indique una cantidad válida para «%».', v_item.name using errcode = 'P0001';
    end if;

    if p_kind = 'apertura' then
      if v_item.id = any (v_seen_opening)
         or exists (select 1 from public.inventory_movements m
                     where m.item_id = v_item.id and m.warehouse_id = v_wh.id and m.document_id <> v_doc) then
        raise exception 'El artículo «%» ya tiene movimientos en este almacén: use un ajuste por conteo físico.', v_item.name
          using errcode = 'P0001';
      end if;
      if not v_item.tracks_lots then
        v_seen_opening := v_seen_opening || v_item.id;
      end if;
    end if;

    if p_kind in ('apertura', 'entrada') or (p_kind = 'ajuste' and v_qty > 0) then
      v_lot := public._resolve_lot(v_item.id, v_line ->> 'lot_code', nullif(v_line ->> 'expires_on', '')::date, true);
      perform public._apply_stock(v_doc, v_item.id, v_wh.id, v_lot, v_qty, v_cost);
    elsif p_kind = 'transferencia' then
      if v_cost is not null then
        raise exception 'La transferencia conserva el costo del origen: no indique costo.' using errcode = 'P0001';
      end if;
      v_lot := public._resolve_lot(v_item.id, v_line ->> 'lot_code', null, false);
      -- Bloquea ambos saldos en orden de almacén: dos transferencias opuestas simultáneas no se
      -- bloquean mutuamente.
      insert into public.stock_balances (warehouse_id, item_id) values (v_wh.id, v_item.id), (v_target.id, v_item.id)
        on conflict do nothing;
      perform 1 from public.stock_balances
       where item_id = v_item.id and warehouse_id in (v_wh.id, v_target.id)
       order by warehouse_id for update;
      -- Salida del origen y entrada en el destino al mismo costo, en la misma transacción.
      if v_item.tracks_lots and v_lot is null then
        -- Bloquea primero el saldo del artículo en el origen (mismo orden que _apply_stock).
        insert into public.stock_balances (warehouse_id, item_id) values (v_wh.id, v_item.id) on conflict do nothing;
        perform 1 from public.stock_balances where warehouse_id = v_wh.id and item_id = v_item.id for update;
        for rl in
          select l.id as lot_id, lb.quantity from public.stock_lot_balances lb join public.stock_lots l on l.id = lb.lot_id
           where lb.warehouse_id = v_wh.id and lb.item_id = v_item.id and lb.quantity > 0
           order by l.expires_on nulls last, l.lot_code
             for update of lb
        loop
          exit when v_qty <= 0;
          v_diff := least(v_qty, rl.quantity);
          v_cost := public._apply_stock(v_doc, v_item.id, v_wh.id, rl.lot_id, -v_diff, null);
          perform public._apply_stock(v_doc, v_item.id, v_target.id, rl.lot_id, v_diff, v_cost);
          v_qty := v_qty - v_diff;
        end loop;
        if v_qty > 0 then
          raise exception 'Existencia insuficiente de «%» en el almacén de origen.', v_item.name
            using errcode = 'P0001', hint = 'inventario_insuficiente';
        end if;
      else
        v_cost := public._apply_stock(v_doc, v_item.id, v_wh.id, v_lot, -v_qty, null);
        perform public._apply_stock(v_doc, v_item.id, v_target.id, v_lot, v_qty, v_cost);
      end if;
    else
      if v_cost is not null then
        raise exception 'Las salidas se valoran al costo promedio: no indique costo.' using errcode = 'P0001';
      end if;
      v_lot := public._resolve_lot(v_item.id, v_line ->> 'lot_code', null, false);
      v_total_cost := public._issue_stock(v_doc, v_item.id, v_wh.id, v_lot, abs(v_qty));
    end if;
    v_lines_done := v_lines_done + 1;
  end loop;

  if v_lines_done = 0 then
    raise exception 'El conteo coincide con la existencia registrada: no hay diferencias que ajustar.'
      using errcode = 'P0001', hint = 'sin_diferencias';
  end if;
  return v_doc;
end;
$$;

-- ---------------------------------------------------------------------------
-- RLS y privilegios: lectura para el administrador; escrituras solo por las funciones.
-- ---------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array[
    'document_counters', 'stock_lots', 'stock_balances', 'stock_lot_balances', 'inventory_documents', 'inventory_movements'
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

revoke execute on function public._next_document_number(text, text) from public, anon, authenticated;
revoke execute on function public.forbid_ledger_change() from public, anon, authenticated;
revoke execute on function public._apply_stock(uuid, uuid, uuid, uuid, numeric, numeric) from public, anon, authenticated;
revoke execute on function public._issue_stock(uuid, uuid, uuid, uuid, numeric) from public, anon, authenticated;
revoke execute on function public._resolve_lot(uuid, text, date, boolean) from public, anon, authenticated;
revoke execute on function public._assert_item_fits(public.items, public.warehouses, text) from public, anon, authenticated;
revoke execute on function public.post_inventory_document(uuid, text, uuid, jsonb, uuid, text, text, text, text) from public, anon;
grant execute on function public.post_inventory_document(uuid, text, uuid, jsonb, uuid, text, text, text, text) to authenticated;

-- Sincronización entre dispositivos.
do $$
declare
  t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    raise notice 'Publicación supabase_realtime inexistente (entorno sin Realtime): se omite.';
    return;
  end if;
  foreach t in array array['stock_lots', 'stock_balances', 'stock_lot_balances', 'inventory_documents', 'inventory_movements'] loop
    if not exists (
      select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end;
$$;
