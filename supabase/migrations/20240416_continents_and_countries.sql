-- =========================
-- TABELA: CONTINENTES
-- =========================
CREATE TABLE IF NOT EXISTS continents (
    id SERIAL PRIMARY KEY,
    name VARCHAR(100) NOT NULL UNIQUE
);

-- =========================
-- TABELA: PAÍSES
-- =========================
CREATE TABLE IF NOT EXISTS countries (
    id SERIAL PRIMARY KEY,
    name VARCHAR(150) NOT NULL,
    continent_id INT NOT NULL,
    CONSTRAINT fk_continent
        FOREIGN KEY (continent_id)
        REFERENCES continents(id)
        ON DELETE CASCADE
);

-- =========================
-- INSERT CONTINENTES
-- =========================
INSERT INTO continents (id, name) VALUES
(1, 'África'),
(2, 'Europa'),
(3, 'América'),
(4, 'Ásia'),
(5, 'Oceania')
ON CONFLICT (id) DO NOTHING;

-- =========================
-- INSERT PAÍSES - ÁFRICA (1)
-- =========================
INSERT INTO countries (name, continent_id) VALUES
('Nigéria', 1),
('Egito', 1),
('Marrocos', 1),
('Argélia', 1),
('Tunísia', 1),
('Etiópia', 1),
('República Democrática do Congo', 1),
('Sudão', 1),
('Gana', 1),
('Quénia', 1),
('Senegal', 1),
('Costa do Marfim', 1),
('Camarões', 1),
('Uganda', 1),
('Tanzânia', 1),
('Angola', 1),
('Moçambique', 1),
('Cabo Verde', 1),
('Guiné-Bissau', 1),
('São Tomé e Príncipe', 1),
('Eritreia', 1),
('Somália', 1),
('Zimbábue', 1),
('Mali', 1),
('Burkina Faso', 1),
('Níger', 1),
('África do Sul', 1),
('Namíbia', 1);

-- =========================
-- EUROPA (2)
-- =========================
INSERT INTO countries (name, continent_id) VALUES
('Alemanha', 2),
('França', 2),
('Reino Unido', 2),
('Itália', 2),
('Espanha', 2),
('Portugal', 2),
('Países Baixos (Holanda)', 2),
('Bélgica', 2),
('Suíça', 2),
('Áustria', 2),
('Irlanda', 2),
('Suécia', 2),
('Noruega', 2),
('Dinamarca', 2),
('Finlândia', 2),
('Polónia', 2),
('Luxemburgo', 2),
('Malta', 2),
('Chipre', 2),
('República Checa', 2),
('Eslováquia', 2),
('Hungria', 2),
('Roménia', 2),
('Bulgária', 2),
('Grécia', 2),
('Croácia', 2),
('Eslovénia', 2),
('Estónia', 2),
('Letónia', 2),
('Lituânia', 2);

-- =========================
-- AMÉRICA (3)
-- =========================
INSERT INTO countries (name, continent_id) VALUES
('Estados Unidos', 3),
('Canadá', 3),
('México', 3),
('Brasil', 3),
('Argentina', 3),
('Chile', 3),
('Colômbia', 3),
('Peru', 3),
('Uruguai', 3),
('Panamá', 3),
('Costa Rica', 3),
('República Dominicana', 3),
('Paraguai', 3),
('Bolívia', 3),
('Equador', 3),
('Guatemala', 3),
('Honduras', 3),
('El Salvador', 3),
('Nicarágua', 3),
('Cuba', 3),
('Jamaica', 3),
('Haiti', 3);

-- =========================
-- ÁSIA (4)
-- =========================
INSERT INTO countries (name, continent_id) VALUES
('Emirados Árabes Unidos', 4),
('Qatar', 4),
('Arábia Saudita', 4),
('Japão', 4),
('Coreia do Sul', 4),
('Singapura', 4),
('China', 4),
('Índia', 4),
('Tailândia', 4),
('Malásia', 4),
('Turquia', 4),
('Israel', 4),
('Indonésia', 4),
('Filipinas', 4),
('Vietname', 4),
('Bangladesh', 4),
('Paquistão', 4),
('Sri Lanka', 4),
('Nepal', 4),
('Jordânia', 4),
('Kuwait', 4),
('Omã', 4),
('Bahrein', 4);

-- =========================
-- OCEANIA (5)
-- =========================
INSERT INTO countries (name, continent_id) VALUES
('Austrália', 5),
('Nova Zelândia', 5);

-- Enable RLS
ALTER TABLE public.continents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.countries ENABLE ROW LEVEL SECURITY;

-- Allow public read access
CREATE POLICY "Anyone can view continents" ON public.continents FOR SELECT USING (true);
CREATE POLICY "Anyone can view countries" ON public.countries FOR SELECT USING (true);

-- Add continent and country to profiles
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS continent TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS country TEXT;

-- Update handle_new_user to include continent and country
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger AS $$
BEGIN
  INSERT INTO public.profiles (id, full_name, avatar_url, role, continent, country)
  VALUES (
    new.id,
    new.raw_user_meta_data->>'full_name',
    new.raw_user_meta_data->>'avatar_url',
    'user',
    new.raw_user_meta_data->>'continent',
    new.raw_user_meta_data->>'country'
  );
  RETURN new;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;
