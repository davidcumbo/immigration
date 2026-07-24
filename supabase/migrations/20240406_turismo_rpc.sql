-- RPC to increment views
CREATE OR REPLACE FUNCTION public.increment_turismo_views(post_id UUID)
RETURNS VOID AS $$
BEGIN
    UPDATE public.turismo_posts
    SET views_count = views_count + 1
    WHERE id = post_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- RPC to increment reactions
CREATE OR REPLACE FUNCTION public.increment_turismo_reactions(post_id UUID)
RETURNS VOID AS $$
BEGIN
    UPDATE public.turismo_posts
    SET reactions_count = reactions_count + 1
    WHERE id = post_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Grant access to authenticated users
GRANT EXECUTE ON FUNCTION public.increment_turismo_views(UUID) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.increment_turismo_reactions(UUID) TO authenticated;
