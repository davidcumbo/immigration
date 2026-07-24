-- Populate community_groups with more nationalities and destination groups
INSERT INTO public.community_groups (name, country_code, flag, member_count)
VALUES 
-- Portugal
('Comunidade em Lisboa', 'pt', '🇵🇹', 1250),
('Emigrantes no Porto', 'pt', '🇵🇹', 840),
('Portugueses no Luxemburgo', 'pt', '🇵🇹', 2100),
-- México
('Mexicanos nos EUA', 'mx', '🇲🇽', 5400),
('Comunidade em Madrid', 'mx', '🇲🇽', 620),
-- Venezuela
('Venezolanos en Colombia', 've', '🇻🇪', 3200),
('Comunidad en Chile', 've', '🇻🇪', 1500),
('Venezolanos en España', 've', '🇻🇪', 2100),
-- Colômbia
('Colombianos en Miami', 'co', '🇨🇴', 1800),
('Comunidad en Londres', 'co', '🇨🇴', 450),
-- Argentina
('Argentinos en Barcelona', 'ar', '🇦🇷', 920),
('Comunidad en Italia', 'ar', '🇦🇷', 780),
-- Chile
('Chilenos en Australia', 'cl', '🇨🇱', 560),
('Comunidad en Canadá', 'cl', '🇨🇱', 430),
-- Uruguai
('Uruguayos en el Exterior', 'uy', '🇺🇾', 310),
-- Peru
('Peruanos en Japón', 'pe', '🇵🇪', 670),
('Comunidad en USA', 'pe', '🇵🇪', 1200),
-- Equador
('Ecuatorianos en España', 'ec', '🇪🇨', 2400),
-- Bolívia
('Bolivianos en Argentina', 'bo', '🇧🇴', 1900),
-- Paraguai
('Paraguayos en Brasil', 'py', '🇵🇾', 850),
-- Cuba
('Cubanos en Florida', 'cu', '🇨🇺', 4500),
-- República Dominicana
('Dominicanos en New York', 'do', '🇩🇴', 3800),
-- Haiti
('Haitianos no Brasil', 'ht', '🇭🇹', 1100),
('Comunidad en Chile', 'ht', '🇭🇹', 950),
-- Filipinas
('Filipinos in Dubai', 'ph', '🇵🇭', 2800),
('Community in Singapore', 'ph', '🇵🇭', 1900),
-- Vietname
('Vietnamese in USA', 'vn', '🇻🇳', 3100),
-- Paquistão
('Pakistanis in UK', 'pk', '🇵🇰', 4200),
-- Bangladesh
('Bangladeshis in Italy', 'bd', '🇧🇩', 1500),
-- Nepal
('Nepalese in Qatar', 'np', '🇳🇵', 2300),
-- Sri Lanka
('Sri Lankans in UAE', 'lk', '🇱🇰', 1800),
-- Marrocos
('Marocains en France', 'ma', '🇲🇦', 5200),
('Comunidad en España', 'ma', '🇲🇦', 3400),
-- Argélia
('Algériens à Paris', 'dz', '🇩🇿', 4100),
-- Tunísia
('Tunisiens en Europe', 'tn', '🇹🇳', 1600),
-- Egito
('Egyptians in Kuwait', 'eg', '🇪🇬', 2700),
-- RDC Congo (Adding more)
('Congolais en Belgique', 'cd', '🇨🇩', 2900),
('Communauté en France', 'cd', '🇨🇩', 1800),
-- Congo Brazzaville (Adding more)
('Brazzavillois à Paris', 'cg', '🇨🇬', 750);
