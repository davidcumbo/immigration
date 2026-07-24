-- Update the handle_new_user function to include continent and country during signup
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger AS $$
BEGIN
  INSERT INTO public.profiles (id, full_name, avatar_url, role, continent, country, language)
  VALUES (
    new.id,
    new.raw_user_meta_data->>'full_name',
    new.raw_user_meta_data->>'avatar_url',
    'user', -- Role padrão
    new.raw_user_meta_data->>'continent',
    new.raw_user_meta_data->>'country',
    'en' -- Default language
  );
  RETURN new;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;
