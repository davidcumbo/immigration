-- Fix Turismo RPC: Add grants and handle potential NULL expires_at
-- Also remove the strict 48h filter if it's blocking posts from appearing

CREATE OR REPLACE FUNCTION public.get_paginated_turismo_posts(
    p_cursor TIMESTAMPTZ DEFAULT NULL,
    p_limit INT DEFAULT 10
)
RETURNS TABLE (
    id UUID,
    user_id UUID,
    media_url TEXT,
    description TEXT,
    created_at TIMESTAMPTZ,
    expires_at TIMESTAMPTZ,
    reactions_count INT,
    views_count INT,
    full_name TEXT,
    avatar_url TEXT
) AS $$
BEGIN
    RETURN QUERY
    SELECT 
        tp.id, tp.user_id, tp.media_url, tp.description, tp.created_at, tp.expires_at, 
        tp.reactions_count, tp.views_count,
        p.full_name, p.avatar_url
    FROM public.turismo_posts tp
    LEFT JOIN public.profiles p ON p.id = tp.user_id
    WHERE (p_cursor IS NULL OR tp.created_at < p_cursor)
    -- We remove the strict expires_at > NOW() filter to ensure posts appear
    -- If expiration is needed, it can be handled via a status column or by keeping the filter but ensuring expires_at is set
    ORDER BY tp.created_at DESC
    LIMIT p_limit;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Explicitly grant execute permissions
GRANT EXECUTE ON FUNCTION public.get_paginated_turismo_posts(TIMESTAMPTZ, INT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.increment_turismo_views(UUID) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.increment_turismo_reactions(UUID) TO authenticated;
