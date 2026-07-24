-- Expand community_groups for specific nationalities in their requested languages
INSERT INTO public.community_groups (name, country_code, flag, member_count)
VALUES 
-- Congo Brazzaville (French)
('Congolais en France', 'cg', '🇨🇬', 3100),
('Congolais en Belgique', 'cg', '🇨🇬', 850),
('Congolais au Canada', 'cg', '🇨🇬', 620),
('Congolais au Sénégal', 'cg', '🇨🇬', 450),
('Congolais en Côte d''Ivoire', 'cg', '🇨🇬', 580),

-- Marrocos (French)
('Marocains en France', 'ma', '🇲🇦', 5200),
('Marocains en Belgique', 'ma', '🇲🇦', 2100),
('Marocains en Italie', 'ma', '🇲🇦', 1800),
('Marocains aux Pays-Bas', 'ma', '🇲🇦', 1500),
('Marocains en Espagne', 'ma', '🇲🇦', 3400),

-- Venezuela (Spanish)
('Venezolanos en Colombia', 've', '🇻🇪', 8500),
('Venezolanos en Perú', 've', '🇻🇪', 4200),
('Venezolanos en Chile', 've', '🇻🇪', 3800),
('Venezolanos en España', 've', '🇻🇪', 5400),
('Venezolanos en Estados Unidos', 've', '🇻🇪', 6200),

-- Cuba (Spanish)
('Cubanos en Estados Unidos', 'cu', '🇨🇺', 9500),
('Cubanos en España', 'cu', '🇨🇺', 2100),
('Cubanos en México', 'cu', '🇨🇺', 1200),
('Cubanos en Italia', 'cu', '🇨🇺', 850),
('Cubanos en Canadá', 'cu', '🇨🇺', 640),

-- Chineses (English)
('Chinese in USA', 'cn', '🇨🇳', 12000),
('Chinese in Canada', 'cn', '🇨🇳', 8500),
('Chinese in Australia', 'cn', '🇨🇳', 5400),
('Chinese in UK', 'cn', '🇨🇳', 3200),
('Chinese in Singapore', 'cn', '🇨🇳', 4100),

-- Colômbia (Spanish)
('Colombianos en España', 'co', '🇨🇴', 5200),
('Colombianos en Estados Unidos', 'co', '🇨🇴', 7400),
('Colombianos en Chile', 'co', '🇨🇴', 2100),
('Colombianos en Panamá', 'co', '🇨🇴', 1500),
('Colombianos en México', 'co', '🇨🇴', 1200),

-- Indianos (English)
('Indians in USA', 'in', '🇮🇳', 15000),
('Indians in UK', 'in', '🇮🇳', 9500),
('Indians in Canada', 'in', '🇮🇳', 7200),
('Indians in Australia', 'in', '🇮🇳', 4800),
('Indians in UAE', 'in', '🇮🇳', 11000),
('Indians in Saudi Arabia', 'in', '🇮🇳', 8400);
