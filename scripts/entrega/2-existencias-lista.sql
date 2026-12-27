-- Lista de existencias FICTICIAS propuestas para los insumos: SOLO LECTURA (no carga nada).
-- Pegar en Supabase → SQL Editor. La cantidad (1 a 10) sale del identificador del insumo: parece aleatoria,
-- pero es siempre la misma, para que lo autorizado sea exactamente lo que se carga.
-- Se omiten los insumos con existencia (así el final nunca pasa de 10) y los que se controlan por lote
-- (exigen un lote y vencimiento reales, que no se inventan).
select row_number() over (order by i.name) as n, i.name as insumo, u.name as unidad,
       coalesce(s.actual, 0) as existencia_actual,
       case when i.tracks_lots or coalesce(s.actual, 0) > 0 then 0 else q.cantidad end as cantidad_a_cargar,
       case when i.tracks_lots or coalesce(s.actual, 0) > 0 then coalesce(s.actual, 0) else q.cantidad end as existencia_final,
       case when i.tracks_lots then 'Se omite: requiere lote real'
            when coalesce(s.actual, 0) > 0 then 'Se omite: ya tiene existencia' else 'Se carga' end as observacion
  from public.items i
  join public.units u on u.code = i.unit_code
  left join (select item_id, sum(quantity) as actual from public.stock_balances group by 1) s on s.item_id = i.id
 cross join lateral (select ('x' || substr(encode(sha256(convert_to('cantidad:' || i.id, 'UTF8')), 'hex'), 1, 8))::bit(32)::bigint
                            % 10 + 1 as cantidad) q
 where i.is_active and i.kind = 'suministro'
 order by i.name;
