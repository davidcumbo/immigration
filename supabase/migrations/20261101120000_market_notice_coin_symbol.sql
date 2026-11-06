-- The coin's symbol is "Pc" (owner, 2026-11-01). The seller's new-order notice written here still said "PpC".
-- One literal changes: the live definition of public.process_market_purchase, nothing else. `create or replace`
-- keeps the function's grants. Rollback: run docs/runbooks/market-notice-coin-symbol-rollback.sql.
CREATE OR REPLACE FUNCTION public.process_market_purchase(item_id_param uuid, shipping_address_param text DEFAULT NULL::text, contact_phone_param text DEFAULT NULL::text, quantity_param integer DEFAULT 1, delivery_param text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_buyer_id uuid := auth.uid();
  v_item public.market_items%rowtype;
  v_org public.organizations%rowtype;
  v_seller_id uuid;
  v_quantity integer := coalesce(quantity_param, 1);
  v_total numeric(10, 2);
  v_buyer_balance numeric(12, 2);
  v_method text;
  v_country text;
  v_status text;
  v_purchase_id uuid;
  v_address text := nullif(btrim(coalesce(shipping_address_param, '')), '');
  v_phone text := nullif(btrim(coalesce(contact_phone_param, '')), '');
begin
  if v_buyer_id is null then
    raise exception 'Não autorizado. Usuário precisa estar autenticado.' using errcode = '42501';
  end if;
  if public.has_pending_compliance() then
    raise exception 'A sua conta está bloqueada de momento.' using errcode = '42501';
  end if;
  if not public.business_flag('business.market.enabled') then
    raise exception 'O HIMMIH BUY não está disponível de momento.' using errcode = 'D0001';
  end if;
  if v_quantity < 1 or v_quantity > 99 then
    raise exception 'Quantidade inválida.' using errcode = '22023';
  end if;

  select * into v_item from public.market_items m where m.id = item_id_param for update;
  if v_item.id is null then
    raise exception 'Produto não encontrado.' using errcode = 'P0002';
  end if;
  if v_item.status <> 'active' or v_item.organization_id is null then
    raise exception 'Este anúncio não está mais ativo.' using errcode = 'D0001';
  end if;
  select * into v_org from public.organizations o where o.id = v_item.organization_id;
  if v_org.status is distinct from 'active' or v_org.verification_status is distinct from 'VERIFIED' then
    raise exception 'Este anúncio não está mais ativo.' using errcode = 'D0001';
  end if;
  if public.business_member_role(v_item.organization_id) is not null then
    raise exception 'Você não pode comprar um produto da sua própria organização.' using errcode = 'D0002';
  end if;
  v_seller_id := coalesce(public.market_org_owner(v_item.organization_id), v_item.seller_id);
  if v_seller_id is null then
    raise exception 'Este anúncio não está mais ativo.' using errcode = 'D0001';
  end if;

  if v_item.is_digital then
    v_quantity := 1;
    v_method := 'digital';
    v_address := null;
    v_phone := null;
  else
    if v_address is null or char_length(v_address) < 5 then
      raise exception 'Endereço de entrega é obrigatório para produtos físicos.' using errcode = 'D0003';
    end if;
    if delivery_param ~ '^ship:[A-Z]{2}$' then
      v_country := substring(delivery_param from 6 for 2);
      if not exists (select 1 from jsonb_array_elements(v_item.shipping_options) s where s ->> 'to' = v_country) then
        raise exception 'O vendedor não envia para esse país.' using errcode = 'D0003';
      end if;
      v_method := 'ship';
    elsif delivery_param = 'pickup' and v_item.pickup_available then
      v_method := 'pickup';
    elsif delivery_param = 'local' and v_item.local_contact then
      v_method := 'local';
    elsif (delivery_param is null or delivery_param = '')
          and jsonb_array_length(v_item.shipping_options) = 0 and not v_item.pickup_available and not v_item.local_contact then
      -- A product with no delivery way declared (one the old form wrote): the address says it all.
      v_method := null;
    else
      raise exception 'Escolha uma forma de entrega disponível.' using errcode = 'D0003';
    end if;
    if v_item.stock is not null and v_item.stock < v_quantity then
      raise exception 'Sem stock suficiente para esta quantidade.' using errcode = 'D0005';
    end if;
  end if;
  if v_item.price * v_quantity > 99999999.99 then
    raise exception 'Quantidade inválida.' using errcode = '22023';
  end if;
  v_total := round(v_item.price * v_quantity, 2);

  select w.balance into v_buyer_balance from public.market_wallets w where w.id = v_buyer_id for update;
  if not found then
    raise exception 'Carteira do comprador não encontrada.' using errcode = 'P0002';
  end if;
  if v_buyer_balance < v_total then
    raise exception 'Saldo insuficiente em PanfiloCoins para efetuar esta compra.' using errcode = 'D0004';
  end if;

  update public.market_wallets
     set balance = balance - v_total, total_spent = total_spent + v_total
   where id = v_buyer_id;
  insert into public.market_wallets (id, balance, total_earned) values (v_seller_id, v_total, v_total)
  on conflict (id) do update
     set balance = public.market_wallets.balance + excluded.balance,
         total_earned = public.market_wallets.total_earned + excluded.total_earned;

  v_status := case when v_item.is_digital then 'delivered' else 'paid' end;
  insert into public.market_purchases (
    item_id, item_name, price_paid, unit_price, quantity, buyer_id, seller_id, organization_id, is_digital,
    shipping_address, contact_phone, status, delivery_method, delivery_country
  ) values (
    v_item.id, v_item.name, v_total, v_item.price, v_quantity, v_buyer_id, v_seller_id, v_item.organization_id, v_item.is_digital,
    v_address, v_phone, v_status, v_method, v_country
  ) returning id into v_purchase_id;
  perform public.market_order_event(v_purchase_id, v_item.organization_id, 'paid', null, v_status, null, 'buyer');

  update public.market_items
     set sales_count = sales_count + v_quantity,
         stock = case when stock is null then null else stock - v_quantity end,
         status = case when stock is not null and stock - v_quantity <= 0 and not is_digital then 'sold_out' else status end,
         updated_at = now()
   where id = v_item.id;

  perform public.market_notify(v_seller_id, 'Nova encomenda no HIMMIH BUY',
    left(v_item.name, 120) || ' × ' || v_quantity || ' · ' || v_total::text || ' Pc',
    '/business-sso', 'market_order:' || v_purchase_id::text || ':paid');

  return jsonb_build_object(
    'success', true, 'purchase_id', v_purchase_id, 'price_paid', v_total, 'item_name', v_item.name,
    'is_digital', v_item.is_digital, 'quantity', v_quantity, 'status', v_status,
    'buyer_id', v_buyer_id, 'seller_id', v_seller_id, 'organization_id', v_item.organization_id
  );
end;
$function$;
