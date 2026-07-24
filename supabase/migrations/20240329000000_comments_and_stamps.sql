-- Tabela de Comentários (suporta respostas aninhadas)
CREATE TABLE IF NOT EXISTS public.comments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    post_id UUID NOT NULL REFERENCES public.posts(id) ON DELETE CASCADE,
    author_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    parent_id UUID REFERENCES public.comments(id) ON DELETE CASCADE, -- Para respostas aninhadas
    content TEXT NOT NULL,
    created_at TIMESTAMPTZ DEFAULT now()
);

-- Tabela de Carimbos (Reações/Likes)
CREATE TABLE IF NOT EXISTS public.stamps (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    post_id UUID NOT NULL REFERENCES public.posts(id) ON DELETE CASCADE,
    author_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ DEFAULT now(),
    UNIQUE(post_id, author_id) -- Garante que um usuário só carimbe uma vez por post
);

-- Habilitar RLS (Row Level Security)
ALTER TABLE public.comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stamps ENABLE ROW LEVEL SECURITY;

-- Políticas para Comentários
CREATE POLICY "Qualquer pessoa pode ver comentários" ON public.comments
    FOR SELECT USING (true);

CREATE POLICY "Usuários autenticados podem comentar" ON public.comments
    FOR INSERT WITH CHECK (auth.uid() = author_id);

CREATE POLICY "Autores podem deletar seus comentários" ON public.comments
    FOR DELETE USING (auth.uid() = author_id);

-- Políticas para Carimbos
CREATE POLICY "Qualquer pessoa pode ver carimbos" ON public.stamps
    FOR SELECT USING (true);

CREATE POLICY "Usuários autenticados podem carimbar" ON public.stamps
    FOR INSERT WITH CHECK (auth.uid() = author_id);

CREATE POLICY "Usuários podem remover seu carimbo" ON public.stamps
    FOR DELETE USING (auth.uid() = author_id);
