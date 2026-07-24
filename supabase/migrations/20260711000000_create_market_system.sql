-- Migration: Create Emigration Market System (Sistema de Mercado de Emigração)
-- Created At: 2026-07-11
-- Description: Complete, professional, secure, and performant SQL schema for market listings, wallets, transactions, and triggers.

-- ====================================================================
-- 0. EXTENSIONS & PREREQUISITES
-- ====================================================================
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ====================================================================
-- 1. TABLE DEFINITIONS
-- ====================================================================

-- 1.1 Market Wallets Table (Secure tracking of EmigrantCoins)
CREATE TABLE IF NOT EXISTS public.market_wallets (
    id UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
    balance NUMERIC(12, 2) DEFAULT 750.00 NOT NULL CHECK (balance >= 0),
    total_spent NUMERIC(12, 2) DEFAULT 0.00 NOT NULL CHECK (total_spent >= 0),
    total_earned NUMERIC(12, 2) DEFAULT 0.00 NOT NULL CHECK (total_earned >= 0),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL
);

-- 1.2 Market Items Table (Product and Service Listings)
CREATE TABLE IF NOT EXISTS public.market_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL CHECK (char_length(name) >= 3 AND char_length(name) <= 150),
    price NUMERIC(10, 2) NOT NULL CHECK (price >= 0.10),
    category TEXT NOT NULL CHECK (category IN ('apparel', 'guides', 'services', 'gastronomy', 'art')),
    description TEXT NOT NULL CHECK (char_length(description) >= 10),
    image TEXT NOT NULL,
    seller_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    rating NUMERIC(3, 2) DEFAULT 5.00 CHECK (rating >= 1.00 AND rating <= 5.00),
    sales_count INTEGER DEFAULT 0 NOT NULL CHECK (sales_count >= 0),
    is_digital BOOLEAN DEFAULT false NOT NULL,
    status TEXT DEFAULT 'active' NOT NULL CHECK (status IN ('active', 'inactive', 'sold_out')),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL
);

-- 1.3 Market Purchases Table (Orders and Purchase Records)
CREATE TABLE IF NOT EXISTS public.market_purchases (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    item_id UUID REFERENCES public.market_items(id) ON DELETE SET NULL,
    item_name TEXT NOT NULL, -- Store snapshot of name in case item is deleted/modified
    price_paid NUMERIC(10, 2) NOT NULL CHECK (price_paid >= 0),
    buyer_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    seller_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    is_digital BOOLEAN DEFAULT false NOT NULL,
    shipping_address TEXT,
    contact_phone TEXT,
    status TEXT DEFAULT 'completed' NOT NULL CHECK (status IN ('pending', 'processing', 'completed', 'cancelled')),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL
);

-- ====================================================================
-- 2. HIGH-PERFORMANCE INDEXES
-- ====================================================================

-- Optimize product browsing, searching, and filtering
CREATE INDEX IF NOT EXISTS idx_market_items_status_category ON public.market_items (status, category);
CREATE INDEX IF NOT EXISTS idx_market_items_seller ON public.market_items (seller_id);
CREATE INDEX IF NOT EXISTS idx_market_items_created_at_desc ON public.market_items (created_at DESC);

-- Optimize transaction history lookups (buyer and seller dashboards)
CREATE INDEX IF NOT EXISTS idx_market_purchases_buyer ON public.market_purchases (buyer_id);
CREATE INDEX IF NOT EXISTS idx_market_purchases_seller ON public.market_purchases (seller_id);
CREATE INDEX IF NOT EXISTS idx_market_purchases_buyer_seller ON public.market_purchases (buyer_id, seller_id);
CREATE INDEX IF NOT EXISTS idx_market_purchases_item ON public.market_purchases (item_id);
CREATE INDEX IF NOT EXISTS idx_market_purchases_created_at ON public.market_purchases (created_at DESC);

-- ====================================================================
-- 3. TIMESTAMP TRIGGERS
-- ====================================================================

-- Create function to update updated_at timestamp automatically
CREATE OR REPLACE FUNCTION public.set_current_timestamp_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Apply timestamp triggers to all tables
CREATE TRIGGER set_updated_at_market_wallets
    BEFORE UPDATE ON public.market_wallets
    FOR EACH ROW
    EXECUTE FUNCTION public.set_current_timestamp_updated_at();

CREATE TRIGGER set_updated_at_market_items
    BEFORE UPDATE ON public.market_items
    FOR EACH ROW
    EXECUTE FUNCTION public.set_current_timestamp_updated_at();

CREATE TRIGGER set_updated_at_market_purchases
    BEFORE UPDATE ON public.market_purchases
    FOR EACH ROW
    EXECUTE FUNCTION public.set_current_timestamp_updated_at();

-- ====================================================================
-- 4. AUTOMATIC WALLET INITIALIZATION FOR PROFILES
-- ====================================================================

-- Function to create wallet for newly created user profile
CREATE OR REPLACE FUNCTION public.handle_new_profile_wallet()
RETURNS TRIGGER 
LANGUAGE plpgsql 
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
    INSERT INTO public.market_wallets (id, balance)
    VALUES (NEW.id, 750.00)
    ON CONFLICT (id) DO NOTHING;
    RETURN NEW;
END;
$$;

-- Trigger to execute automatically after profile insertion
CREATE OR REPLACE TRIGGER on_profile_created_create_wallet
    AFTER INSERT ON public.profiles
    FOR EACH ROW
    EXECUTE FUNCTION public.handle_new_profile_wallet();

-- Backfill existing profiles with wallets if they don't have one
INSERT INTO public.market_wallets (id, balance)
SELECT id, 750.00 FROM public.profiles
ON CONFLICT (id) DO NOTHING;

-- ====================================================================
-- 5. SECURE TRANSACTIONAL BUSINESS LOGIC (RPCS)
-- ====================================================================

-- 5.1 Atomic Purchase Processing (Guarantees ACID transactions)
CREATE OR REPLACE FUNCTION public.process_market_purchase(
    item_id_param UUID,
    shipping_address_param TEXT DEFAULT NULL,
    contact_phone_param TEXT DEFAULT NULL
)
RETURNS JSONB 
LANGUAGE plpgsql 
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_buyer_id UUID;
    v_seller_id UUID;
    v_price NUMERIC(10, 2);
    v_item_name TEXT;
    v_is_digital BOOLEAN;
    v_item_status TEXT;
    v_buyer_balance NUMERIC(12, 2);
    v_new_purchase_id UUID;
    v_result JSONB;
BEGIN
    -- 1. Get calling user ID (buyer) from session context
    v_buyer_id := auth.uid();
    IF v_buyer_id IS NULL THEN
        RAISE EXCEPTION 'Não autorizado. Usuário precisa estar autenticado.' USING ERRCODE = '42501';
    END IF;

    -- 2. Fetch listing details with strict locks (SELECT FOR UPDATE) to prevent concurrency anomalies
    SELECT seller_id, price, name, is_digital, status
    INTO v_seller_id, v_price, v_item_name, v_is_digital, v_item_status
    FROM public.market_items
    WHERE id = item_id_param
    FOR UPDATE;

    -- 3. Validate item state
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Produto não encontrado.' USING ERRCODE = 'P0002';
    END IF;

    IF v_item_status <> 'active' THEN
        RAISE EXCEPTION 'Este anúncio não está mais ativo.' USING ERRCODE = 'D0001';
    END IF;

    -- 4. Validate user is not buying their own item
    IF v_buyer_id = v_seller_id THEN
        RAISE EXCEPTION 'Você não pode comprar o seu próprio produto ou serviço.' USING ERRCODE = 'D0002';
    END IF;

    -- 5. Validate shipping info for physical products
    IF NOT v_is_digital AND (shipping_address_param IS NULL OR char_length(trim(shipping_address_param)) < 5) THEN
        RAISE EXCEPTION 'Endereço de entrega é obrigatório para produtos físicos.' USING ERRCODE = 'D0003';
    END IF;

    -- 6. Lock and fetch buyer's wallet to prevent double spending
    SELECT balance INTO v_buyer_balance
    FROM public.market_wallets
    WHERE id = v_buyer_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Carteira do comprador não encontrada.' USING ERRCODE = 'P0002';
    END IF;

    IF v_buyer_balance < v_price THEN
        RAISE EXCEPTION 'Saldo insuficiente em EmigrantCoins para efetuar esta compra.' USING ERRCODE = 'D0004';
    END IF;

    -- 7. Execute transaction ledger updates
    
    -- A. Deduct balance from buyer's wallet
    UPDATE public.market_wallets
    SET balance = balance - v_price,
        total_spent = total_spent + v_price
    WHERE id = v_buyer_id;

    -- B. Add earnings to seller's wallet
    UPDATE public.market_wallets
    SET balance = balance + v_price,
        total_earned = total_earned + v_price
    WHERE id = v_seller_id;

    -- C. Record immutable transaction log
    INSERT INTO public.market_purchases (
        item_id,
        item_name,
        price_paid,
        buyer_id,
        seller_id,
        is_digital,
        shipping_address,
        contact_phone,
        status
    ) VALUES (
        item_id_param,
        v_item_name,
        v_price,
        v_buyer_id,
        v_seller_id,
        v_is_digital,
        shipping_address_param,
        contact_phone_param,
        'completed'
    ) RETURNING id INTO v_new_purchase_id;

    -- E. Update item statistics and set status to sold out if applicable (non-digital item)
    IF v_is_digital THEN
        UPDATE public.market_items
        SET sales_count = sales_count + 1
        WHERE id = item_id_param;
    ELSE
        UPDATE public.market_items
        SET sales_count = sales_count + 1,
            status = 'sold_out'
        WHERE id = item_id_param;
    END IF;

    -- 8. Build success JSON response
    v_result := jsonb_build_object(
        'success', true,
        'purchase_id', v_new_purchase_id,
        'price_paid', v_price,
        'item_name', v_item_name,
        'is_digital', v_is_digital,
        'buyer_id', v_buyer_id,
        'seller_id', v_seller_id
    );

    RETURN v_result;
END;
$$;

-- 5.2 Secure Claim Coins RPC (Simulates social integration currency drop)
CREATE OR REPLACE FUNCTION public.claim_free_coins()
RETURNS JSONB 
LANGUAGE plpgsql 
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_user_id UUID;
    v_amount NUMERIC(10, 2) := 250.00;
    v_new_balance NUMERIC(12, 2);
BEGIN
    -- 1. Get calling user
    v_user_id := auth.uid();
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Não autorizado. Usuário precisa estar autenticado.' USING ERRCODE = '42501';
    END IF;

    -- 2. Update user's wallet (insert if doesn't exist)
    INSERT INTO public.market_wallets (id, balance)
    VALUES (v_user_id, v_amount)
    ON CONFLICT (id) DO UPDATE
    SET balance = public.market_wallets.balance + v_amount;

    -- 3. Retrieve new balance
    SELECT balance INTO v_new_balance
    FROM public.market_wallets
    WHERE id = v_user_id;

    RETURN jsonb_build_object(
        'success', true,
        'claimed_amount', v_amount,
        'new_balance', v_new_balance
    );
END;
$$;

-- ====================================================================
-- 6. PRIVILEGE HARDENING FOR SECURITY DEFINER FUNCTIONS
-- ====================================================================

-- Revoke default execute permissions from public/anon
REVOKE EXECUTE ON FUNCTION public.process_market_purchase(UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.claim_free_coins() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.handle_new_profile_wallet() FROM PUBLIC, anon, authenticated;

-- Grant execute exclusively to authenticated users for RPC endpoints
GRANT EXECUTE ON FUNCTION public.process_market_purchase(UUID, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.claim_free_coins() TO authenticated;

-- (Trigger functions do not need EXECUTE granted to client users, only system triggers execute them)

-- ====================================================================
-- 7. ROW LEVEL SECURITY (RLS) POLICIES
-- ====================================================================

-- Enable RLS on all tables
ALTER TABLE public.market_wallets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.market_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.market_purchases ENABLE ROW LEVEL SECURITY;

-- 7.1 Market Wallets RLS Policies
CREATE POLICY "Users can view their own wallet"
    ON public.market_wallets FOR SELECT
    TO authenticated
    USING (auth.uid() = id);

-- Note: No direct INSERT/UPDATE policies for wallets.
-- Wallet balances can only be updated securely through db functions/ledger transactions.

-- 7.2 Market Items RLS Policies
CREATE POLICY "Anyone authenticated can view active listings"
    ON public.market_items FOR SELECT
    TO authenticated
    USING (status = 'active' OR auth.uid() = seller_id);

CREATE POLICY "Users can create their own listings"
    ON public.market_items FOR INSERT
    TO authenticated
    WITH CHECK (auth.uid() = seller_id);

CREATE POLICY "Sellers can update their own listings"
    ON public.market_items FOR UPDATE
    TO authenticated
    USING (auth.uid() = seller_id)
    WITH CHECK (auth.uid() = seller_id);

CREATE POLICY "Sellers can delete their own listings"
    ON public.market_items FOR DELETE
    TO authenticated
    USING (auth.uid() = seller_id);

-- 7.3 Market Purchases RLS Policies
CREATE POLICY "Buyers and Sellers can view their related purchases"
    ON public.market_purchases FOR SELECT
    TO authenticated
    USING (auth.uid() = buyer_id OR auth.uid() = seller_id);

-- Note: Purchases can only be inserted or modified through process_market_purchase() RPC.

-- ====================================================================
-- 8. TABLE PRIVILEGE GRANTS FOR API ACCESS (PostgREST / Supabase Client)
-- ====================================================================

-- Grant explicit API query access to authenticated users
GRANT SELECT, INSERT, UPDATE, DELETE ON public.market_items TO authenticated;
GRANT SELECT ON public.market_purchases TO authenticated;
GRANT SELECT ON public.market_wallets TO authenticated;

-- Grant execution privileges to the trigger runner role if needed
GRANT EXECUTE ON FUNCTION public.handle_new_profile_wallet() TO service_role;

