/*
  SQL para permitir que donos de perfis de especialista editem as suas próprias informações.
  Execute este código no SQL Editor do seu projeto Supabase.
*/

-- 1. Permitir que donos atualizem o seu próprio perfil de negócio
DROP POLICY IF EXISTS "Owners can update their own business profile" ON public.business_profiles;
CREATE POLICY "Owners can update their own business profile"
ON public.business_profiles
FOR UPDATE
TO authenticated
USING (auth.uid() = owner_id)
WITH CHECK (auth.uid() = owner_id);

-- 2. Garantir que as colunas necessárias existam com os tipos corretos
-- Se as colunas não existirem, você pode rodar estes comandos:
-- ALTER TABLE public.business_profiles ADD COLUMN IF NOT EXISTS bio TEXT;
-- ALTER TABLE public.business_profiles ADD COLUMN IF NOT EXISTS address TEXT;
-- ALTER TABLE public.business_profiles ADD COLUMN IF NOT EXISTS email TEXT;
-- ALTER TABLE public.business_profiles ADD COLUMN IF NOT EXISTS phone TEXT;
-- ALTER TABLE public.business_profiles ADD COLUMN IF NOT EXISTS logo_url TEXT;
-- ALTER TABLE public.business_profiles ADD COLUMN IF NOT EXISTS cover_url TEXT;
-- ALTER TABLE public.business_profiles ADD COLUMN IF NOT EXISTS continent_id UUID;
-- ALTER TABLE public.business_profiles ADD COLUMN IF NOT EXISTS country_id UUID;
