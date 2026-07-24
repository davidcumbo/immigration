-- Update business_profiles table to include approval status and admin messaging
ALTER TABLE business_profiles ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'pending';
ALTER TABLE business_profiles ADD COLUMN IF NOT EXISTS admin_message TEXT;

-- Ensure RLS allows users to see their own business profile status
DROP POLICY IF EXISTS "Users can view their own business profile" ON business_profiles;
CREATE POLICY "Users can view their own business profile"
ON business_profiles FOR SELECT
TO authenticated
USING (auth.uid() = owner_id);

-- Admins can view and update all business profiles
DROP POLICY IF EXISTS "Admins can manage all business profiles" ON business_profiles;
CREATE POLICY "Admins can manage all business profiles"
ON business_profiles FOR ALL
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM profiles
    WHERE profiles.id = auth.uid()
    AND profiles.role = 'admin'
  )
);

-- 1. Função para criar o perfil automaticamente após o registro
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger AS $$
BEGIN
  INSERT INTO public.profiles (id, full_name, avatar_url, role)
  VALUES (
    new.id,
    new.raw_user_meta_data->>'full_name',
    new.raw_user_meta_data->>'avatar_url',
    'user' -- Role padrão
  );
  RETURN new;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- 2. Trigger que dispara a função sempre que um novo usuário é criado no Auth
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();
