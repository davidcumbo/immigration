import { Country } from '../pages/CountriesPage';

export const COUNTRIES: Country[] = [
    { 
      id: 'pt', 
      name: 'Portugal', 
      capital: 'Lisboa', 
      continent: 'Europa', 
      code: 'PT',
      cost: 'Médio',
      successRate: '85%',
      popularity: '9.2',
      languages: ['Português'],
      currency: 'EUR (€)',
      weather: 'Ensolarado',
      details: {
        costOfLiving: {
          monthlySingle: '€800 - €1.200',
          monthlyFamily: '€2.000 - €3.000',
          rentCenter: '€700 - €1.100 (T1)',
          rentOutside: '€500 - €800 (T1)',
          classification: 'médio'
        },
        immigrationEase: {
          level: 'média',
          visaTypes: ['Visto D7', 'Visto D2', 'Procura de Trabalho'],
          averageTime: '4 - 8 meses',
          basicRequirements: ['NIF', 'Conta bancária', 'Seguro saúde']
        },
        jobMarket: {
          ease: 'Moderada',
          topAreas: ['TI', 'Turismo', 'Serviços'],
          averageSalary: '€1.000 - €1.500',
          requiredLanguage: 'Português'
        },
        housing: {
          ease: 'Difícil nos centros',
          averagePrice: '€800/mês',
          mainDifficulties: ['Fiador', 'Caução alta']
        },
        security: {
          level: 9,
          nightSecurity: 'Muito alta',
          generalLevel: 'alto'
        },
        healthSystem: {
          quality: 'alta',
          foreignerAccess: 'Acesso via SNS',
          needsInsurance: false
        },
        qualityOfLife: {
          lifestyle: 'Relaxado',
          climate: 'Temperado',
          integration: 'Muito boa'
        },
        realChallenges: ['Burocracia lenta', 'Salários baixos', 'Custo de habitação']
      }
    },
    { 
      id: 'es', 
      name: 'Espanha', 
      capital: 'Madrid', 
      continent: 'Europa', 
      code: 'ES',
      cost: 'Médio',
      successRate: '80%',
      popularity: '9.0',
      languages: ['Espanhol'],
      currency: 'EUR (€)',
      weather: 'Ensolarado',
      details: {
        costOfLiving: {
          monthlySingle: '€900 - €1.300',
          monthlyFamily: '€2.200 - €3.200',
          rentCenter: '€800 - €1.200',
          rentOutside: '€600 - €900',
          classification: 'médio'
        },
        immigrationEase: {
          level: 'média',
          visaTypes: ['Nómada Digital', 'Residência Não Lucrativa', 'Trabalho'],
          averageTime: '3 - 6 meses',
          basicRequirements: ['NIE', 'Seguro privado', 'Meios económicos']
        },
        jobMarket: {
          ease: 'Moderada',
          topAreas: ['Turismo', 'TI', 'Energia'],
          averageSalary: '€1.300 - €1.800',
          requiredLanguage: 'Espanhol fluente'
        },
        housing: {
          ease: 'Desafiadora em Madrid/Barcelona',
          averagePrice: '€900/mês',
          mainDifficulties: ['Alta procura', 'Contratos rígidos']
        },
        security: {
          level: 8,
          nightSecurity: 'Alta',
          generalLevel: 'alto'
        },
        healthSystem: {
          quality: 'alta',
          foreignerAccess: 'Público e Privado',
          needsInsurance: true
        },
        qualityOfLife: {
          lifestyle: 'Vibrante, social',
          climate: 'Mediterrânico',
          integration: 'Boa'
        },
        realChallenges: ['Desemprego jovem', 'Burocracia', 'Calor extremo no verão']
      }
    },
    { 
      id: 'fr', 
      name: 'França', 
      capital: 'Paris', 
      continent: 'Europa', 
      code: 'FR',
      cost: 'Alto',
      successRate: '75%',
      popularity: '9.1',
      languages: ['Francês'],
      currency: 'EUR (€)',
      weather: 'Temperado',
      details: {
        costOfLiving: {
          monthlySingle: '€1.100 - €1.600',
          monthlyFamily: '€2.800 - €4.000',
          rentCenter: '€1.000 - €1.500',
          rentOutside: '€700 - €1.100',
          classification: 'alto'
        },
        immigrationEase: {
          level: 'média',
          visaTypes: ['Passeport Talent', 'Estudante', 'Trabalho'],
          averageTime: '4 - 9 meses',
          basicRequirements: ['Francês (B1/B2)', 'Contrato', 'Alojamento']
        },
        jobMarket: {
          ease: 'Boa para qualificados',
          topAreas: ['Aeronáutica', 'Luxo', 'TI'],
          averageSalary: '€2.000 - €3.000',
          requiredLanguage: 'Francês (obrigatório)'
        },
        housing: {
          ease: 'Muito difícil em Paris',
          averagePrice: '€1.200/mês',
          mainDifficulties: ['Dossier rigoroso', 'Garantias bancárias']
        },
        security: {
          level: 7,
          nightSecurity: 'Moderada',
          generalLevel: 'médio'
        },
        healthSystem: {
          quality: 'excelente',
          foreignerAccess: 'Carte Vitale',
          needsInsurance: false
        },
        qualityOfLife: {
          lifestyle: 'Cultural, gastronómico',
          climate: 'Variado',
          integration: 'Moderada'
        },
        realChallenges: ['Idioma difícil', 'Custo em Paris', 'Greves frequentes']
      }
    },
    { 
      id: 'de', 
      name: 'Alemanha', 
      capital: 'Berlim', 
      continent: 'Europa', 
      code: 'DE',
      cost: 'Alto',
      successRate: '65%',
      popularity: '9.0',
      languages: ['Alemão'],
      currency: 'EUR (€)',
      weather: 'Frio/Temperado',
      details: {
        costOfLiving: {
          monthlySingle: '€1.200 - €1.800',
          monthlyFamily: '€3.000 - €4.500',
          rentCenter: '€900 - €1.500',
          rentOutside: '€700 - €1.100',
          classification: 'alto'
        },
        immigrationEase: {
          level: 'difícil',
          visaTypes: ['Blue Card', 'Busca de Emprego', 'Chancenkarte'],
          averageTime: '6 - 10 meses',
          basicRequirements: ['Alemão fluente', 'Contrato', 'Seguro']
        },
        jobMarket: {
          ease: 'Excelente para técnicos',
          topAreas: ['Engenharia', 'TI', 'Saúde'],
          averageSalary: '€3.500 - €5.500',
          requiredLanguage: 'Alemão (essencial)'
        },
        housing: {
          ease: 'Muito difícil',
          averagePrice: '€1.100/mês',
          mainDifficulties: ['Fila de espera', 'Schufa']
        },
        security: {
          level: 8,
          nightSecurity: 'Alta',
          generalLevel: 'alto'
        },
        healthSystem: {
          quality: 'alta',
          foreignerAccess: 'Seguro obrigatório',
          needsInsurance: true
        },
        qualityOfLife: {
          lifestyle: 'Organizado',
          climate: 'Invernos frios',
          integration: 'Moderada'
        },
        realChallenges: ['Burocracia extrema', 'Idioma', 'Custo de habitação']
      }
    },
    { 
      id: 'it', 
      name: 'Itália', 
      capital: 'Roma', 
      continent: 'Europa', 
      code: 'IT',
      cost: 'Médio',
      successRate: '78%',
      popularity: '9.3',
      languages: ['Italiano'],
      currency: 'EUR (€)',
      weather: 'Ensolarado',
      details: {
        costOfLiving: {
          monthlySingle: '€900 - €1.400',
          monthlyFamily: '€2.300 - €3.500',
          rentCenter: '€800 - €1.300',
          rentOutside: '€500 - €900',
          classification: 'médio'
        },
        immigrationEase: {
          level: 'média',
          visaTypes: ['Trabalho Autónomo', 'Estudante', 'Investidor'],
          averageTime: '5 - 9 meses',
          basicRequirements: ['Codice Fiscale', 'Permesso di Soggiorno']
        },
        jobMarket: {
          ease: 'Moderada',
          topAreas: ['Moda', 'Design', 'Turismo'],
          averageSalary: '€1.400 - €2.200',
          requiredLanguage: 'Italiano (essencial)'
        },
        housing: {
          ease: 'Difícil em Milão/Roma',
          averagePrice: '€850/mês',
          mainDifficulties: ['Contratos longos', 'Preços altos']
        },
        security: {
          level: 7,
          nightSecurity: 'Moderada',
          generalLevel: 'médio'
        },
        healthSystem: {
          quality: 'boa',
          foreignerAccess: 'Tessera Sanitaria',
          needsInsurance: false
        },
        qualityOfLife: {
          lifestyle: 'La Dolce Vita',
          climate: 'Mediterrânico',
          integration: 'Boa'
        },
        realChallenges: ['Economia estagnada', 'Burocracia', 'Salários baixos']
      }
    },
    { 
      id: 'nl', 
      name: 'Países Baixos', 
      capital: 'Amesterdão', 
      continent: 'Europa', 
      code: 'NL',
      cost: 'Muito Alto',
      successRate: '70%',
      popularity: '9.4',
      languages: ['Holandês', 'Inglês'],
      currency: 'EUR (€)',
      weather: 'Chuvoso',
      details: {
        costOfLiving: {
          monthlySingle: '€1.500 - €2.200',
          monthlyFamily: '€3.500 - €5.500',
          rentCenter: '€1.400 - €2.200',
          rentOutside: '€1.100 - €1.600',
          classification: 'alto'
        },
        immigrationEase: {
          level: 'média',
          visaTypes: ['Highly Skilled Migrant', 'DAFT', 'Estudante'],
          averageTime: '3 - 6 meses',
          basicRequirements: ['BSN', 'Seguro holandês', 'Contrato']
        },
        jobMarket: {
          ease: 'Excelente para TI/Logística',
          topAreas: ['TI', 'Logística', 'Finanças'],
          averageSalary: '€3.000 - €4.500',
          requiredLanguage: 'Inglês (fluente), Holandês (útil)'
        },
        housing: {
          ease: 'Extremamente difícil',
          averagePrice: '€1.600/mês',
          mainDifficulties: ['Crise de habitação', 'Preços absurdos']
        },
        security: {
          level: 9,
          nightSecurity: 'Muito alta',
          generalLevel: 'alto'
        },
        healthSystem: {
          quality: 'excelente',
          foreignerAccess: 'Seguro privado obrigatório',
          needsInsurance: true
        },
        qualityOfLife: {
          lifestyle: 'Equilibrado, bicicletas',
          climate: 'Temperado marítimo',
          integration: 'Muito boa'
        },
        realChallenges: ['Crise de habitação', 'Custo de vida', 'Clima cinzento']
      }
    },
    { 
      id: 'ch', 
      name: 'Suíça', 
      capital: 'Berna', 
      continent: 'Europa', 
      code: 'CH',
      cost: 'Extremo',
      successRate: '50%',
      popularity: '9.6',
      languages: ['Alemão', 'Francês', 'Italiano'],
      currency: 'CHF',
      weather: 'Frio/Alpino',
      details: {
        costOfLiving: {
          monthlySingle: 'CHF 3.000 - 4.500',
          monthlyFamily: 'CHF 6.000 - 9.000',
          rentCenter: 'CHF 2.000 - 3.500',
          rentOutside: 'CHF 1.500 - 2.500',
          classification: 'alto'
        },
        immigrationEase: {
          level: 'difícil',
          visaTypes: ['Trabalho (Quota)', 'Reagrupamento', 'Estudante'],
          averageTime: '6 - 12 meses',
          basicRequirements: ['Contrato alto salário', 'Seguro suíço']
        },
        jobMarket: {
          ease: 'Competitiva/Alta qualificação',
          topAreas: ['Banca', 'Farmacêutica', 'Relojoaria'],
          averageSalary: 'CHF 6.000 - 9.000',
          requiredLanguage: 'Alemão ou Francês (fluente)'
        },
        housing: {
          ease: 'Muito difícil',
          averagePrice: 'CHF 2.200/mês',
          mainDifficulties: ['Preços altíssimos', 'Seleção rigorosa']
        },
        security: {
          level: 10,
          nightSecurity: 'Total',
          generalLevel: 'alto'
        },
        healthSystem: {
          quality: 'melhor do mundo',
          foreignerAccess: 'Privado obrigatório',
          needsInsurance: true
        },
        qualityOfLife: {
          lifestyle: 'Natureza, luxo, ordem',
          climate: 'Alpino',
          integration: 'Desafiadora'
        },
        realChallenges: ['Custo de vida extremo', 'Integração social', 'Regras rígidas']
      }
    },
    { 
      id: 'ie', 
      name: 'Irlanda', 
      capital: 'Dublin', 
      continent: 'Europa', 
      code: 'IE',
      cost: 'Muito Alto',
      successRate: '75%',
      popularity: '9.1',
      languages: ['Inglês', 'Irlandês'],
      currency: 'EUR (€)',
      weather: 'Chuvoso',
      details: {
        costOfLiving: {
          monthlySingle: '€1.400 - €2.000',
          monthlyFamily: '€3.200 - €4.800',
          rentCenter: '€1.500 - €2.300',
          rentOutside: '€1.200 - €1.800',
          classification: 'alto'
        },
        immigrationEase: {
          level: 'média',
          visaTypes: ['Critical Skills', 'Estudante', 'Trabalho'],
          averageTime: '3 - 7 meses',
          basicRequirements: ['PPS Number', 'Seguro', 'Contrato']
        },
        jobMarket: {
          ease: 'Excelente para TI/Farmacêutica',
          topAreas: ['TI (Big Tech)', 'Farmacêutica', 'Finanças'],
          averageSalary: '€2.500 - €4.000',
          requiredLanguage: 'Inglês fluente'
        },
        housing: {
          ease: 'Crise severa',
          averagePrice: '€1.800/mês',
          mainDifficulties: ['Falta de casas', 'Preços exorbitantes']
        },
        security: {
          level: 8,
          nightSecurity: 'Alta',
          generalLevel: 'alto'
        },
        healthSystem: {
          quality: 'boa',
          foreignerAccess: 'Público e Privado',
          needsInsurance: true
        },
        qualityOfLife: {
          lifestyle: 'Amigável, pubs, natureza',
          climate: 'Húmido e ventoso',
          integration: 'Muito boa'
        },
        realChallenges: ['Crise de habitação', 'Custo de vida', 'Transportes públicos']
      }
    },
    { 
      id: 'gb', 
      name: 'Reino Unido', 
      capital: 'Londres', 
      continent: 'Europa', 
      code: 'GB',
      cost: 'Muito Alto',
      successRate: '60%',
      popularity: '9.2',
      languages: ['Inglês'],
      currency: 'GBP (£)',
      weather: 'Variável',
      details: {
        costOfLiving: {
          monthlySingle: '£1.500 - £2.500',
          monthlyFamily: '£3.500 - £5.500',
          rentCenter: '£1.800 - £3.000',
          rentOutside: '£1.200 - £1.800',
          classification: 'alto'
        },
        immigrationEase: {
          level: 'difícil',
          visaTypes: ['Skilled Worker', 'Health and Care', 'Student'],
          averageTime: '4 - 8 meses',
          basicRequirements: ['IELTS', 'Patrocínio (Sponsorship)', 'Salário mínimo']
        },
        jobMarket: {
          ease: 'Boa para áreas de escassez',
          topAreas: ['Saúde (NHS)', 'TI', 'Finanças'],
          averageSalary: '£2.500 - £4.500',
          requiredLanguage: 'Inglês fluente'
        },
        housing: {
          ease: 'Muito difícil em Londres',
          averagePrice: '£1.700/mês',
          mainDifficulties: ['Preços altos', 'Taxas de agência']
        },
        security: {
          level: 7,
          nightSecurity: 'Moderada',
          generalLevel: 'médio'
        },
        healthSystem: {
          quality: 'boa (NHS)',
          foreignerAccess: 'IHS (Taxa de saúde)',
          needsInsurance: false
        },
        qualityOfLife: {
          lifestyle: 'Cosmopolita, histórico',
          climate: 'Temperado',
          integration: 'Boa'
        },
        realChallenges: ['Custo de vida', 'Processo de visto caro', 'Clima']
      }
    },
    { 
      id: 'us', 
      name: 'Estados Unidos', 
      capital: 'Washington D.C.', 
      continent: 'América do Norte', 
      code: 'US',
      cost: 'Muito Alto',
      successRate: '45%',
      popularity: '9.5',
      languages: ['Inglês'],
      currency: 'USD ($)',
      weather: 'Diverso',
      details: {
        costOfLiving: {
          monthlySingle: '$2.500 - $4.000',
          monthlyFamily: '$5.000 - $8.000',
          rentCenter: '$2.000 - $3.500',
          rentOutside: '$1.500 - $2.500',
          classification: 'alto'
        },
        immigrationEase: {
          level: 'muito difícil',
          visaTypes: ['H1-B', 'L1', 'EB-2 NIW', 'Green Card'],
          averageTime: '12 - 36 meses',
          basicRequirements: ['Oferta de emprego', 'Alta qualificação', 'Loteira']
        },
        jobMarket: {
          ease: 'Excelente para talentos',
          topAreas: ['Tecnologia', 'Saúde', 'Finanças'],
          averageSalary: '$5.000 - $10.000',
          requiredLanguage: 'Inglês fluente'
        },
        housing: {
          ease: 'Difícil nas grandes metrópoles',
          averagePrice: '$2.200/mês',
          mainDifficulties: ['Credit Score', 'Depósitos altos']
        },
        security: {
          level: 6,
          nightSecurity: 'Varia por zona',
          generalLevel: 'médio'
        },
        healthSystem: {
          quality: 'alta (privada)',
          foreignerAccess: 'Apenas privado',
          needsInsurance: true
        },
        qualityOfLife: {
          lifestyle: 'Consumista, dinâmico',
          climate: 'Extremamente variado',
          integration: 'Boa'
        },
        realChallenges: ['Custo de saúde', 'Vistos complexos', 'Distâncias longas']
      }
    },
    { 
      id: 'ca', 
      name: 'Canadá', 
      capital: 'Ottawa', 
      continent: 'América do Norte', 
      code: 'CA',
      cost: 'Alto',
      successRate: '70%',
      popularity: '9.5',
      languages: ['Inglês', 'Francês'],
      currency: 'CAD ($)',
      weather: 'Frio',
      details: {
        costOfLiving: {
          monthlySingle: 'CAD 2.500 - 3.500',
          monthlyFamily: 'CAD 4.500 - 6.000',
          rentCenter: 'CAD 1.800 - 2.500',
          rentOutside: 'CAD 1.400 - 1.900',
          classification: 'alto'
        },
        immigrationEase: {
          level: 'média',
          visaTypes: ['Express Entry', 'PNP', 'Estudo'],
          averageTime: '6 - 12 meses',
          basicRequirements: ['IELTS/CELPIP', 'ECA', 'Fundos']
        },
        jobMarket: {
          ease: 'Boa para qualificados',
          topAreas: ['Saúde', 'TI', 'Engenharia'],
          averageSalary: 'CAD 4.000 - 6.000',
          requiredLanguage: 'Inglês ou Francês'
        },
        housing: {
          ease: 'Muito difícil (Toronto/Van)',
          averagePrice: 'CAD 2.200/mês',
          mainDifficulties: ['Preços altos', 'Histórico de crédito']
        },
        security: {
          level: 8,
          nightSecurity: 'Alta',
          generalLevel: 'alto'
        },
        healthSystem: {
          quality: 'alta',
          foreignerAccess: 'Público (após carência)',
          needsInsurance: true
        },
        qualityOfLife: {
          lifestyle: 'Natureza, equilíbrio',
          climate: 'Invernos rigorosos',
          integration: 'Excelente'
        },
        realChallenges: ['Clima extremo', 'Custo de vida', 'Competição imigração']
      }
    },
    { 
      id: 'au', 
      name: 'Austrália', 
      capital: 'Camberra', 
      continent: 'Oceânia', 
      code: 'AU',
      cost: 'Muito Alto',
      successRate: '65%',
      popularity: '9.4',
      languages: ['Inglês'],
      currency: 'AUD ($)',
      weather: 'Ensolarado',
      details: {
        costOfLiving: {
          monthlySingle: 'AUD 2.800 - 4.000',
          monthlyFamily: 'AUD 5.000 - 7.500',
          rentCenter: 'AUD 2.200 - 3.200',
          rentOutside: 'AUD 1.600 - 2.400',
          classification: 'alto'
        },
        immigrationEase: {
          level: 'difícil',
          visaTypes: ['Skilled Independent', 'Employer Sponsored', 'Working Holiday'],
          averageTime: '8 - 15 meses',
          basicRequirements: ['Skills Assessment', 'IELTS/PTE', 'Sistema de pontos']
        },
        jobMarket: {
          ease: 'Boa para áreas técnicas',
          topAreas: ['Mineração', 'Saúde', 'TI'],
          averageSalary: 'AUD 5.000 - 8.000',
          requiredLanguage: 'Inglês fluente'
        },
        housing: {
          ease: 'Difícil em Sydney/Melbourne',
          averagePrice: 'AUD 2.400/mês',
          mainDifficulties: ['Alta competição', 'Preços elevados']
        },
        security: {
          level: 9,
          nightSecurity: 'Muito alta',
          generalLevel: 'alto'
        },
        healthSystem: {
          quality: 'excelente',
          foreignerAccess: 'Medicare (alguns vistos)',
          needsInsurance: true
        },
        qualityOfLife: {
          lifestyle: 'Praia, outdoor, relaxado',
          climate: 'Quente e ensolarado',
          integration: 'Muito boa'
        },
        realChallenges: ['Distância geográfica', 'Custo de vida', 'Rigor imigratório']
      }
    },
    { 
      id: 'br', 
      name: 'Brasil', 
      capital: 'Brasília', 
      continent: 'América do Sul', 
      code: 'BR',
      cost: 'Baixo',
      successRate: '95%',
      popularity: '8.8',
      languages: ['Português'],
      currency: 'BRL (R$)',
      weather: 'Tropical',
      details: {
        costOfLiving: {
          monthlySingle: 'R$ 3.000 - 5.000',
          monthlyFamily: 'R$ 7.000 - 12.000',
          rentCenter: 'R$ 2.000 - 4.000',
          rentOutside: 'R$ 1.200 - 2.500',
          classification: 'baixo'
        },
        immigrationEase: {
          level: 'fácil',
          visaTypes: ['Trabalho', 'Investidor', 'Mercosul'],
          averageTime: '2 - 4 meses',
          basicRequirements: ['CPF', 'CRNM', 'Residência']
        },
        jobMarket: {
          ease: 'Desafiadora',
          topAreas: ['Agronegócio', 'TI', 'Serviços'],
          averageSalary: 'R$ 3.000 - 7.000',
          requiredLanguage: 'Português fluente'
        },
        housing: {
          ease: 'Fácil',
          averagePrice: 'R$ 2.500/mês',
          mainDifficulties: ['Burocracia fiador', 'Segurança']
        },
        security: {
          level: 5,
          nightSecurity: 'Moderada/Baixa',
          generalLevel: 'médio'
        },
        healthSystem: {
          quality: 'média (SUS)',
          foreignerAccess: 'Universal via SUS',
          needsInsurance: false
        },
        qualityOfLife: {
          lifestyle: 'Social, vibrante',
          climate: 'Quente',
          integration: 'Muito fácil'
        },
        realChallenges: ['Insegurança', 'Instabilidade económica', 'Serviços públicos']
      }
    },
    { 
      id: 'ae', 
      name: 'Emirados Árabes Unidos', 
      capital: 'Abu Dhabi', 
      continent: 'Ásia', 
      code: 'AE',
      cost: 'Muito Alto',
      successRate: '90%',
      popularity: '9.3',
      languages: ['Árabe', 'Inglês'],
      currency: 'AED',
      weather: 'Desértico',
      details: {
        costOfLiving: {
          monthlySingle: 'AED 8.000 - 12.000',
          monthlyFamily: 'AED 15.000 - 25.000',
          rentCenter: 'AED 6.000 - 10.000',
          rentOutside: 'AED 4.000 - 7.000',
          classification: 'alto'
        },
        immigrationEase: {
          level: 'fácil (com emprego)',
          visaTypes: ['Golden Visa', 'Work Visa', 'Freelance'],
          averageTime: '1 - 3 meses',
          basicRequirements: ['Oferta de emprego', 'Exame médico']
        },
        jobMarket: {
          ease: 'Excelente para especialistas',
          topAreas: ['Finanças', 'TI', 'Construção'],
          averageSalary: 'AED 15.000 - 30.000',
          requiredLanguage: 'Inglês fluente'
        },
        housing: {
          ease: 'Fácil (muita oferta)',
          averagePrice: 'AED 7.000/mês',
          mainDifficulties: ['Pagamento anual adiantado']
        },
        security: {
          level: 10,
          nightSecurity: 'Total',
          generalLevel: 'alto'
        },
        healthSystem: {
          quality: 'alta (privada)',
          foreignerAccess: 'Seguro obrigatório',
          needsInsurance: true
        },
        qualityOfLife: {
          lifestyle: 'Luxo, moderno, seguro',
          climate: 'Muito quente',
          integration: 'Boa (comunidade expat)'
        },
        realChallenges: ['Calor extremo', 'Custo de vida', 'Leis locais rigorosas']
      }
    },
    { 
      id: 'jp', 
      name: 'Japão', 
      capital: 'Tóquio', 
      continent: 'Ásia', 
      code: 'JP',
      cost: 'Alto',
      successRate: '55%',
      popularity: '9.4',
      languages: ['Japonês'],
      currency: 'JPY (¥)',
      weather: 'Temperado',
      details: {
        costOfLiving: {
          monthlySingle: '¥150.000 - 250.000',
          monthlyFamily: '¥350.000 - 500.000',
          rentCenter: '¥80.000 - 150.000',
          rentOutside: '¥50.000 - 90.000',
          classification: 'alto'
        },
        immigrationEase: {
          level: 'difícil',
          visaTypes: ['Highly Skilled', 'Work Visa', 'Student'],
          averageTime: '3 - 6 meses',
          basicRequirements: ['COE', 'Diploma superior', 'Idioma']
        },
        jobMarket: {
          ease: 'Boa para TI/Inglês',
          topAreas: ['TI', 'Engenharia', 'Ensino de Inglês'],
          averageSalary: '¥300.000 - 500.000',
          requiredLanguage: 'Japonês (N2/N1 preferencial)'
        },
        housing: {
          ease: 'Moderada',
          averagePrice: '¥100.000/mês',
          mainDifficulties: ['Key money (Reikin)', 'Garantidor']
        },
        security: {
          level: 10,
          nightSecurity: 'Total',
          generalLevel: 'alto'
        },
        healthSystem: {
          quality: 'excelente',
          foreignerAccess: 'Seguro Nacional',
          needsInsurance: false
        },
        qualityOfLife: {
          lifestyle: 'Organizado, seguro, cultura',
          climate: 'Quatro estações',
          integration: 'Desafiadora'
        },
        realChallenges: ['Idioma complexo', 'Cultura de trabalho exaustiva', 'Desastres naturais']
      }
    },
    { 
      id: 'sg', 
      name: 'Singapura', 
      capital: 'Singapura', 
      continent: 'Ásia', 
      code: 'SG',
      cost: 'Extremo',
      successRate: '50%',
      popularity: '9.5',
      languages: ['Inglês', 'Mandarim', 'Malaio'],
      currency: 'SGD ($)',
      weather: 'Tropical',
      details: {
        costOfLiving: {
          monthlySingle: 'SGD 3.500 - 5.000',
          monthlyFamily: 'SGD 7.000 - 10.000',
          rentCenter: 'SGD 2.500 - 4.500',
          rentOutside: 'SGD 1.800 - 3.000',
          classification: 'alto'
        },
        immigrationEase: {
          level: 'difícil',
          visaTypes: ['Employment Pass', 'S Pass', 'EntrePass'],
          averageTime: '2 - 5 meses',
          basicRequirements: ['Alto salário', 'Qualificação superior']
        },
        jobMarket: {
          ease: 'Excelente para elite',
          topAreas: ['Finanças', 'TI', 'Biotecnologia'],
          averageSalary: 'SGD 6.000 - 10.000',
          requiredLanguage: 'Inglês fluente'
        },
        housing: {
          ease: 'Muito difícil/Caro',
          averagePrice: 'SGD 3.000/mês',
          mainDifficulties: ['Preços recorde', 'Espaço limitado']
        },
        security: {
          level: 10,
          nightSecurity: 'Total',
          generalLevel: 'alto'
        },
        healthSystem: {
          quality: 'topo mundial',
          foreignerAccess: 'Privado/Seguro empresa',
          needsInsurance: true
        },
        qualityOfLife: {
          lifestyle: 'Urbano, eficiente, limpo',
          climate: 'Quente e húmido',
          integration: 'Boa'
        },
        realChallenges: ['Custo de vida extremo', 'Leis muito rígidas', 'Ritmo acelerado']
      }
    },
    { 
      id: 'be', 
      name: 'Bélgica', 
      capital: 'Bruxelas', 
      continent: 'Europa', 
      code: 'BE',
      cost: 'Alto',
      successRate: '75%',
      popularity: '8.9',
      languages: ['Francês', 'Holandês', 'Alemão'],
      currency: 'EUR (€)',
      weather: 'Chuvoso',
      details: {
        costOfLiving: {
          monthlySingle: '€1.200 - €1.700',
          monthlyFamily: '€2.800 - €4.200',
          rentCenter: '€900 - €1.400',
          rentOutside: '€700 - €1.000',
          classification: 'alto'
        },
        immigrationEase: {
          level: 'média',
          visaTypes: ['Trabalho', 'Estudante', 'Reagrupamento'],
          averageTime: '4 - 8 meses',
          basicRequirements: ['Contrato', 'Seguro', 'Alojamento']
        },
        jobMarket: {
          ease: 'Boa para qualificados',
          topAreas: ['Instituições UE', 'Logística', 'TI'],
          averageSalary: '€2.200 - €3.500',
          requiredLanguage: 'Francês ou Holandês (Inglês em Bruxelas)'
        },
        housing: {
          ease: 'Moderada',
          averagePrice: '€950/mês',
          mainDifficulties: ['Garantia de 3 meses', 'Procura alta em Bruxelas']
        },
        security: {
          level: 7,
          nightSecurity: 'Moderada',
          generalLevel: 'médio'
        },
        healthSystem: {
          quality: 'excelente',
          foreignerAccess: 'Mutuelle',
          needsInsurance: false
        },
        qualityOfLife: {
          lifestyle: 'Europeu clássico, cervejas, chocolate',
          climate: 'Temperado marítimo',
          integration: 'Boa'
        },
        realChallenges: ['Idioma dividido', 'Impostos altos', 'Clima chuvoso']
      }
    },
    { 
      id: 'at', 
      name: 'Áustria', 
      capital: 'Viena', 
      continent: 'Europa', 
      code: 'AT',
      cost: 'Alto',
      successRate: '70%',
      popularity: '9.2',
      languages: ['Alemão'],
      currency: 'EUR (€)',
      weather: 'Frio/Alpino',
      details: {
        costOfLiving: {
          monthlySingle: '€1.100 - €1.600',
          monthlyFamily: '€2.700 - €4.000',
          rentCenter: '€850 - €1.300',
          rentOutside: '€650 - €950',
          classification: 'alto'
        },
        immigrationEase: {
          level: 'difícil',
          visaTypes: ['Red-White-Red Card', 'Estudante', 'Trabalho'],
          averageTime: '5 - 9 meses',
          basicRequirements: ['Alemão (A2/B1)', 'Pontuação mínima', 'Seguro']
        },
        jobMarket: {
          ease: 'Boa para engenharia/turismo',
          topAreas: ['Turismo', 'Engenharia', 'TI'],
          averageSalary: '€2.500 - €4.000',
          requiredLanguage: 'Alemão fluente'
        },
        housing: {
          ease: 'Moderada (Viena tem habitação social forte)',
          averagePrice: '€900/mês',
          mainDifficulties: ['Taxas de agência', 'Contratos longos']
        },
        security: {
          level: 9,
          nightSecurity: 'Muito alta',
          generalLevel: 'alto'
        },
        healthSystem: {
          quality: 'excelente',
          foreignerAccess: 'Seguro público (ÖGK)',
          needsInsurance: false
        },
        qualityOfLife: {
          lifestyle: 'Cultural, foco em música e natureza',
          climate: 'Continental/Alpino',
          integration: 'Moderada'
        },
        realChallenges: ['Idioma difícil', 'Cultura reservada', 'Custo de vida']
      }
    },
    { 
      id: 'se', 
      name: 'Suécia', 
      capital: 'Estocolmo', 
      continent: 'Europa', 
      code: 'SE',
      cost: 'Muito Alto',
      successRate: '65%',
      popularity: '9.1',
      languages: ['Sueco', 'Inglês'],
      currency: 'SEK',
      weather: 'Frio',
      details: {
        costOfLiving: {
          monthlySingle: 'SEK 12.000 - 18.000',
          monthlyFamily: 'SEK 25.000 - 40.000',
          rentCenter: 'SEK 10.000 - 16.000',
          rentOutside: 'SEK 7.000 - 11.000',
          classification: 'alto'
        },
        immigrationEase: {
          level: 'média',
          visaTypes: ['Work Permit', 'Student', 'Sambo (União de facto)'],
          averageTime: '4 - 12 meses',
          basicRequirements: ['Oferta de emprego', 'Salário mínimo exigido']
        },
        jobMarket: {
          ease: 'Excelente para TI/Inovação',
          topAreas: ['TI', 'Energia Limpa', 'Design'],
          averageSalary: 'SEK 35.000 - 55.000',
          requiredLanguage: 'Inglês (fluente), Sueco (essencial para integração)'
        },
        housing: {
          ease: 'Extremamente difícil em Estocolmo',
          averagePrice: 'SEK 12.000/mês',
          mainDifficulties: ['Fila para aluguer de primeira mão', 'Preços altos']
        },
        security: {
          level: 8,
          nightSecurity: 'Alta',
          generalLevel: 'alto'
        },
        healthSystem: {
          quality: 'alta',
          foreignerAccess: 'Público (Personnummer)',
          needsInsurance: false
        },
        qualityOfLife: {
          lifestyle: 'Lagom (equilíbrio), natureza',
          climate: 'Invernos escuros e frios',
          integration: 'Boa'
        },
        realChallenges: ['Escuridão no inverno', 'Crise de habitação', 'Idioma']
      }
    },
    { 
      id: 'no', 
      name: 'Noruega', 
      capital: 'Oslo', 
      continent: 'Europa', 
      code: 'NO',
      cost: 'Extremo',
      successRate: '60%',
      popularity: '9.3',
      languages: ['Norueguês'],
      currency: 'NOK',
      weather: 'Frio',
      details: {
        costOfLiving: {
          monthlySingle: 'NOK 15.000 - 22.000',
          monthlyFamily: 'NOK 35.000 - 50.000',
          rentCenter: 'NOK 12.000 - 18.000',
          rentOutside: 'NOK 9.000 - 13.000',
          classification: 'alto'
        },
        immigrationEase: {
          level: 'difícil',
          visaTypes: ['Skilled Worker', 'Student', 'Family'],
          averageTime: '3 - 6 meses',
          basicRequirements: ['Diploma superior', 'Oferta de emprego relevante']
        },
        jobMarket: {
          ease: 'Boa para petróleo/TI',
          topAreas: ['Petróleo e Gás', 'TI', 'Saúde'],
          averageSalary: 'NOK 45.000 - 70.000',
          requiredLanguage: 'Norueguês (essencial)'
        },
        housing: {
          ease: 'Difícil/Cara',
          averagePrice: 'NOK 14.000/mês',
          mainDifficulties: ['Preços altíssimos', 'Depósito de 3 meses']
        },
        security: {
          level: 9,
          nightSecurity: 'Muito alta',
          generalLevel: 'alto'
        },
        healthSystem: {
          quality: 'excelente',
          foreignerAccess: 'Público universal',
          needsInsurance: false
        },
        qualityOfLife: {
          lifestyle: 'Outdoor, foco em família',
          climate: 'Frio, fiordes',
          integration: 'Moderada'
        },
        realChallenges: ['Custo de vida extremo', 'Idioma', 'Invernos longos']
      }
    },
    { 
      id: 'dk', 
      name: 'Dinamarca', 
      capital: 'Copenhaga', 
      continent: 'Europa', 
      code: 'DK',
      cost: 'Muito Alto',
      successRate: '65%',
      popularity: '9.2',
      languages: ['Dinamarquês', 'Inglês'],
      currency: 'DKK',
      weather: 'Ventoso/Frio',
      details: {
        costOfLiving: {
          monthlySingle: 'DKK 10.000 - 15.000',
          monthlyFamily: 'DKK 22.000 - 35.000',
          rentCenter: 'DKK 9.000 - 14.000',
          rentOutside: 'DKK 6.000 - 10.000',
          classification: 'alto'
        },
        immigrationEase: {
          level: 'difícil',
          visaTypes: ['Positive List', 'Pay Limit Scheme', 'Student'],
          averageTime: '2 - 5 meses',
          basicRequirements: ['Salário alto', 'Qualificação em falta']
        },
        jobMarket: {
          ease: 'Boa para especialistas',
          topAreas: ['Farmacêutica', 'Energia Verde', 'TI'],
          averageSalary: 'DKK 40.000 - 60.000',
          requiredLanguage: 'Inglês (fluente), Dinamarquês (útil)'
        },
        housing: {
          ease: 'Muito difícil em Copenhaga',
          averagePrice: 'DKK 11.000/mês',
          mainDifficulties: ['Alta procura', 'Preços elevados']
        },
        security: {
          level: 9,
          nightSecurity: 'Muito alta',
          generalLevel: 'alto'
        },
        healthSystem: {
          quality: 'excelente',
          foreignerAccess: 'Cartão Amarelo (CPR)',
          needsInsurance: false
        },
        qualityOfLife: {
          lifestyle: 'Hygge, bicicletas, igualdade',
          climate: 'Temperado marítimo',
          integration: 'Boa'
        },
        realChallenges: ['Impostos altíssimos', 'Idioma difícil', 'Custo de vida']
      }
    },
    { 
      id: 'fi', 
      name: 'Finlândia', 
      capital: 'Helsínquia', 
      continent: 'Europa', 
      code: 'FI',
      cost: 'Alto',
      successRate: '70%',
      popularity: '9.0',
      languages: ['Finlandês', 'Sueco'],
      currency: 'EUR (€)',
      weather: 'Muito Frio',
      details: {
        costOfLiving: {
          monthlySingle: '€1.100 - €1.600',
          monthlyFamily: '€2.600 - €3.800',
          rentCenter: '€800 - €1.300',
          rentOutside: '€600 - €900',
          classification: 'alto'
        },
        immigrationEase: {
          level: 'média',
          visaTypes: ['Trabalho', 'Especialista', 'Estudante'],
          averageTime: '2 - 4 meses',
          basicRequirements: ['Contrato', 'Seguro', 'Identificação']
        },
        jobMarket: {
          ease: 'Boa para TI/Educação',
          topAreas: ['TI', 'Educação', 'Tecnologia'],
          averageSalary: '€2.800 - €4.200',
          requiredLanguage: 'Inglês (TI), Finlandês (essencial para outros)'
        },
        housing: {
          ease: 'Moderada',
          averagePrice: '€900/mês',
          mainDifficulties: ['Preços em Helsínquia', 'Depósito']
        },
        security: {
          level: 10,
          nightSecurity: 'Total',
          generalLevel: 'alto'
        },
        healthSystem: {
          quality: 'excelente',
          foreignerAccess: 'Público (Kela)',
          needsInsurance: false
        },
        qualityOfLife: {
          lifestyle: 'Tranquilo, sauna, natureza',
          climate: 'Invernos árticos',
          integration: 'Moderada'
        },
        realChallenges: ['Idioma extremamente difícil', 'Frio extremo', 'Solidão']
      }
    },
    { 
      id: 'pl', 
      name: 'Polónia', 
      capital: 'Varsóvia', 
      continent: 'Europa', 
      code: 'PL',
      cost: 'Baixo/Médio',
      successRate: '85%',
      popularity: '8.5',
      languages: ['Polaco'],
      currency: 'PLN',
      weather: 'Temperado',
      details: {
        costOfLiving: {
          monthlySingle: 'PLN 3.500 - 5.000',
          monthlyFamily: 'PLN 7.000 - 11.000',
          rentCenter: 'PLN 2.500 - 4.000',
          rentOutside: 'PLN 1.800 - 2.800',
          classification: 'baixo'
        },
        immigrationEase: {
          level: 'fácil/média',
          visaTypes: ['Trabalho', 'Business Harbour', 'Estudante'],
          averageTime: '3 - 6 meses',
          basicRequirements: ['Contrato', 'Seguro', 'Alojamento']
        },
        jobMarket: {
          ease: 'Excelente para TI/Outsourcing',
          topAreas: ['TI', 'Serviços Partilhados', 'Logística'],
          averageSalary: 'PLN 6.000 - 10.000',
          requiredLanguage: 'Inglês (TI), Polaco (útil)'
        },
        housing: {
          ease: 'Moderada',
          averagePrice: 'PLN 3.000/mês',
          mainDifficulties: ['Preços a subir nas cidades', 'Contratos']
        },
        security: {
          level: 8,
          nightSecurity: 'Alta',
          generalLevel: 'alto'
        },
        healthSystem: {
          quality: 'média',
          foreignerAccess: 'NFZ (Público)',
          needsInsurance: true
        },
        qualityOfLife: {
          lifestyle: 'Dinâmico, histórico',
          climate: 'Continental',
          integration: 'Boa'
        },
        realChallenges: ['Idioma difícil', 'Poluição no inverno', 'Salários locais']
      }
    },
    { 
      id: 'nz', 
      name: 'Nova Zelândia', 
      capital: 'Wellington', 
      continent: 'Oceânia', 
      code: 'NZ',
      cost: 'Muito Alto',
      successRate: '60%',
      popularity: '9.3',
      languages: ['Inglês', 'Maori'],
      currency: 'NZD ($)',
      weather: 'Temperado',
      details: {
        costOfLiving: {
          monthlySingle: 'NZD 2.500 - 3.800',
          monthlyFamily: 'NZD 5.000 - 7.500',
          rentCenter: 'NZD 1.800 - 2.800',
          rentOutside: 'NZD 1.400 - 2.200',
          classification: 'alto'
        },
        immigrationEase: {
          level: 'difícil',
          visaTypes: ['Skilled Migrant', 'Accredited Employer', 'Working Holiday'],
          averageTime: '6 - 12 meses',
          basicRequirements: ['Oferta de emprego', 'IELTS', 'Sistema de pontos']
        },
        jobMarket: {
          ease: 'Boa para áreas de escassez',
          topAreas: ['Construção', 'Saúde', 'TI'],
          averageSalary: 'NZD 4.500 - 7.000',
          requiredLanguage: 'Inglês fluente'
        },
        housing: {
          ease: 'Muito difícil/Caro',
          averagePrice: 'NZD 2.200/mês',
          mainDifficulties: ['Falta de casas', 'Isolamento térmico fraco']
        },
        security: {
          level: 9,
          nightSecurity: 'Muito alta',
          generalLevel: 'alto'
        },
        healthSystem: {
          quality: 'alta',
          foreignerAccess: 'Público (vistos > 2 anos)',
          needsInsurance: true
        },
        qualityOfLife: {
          lifestyle: 'Aventura, natureza, calma',
          climate: 'Temperado marítimo',
          integration: 'Excelente'
        },
        realChallenges: ['Isolamento geográfico', 'Custo de vida', 'Preços de habitação']
      }
    },
    { 
      id: 'mx', 
      name: 'México', 
      capital: 'Cidade do México', 
      continent: 'América do Norte', 
      code: 'MX',
      cost: 'Baixo',
      successRate: '90%',
      popularity: '8.7',
      languages: ['Espanhol'],
      currency: 'MXN',
      weather: 'Quente',
      details: {
        costOfLiving: {
          monthlySingle: '$800 - $1.300',
          monthlyFamily: '$1.800 - $2.800',
          rentCenter: '$500 - $900',
          rentOutside: '$300 - $600',
          classification: 'baixo'
        },
        immigrationEase: {
          level: 'fácil',
          visaTypes: ['Residente Temporal', 'Nómada Digital', 'Trabalho'],
          averageTime: '1 - 3 meses',
          basicRequirements: ['Comprovação de renda', 'Passaporte']
        },
        jobMarket: {
          ease: 'Moderada',
          topAreas: ['Turismo', 'Manufatura', 'TI'],
          averageSalary: '$1.000 - $2.000',
          requiredLanguage: 'Espanhol (essencial)'
        },
        housing: {
          ease: 'Fácil',
          averagePrice: '$600/mês',
          mainDifficulties: ['Segurança em certas zonas', 'Contratos']
        },
        security: {
          level: 4,
          nightSecurity: 'Baixa em certas áreas',
          generalLevel: 'médio'
        },
        healthSystem: {
          quality: 'média (privada é boa)',
          foreignerAccess: 'Privado recomendado',
          needsInsurance: true
        },
        qualityOfLife: {
          lifestyle: 'Vibrante, cultural, comida',
          climate: 'Tropical/Desértico',
          integration: 'Muito fácil'
        },
        realChallenges: ['Insegurança pública', 'Corrupção', 'Poluição na capital']
      }
    },
    { 
      id: 'ar', 
      name: 'Argentina', 
      capital: 'Buenos Aires', 
      continent: 'América do Sul', 
      code: 'AR',
      cost: 'Muito Baixo (para quem tem moeda forte)',
      successRate: '90%',
      popularity: '8.4',
      languages: ['Espanhol'],
      currency: 'ARS',
      weather: 'Temperado',
      details: {
        costOfLiving: {
          monthlySingle: '$500 - $900',
          monthlyFamily: '$1.200 - $2.000',
          rentCenter: '$300 - $600',
          rentOutside: '$200 - $400',
          classification: 'baixo'
        },
        immigrationEase: {
          level: 'fácil',
          visaTypes: ['Mercosul', 'Nómada Digital', 'Estudante'],
          averageTime: '2 - 4 meses',
          basicRequirements: ['Antecedentes criminais', 'Residência']
        },
        jobMarket: {
          ease: 'Difícil (economia instável)',
          topAreas: ['TI (Exportação)', 'Turismo', 'Agricultura'],
          averageSalary: '$400 - $800 (local)',
          requiredLanguage: 'Espanhol fluente'
        },
        housing: {
          ease: 'Fácil',
          averagePrice: '$400/mês',
          mainDifficulties: ['Inflação', 'Dificuldade com câmbio']
        },
        security: {
          level: 5,
          nightSecurity: 'Moderada',
          generalLevel: 'médio'
        },
        healthSystem: {
          quality: 'boa (pública e privada)',
          foreignerAccess: 'Acesso universal',
          needsInsurance: false
        },
        qualityOfLife: {
          lifestyle: 'Cultural, social, europeu',
          climate: 'Temperado',
          integration: 'Muito fácil'
        },
        realChallenges: ['Instabilidade económica extrema', 'Inflação', 'Insegurança urbana']
      }
    },
    { 
      id: 'qa', 
      name: 'Qatar', 
      capital: 'Doha', 
      continent: 'Ásia', 
      code: 'QA',
      cost: 'Muito Alto',
      successRate: '85%',
      popularity: '8.9',
      languages: ['Árabe', 'Inglês'],
      currency: 'QAR',
      weather: 'Muito Quente',
      details: {
        costOfLiving: {
          monthlySingle: 'QAR 7.000 - 11.000',
          monthlyFamily: 'QAR 14.000 - 22.000',
          rentCenter: 'QAR 6.000 - 9.000',
          rentOutside: 'QAR 4.000 - 6.500',
          classification: 'alto'
        },
        immigrationEase: {
          level: 'fácil (com patrocínio)',
          visaTypes: ['Work Visa', 'Investment'],
          averageTime: '1 - 2 meses',
          basicRequirements: ['Sponsorship (Kafeel)', 'Exame médico']
        },
        jobMarket: {
          ease: 'Excelente para energia/infra',
          topAreas: ['Gás e Petróleo', 'Construção', 'Aviação'],
          averageSalary: 'QAR 12.000 - 25.000',
          requiredLanguage: 'Inglês fluente'
        },
        housing: {
          ease: 'Fácil',
          averagePrice: 'QAR 7.000/mês',
          mainDifficulties: ['Preços altos', 'Contratos anuais']
        },
        security: {
          level: 10,
          nightSecurity: 'Total',
          generalLevel: 'alto'
        },
        healthSystem: {
          quality: 'alta',
          foreignerAccess: 'Hamad Health Card',
          needsInsurance: true
        },
        qualityOfLife: {
          lifestyle: 'Moderno, luxo, conservador',
          climate: 'Calor extremo',
          integration: 'Moderada'
        },
        realChallenges: ['Calor extremo', 'Restrições culturais', 'Dependência de visto de trabalho']
      }
    },
    { 
      id: 'tr', 
      name: 'Turquia', 
      capital: 'Ancara', 
      continent: 'Ásia/Europa', 
      code: 'TR',
      cost: 'Baixo',
      successRate: '80%',
      popularity: '8.8',
      languages: ['Turco'],
      currency: 'TRY',
      weather: 'Variável',
      details: {
        costOfLiving: {
          monthlySingle: '$600 - $1.000',
          monthlyFamily: '$1.500 - $2.500',
          rentCenter: '$400 - $700',
          rentOutside: '$250 - $450',
          classification: 'baixo'
        },
        immigrationEase: {
          level: 'fácil',
          visaTypes: ['Residência Turística', 'Trabalho', 'Investimento'],
          averageTime: '2 - 4 meses',
          basicRequirements: ['Seguro local', 'Comprovação de fundos']
        },
        jobMarket: {
          ease: 'Moderada',
          topAreas: ['Turismo', 'Têxtil', 'TI'],
          averageSalary: '$600 - $1.200',
          requiredLanguage: 'Turco (essencial)'
        },
        housing: {
          ease: 'Fácil',
          averagePrice: '$500/mês',
          mainDifficulties: ['Inflação de rendas', 'Burocracia']
        },
        security: {
          level: 6,
          nightSecurity: 'Moderada',
          generalLevel: 'médio'
        },
        healthSystem: {
          quality: 'boa (privada é excelente)',
          foreignerAccess: 'SGK (Público) ou Privado',
          needsInsurance: true
        },
        qualityOfLife: {
          lifestyle: 'Cultural, vibrante, comida',
          climate: 'Mediterrânico/Continental',
          integration: 'Boa'
        },
        realChallenges: ['Instabilidade económica', 'Idioma', 'Inflação alta']
      }
    },
    { 
      id: 'cl', 
      name: 'Chile', 
      capital: 'Santiago', 
      continent: 'América do Sul', 
      code: 'CL',
      cost: 'Médio',
      successRate: '85%',
      popularity: '8.6',
      languages: ['Espanhol'],
      currency: 'CLP',
      weather: 'Temperado',
      details: {
        costOfLiving: {
          monthlySingle: '$800 - $1.200',
          monthlyFamily: '$2.000 - $3.000',
          rentCenter: '$500 - $800',
          rentOutside: '$350 - $600',
          classification: 'médio'
        },
        immigrationEase: {
          level: 'média',
          visaTypes: ['Residência Temporária', 'Trabalho', 'Investidor'],
          averageTime: '3 - 6 meses',
          basicRequirements: ['Antecedentes', 'Contrato', 'Fundos']
        },
        jobMarket: {
          ease: 'Boa para mineração/TI',
          topAreas: ['Mineração', 'TI', 'Energia'],
          averageSalary: '$1.200 - $2.500',
          requiredLanguage: 'Espanhol fluente'
        },
        housing: {
          ease: 'Moderada',
          averagePrice: '$600/mês',
          mainDifficulties: ['Garantias', 'Preços em Santiago']
        },
        security: {
          level: 7,
          nightSecurity: 'Moderada',
          generalLevel: 'médio'
        },
        healthSystem: {
          quality: 'boa (privada)',
          foreignerAccess: 'FONASA ou ISAPRE',
          needsInsurance: true
        },
        qualityOfLife: {
          lifestyle: 'Estável, natureza, moderno',
          climate: 'Mediterrânico/Alpino',
          integration: 'Boa'
        },
        realChallenges: ['Custo de vida a subir', 'Desigualdade social', 'Sismos']
      }
    },
    { 
      id: 'uy', 
      name: 'Uruguai', 
      capital: 'Montevidéu', 
      continent: 'América do Sul', 
      code: 'UY',
      cost: 'Médio/Alto',
      successRate: '90%',
      popularity: '8.5',
      languages: ['Espanhol'],
      currency: 'UYU',
      weather: 'Temperado',
      details: {
        costOfLiving: {
          monthlySingle: '$1.000 - $1.500',
          monthlyFamily: '$2.500 - $3.800',
          rentCenter: '$600 - $1.000',
          rentOutside: '$400 - $700',
          classification: 'médio'
        },
        immigrationEase: {
          level: 'fácil',
          visaTypes: ['Residência Permanente', 'Mercosul', 'Nómada Digital'],
          averageTime: '2 - 5 meses',
          basicRequirements: ['Antecedentes', 'Saúde', 'Fundos']
        },
        jobMarket: {
          ease: 'Boa para TI',
          topAreas: ['TI', 'Software', 'Serviços'],
          averageSalary: '$1.500 - $2.800',
          requiredLanguage: 'Espanhol'
        },
        housing: {
          ease: 'Fácil',
          averagePrice: '$700/mês',
          mainDifficulties: ['Garantias de aluguer']
        },
        security: {
          level: 7,
          nightSecurity: 'Alta',
          generalLevel: 'alto'
        },
        healthSystem: {
          quality: 'boa',
          foreignerAccess: 'Mutualistas',
          needsInsurance: false
        },
        qualityOfLife: {
          lifestyle: 'Calmo, liberal, estável',
          climate: 'Temperado',
          integration: 'Muito fácil'
        },
        realChallenges: ['Custo de vida alto', 'Mercado pequeno', 'Lentidão']
      }
    },
    { 
      id: 'sa', 
      name: 'Arábia Saudita', 
      capital: 'Riade', 
      continent: 'Ásia', 
      code: 'SA',
      cost: 'Alto',
      successRate: '80%',
      popularity: '8.3',
      languages: ['Árabe', 'Inglês'],
      currency: 'SAR',
      weather: 'Muito Quente',
      details: {
        costOfLiving: {
          monthlySingle: 'SAR 5.000 - 8.000',
          monthlyFamily: 'SAR 10.000 - 18.000',
          rentCenter: 'SAR 3.500 - 6.000',
          rentOutside: 'SAR 2.000 - 3.500',
          classification: 'alto'
        },
        immigrationEase: {
          level: 'média (com emprego)',
          visaTypes: ['Work Visa', 'Premium Residency'],
          averageTime: '1 - 3 meses',
          basicRequirements: ['Sponsorship', 'Exame médico']
        },
        jobMarket: {
          ease: 'Excelente para petróleo/infra',
          topAreas: ['Energia', 'Construção', 'TI'],
          averageSalary: 'SAR 15.000 - 30.000',
          requiredLanguage: 'Inglês fluente'
        },
        housing: {
          ease: 'Fácil',
          averagePrice: 'SAR 4.000/mês',
          mainDifficulties: ['Comunidades fechadas (compounds)']
        },
        security: {
          level: 10,
          nightSecurity: 'Total',
          generalLevel: 'alto'
        },
        healthSystem: {
          quality: 'alta',
          foreignerAccess: 'Seguro privado obrigatório',
          needsInsurance: true
        },
        qualityOfLife: {
          lifestyle: 'Conservador, moderno, seguro',
          climate: 'Calor extremo',
          integration: 'Moderada'
        },
        realChallenges: ['Restrições culturais', 'Calor extremo', 'Dependência de patrocínio']
      }
    },
    { 
      id: 'kr', 
      name: 'Coreia do Sul', 
      capital: 'Seul', 
      continent: 'Ásia', 
      code: 'KR',
      cost: 'Alto',
      successRate: '60%',
      popularity: '9.2',
      languages: ['Coreano'],
      currency: 'KRW',
      weather: 'Temperado',
      details: {
        costOfLiving: {
          monthlySingle: '₩1.500.000 - 2.500.000',
          monthlyFamily: '₩3.500.000 - 5.500.000',
          rentCenter: '₩800.000 - 1.500.000',
          rentOutside: '₩500.000 - 900.000',
          classification: 'alto'
        },
        immigrationEase: {
          level: 'difícil',
          visaTypes: ['E-7 (Especialista)', 'D-2 (Estudante)', 'F-2 (Pontos)'],
          averageTime: '2 - 5 meses',
          basicRequirements: ['Diploma', 'Contrato', 'Idioma']
        },
        jobMarket: {
          ease: 'Boa para TI/Educação',
          topAreas: ['Tecnologia', 'Eletrónica', 'Ensino'],
          averageSalary: '₩3.000.000 - 5.000.000',
          requiredLanguage: 'Coreano (essencial), Inglês (TI)'
        },
        housing: {
          ease: 'Moderada',
          averagePrice: '₩1.000.000/mês',
          mainDifficulties: ['Depósito alto (Jeonse/Wolse)']
        },
        security: {
          level: 10,
          nightSecurity: 'Total',
          generalLevel: 'alto'
        },
        healthSystem: {
          quality: 'excelente',
          foreignerAccess: 'Seguro Nacional (NHIS)',
          needsInsurance: false
        },
        qualityOfLife: {
          lifestyle: 'Rápido, tecnológico, seguro',
          climate: 'Quatro estações',
          integration: 'Desafiadora'
        },
        realChallenges: ['Cultura de trabalho intensa', 'Idioma', 'Hierarquia social']
      }
    },
    { 
      id: 'th', 
      name: 'Tailândia', 
      capital: 'Banguecoque', 
      continent: 'Ásia', 
      code: 'TH',
      cost: 'Muito Baixo',
      successRate: '85%',
      popularity: '9.1',
      languages: ['Tailandês', 'Inglês'],
      currency: 'THB',
      weather: 'Tropical',
      details: {
        costOfLiving: {
          monthlySingle: '$600 - $1.000',
          monthlyFamily: '$1.500 - $2.500',
          rentCenter: '$400 - $800',
          rentOutside: '$250 - $500',
          classification: 'baixo'
        },
        immigrationEase: {
          level: 'fácil (vistos específicos)',
          visaTypes: ['LTR Visa', 'Digital Nomad', 'Elite Visa'],
          averageTime: '1 - 3 meses',
          basicRequirements: ['Renda mínima', 'Seguro']
        },
        jobMarket: {
          ease: 'Moderada para expats',
          topAreas: ['Turismo', 'TI', 'Educação'],
          averageSalary: '$1.500 - $3.000 (Expats)',
          requiredLanguage: 'Inglês (fluente), Tailandês (útil)'
        },
        housing: {
          ease: 'Muito fácil',
          averagePrice: '$500/mês',
          mainDifficulties: ['Contratos']
        },
        security: {
          level: 7,
          nightSecurity: 'Alta',
          generalLevel: 'alto'
        },
        healthSystem: {
          quality: 'excelente (privada)',
          foreignerAccess: 'Privado recomendado',
          needsInsurance: true
        },
        qualityOfLife: {
          lifestyle: 'Relaxado, exótico, comida',
          climate: 'Quente e húmido',
          integration: 'Muito fácil'
        },
        realChallenges: ['Calor e humidade', 'Trânsito', 'Burocracia de vistos']
      }
    },
    { 
      id: 'pa', 
      name: 'Panamá', 
      capital: 'Cidade do Panamá', 
      continent: 'América Central', 
      code: 'PA',
      cost: 'Médio',
      successRate: '90%',
      popularity: '8.8',
      languages: ['Espanhol', 'Inglês'],
      currency: 'PAB / USD',
      weather: 'Tropical',
      details: {
        costOfLiving: {
          monthlySingle: '$1.200 - $1.800',
          monthlyFamily: '$2.500 - $4.000',
          rentCenter: '$800 - $1.300',
          rentOutside: '$500 - $900',
          classification: 'médio'
        },
        immigrationEase: {
          level: 'fácil',
          visaTypes: ['Friendly Nations', 'Pensionado', 'Self Economic Solvency'],
          averageTime: '3 - 6 meses',
          basicRequirements: ['Antecedentes', 'Conta bancária local', 'Investimento']
        },
        jobMarket: {
          ease: 'Boa para logística/finanças',
          topAreas: ['Logística (Canal)', 'Banca', 'Turismo'],
          averageSalary: '$1.500 - $3.000',
          requiredLanguage: 'Espanhol e Inglês'
        },
        housing: {
          ease: 'Fácil',
          averagePrice: '$900/mês',
          mainDifficulties: ['Preços na capital', 'Humidade']
        },
        security: {
          level: 7,
          nightSecurity: 'Alta na capital',
          generalLevel: 'alto'
        },
        healthSystem: {
          quality: 'boa (privada)',
          foreignerAccess: 'Privado recomendado',
          needsInsurance: true
        },
        qualityOfLife: {
          lifestyle: 'Moderno, tropical, hub',
          climate: 'Quente e húmido',
          integration: 'Muito boa'
        },
        realChallenges: ['Custo de vida a subir', 'Humidade extrema', 'Trânsito']
      }
    },
    { 
      id: 'cn', 
      name: 'China', 
      capital: 'Pequim', 
      continent: 'Ásia', 
      code: 'CN',
      cost: 'Médio',
      successRate: '50%',
      popularity: '8.5',
      languages: ['Mandarim'],
      currency: 'CNY (¥)',
      weather: 'Variável',
      details: {
        costOfLiving: {
          monthlySingle: '¥6.000 - 10.000',
          monthlyFamily: '¥12.000 - 20.000',
          rentCenter: '¥4.000 - 8.000',
          rentOutside: '¥2.500 - 5.000',
          classification: 'médio'
        },
        immigrationEase: {
          level: 'difícil',
          visaTypes: ['Z Visa (Trabalho)', 'X Visa (Estudante)', 'Talent Visa'],
          averageTime: '2 - 4 meses',
          basicRequirements: ['Oferta de emprego', 'Diploma', 'Exame médico']
        },
        jobMarket: {
          ease: 'Boa para especialistas/ensino',
          topAreas: ['Tecnologia', 'Ensino de Inglês', 'Manufatura'],
          averageSalary: '¥15.000 - 30.000',
          requiredLanguage: 'Mandarim (essencial), Inglês (TI)'
        },
        housing: {
          ease: 'Moderada',
          averagePrice: '¥5.000/mês',
          mainDifficulties: ['Preços em Xangai/Pequim', 'Contratos']
        },
        security: {
          level: 10,
          nightSecurity: 'Total',
          generalLevel: 'alto'
        },
        healthSystem: {
          quality: 'boa nas cidades',
          foreignerAccess: 'Seguro privado recomendado',
          needsInsurance: true
        },
        qualityOfLife: {
          lifestyle: 'Rápido, tecnológico, milenar',
          climate: 'Diverso',
          integration: 'Desafiadora'
        },
        realChallenges: ['Barreira linguística', 'Poluição', 'Censura na internet']
      }
    },
    { 
      id: 'in', 
      name: 'Índia', 
      capital: 'Nova Deli', 
      continent: 'Ásia', 
      code: 'IN',
      cost: 'Muito Baixo',
      successRate: '60%',
      popularity: '8.2',
      languages: ['Hindi', 'Inglês'],
      currency: 'INR (₹)',
      weather: 'Quente/Monções',
      details: {
        costOfLiving: {
          monthlySingle: '₹30.000 - 50.000',
          monthlyFamily: '₹70.000 - 120.000',
          rentCenter: '₹20.000 - 40.000',
          rentOutside: '₹10.000 - 25.000',
          classification: 'baixo'
        },
        immigrationEase: {
          level: 'média/difícil',
          visaTypes: ['Employment Visa', 'Business Visa', 'Student'],
          averageTime: '1 - 3 meses',
          basicRequirements: ['Contrato alto salário', 'Registro FRRO']
        },
        jobMarket: {
          ease: 'Boa para TI/Engenharia',
          topAreas: ['TI', 'Farmacêutica', 'Engenharia'],
          averageSalary: '₹100.000 - 250.000 (Qualificados)',
          requiredLanguage: 'Inglês fluente'
        },
        housing: {
          ease: 'Fácil',
          averagePrice: '₹30.000/mês',
          mainDifficulties: ['Trânsito', 'Infraestrutura variável']
        },
        security: {
          level: 6,
          nightSecurity: 'Moderada',
          generalLevel: 'médio'
        },
        healthSystem: {
          quality: 'boa (privada)',
          foreignerAccess: 'Privado recomendado',
          needsInsurance: true
        },
        qualityOfLife: {
          lifestyle: 'Caótico, espiritual, diverso',
          climate: 'Tropical/Monções',
          integration: 'Boa'
        },
        realChallenges: ['Poluição', 'Superpopulação', 'Trânsito extremo']
      }
    },
    { 
      id: 'co', 
      name: 'Colômbia', 
      capital: 'Bogotá', 
      continent: 'América do Sul', 
      code: 'CO',
      cost: 'Muito Baixo',
      successRate: '85%',
      popularity: '8.4',
      languages: ['Espanhol'],
      currency: 'COP',
      weather: 'Tropical',
      details: {
        costOfLiving: {
          monthlySingle: '$500 - $800',
          monthlyFamily: '$1.200 - $2.000',
          rentCenter: '$300 - $600',
          rentOutside: '$200 - $400',
          classification: 'baixo'
        },
        immigrationEase: {
          level: 'fácil',
          visaTypes: ['Nómada Digital', 'Migrante (M)', 'Visitante (V)'],
          averageTime: '1 - 3 meses',
          basicRequirements: ['Antecedentes', 'Seguro', 'Renda']
        },
        jobMarket: {
          ease: 'Boa para TI/Serviços',
          topAreas: ['TI', 'BPO', 'Turismo'],
          averageSalary: '$800 - $1.500',
          requiredLanguage: 'Espanhol fluente'
        },
        housing: {
          ease: 'Muito fácil',
          averagePrice: '$400/mês',
          mainDifficulties: ['Garantias', 'Trânsito em Bogotá']
        },
        security: {
          level: 5,
          nightSecurity: 'Moderada',
          generalLevel: 'médio'
        },
        healthSystem: {
          quality: 'excelente (privada)',
          foreignerAccess: 'EPS ou Medicina Prepagada',
          needsInsurance: true
        },
        qualityOfLife: {
          lifestyle: 'Vibrante, diverso, amigável',
          climate: 'Eterna primavera (Medellín)',
          integration: 'Muito fácil'
        },
        realChallenges: ['Segurança em certas áreas', 'Trânsito', 'Burocracia']
      }
    },
    { 
      id: 'cr', 
      name: 'Costa Rica', 
      capital: 'San José', 
      continent: 'América Central', 
      code: 'CR',
      cost: 'Médio',
      successRate: '90%',
      popularity: '9.0',
      languages: ['Espanhol', 'Inglês'],
      currency: 'CRC',
      weather: 'Tropical',
      details: {
        costOfLiving: {
          monthlySingle: '$1.000 - $1.500',
          monthlyFamily: '$2.500 - $3.500',
          rentCenter: '$600 - $1.000',
          rentOutside: '$400 - $700',
          classification: 'médio'
        },
        immigrationEase: {
          level: 'fácil',
          visaTypes: ['Rentista', 'Pensionado', 'Digital Nomad'],
          averageTime: '4 - 8 meses',
          basicRequirements: ['Renda garantida', 'Antecedentes']
        },
        jobMarket: {
          ease: 'Boa para TI/Turismo',
          topAreas: ['Ecoturismo', 'Tecnologia', 'Serviços'],
          averageSalary: '$1.200 - $2.500',
          requiredLanguage: 'Espanhol e Inglês'
        },
        housing: {
          ease: 'Fácil',
          averagePrice: '$700/mês',
          mainDifficulties: ['Preços em zonas turísticas']
        },
        security: {
          level: 8,
          nightSecurity: 'Alta',
          generalLevel: 'alto'
        },
        healthSystem: {
          quality: 'boa',
          foreignerAccess: 'Caja (CCSS)',
          needsInsurance: false
        },
        qualityOfLife: {
          lifestyle: 'Pura Vida, natureza, paz',
          climate: 'Tropical',
          integration: 'Muito boa'
        },
        realChallenges: ['Custo de vida alto para a região', 'Infraestrutura rodoviária', 'Lentidão burocrática']
      }
    },
    { 
      id: 'my', 
      name: 'Malásia', 
      capital: 'Kuala Lumpur', 
      continent: 'Ásia', 
      code: 'MY',
      cost: 'Baixo',
      successRate: '85%',
      popularity: '8.8',
      languages: ['Malaio', 'Inglês'],
      currency: 'MYR',
      weather: 'Tropical',
      details: {
        costOfLiving: {
          monthlySingle: 'RM 2.500 - 4.000',
          monthlyFamily: 'RM 5.000 - 8.000',
          rentCenter: 'RM 1.500 - 3.000',
          rentOutside: 'RM 1.000 - 1.800',
          classification: 'baixo'
        },
        immigrationEase: {
          level: 'fácil',
          visaTypes: ['DE Rantau (Nomad)', 'MM2H', 'Employment Pass'],
          averageTime: '1 - 3 meses',
          basicRequirements: ['Renda mínima', 'Seguro']
        },
        jobMarket: {
          ease: 'Boa para TI/Finanças',
          topAreas: ['Tecnologia', 'Finanças', 'Educação'],
          averageSalary: 'RM 5.000 - 12.000',
          requiredLanguage: 'Inglês fluente'
        },
        housing: {
          ease: 'Muito fácil',
          averagePrice: 'RM 2.000/mês',
          mainDifficulties: ['Contratos']
        },
        security: {
          level: 8,
          nightSecurity: 'Alta',
          generalLevel: 'alto'
        },
        healthSystem: {
          quality: 'excelente (privada)',
          foreignerAccess: 'Privado recomendado',
          needsInsurance: true
        },
        qualityOfLife: {
          lifestyle: 'Moderno, multicultural, comida',
          climate: 'Quente e húmido',
          integration: 'Muito boa'
        },
        realChallenges: ['Humidade extrema', 'Trânsito em KL', 'Leis conservadoras']
      }
    },
    { 
      id: 'il', 
      name: 'Israel', 
      capital: 'Jerusalém', 
      continent: 'Ásia', 
      code: 'IL',
      cost: 'Muito Alto',
      successRate: '65%',
      popularity: '8.6',
      languages: ['Hebraico', 'Árabe', 'Inglês'],
      currency: 'ILS (₪)',
      weather: 'Mediterrânico',
      details: {
        costOfLiving: {
          monthlySingle: '₪6.000 - 9.000',
          monthlyFamily: '₪12.000 - 18.000',
          rentCenter: '₪4.500 - 7.500',
          rentOutside: '₪3.000 - 5.000',
          classification: 'alto'
        },
        immigrationEase: {
          level: 'difícil (exceto Aliyah)',
          visaTypes: ['B/1 (Trabalho)', 'B/2 (Visitante)', 'Aliyah'],
          averageTime: '2 - 6 meses',
          basicRequirements: ['Sponsorship', 'Especialização']
        },
        jobMarket: {
          ease: 'Excelente para High-Tech',
          topAreas: ['Cibersegurança', 'Software', 'Biotecnologia'],
          averageSalary: '₪15.000 - 30.000',
          requiredLanguage: 'Inglês (TI), Hebraico (Geral)'
        },
        housing: {
          ease: 'Muito difícil',
          averagePrice: '₪5.500/mês',
          mainDifficulties: ['Preços extremos em Tel Aviv', 'Muita procura']
        },
        security: {
          level: 7,
          nightSecurity: 'Alta',
          generalLevel: 'médio'
        },
        healthSystem: {
          quality: 'excelente',
          foreignerAccess: 'Kupat Holim',
          needsInsurance: false
        },
        qualityOfLife: {
          lifestyle: 'Intenso, vibrante, tecnológico',
          climate: 'Mediterrânico',
          integration: 'Moderada'
        },
        realChallenges: ['Custo de vida altíssimo', 'Situação geopolítica', 'Burocracia']
      }
    }
  ];
