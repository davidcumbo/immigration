-- Expand community_groups with more than 8 groups per nationality in their native language
-- This script adds a variety of destination groups for major emigrating nationalities

-- First, clear existing groups to avoid duplicates if this is a re-run of expansion
-- DELETE FROM public.community_groups; 

INSERT INTO public.community_groups (name, country_code, flag, member_count)
VALUES 
-- Portugal (Portuguese)
('Portugueses no Luxemburgo', 'pt', '🇵🇹', 2100),
('Portugueses em França', 'pt', '🇵🇹', 5400),
('Portugueses na Suíça', 'pt', '🇵🇹', 3200),
('Portugueses no Reino Unido', 'pt', '🇵🇹', 1800),
('Portugueses na Alemanha', 'pt', '🇵🇹', 1500),
('Portugueses em Espanha', 'pt', '🇵🇹', 950),
('Portugueses na Bélgica', 'pt', '🇵🇹', 720),
('Portugueses nos EUA', 'pt', '🇵🇹', 1100),
('Portugueses no Canadá', 'pt', '🇵🇹', 850),
('Portugueses no Brasil', 'pt', '🇵🇹', 640),

-- México (Spanish)
('Mexicanos en Estados Unidos', 'mx', '🇲🇽', 15000),
('Mexicanos en Canadá', 'mx', '🇲🇽', 2400),
('Mexicanos en España', 'mx', '🇲🇽', 1200),
('Mexicanos en Alemania', 'mx', '🇲🇽', 850),
('Mexicanos en Reino Unido', 'mx', '🇲🇽', 620),
('Mexicanos en Francia', 'mx', '🇲🇽', 540),
('Mexicanos en Australia', 'mx', '🇲🇽', 410),
('Mexicanos en Japón', 'mx', '🇲🇽', 320),
('Mexicanos en Suiza', 'mx', '🇲🇽', 280),
('Mexicanos en Italia', 'mx', '🇲🇽', 190),

-- Venezuela (Spanish)
('Venezolanos en Colombia', 've', '🇻🇪', 8500),
('Venezolanos en Perú', 've', '🇻🇪', 4200),
('Venezolanos en Chile', 've', '🇻🇪', 3800),
('Venezolanos en Ecuador', 've', '🇻🇪', 2100),
('Venezolanos en España', 've', '🇻🇪', 5400),
('Venezolanos en Estados Unidos', 've', '🇻🇪', 6200),
('Venezolanos en Argentina', 've', '🇻🇪', 1900),
('Venezolanos en Brasil', 've', '🇻🇪', 1500),
('Venezolanos en Panamá', 've', '🇻🇪', 1100),
('Venezolanos en México', 've', '🇻🇪', 950),

-- RDC Congo (French)
('Congolais en Belgique', 'cd', '🇨🇩', 4200),
('Congolais en France', 'cd', '🇨🇩', 6800),
('Congolais au Canada', 'cd', '🇨🇩', 2100),
('Congolais en Suisse', 'cd', '🇨🇩', 950),
('Congolais en Afrique du Sud', 'cd', '🇨🇩', 3400),
('Congolais aux USA', 'cd', '🇨🇩', 1800),
('Congolais au Royaume-Uni', 'cd', '🇨🇩', 1200),
('Congolais en Allemagne', 'cd', '🇨🇩', 850),
('Congolais en Angola', 'cd', '🇨🇩', 5200),
('Congolais au Congo-Brazzaville', 'cd', '🇨🇩', 2400),

-- Congo Brazzaville (French)
('Congolais en France', 'cg', '🇨🇬', 3100),
('Congolais en Belgique', 'cg', '🇨🇬', 850),
('Congolais au Canada', 'cg', '🇨🇬', 620),
('Congolais au Sénégal', 'cg', '🇨🇬', 450),
('Congolais en Côte d''Ivoire', 'cg', '🇨🇬', 580),
('Congolais au Maroc', 'cg', '🇨🇬', 920),
('Congolais en Suisse', 'cg', '🇨🇬', 340),
('Congolais aux USA', 'cg', '🇨🇬', 410),
('Congolais en RDC', 'cg', '🇨🇬', 1500),
('Congolais en Chine', 'cg', '🇨🇬', 280),

-- Angola (Portuguese)
('Angolanos em Portugal', 'ao', '🇦🇴', 9500),
('Angolanos no Brasil', 'ao', '🇦🇴', 2100),
('Angolanos na Namíbia', 'ao', '🇦🇴', 3400),
('Angolanos na África do Sul', 'ao', '🇦🇴', 2800),
('Angolanos no Reino Unido', 'ao', '🇦🇴', 1200),
('Angolanos em França', 'ao', '🇦🇴', 1500),
('Angolanos na Bélgica', 'ao', '🇦🇴', 850),
('Angolanos nos EUA', 'ao', '🇦🇴', 620),
('Angolanos na RDC', 'ao', '🇦🇴', 4500),
('Angolanos na China', 'ao', '🇦🇴', 740),

-- Brasil (Portuguese)
('Brasileiros nos EUA', 'br', '🇧🇷', 12000),
('Brasileiros em Portugal', 'br', '🇧🇷', 8500),
('Brasileiros no Japão', 'br', '🇧🇷', 4200),
('Brasileiros no Reino Unido', 'br', '🇧🇷', 3100),
('Brasileiros na Itália', 'br', '🇧🇷', 2400),
('Brasileiros na Alemanha', 'br', '🇧🇷', 1900),
('Brasileiros no Canadá', 'br', '🇧🇷', 2800),
('Brasileiros na Austrália', 'br', '🇧🇷', 1500),
('Brasileiros na Espanha', 'br', '🇧🇷', 2100),
('Brasileiros na Irlanda', 'br', '🇧🇷', 1800),

-- Colômbia (Spanish)
('Colombianos en España', 'co', '🇨🇴', 5200),
('Colombianos en Estados Unidos', 'co', '🇨🇴', 7400),
('Colombianos en Chile', 'co', '🇨🇴', 2100),
('Colombianos en Panamá', 'co', '🇨🇴', 1500),
('Colombianos en México', 'co', '🇨🇴', 1200),
('Colombianos en Canadá', 'co', '🇨🇴', 950),
('Colombianos en Argentina', 'co', '🇨🇴', 840),
('Colombianos en Reino Unido', 'co', '🇨🇴', 620),
('Colombianos en Austrália', 'co', '🇨🇴', 410),
('Colombianos en França', 'co', '🇨🇴', 380);
