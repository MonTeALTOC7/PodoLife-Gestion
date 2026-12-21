-- =============================================================================
-- Podo Life Gestión — Fase 3: ventas (punto de venta) y comisiones devengadas.
--
-- Principios:
-- - Confirmar una venta es UNA transacción: venta, detalle, pagos, salida de inventario,
--   comisiones devengadas, usuario, fecha, hora y sucursal. Si algo falla, nada queda registrado.
-- - Idempotencia: el cliente genera `client_request_id` al abrir el cobro y lo reutiliza en los
--   reintentos. El mismo identificador con el mismo contenido devuelve la misma venta; con otro
--   contenido se rechaza. Un doble clic o una mala conexión no duplican la venta.
-- - Numeración correlativa sin saltos (V-000001…), asignada dentro de la transacción.
-- - Precios congelados por línea: el precio de catálogo vigente y el precio efectivo quedan en la
--   línea; un cambio posterior de precios no altera ventas confirmadas.
-- - Las ventas confirmadas no se eliminan ni se editan. Una anulación justificada registra la
--   reversión del inventario (mismos lotes y costos) y de las comisiones como contramovimientos.
-- - Comisiones: regla vigente (versión, porcentaje), base de cálculo (importe neto de la línea),
--   importe y beneficiario se guardan en la venta; nunca se recalculan. No se activan reglas
--   inactivas ni se inventan porcentajes. La regla «equipo» no se devenga en esta fase: su base y
--   sus beneficiarios están pendientes de confirmación (ver docs/FASE_3.md).
-- - Sin crédito ni caja en esta fase: los pagos cubren el total. La caja (fase 4) conciliará los
--   pagos registrados aquí sin duplicarlos.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Precios vigentes (helpers).
-- ---------------------------------------------------------------------------
create or replace function public.current_item_price(p_item_id uuid, p_on date default null)
returns numeric
language sql
stable
security invoker
set search_path = ''
as $$
  select p.sale_price from public.item_prices p
   where p.item_id = p_item_id and p.valid_from <= coalesce(p_on, public.clinic_today())
   order by p.valid_from desc limit 1
$$;

create or replace function public.current_service_price(p_service_id uuid, p_on date default null)
returns numeric
language sql
stable
security invoker
set search_path = ''
as $$
  select p.price from public.service_prices p
   where p.service_id = p_service_id and p.valid_from <= coalesce(p_on, public.clinic_today())
   order by p.valid_from desc limit 1
$$;

-- ---------------------------------------------------------------------------
-- Ventas.
-- ---------------------------------------------------------------------------
create table public.sales (
  id                  uuid primary key default gen_random_uuid(),
  number              text not null unique,
  status              text not null default 'confirmada' check (status in ('confirmada', 'anulada')),
  branch_id           uuid not null references public.branches (id) on delete restrict,
  warehouse_id        uuid references public.warehouses (id) on delete restrict,
  patient_id          uuid references public.patients (id) on delete restrict,
  appointment_id      uuid references public.appointments (id) on delete restrict,
  customer_name       text check (customer_name is null or length(trim(customer_name)) between 1 and 160),
  subtotal            numeric(12, 2) not null check (subtotal >= 0),
  discount_total      numeric(12, 2) not null default 0 check (discount_total >= 0),
  total               numeric(12, 2) not null check (total >= 0),
  paid_total          numeric(12, 2) not null check (paid_total >= 0),
  change_total        numeric(12, 2) not null default 0 check (change_total >= 0),
  discount_reason     text check (discount_reason is null or length(trim(discount_reason)) between 3 and 300),
  notes               text check (notes is null or length(notes) <= 1000),
  client_request_id   uuid not null unique,
  request_fingerprint jsonb not null,
  business_date       date not null default public.clinic_today(),
  sold_at             timestamptz not null default now(),
  created_by          uuid default auth.uid() references auth.users (id) on delete set null,
  voided_at           timestamptz,
  voided_by           uuid references auth.users (id) on delete set null,
  void_reason         text check (void_reason is null or length(trim(void_reason)) between 5 and 500),
  void_business_date  date,
  constraint sales_totals check (total = subtotal - discount_total and paid_total = total),
  constraint sales_discount_reason check (discount_total = 0 or discount_reason is not null),
  constraint sales_void_state check (
    (status = 'confirmada' and voided_at is null and void_reason is null and void_business_date is null)
    or (status = 'anulada' and voided_at is not null and void_reason is not null and void_business_date is not null)
  )
);

create index sales_business_date_idx on public.sales (business_date, branch_id);
create index sales_patient_idx on public.sales (patient_id) where patient_id is not null;
-- Una cita se cobra una sola vez (la anulación libera la cita para un nuevo cobro).
create unique index sales_appointment_once on public.sales (appointment_id)
  where appointment_id is not null and status = 'confirmada';

alter table public.inventory_documents
  add constraint inventory_documents_sale_fk foreign key (sale_id) references public.sales (id) on delete restrict;

create table public.sale_lines (
  id            uuid primary key default gen_random_uuid(),
  sale_id       uuid not null references public.sales (id) on delete restrict,
  line_no       smallint not null check (line_no between 1 and 200),
  kind          text not null check (kind in ('producto', 'servicio')),
  item_id       uuid references public.items (id) on delete restrict,
  service_id    uuid references public.services (id) on delete restrict,
  description   text not null check (length(trim(description)) between 1 and 160),
  -- Servicio: técnico responsable (obligatorio). Producto: vendedor (opcional; sin vendedor no hay comisión).
  staff_id      uuid references public.staff_members (id) on delete restrict,
  quantity      numeric(12, 3) not null check (quantity > 0),
  -- Precio de catálogo vigente al vender (null = sin tarifa registrada) y precio efectivo aplicado.
  catalog_price numeric(12, 2) check (catalog_price is null or catalog_price >= 0),
  unit_price    numeric(12, 2) not null check (unit_price >= 0),
  discount      numeric(12, 2) not null default 0 check (discount >= 0),
  line_total    numeric(12, 2) not null check (line_total >= 0),
  -- Costo de la salida de inventario (productos); null = costo pendiente o servicio.
  cost_total    numeric(14, 4) check (cost_total is null or cost_total >= 0),
  unique (sale_id, line_no),
  constraint sale_lines_target check (
    (kind = 'producto' and item_id is not null and service_id is null)
    or (kind = 'servicio' and service_id is not null and item_id is null and staff_id is not null)
  ),
  constraint sale_lines_amounts check (
    discount <= round(quantity * unit_price, 2) and line_total = round(quantity * unit_price, 2) - discount
  )
);

create index sale_lines_sale_idx on public.sale_lines (sale_id);
create index sale_lines_item_idx on public.sale_lines (item_id) where item_id is not null;
create index sale_lines_service_idx on public.sale_lines (service_id) where service_id is not null;
create index sale_lines_staff_idx on public.sale_lines (staff_id) where staff_id is not null;

create table public.sale_payments (
  id                uuid primary key default gen_random_uuid(),
  sale_id           uuid not null references public.sales (id) on delete restrict,
  line_no           smallint not null check (line_no between 1 and 20),
  payment_method_id uuid not null references public.payment_methods (id) on delete restrict,
  amount            numeric(12, 2) not null check (amount > 0),
  -- Efectivo recibido (solo medios «efectivo»); el vuelto es tendered − amount.
  tendered          numeric(12, 2) check (tendered is null or tendered >= amount),
  reference         text check (reference is null or length(trim(reference)) between 1 and 80),
  unique (sale_id, line_no)
);

create index sale_payments_sale_idx on public.sale_payments (sale_id);
create index sale_payments_method_idx on public.sale_payments (payment_method_id);

-- ---------------------------------------------------------------------------
-- Comisiones devengadas (libro para la futura planilla, fase 5).
-- Devengo positivo al confirmar; reversa negativa (contramovimiento) al anular.
-- `payroll_settlement_id` quedará referenciado por la liquidación de planilla de la fase 5: una
-- comisión se liquida una sola vez y nunca se recalcula.
-- ---------------------------------------------------------------------------
create table public.commission_entries (
  id                    uuid primary key default gen_random_uuid(),
  sale_id               uuid not null references public.sales (id) on delete restrict,
  sale_line_id          uuid not null references public.sale_lines (id) on delete restrict,
  staff_id              uuid not null references public.staff_members (id) on delete restrict,
  entry_type            text not null check (entry_type in ('devengo', 'reversa')),
  reverses_id           uuid unique references public.commission_entries (id) on delete restrict,
  rule_id               uuid not null references public.commission_rules (id) on delete restrict,
  rule_name             text not null,
  applies_to            text not null check (applies_to in ('servicio', 'producto')),
  rule_valid_from       date not null,
  rate                  numeric(7, 6) not null check (rate >= 0 and rate <= 1),
  base_amount           numeric(12, 2) not null,
  amount                numeric(12, 2) not null,
  business_date         date not null default public.clinic_today(),
  payroll_settlement_id uuid,
  created_by            uuid default auth.uid() references auth.users (id) on delete set null,
  created_at            timestamptz not null default now(),
  constraint commission_entries_sign check (
    (entry_type = 'devengo' and reverses_id is null and base_amount >= 0 and amount >= 0)
    or (entry_type = 'reversa' and reverses_id is not null and base_amount <= 0 and amount <= 0)
  )
);

create unique index commission_entries_line_once on public.commission_entries (sale_line_id) where entry_type = 'devengo';
create index commission_entries_staff_date_idx on public.commission_entries (staff_id, business_date);

comment on column public.commission_entries.payroll_settlement_id is
  'Fase 5: liquidación de planilla que incluyó esta comisión (se enlaza una sola vez).';

-- Inmutabilidad del detalle, los pagos y las comisiones. La venta solo cambia de estado al anularse.
create trigger sale_payments_immutable before update or delete on public.sale_payments
  for each row execute function public.forbid_ledger_change();
create trigger commission_entries_no_delete before delete on public.commission_entries
  for each row execute function public.forbid_ledger_change();


-- Solo la liquidación de planilla (fase 5) podrá enlazar una comisión; el resto es inmutable.
create or replace function public.guard_commission_entry()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (new.id, new.sale_id, new.sale_line_id, new.staff_id, new.entry_type, new.reverses_id, new.rule_id, new.rule_name,
      new.applies_to, new.rule_valid_from, new.rate, new.base_amount, new.amount, new.business_date, new.created_by,
      new.created_at)
     is distinct from
     (old.id, old.sale_id, old.sale_line_id, old.staff_id, old.entry_type, old.reverses_id, old.rule_id, old.rule_name,
      old.applies_to, old.rule_valid_from, old.rate, old.base_amount, old.amount, old.business_date, old.created_by,
      old.created_at)
     or (old.payroll_settlement_id is not null
         -- Solo la anulación de una planilla sin pagos (fase 5) libera las comisiones liquidadas.
         and not (new.payroll_settlement_id is null and current_setting('app.payroll_void', true) = 'on')) then
    raise exception 'Las comisiones devengadas no se modifican: se revierten al anular la venta.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create trigger commission_entries_guard before update on public.commission_entries
  for each row execute function public.guard_commission_entry();

-- ---------------------------------------------------------------------------
-- Confirmar una venta.
-- p_sale: {
--   branch_id, warehouse_id?, patient_id?, appointment_id?, customer_name?, notes?, discount_reason?,
--   lines: [{ kind: 'producto'|'servicio', item_id?, service_id?, staff_id?, quantity, unit_price, discount? }],
--   payments: [{ payment_method_id, amount, tendered?, reference? }]
-- }
-- Productos: unit_price debe coincidir con el precio vigente (si cambió, se rechaza para que el
-- cajero lo vea). Servicios: la tarifa es una referencia; el precio efectivo se registra junto a
-- la tarifa de catálogo vigente.
-- ---------------------------------------------------------------------------
create or replace function public.confirm_sale(p_request_id uuid, p_sale jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_existing public.sales;
  v_branch public.branches;
  v_wh public.warehouses;
  v_patient uuid := nullif(p_sale ->> 'patient_id', '')::uuid;
  v_appt public.appointments;
  v_sale uuid := gen_random_uuid();
  v_number text;
  v_doc uuid;
  v_today date := public.clinic_today();
  v_line jsonb;
  v_n integer := 0;
  v_kind text;
  v_item public.items;
  v_service public.services;
  v_staff public.staff_members;
  v_qty numeric;
  v_price numeric;
  v_catalog numeric;
  v_discount numeric;
  v_gross numeric;
  v_subtotal numeric := 0;
  v_discount_total numeric := 0;
  v_total numeric;
  v_paid numeric := 0;
  v_change numeric := 0;
  v_method public.payment_methods;
  v_amount numeric;
  v_tendered numeric;
  v_has_products boolean := false;
  v_line_id uuid;
  v_cost numeric;
  v_rule public.commission_rules;
  r record;
begin
  if not public.is_admin() then
    raise exception 'Su usuario no tiene permiso para esta operación.' using errcode = '42501';
  end if;
  if p_request_id is null or p_sale is null or jsonb_typeof(p_sale) <> 'object' then
    raise exception 'Solicitud de venta incompleta.' using errcode = 'P0001';
  end if;

  -- Idempotencia: serializa por identificador de solicitud.
  perform pg_advisory_xact_lock(hashtextextended('venta:' || p_request_id::text, 0));
  select * into v_existing from public.sales where client_request_id = p_request_id;
  if v_existing.id is not null then
    if v_existing.request_fingerprint is distinct from p_sale then
      raise exception 'El identificador del cobro ya se usó para otra venta con datos distintos.'
        using errcode = 'P0001', hint = 'solicitud_distinta';
    end if;
    return v_existing.id;
  end if;

  select * into v_branch from public.branches where id = nullif(p_sale ->> 'branch_id', '')::uuid;
  if v_branch.id is null or not v_branch.is_active then
    raise exception 'Seleccione una sucursal activa.' using errcode = 'P0001';
  end if;

  if jsonb_typeof(p_sale -> 'lines') is distinct from 'array' or jsonb_array_length(p_sale -> 'lines') = 0 then
    raise exception 'Agregue al menos un producto o servicio.' using errcode = 'P0001';
  end if;
  if jsonb_array_length(p_sale -> 'lines') > 200 then
    raise exception 'Máximo 200 líneas por venta.' using errcode = 'P0001';
  end if;
  if exists (select 1 from jsonb_array_elements(p_sale -> 'lines') l where l ->> 'kind' = 'producto') then
    v_has_products := true;
    select * into v_wh from public.warehouses where id = nullif(p_sale ->> 'warehouse_id', '')::uuid;
    if v_wh.id is null or not v_wh.is_active or v_wh.branch_id <> v_branch.id or v_wh.purpose = 'clinico' then
      raise exception 'Seleccione un almacén de venta activo de la sucursal.' using errcode = 'P0001';
    end if;
  end if;

  if nullif(p_sale ->> 'appointment_id', '') is not null then
    select * into v_appt from public.appointments where id = (p_sale ->> 'appointment_id')::uuid for update;
    if v_appt.id is null then
      raise exception 'No se encontró la cita.' using errcode = 'P0001';
    end if;
    if v_appt.status in ('cancelada', 'no_asistio') then
      raise exception 'La cita está cancelada o el paciente no asistió: no se puede cobrar.' using errcode = 'P0001';
    end if;
    if v_appt.branch_id <> v_branch.id then
      raise exception 'La cita es de otra sucursal: cóbrela en su sucursal.' using errcode = 'P0001';
    end if;
    if v_patient is not null and v_patient <> v_appt.patient_id then
      raise exception 'La cita corresponde a otro paciente.' using errcode = 'P0001';
    end if;
    v_patient := v_appt.patient_id;
    if exists (select 1 from public.sales s where s.appointment_id = v_appt.id and s.status = 'confirmada') then
      raise exception 'La cita ya tiene un cobro confirmado.' using errcode = 'P0001', hint = 'cita_cobrada';
    end if;
  end if;
  if v_patient is not null and not exists (select 1 from public.patients where id = v_patient) then
    raise exception 'No se encontró el paciente.' using errcode = 'P0001';
  end if;

  v_number := public._next_document_number('venta', 'V');
  -- Totales provisionales: se completan al final (las restricciones se validan al actualizar).
  insert into public.sales (id, number, branch_id, warehouse_id, patient_id, appointment_id, customer_name,
                            subtotal, discount_total, total, paid_total, discount_reason, notes,
                            client_request_id, request_fingerprint, business_date)
  values (v_sale, v_number, v_branch.id, v_wh.id, v_patient, v_appt.id, nullif(trim(p_sale ->> 'customer_name'), ''),
          0, 0, 0, 0, nullif(trim(p_sale ->> 'discount_reason'), ''), nullif(trim(p_sale ->> 'notes'), ''),
          p_request_id, p_sale, v_today);
  -- Venta en construcción: los disparadores de inmutabilidad permiten completar totales y costos
  -- de ESTA venta solo dentro de esta transacción (marca local que se limpia al terminar).
  perform set_config('app.sale_draft', v_sale::text, true);

  if v_has_products then
    insert into public.inventory_documents (number, kind, branch_id, warehouse_id, sale_id, business_date)
    values (public._next_document_number('inventario', 'INV'), 'venta', v_branch.id, v_wh.id, v_sale, v_today)
    returning id into v_doc;
  end if;

  -- Líneas en el orden del comprobante; las salidas de inventario se aplican después, por artículo.
  for v_line in select value from jsonb_array_elements(p_sale -> 'lines') loop
    v_n := v_n + 1;
    v_kind := v_line ->> 'kind';
    v_qty := nullif(v_line ->> 'quantity', '')::numeric;
    v_price := nullif(v_line ->> 'unit_price', '')::numeric;
    v_discount := coalesce(nullif(v_line ->> 'discount', '')::numeric, 0);
    v_staff := null;
    if nullif(v_line ->> 'staff_id', '') is not null then
      select * into v_staff from public.staff_members where id = (v_line ->> 'staff_id')::uuid;
      if v_staff.id is null or not v_staff.is_active then
        raise exception 'Línea %: el empleado indicado no está activo.', v_n using errcode = 'P0001';
      end if;
    end if;
    if v_qty is null or v_qty <= 0 then
      raise exception 'Línea %: la cantidad debe ser mayor que cero.', v_n using errcode = 'P0001';
    end if;
    if v_discount < 0 or v_discount <> round(v_discount, 2) then
      raise exception 'Línea %: descuento inválido.', v_n using errcode = 'P0001';
    end if;

    if v_kind = 'producto' then
      select * into v_item from public.items where id = nullif(v_line ->> 'item_id', '')::uuid;
      if v_item.id is null or not v_item.is_active then
        raise exception 'Línea %: el producto no existe o está inactivo.', v_n using errcode = 'P0001';
      end if;
      perform public._assert_item_fits(v_item, v_wh, 'venta');
      v_catalog := public.current_item_price(v_item.id, v_today);
      if v_catalog is null then
        raise exception 'El producto «%» no tiene precio de venta vigente. Regístrelo en Inventario.', v_item.name
          using errcode = 'P0001';
      end if;
      if v_price is distinct from v_catalog then
        raise exception 'El precio de «%» cambió a C$ %. Actualice el carrito y confirme de nuevo.',
          v_item.name, to_char(v_catalog, 'FM999G999G990D00') using errcode = 'P0001', hint = 'venta_precio';
      end if;
      insert into public.sale_lines (sale_id, line_no, kind, item_id, description, staff_id, quantity, catalog_price,
                                     unit_price, discount, line_total)
      values (v_sale, v_n, 'producto', v_item.id, v_item.name, v_staff.id, v_qty, v_catalog, v_price, v_discount,
              round(v_qty * v_price, 2) - v_discount)
      returning id into v_line_id;
    elsif v_kind = 'servicio' then
      select * into v_service from public.services where id = nullif(v_line ->> 'service_id', '')::uuid;
      if v_service.id is null or not v_service.is_active then
        raise exception 'Línea %: el servicio no existe o está inactivo.', v_n using errcode = 'P0001';
      end if;
      if v_qty <> trunc(v_qty) then
        raise exception 'Línea %: los servicios se cobran en unidades enteras.', v_n using errcode = 'P0001';
      end if;
      if v_staff.id is null or not v_staff.is_technician then
        raise exception 'Indique el técnico responsable de «%».', v_service.name using errcode = 'P0001';
      end if;
      if exists (select 1 from public.service_staff ss where ss.service_id = v_service.id)
         and not exists (select 1 from public.service_staff ss where ss.service_id = v_service.id and ss.staff_id = v_staff.id) then
        raise exception '% no está habilitado para «%».', v_staff.full_name, v_service.name using errcode = 'P0001';
      end if;
      if v_price is null or v_price < 0 or v_price <> round(v_price, 2) then
        raise exception 'Indique el precio de «%».', v_service.name using errcode = 'P0001';
      end if;
      v_catalog := public.current_service_price(v_service.id, v_today);
      insert into public.sale_lines (sale_id, line_no, kind, service_id, description, staff_id, quantity, catalog_price,
                                     unit_price, discount, line_total)
      values (v_sale, v_n, 'servicio', v_service.id, v_service.name, v_staff.id, v_qty, v_catalog, v_price, v_discount,
              round(v_qty * v_price, 2) - v_discount)
      returning id into v_line_id;
    else
      raise exception 'Línea %: tipo de línea no válido.', v_n using errcode = 'P0001';
    end if;

    v_gross := round(v_qty * v_price, 2);
    if v_discount > v_gross then
      raise exception 'Línea %: el descuento supera el importe.', v_n using errcode = 'P0001';
    end if;
    v_subtotal := v_subtotal + v_gross;
    v_discount_total := v_discount_total + v_discount;

    -- Comisión devengada con la regla vigente del día de la venta (solo reglas activas).
    if v_staff.id is not null then
      v_rule := public.effective_commission_rule(v_kind, v_staff.id, v_service.id, v_item.id, v_today);
      if v_rule.id is not null then
        insert into public.commission_entries (sale_id, sale_line_id, staff_id, entry_type, rule_id, rule_name, applies_to,
                                               rule_valid_from, rate, base_amount, amount, business_date)
        values (v_sale, v_line_id, v_staff.id, 'devengo', v_rule.id, v_rule.name, v_rule.applies_to, v_rule.valid_from,
                v_rule.rate, v_gross - v_discount, round((v_gross - v_discount) * v_rule.rate, 2), v_today);
      end if;
    end if;
    v_item := null;
    v_service := null;
  end loop;

  -- Salidas de inventario agrupadas por artículo y en orden de artículo (bloqueos ordenados).
  if v_has_products then
    for r in
      select sl.item_id, sum(sl.quantity) as qty from public.sale_lines sl
       where sl.sale_id = v_sale and sl.kind = 'producto' group by sl.item_id order by sl.item_id
    loop
      v_cost := public._issue_stock(v_doc, r.item_id, v_wh.id, null, r.qty);
      -- Costo por línea, proporcional a la cantidad (null si el saldo no tenía costo verificable).
      update public.sale_lines sl
         set cost_total = case when v_cost is null then null else round(v_cost * sl.quantity / r.qty, 4) end
       where sl.sale_id = v_sale and sl.item_id = r.item_id;
    end loop;
  end if;

  v_total := v_subtotal - v_discount_total;
  if v_discount_total > 0 and length(coalesce(trim(p_sale ->> 'discount_reason'), '')) < 3 then
    raise exception 'Indique el motivo del descuento autorizado.' using errcode = 'P0001';
  end if;

  -- Pagos (uno o varios medios). Deben cubrir exactamente el total.
  if v_total > 0 and (jsonb_typeof(p_sale -> 'payments') is distinct from 'array'
                      or jsonb_array_length(p_sale -> 'payments') = 0) then
    raise exception 'Registre al menos un pago.' using errcode = 'P0001';
  end if;
  v_n := 0;
  for v_line in select value from jsonb_array_elements(coalesce(p_sale -> 'payments', '[]'::jsonb)) loop
    v_n := v_n + 1;
    select * into v_method from public.payment_methods where id = nullif(v_line ->> 'payment_method_id', '')::uuid;
    if v_method.id is null or not v_method.is_active then
      raise exception 'Pago %: seleccione un medio de pago activo.', v_n using errcode = 'P0001';
    end if;
    v_amount := nullif(v_line ->> 'amount', '')::numeric;
    if v_amount is null or v_amount <= 0 or v_amount <> round(v_amount, 2) then
      raise exception 'Pago %: importe inválido.', v_n using errcode = 'P0001';
    end if;
    v_tendered := nullif(v_line ->> 'tendered', '')::numeric;
    if v_tendered is not null and (v_method.kind <> 'efectivo' or v_tendered < v_amount) then
      raise exception 'Pago %: el efectivo recibido solo aplica a efectivo y no puede ser menor que el importe.', v_n
        using errcode = 'P0001';
    end if;
    if v_method.requires_reference and length(coalesce(trim(v_line ->> 'reference'), '')) = 0 then
      raise exception 'Pago %: «%» requiere referencia.', v_n, v_method.name using errcode = 'P0001';
    end if;
    insert into public.sale_payments (sale_id, line_no, payment_method_id, amount, tendered, reference)
    values (v_sale, v_n, v_method.id, v_amount, v_tendered, nullif(trim(v_line ->> 'reference'), ''));
    v_paid := v_paid + v_amount;
    v_change := v_change + coalesce(v_tendered - v_amount, 0);
  end loop;
  if v_paid <> v_total then
    raise exception 'Los pagos (C$ %) no coinciden con el total (C$ %).',
      to_char(v_paid, 'FM999G999G990D00'), to_char(v_total, 'FM999G999G990D00')
      using errcode = 'P0001', hint = 'venta_pagos';
  end if;

  update public.sales
     set subtotal = v_subtotal, discount_total = v_discount_total, total = v_total, paid_total = v_paid,
         change_total = v_change
   where id = v_sale;
  perform set_config('app.sale_draft', '', true);
  return v_sale;
end;
$$;

-- Inmutabilidad de la venta: solo puede anularse. Excepción: la venta en construcción dentro de
-- confirm_sale (misma transacción) completa sus totales.
create or replace function public.guard_sale_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and coalesce(current_setting('app.sale_draft', true), '') = old.id::text
     and old.status = 'confirmada' and new.status = 'confirmada' then
    return new;
  end if;
  if tg_op = 'DELETE' then
    raise exception 'Las ventas confirmadas no se eliminan: anúlelas con un motivo.' using errcode = 'P0001';
  end if;
  if old.status = 'anulada' then
    raise exception 'La venta ya está anulada.' using errcode = 'P0001';
  end if;
  if new.status <> 'anulada'
     or (new.id, new.number, new.branch_id, new.warehouse_id, new.patient_id, new.appointment_id, new.customer_name,
         new.subtotal, new.discount_total, new.total, new.paid_total, new.change_total, new.discount_reason, new.notes,
         new.client_request_id, new.request_fingerprint, new.business_date, new.sold_at, new.created_by)
        is distinct from
        (old.id, old.number, old.branch_id, old.warehouse_id, old.patient_id, old.appointment_id, old.customer_name,
         old.subtotal, old.discount_total, old.total, old.paid_total, old.change_total, old.discount_reason, old.notes,
         old.client_request_id, old.request_fingerprint, old.business_date, old.sold_at, old.created_by) then
    raise exception 'Una venta confirmada solo puede anularse.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

-- Las líneas de la venta en construcción reciben su costo de inventario en la misma transacción.
create or replace function public.guard_sale_line_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and coalesce(current_setting('app.sale_draft', true), '') = old.sale_id::text
     and (to_jsonb(new) - 'cost_total') = (to_jsonb(old) - 'cost_total') then
    return new;
  end if;
  raise exception 'Los registros confirmados no se modifican ni se eliminan: registre una operación compensatoria.'
    using errcode = 'P0001';
end;
$$;

create trigger sales_guard_change before update or delete on public.sales
  for each row execute function public.guard_sale_change();
create trigger sale_lines_immutable before update or delete on public.sale_lines
  for each row execute function public.guard_sale_line_change();

-- ---------------------------------------------------------------------------
-- Anular una venta: reversión completa y auditable. Idempotente (anular dos veces devuelve la
-- misma anulación). Reingresa exactamente los lotes y costos que salieron y revierte las comisiones.
-- ---------------------------------------------------------------------------
create or replace function public.void_sale(p_sale_id uuid, p_reason text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.sales;
  v_doc uuid;
  v_today date := public.clinic_today();
  m record;
begin
  if not public.is_admin() then
    raise exception 'Su usuario no tiene permiso para esta operación.' using errcode = '42501';
  end if;
  select * into v from public.sales where id = p_sale_id for update;
  if v.id is null then
    raise exception 'No se encontró la venta.' using errcode = 'P0002';
  end if;
  if v.status = 'anulada' then
    return v.id;
  end if;
  if length(coalesce(trim(p_reason), '')) < 5 then
    raise exception 'Indique el motivo de la anulación (mínimo 5 caracteres).' using errcode = 'P0001';
  end if;

  -- Reingreso de inventario: contramovimiento de cada salida, en orden de artículo.
  if exists (select 1 from public.inventory_documents d where d.sale_id = v.id and d.kind = 'venta') then
    insert into public.inventory_documents (number, kind, branch_id, warehouse_id, sale_id, reason, reverses_id, business_date)
    select public._next_document_number('inventario', 'INV'), 'anulacion_venta', d.branch_id, d.warehouse_id, v.id,
           trim(p_reason), d.id, v_today
      from public.inventory_documents d where d.sale_id = v.id and d.kind = 'venta'
    returning id into v_doc;
    for m in
      select mv.item_id, mv.warehouse_id, mv.lot_id, mv.quantity, mv.unit_cost
        from public.inventory_movements mv
        join public.inventory_documents d on d.id = mv.document_id
       where d.sale_id = v.id and d.kind = 'venta'
       order by mv.warehouse_id, mv.item_id, mv.id
    loop
      perform public._apply_stock(v_doc, m.item_id, m.warehouse_id, m.lot_id, -m.quantity, m.unit_cost);
    end loop;
  end if;

  -- Reversa de comisiones (contramovimientos negativos).
  insert into public.commission_entries (sale_id, sale_line_id, staff_id, entry_type, reverses_id, rule_id, rule_name,
                                         applies_to, rule_valid_from, rate, base_amount, amount, business_date)
  select c.sale_id, c.sale_line_id, c.staff_id, 'reversa', c.id, c.rule_id, c.rule_name, c.applies_to, c.rule_valid_from,
         c.rate, -c.base_amount, -c.amount, v_today
    from public.commission_entries c
   where c.sale_id = v.id and c.entry_type = 'devengo'
     and not exists (select 1 from public.commission_entries x where x.reverses_id = c.id);

  update public.sales
     set status = 'anulada', voided_at = now(), voided_by = auth.uid(), void_reason = trim(p_reason),
         void_business_date = v_today
   where id = v.id;
  return v.id;
end;
$$;

-- ---------------------------------------------------------------------------
-- RLS y privilegios: lectura para el administrador; escrituras solo por las funciones.
-- ---------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array['sales', 'sale_lines', 'sale_payments', 'commission_entries'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format(
      'create policy %1$I_admin_select on public.%1$I for select to authenticated using ((select public.is_admin()))', t);
  end loop;
end;
$$;

revoke execute on function public.current_item_price(uuid, date) from public, anon;
revoke execute on function public.current_service_price(uuid, date) from public, anon;
grant execute on function public.current_item_price(uuid, date) to authenticated, service_role;
grant execute on function public.current_service_price(uuid, date) to authenticated, service_role;
revoke execute on function public.guard_sale_change() from public, anon, authenticated;
revoke execute on function public.guard_sale_line_change() from public, anon, authenticated;
revoke execute on function public.guard_commission_entry() from public, anon, authenticated;
revoke execute on function public.confirm_sale(uuid, jsonb) from public, anon;
revoke execute on function public.void_sale(uuid, text) from public, anon;
grant execute on function public.confirm_sale(uuid, jsonb) to authenticated;
grant execute on function public.void_sale(uuid, text) to authenticated;

do $$
declare
  t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    raise notice 'Publicación supabase_realtime inexistente (entorno sin Realtime): se omite.';
    return;
  end if;
  foreach t in array array['sales', 'sale_lines', 'sale_payments', 'commission_entries'] loop
    if not exists (
      select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end;
$$;
