-- Carga de las existencias FICTICIAS de «2-existencias-lista.sql». ESCRIBE EN LA BASE.
-- No ejecutar sin autorización expresa de Carlos sobre la lista y un respaldo verificado del día.
-- Candado: hay que escribir en v_autorizados la cantidad exacta de insumos «Se carga» de la lista.
-- Usa la operación oficial de inventario (un documento por insumo, referencia PRUEBA-EXISTENCIAS, sin
-- costo). Todo o nada; al repetirla no duplica.
do $$
declare
  v_autorizados int := 0; -- <<< cantidad autorizada
  v_admin uuid;
  v_almacen uuid;
  v_hechos int := 0;
  h text;
  r record;
begin
  if v_autorizados <= 0 then
    raise exception 'Carga no autorizada: no se cambió nada.';
  end if;
  if (select count(*) from public.warehouses where is_active) <> 1 then
    raise exception 'Debe haber un solo almacén activo: no se cambió nada.';
  end if;
  select id into v_almacen from public.warehouses where is_active;
  select user_id into v_admin from public.app_admins order by created_at limit 1;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  for r in
    select i.id, ('x' || substr(encode(sha256(convert_to('cantidad:' || i.id, 'UTF8')), 'hex'), 1, 8))::bit(32)::bigint % 10 + 1 as cantidad
      from public.items i
     where i.is_active and i.kind = 'suministro' and not i.tracks_lots
       and coalesce((select sum(b.quantity) from public.stock_balances b where b.item_id = i.id), 0) = 0
     order by i.name
  loop
    h := encode(sha256(convert_to('podolife-prueba:' || v_almacen || ':' || r.id, 'UTF8')), 'hex');
    perform public.post_inventory_document(
      (substr(h, 1, 8) || '-' || substr(h, 9, 4) || '-4' || substr(h, 14, 3) || '-a' || substr(h, 18, 3) || '-' || substr(h, 21, 12))::uuid,
      'entrada', v_almacen, jsonb_build_array(jsonb_build_object('item_id', r.id, 'quantity', r.cantidad)),
      null, null, null, 'PRUEBA-EXISTENCIAS', 'PRUEBA: existencia ficticia, no es un conteo real');
    v_hechos := v_hechos + 1;
  end loop;
  if v_hechos <> v_autorizados then
    raise exception 'Se autorizaron % insumos y corresponden %: no se cambió nada.', v_autorizados, v_hechos;
  end if;
  if exists (select 1 from public.inventory_documents d join public.inventory_movements m on m.document_id = d.id
              where d.reference = 'PRUEBA-EXISTENCIAS' and m.balance_after > 10) then
    raise exception 'Una existencia pasaría de 10: no se cambió nada.';
  end if;
end $$;

select d.number as documento, i.name as insumo, m.quantity as cantidad, m.balance_after as existencia
  from public.inventory_documents d
  join public.inventory_movements m on m.document_id = d.id
  join public.items i on i.id = m.item_id
 where d.reference = 'PRUEBA-EXISTENCIAS' order by d.number;
