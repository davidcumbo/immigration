import type { Institution } from '../lib/educationDirectory';

/**
 * Institutions that receive many students from Africa (owner, 2026-10-17: "instituições que aceitam
 * muito estrangeiro africanos e que realmente existem, seguindo o padrão"). Only what is certain is
 * written: the real name, city and official site, the kind of admission an international student goes
 * through, and the teaching languages. No phone, e-mail or date is invented — where none is known the
 * field is empty and the page shows nothing for it. Kept compact: it travels in the list's own chunk.
 */
type Row = [id: string, name: string, country: string, city: string, category: string, price: string, link: string, description: string, requirements: string[], languages: string[]];

const PT_REQ = ['Estatuto de Estudante Internacional', 'Diploma do ensino secundário reconhecido', 'Candidatura online da instituição'];
const BR_REQ = ['Programa PEC-G (através da embaixada do Brasil)', 'Certificado de proficiência em português (Celpe-Bras)', 'Diploma do ensino secundário'];
const FR_REQ = ['Procedimento Études en France (Campus France)', 'Diploma do ensino secundário / licenciatura reconhecida', 'Nível de francês (DELF/DALF ou TCF)'];
const BE_REQ = ['Candidatura internacional na universidade', 'Equivalência do diploma (Fédération Wallonie-Bruxelles)', 'Nível de francês ou inglês'];
const CA_REQ = ['Carta de admissão da universidade', 'Permis d’études (e CAQ no Québec)', 'Prova de francês ou inglês'];
const DE_REQ = ['Candidatura internacional (uni-assist em muitos cursos)', 'Nível de alemão ou inglês conforme o curso', 'Conta bloqueada (Sperrkonto) para o visto'];
const TR_REQ = ['Candidatura internacional ou Türkiye Bursları (bolsas)', 'Diploma do ensino secundário', 'Ano preparatório de turco (TÖMER) quando necessário'];
const CN_REQ = ['Candidatura internacional ou bolsa do Governo Chinês (CSC)', 'Exame médico', 'Ano preparatório de chinês (HSK) quando necessário'];
const MA_REQ = ['Bolsa e inscrição via AMCI (Agência Marroquina de Cooperação Internacional)', 'Diploma do ensino secundário', 'Nível de francês ou árabe'];
const AF_REQ = ['Candidatura de estudante internacional', 'Diploma do ensino secundário reconhecido', 'Nível de inglês ou francês conforme o país'];
const RU_REQ = ['Quota do Governo Russo (bolsas) ou candidatura direta', 'Ano preparatório de russo', 'Exame médico'];
const ES_REQ = ['Candidatura internacional na universidade', 'Homologação do diploma (UNEDassis)', 'Nível de espanhol'];
const IT_REQ = ['Pré-inscrição no portal Universitaly', 'Declaração de valor do diploma', 'Nível de italiano ou inglês'];
const LANG_REQ = ['Inscrição direta na escola', 'Teste de nível no início do curso'];

const SUP = 'superior';
const ROWS: Row[] = [
  // Portugal — muitos estudantes dos PALOP (Angola, Cabo Verde, Guiné-Bissau, Moçambique, São Tomé e Príncipe)
  ['af-21', 'Universidade Autónoma de Lisboa', 'Portugal', 'Lisboa', SUP, '€€€', 'https://www.autonoma.pt', 'Universidade privada em Lisboa com tradição de acolher estudantes dos PALOP.', PT_REQ, ['Português']],
  ['af-23', 'Universidade Lusíada', 'Portugal', 'Lisboa', SUP, '€€€', 'https://www.ulusiada.pt', 'Universidade privada com polos em Lisboa e no Porto e ligação histórica a Angola.', PT_REQ, ['Português']],
  // Brasil — PEC-G e UNILAB
  ['af-26', 'UNILAB — Universidade da Integração Internacional da Lusofonia Afro-Brasileira', 'Brasil', 'Redenção, CE', SUP, 'Grátis', 'https://www.unilab.edu.br', 'Universidade federal criada para integrar o Brasil e os países africanos de língua portuguesa.', ['Processo seletivo para estudantes estrangeiros da UNILAB', 'Diploma do ensino secundário'], ['Português']],
  ['af-27', 'Universidade de Brasília', 'Brasil', 'Brasília, DF', SUP, 'Grátis', 'https://www.unb.br', 'Universidade federal com muitos estudantes africanos através do programa PEC-G.', BR_REQ, ['Português']],
  ['af-28', 'Universidade Federal do Rio Grande do Sul', 'Brasil', 'Porto Alegre, RS', SUP, 'Grátis', 'https://www.ufrgs.br', 'Universidade federal pública e gratuita que recebe estudantes africanos do PEC-G.', BR_REQ, ['Português']],
  ['af-29', 'Universidade Federal de Minas Gerais', 'Brasil', 'Belo Horizonte, MG', SUP, 'Grátis', 'https://www.ufmg.br', 'Uma das maiores universidades federais do Brasil, participante do PEC-G.', BR_REQ, ['Português']],
  ['af-30', 'Universidade Federal do Rio de Janeiro', 'Brasil', 'Rio de Janeiro, RJ', SUP, 'Grátis', 'https://ufrj.br', 'Universidade federal gratuita com estudantes de vários países africanos.', BR_REQ, ['Português']],
  ['af-31', 'Universidade Federal da Bahia', 'Brasil', 'Salvador, BA', SUP, 'Grátis', 'https://www.ufba.br', 'Universidade federal em Salvador, com forte ligação cultural e académica a África.', BR_REQ, ['Português']],
  ['af-32', 'Universidade Federal de Pernambuco', 'Brasil', 'Recife, PE', SUP, 'Grátis', 'https://www.ufpe.br', 'Universidade federal gratuita do Nordeste, participante do PEC-G.', BR_REQ, ['Português']],
  ['af-33', 'Universidade Federal do Ceará', 'Brasil', 'Fortaleza, CE', SUP, 'Grátis', 'https://www.ufc.br', 'Universidade federal com muitos estudantes de Cabo Verde e Guiné-Bissau.', BR_REQ, ['Português']],
  ['af-34', 'Universidade Federal de Santa Catarina', 'Brasil', 'Florianópolis, SC', SUP, 'Grátis', 'https://ufsc.br', 'Universidade federal gratuita com estudantes internacionais do PEC-G.', BR_REQ, ['Português']],
  ['af-35', 'Universidade Federal do Paraná', 'Brasil', 'Curitiba, PR', SUP, 'Grátis', 'https://www.ufpr.br', 'Universidade federal centenária, participante do PEC-G.', BR_REQ, ['Português']],
  ['af-36', 'Universidade Federal Fluminense', 'Brasil', 'Niterói, RJ', SUP, 'Grátis', 'https://www.uff.br', 'Universidade federal gratuita com estudantes de Angola e Moçambique.', BR_REQ, ['Português']],
  ['af-37', 'Universidade Federal de São Carlos', 'Brasil', 'São Carlos, SP', SUP, 'Grátis', 'https://www.ufscar.br', 'Universidade federal gratuita, participante do PEC-G.', BR_REQ, ['Português']],
  ['af-38', 'Universidade Federal do Pará', 'Brasil', 'Belém, PA', SUP, 'Grátis', 'https://portal.ufpa.br', 'Universidade federal da Amazónia, com estudantes africanos do PEC-G.', BR_REQ, ['Português']],
  ['af-39', 'Universidade Federal do Rio Grande do Norte', 'Brasil', 'Natal, RN', SUP, 'Grátis', 'https://www.ufrn.br', 'Universidade federal gratuita do Nordeste, participante do PEC-G.', BR_REQ, ['Português']],
  ['af-40', 'Universidade Federal da Integração Latino-Americana', 'Brasil', 'Foz do Iguaçu, PR', SUP, 'Grátis', 'https://portal.unila.edu.br', 'Universidade federal bilingue que recebe estudantes estrangeiros, incluindo africanos.', ['Processo seletivo internacional da UNILA', 'Diploma do ensino secundário'], ['Português', 'Espanhol']],
  // França
  ['af-41', 'Université Paris Cité', 'França', 'Paris', SUP, '€€', 'https://u-paris.fr', 'Universidade pública com muitos estudantes da África francófona, sobretudo em medicina e ciências.', FR_REQ, ['Francês']],
  ['af-50', 'Université Toulouse Capitole', 'França', 'Toulouse', SUP, '€€', 'https://www.ut-capitole.fr', 'Universidade pública de direito e economia com estudantes da África Ocidental.', FR_REQ, ['Francês']],
  ['af-51', 'Université de Rennes', 'França', 'Rennes', SUP, '€€', 'https://www.univ-rennes.fr', 'Universidade pública com estudantes internacionais da África francófona.', FR_REQ, ['Francês']],
  ['af-53', 'Université Côte d’Azur', 'França', 'Nice', SUP, '€€', 'https://univ-cotedazur.fr', 'Universidade pública com estudantes do Magrebe e da África Subsariana.', FR_REQ, ['Francês']],
  ['af-54', 'Université de Lorraine', 'França', 'Nancy', SUP, '€€', 'https://www.univ-lorraine.fr', 'Universidade pública com escolas de engenharia procuradas por estudantes africanos.', FR_REQ, ['Francês']],
  ['af-55', 'Université Paris 8 Vincennes-Saint-Denis', 'França', 'Saint-Denis', SUP, '€€', 'https://www.univ-paris8.fr', 'Universidade pública conhecida pela diversidade, com muitos estudantes africanos.', FR_REQ, ['Francês']],
  ['af-56', 'Université de Poitiers', 'França', 'Poitiers', SUP, '€€', 'https://www.univ-poitiers.fr', 'Universidade pública com uma das maiores proporções de estudantes estrangeiros em França.', FR_REQ, ['Francês']],
  ['af-57', 'Université de Caen Normandie', 'França', 'Caen', SUP, '€€', 'https://www.unicaen.fr', 'Universidade pública com estudantes da África francófona.', FR_REQ, ['Francês']],
  // Bélgica
  ['af-59', 'UCLouvain', 'Bélgica', 'Louvain-la-Neuve', SUP, '€€', 'https://uclouvain.be', 'Universidade com longa cooperação com a África Central e muitos estudantes congoleses.', BE_REQ, ['Francês', 'Inglês']],
  ['af-60', 'Université de Liège', 'Bélgica', 'Liège', SUP, '€€', 'https://www.uliege.be', 'Universidade pública com estudantes da África francófona, sobretudo em engenharia e agronomia.', BE_REQ, ['Francês']],
  ['af-61', 'Université de Namur', 'Bélgica', 'Namur', SUP, '€€', 'https://www.unamur.be', 'Universidade com programas de cooperação com universidades africanas.', BE_REQ, ['Francês']],
  ['af-62', 'Université de Mons', 'Bélgica', 'Mons', SUP, '€€', 'https://web.umons.ac.be', 'Universidade pública com estudantes de vários países africanos.', BE_REQ, ['Francês']],
  // Canadá
  ['af-65', 'Université de Montréal', 'Canadá', 'Montréal, QC', SUP, 'C$$$', 'https://www.umontreal.ca', 'Universidade francófona com muitos estudantes da África Ocidental e do Magrebe.', CA_REQ, ['Francês']],
  ['af-66', 'Université Laval', 'Canadá', 'Québec, QC', SUP, 'C$$$', 'https://www.ulaval.ca', 'Universidade francófona com isenções de propinas para estudantes de vários países africanos.', CA_REQ, ['Francês']],
  ['af-67', 'Université du Québec à Montréal', 'Canadá', 'Montréal, QC', SUP, 'C$$$', 'https://uqam.ca', 'Universidade pública francófona com grande comunidade de estudantes africanos.', CA_REQ, ['Francês']],
  ['af-68', 'Université de Sherbrooke', 'Canadá', 'Sherbrooke, QC', SUP, 'C$$$', 'https://www.usherbrooke.ca', 'Universidade francófona com programas cooperativos e estudantes africanos.', CA_REQ, ['Francês']],
  ['af-69', 'Université d’Ottawa', 'Canadá', 'Ottawa, ON', SUP, 'C$$$', 'https://www.uottawa.ca', 'A maior universidade bilingue do mundo, com muitos estudantes africanos francófonos.', CA_REQ, ['Francês', 'Inglês']],
  ['af-70', 'Université de Moncton', 'Canadá', 'Moncton, NB', SUP, 'C$$$', 'https://www.umoncton.ca', 'Universidade francófona no Novo Brunswick com estudantes de vários países africanos.', CA_REQ, ['Francês']],
  ['af-71', 'Université du Québec à Chicoutimi', 'Canadá', 'Saguenay, QC', SUP, 'C$$$', 'https://www.uqac.ca', 'Universidade pública francófona com muitos estudantes da África Ocidental.', CA_REQ, ['Francês']],
  ['af-72', 'Université du Québec à Trois-Rivières', 'Canadá', 'Trois-Rivières, QC', SUP, 'C$$$', 'https://www.uqtr.ca', 'Universidade pública francófona com estudantes africanos em várias áreas.', CA_REQ, ['Francês']],
  // Alemanha
  ['af-73', 'RWTH Aachen University', 'Alemanha', 'Aachen', SUP, 'Grátis', 'https://www.rwth-aachen.de', 'Universidade técnica pública sem propinas, com muitos estudantes de engenharia de África.', DE_REQ, ['Alemão', 'Inglês']],
  ['af-74', 'Universität Hamburg', 'Alemanha', 'Hamburgo', SUP, 'Grátis', 'https://www.uni-hamburg.de', 'Universidade pública sem propinas, com estudos africanos e estudantes internacionais.', DE_REQ, ['Alemão', 'Inglês']],
  ['af-77', 'Technische Universität Berlin', 'Alemanha', 'Berlim', SUP, 'Grátis', 'https://www.tu.berlin', 'Universidade técnica pública sem propinas, procurada por estudantes africanos de engenharia.', DE_REQ, ['Alemão', 'Inglês']],
  ['af-78', 'Universität zu Köln', 'Alemanha', 'Colónia', SUP, 'Grátis', 'https://www.uni-koeln.de', 'Universidade pública sem propinas, com estudos africanos e muitos estudantes internacionais.', DE_REQ, ['Alemão', 'Inglês']],
  ['af-79', 'Universität Bonn', 'Alemanha', 'Bona', SUP, 'Grátis', 'https://www.uni-bonn.de', 'Universidade pública sem propinas, com centro de investigação para o desenvolvimento.', DE_REQ, ['Alemão', 'Inglês']],
  ['af-80', 'Technische Universität Dresden', 'Alemanha', 'Dresden', SUP, 'Grátis', 'https://tu-dresden.de', 'Universidade técnica pública sem propinas, com estudantes de vários países africanos.', DE_REQ, ['Alemão', 'Inglês']],
  // Turquia
  ['af-82', 'Universidade de Ancara', 'Turquia', 'Ancara', SUP, '$$', 'https://www.ankara.edu.tr', 'Universidade pública com centro de língua turca (TÖMER) e estudantes africanos.', TR_REQ, ['Turco']],
  ['af-83', 'Middle East Technical University', 'Turquia', 'Ancara', SUP, '$$', 'https://www.metu.edu.tr', 'Universidade técnica pública que ensina em inglês, com estudantes internacionais de África.', TR_REQ, ['Inglês']],
  ['af-84', 'Universidade de Mármara', 'Turquia', 'Istambul', SUP, '$$', 'https://www.marmara.edu.tr', 'Universidade pública com grande número de estudantes internacionais.', TR_REQ, ['Turco', 'Inglês']],
  ['af-85', 'Universidade de Karabük', 'Turquia', 'Karabük', SUP, '$', 'https://www.karabuk.edu.tr', 'Universidade pública com uma das maiores proporções de estudantes africanos na Turquia.', TR_REQ, ['Turco', 'Inglês']],
  ['af-86', 'Universidade de Sakarya', 'Turquia', 'Sakarya', SUP, '$', 'https://www.sakarya.edu.tr', 'Universidade pública com muitos estudantes de África e do Médio Oriente.', TR_REQ, ['Turco']],
  // China
  ['af-87', 'Zhejiang Normal University', 'China', 'Jinhua', SUP, '$$', 'https://www.zjnu.edu.cn', 'Universidade com Instituto de Estudos Africanos e muitos estudantes africanos.', CN_REQ, ['Chinês', 'Inglês']],
  ['af-88', 'Beijing Language and Culture University', 'China', 'Pequim', SUP, '$$', 'https://www.blcu.edu.cn', 'Universidade especializada no ensino de chinês a estrangeiros, com muitos africanos.', CN_REQ, ['Chinês']],
  ['af-89', 'Wuhan University', 'China', 'Wuhan', SUP, '$$', 'https://www.whu.edu.cn', 'Universidade pública com bolseiros CSC de vários países africanos.', CN_REQ, ['Chinês', 'Inglês']],
  ['af-90', 'Huazhong University of Science and Technology', 'China', 'Wuhan', SUP, '$$', 'https://www.hust.edu.cn', 'Universidade técnica com cursos de medicina e engenharia em inglês para estudantes africanos.', CN_REQ, ['Chinês', 'Inglês']],
  ['af-91', 'Central South University', 'China', 'Changsha', SUP, '$$', 'https://www.csu.edu.cn', 'Universidade pública com estudantes africanos em medicina e engenharia.', CN_REQ, ['Chinês', 'Inglês']],
  ['af-92', 'Zhejiang University', 'China', 'Hangzhou', SUP, '$$$', 'https://www.zju.edu.cn', 'Uma das principais universidades da China, com bolsas CSC para estudantes africanos.', CN_REQ, ['Chinês', 'Inglês']],
  // Marrocos
  ['af-93', 'Université Mohammed V de Rabat', 'Marrocos', 'Rabat', SUP, '€', 'https://www.um5.ac.ma', 'Universidade pública que recebe milhares de estudantes da África Subsariana através da AMCI.', MA_REQ, ['Francês', 'Árabe']],
  ['af-94', 'Université Hassan II de Casablanca', 'Marrocos', 'Casablanca', SUP, '€', 'https://www.univh2c.ma', 'Universidade pública com muitos bolseiros AMCI da África Ocidental e Central.', MA_REQ, ['Francês', 'Árabe']],
  ['af-95', 'Université Cadi Ayyad', 'Marrocos', 'Marraquexe', SUP, '€', 'https://www.uca.ma', 'Universidade pública com estudantes africanos em ciências, medicina e engenharia.', MA_REQ, ['Francês', 'Árabe']],
  ['af-96', 'Université Sidi Mohamed Ben Abdellah', 'Marrocos', 'Fez', SUP, '€', 'https://www.usmba.ac.ma', 'Universidade pública com grande comunidade de estudantes subsarianos.', MA_REQ, ['Francês', 'Árabe']],
  ['af-97', 'Al Akhawayn University', 'Marrocos', 'Ifrane', SUP, '€€€', 'https://www.aui.ma', 'Universidade privada de ensino em inglês, com estudantes de vários países africanos.', ['Candidatura direta na universidade', 'Diploma do ensino secundário', 'Teste de inglês (TOEFL/IELTS)'], ['Inglês']],
  ['af-98', 'Université Internationale de Rabat', 'Marrocos', 'Rabat', SUP, '€€€', 'https://www.uir.ac.ma', 'Universidade privada com escolas de engenharia e gestão e estudantes africanos.', ['Candidatura direta na universidade', 'Diploma do ensino secundário', 'Concurso de admissão'], ['Francês', 'Inglês']],
  // África
  ['af-99', 'Université Cheikh Anta Diop', 'Senegal', 'Dakar', SUP, '$', 'https://www.ucad.sn', 'A maior universidade da África Ocidental francófona, com estudantes de toda a região.', AF_REQ, ['Francês']],
  ['af-100', 'Université Gaston Berger', 'Senegal', 'Saint-Louis', SUP, '$', 'https://www.ugb.sn', 'Universidade pública senegalesa com estudantes de vários países da África Ocidental.', AF_REQ, ['Francês']],
  ['af-101', 'University of Ghana', 'Gana', 'Accra', SUP, '$$', 'https://www.ug.edu.gh', 'A maior universidade do Gana, com estudantes internacionais de toda a África.', AF_REQ, ['Inglês']],
  ['af-102', 'Kwame Nkrumah University of Science and Technology', 'Gana', 'Kumasi', SUP, '$$', 'https://www.knust.edu.gh', 'Universidade técnica de referência na África Ocidental, com estudantes de vários países.', AF_REQ, ['Inglês']],
  ['af-103', 'University of Lagos', 'Nigéria', 'Lagos', SUP, '$', 'https://unilag.edu.ng', 'Universidade federal nigeriana com estudantes internacionais africanos.', AF_REQ, ['Inglês']],
  ['af-104', 'University of Nairobi', 'Quénia', 'Nairobi', SUP, '$$', 'https://www.uonbi.ac.ke', 'A maior universidade do Quénia, com estudantes da África Oriental e Austral.', AF_REQ, ['Inglês']],
  ['af-105', 'Strathmore University', 'Quénia', 'Nairobi', SUP, '$$$', 'https://strathmore.edu', 'Universidade privada de gestão e tecnologia com estudantes de vários países africanos.', AF_REQ, ['Inglês']],
  ['af-106', 'University of Rwanda', 'Ruanda', 'Kigali', SUP, '$', 'https://ur.ac.rw', 'Universidade pública do Ruanda com estudantes da região dos Grandes Lagos.', AF_REQ, ['Inglês', 'Francês']],
  ['af-107', 'African Leadership University', 'Ruanda', 'Kigali', SUP, '$$$', 'https://www.alueducation.com', 'Universidade pan-africana com estudantes de mais de 40 países africanos.', AF_REQ, ['Inglês']],
  ['af-108', 'Universidade do Cairo', 'Egito', 'Giza', SUP, '$', 'https://cu.edu.eg', 'Universidade pública com bolsas para estudantes de vários países africanos.', AF_REQ, ['Árabe', 'Inglês']],
  ['af-109', 'American University in Cairo', 'Egito', 'Cairo', SUP, '$$$$', 'https://www.aucegypt.edu', 'Universidade privada de ensino em inglês com estudantes de toda a África.', AF_REQ, ['Inglês']],
  ['af-110', 'University of Johannesburg', 'África do Sul', 'Joanesburgo', SUP, '$$', 'https://www.uj.ac.za', 'Universidade pública com milhares de estudantes da SADC, incluindo Angola e Moçambique.', AF_REQ, ['Inglês']],
  ['af-111', 'University of KwaZulu-Natal', 'África do Sul', 'Durban', SUP, '$$', 'https://ukzn.ac.za', 'Universidade pública com muitos estudantes de outros países africanos em pós-graduação.', AF_REQ, ['Inglês']],
  // Rússia
  ['af-112', 'Universidade RUDN (Universidade da Amizade dos Povos da Rússia)', 'Rússia', 'Moscovo', SUP, '$$', 'https://www.rudn.ru', 'Universidade criada para estudantes de África, Ásia e América Latina, com milhares de africanos.', RU_REQ, ['Russo', 'Inglês']],
  ['af-113', 'Kazan Federal University', 'Rússia', 'Kazan', SUP, '$$', 'https://kpfu.ru', 'Universidade federal com estudantes africanos através da quota do Governo Russo.', RU_REQ, ['Russo', 'Inglês']],
  // Espanha
  // Itália
  ['af-118', 'Università degli Studi di Padova', 'Itália', 'Pádua', SUP, '€€', 'https://www.unipd.it', 'Universidade pública com bolsas para estudantes de países em desenvolvimento.', IT_REQ, ['Italiano', 'Inglês']],
  // Línguas
  // Mais — Brasil (PEC-G e processos para estrangeiros)
  ['af-121', 'Universidade Estadual Paulista (UNESP)', 'Brasil', 'São Paulo, SP', SUP, 'Grátis', 'https://www.unesp.br', 'Universidade pública estadual gratuita, com estudantes africanos em vários campi.', BR_REQ, ['Português']],
  ['af-122', 'Universidade Estadual de Campinas (UNICAMP)', 'Brasil', 'Campinas, SP', SUP, 'Grátis', 'https://www.unicamp.br', 'Universidade pública gratuita de investigação, participante do PEC-G.', BR_REQ, ['Português']],
  ['af-123', 'Universidade de São Paulo', 'Brasil', 'São Paulo, SP', SUP, 'Grátis', 'https://www5.usp.br', 'A maior universidade pública do Brasil, gratuita, com estudantes internacionais africanos.', BR_REQ, ['Português']],
  ['af-124', 'Universidade do Estado do Rio de Janeiro', 'Brasil', 'Rio de Janeiro, RJ', SUP, 'Grátis', 'https://www.uerj.br', 'Universidade pública gratuita, participante do PEC-G.', BR_REQ, ['Português']],
  ['af-125', 'Universidade Federal de Goiás', 'Brasil', 'Goiânia, GO', SUP, 'Grátis', 'https://www.ufg.br', 'Universidade federal gratuita, com estudantes africanos do PEC-G.', BR_REQ, ['Português']],
  ['af-126', 'Universidade Federal do Espírito Santo', 'Brasil', 'Vitória, ES', SUP, 'Grátis', 'https://www.ufes.br', 'Universidade federal gratuita, participante do PEC-G.', BR_REQ, ['Português']],
  ['af-127', 'Universidade Federal do Maranhão', 'Brasil', 'São Luís, MA', SUP, 'Grátis', 'https://portalpadrao.ufma.br', 'Universidade federal gratuita com estudantes de Cabo Verde e Guiné-Bissau.', BR_REQ, ['Português']],
  ['af-128', 'Universidade Federal da Paraíba', 'Brasil', 'João Pessoa, PB', SUP, 'Grátis', 'https://www.ufpb.br', 'Universidade federal gratuita, participante do PEC-G.', BR_REQ, ['Português']],
  ['af-129', 'Universidade Federal de Alagoas', 'Brasil', 'Maceió, AL', SUP, 'Grátis', 'https://ufal.br', 'Universidade federal gratuita do Nordeste, com estudantes africanos.', BR_REQ, ['Português']],
  ['af-130', 'Universidade Federal de Santa Maria', 'Brasil', 'Santa Maria, RS', SUP, 'Grátis', 'https://www.ufsm.br', 'Universidade federal gratuita, participante do PEC-G.', BR_REQ, ['Português']],
  ['af-131', 'Universidade Federal de Juiz de Fora', 'Brasil', 'Juiz de Fora, MG', SUP, 'Grátis', 'https://www2.ufjf.br', 'Universidade federal gratuita com estudantes internacionais do PEC-G.', BR_REQ, ['Português']],
  ['af-132', 'Universidade Federal de Viçosa', 'Brasil', 'Viçosa, MG', SUP, 'Grátis', 'https://www.ufv.br', 'Universidade federal de referência em ciências agrárias, com estudantes africanos.', BR_REQ, ['Português']],
  ['af-133', 'Universidade Federal de Uberlândia', 'Brasil', 'Uberlândia, MG', SUP, 'Grátis', 'https://ufu.br', 'Universidade federal gratuita, participante do PEC-G.', BR_REQ, ['Português']],
  ['af-134', 'Universidade Federal do Recôncavo da Bahia', 'Brasil', 'Cruz das Almas, BA', SUP, 'Grátis', 'https://www.ufrb.edu.br', 'Universidade federal com políticas de acolhimento a estudantes africanos.', BR_REQ, ['Português']],
  ['af-135', 'Universidade Federal de Pelotas', 'Brasil', 'Pelotas, RS', SUP, 'Grátis', 'https://portal.ufpel.edu.br', 'Universidade federal gratuita com estudantes de Angola e Moçambique.', BR_REQ, ['Português']],
  ['af-136', 'Universidade Federal de Ouro Preto', 'Brasil', 'Ouro Preto, MG', SUP, 'Grátis', 'https://ufop.br', 'Universidade federal gratuita com cursos de engenharia de minas e geologia.', BR_REQ, ['Português']],
  ['af-137', 'Universidade Federal de São Paulo (UNIFESP)', 'Brasil', 'São Paulo, SP', SUP, 'Grátis', 'https://www.unifesp.br', 'Universidade federal gratuita de referência em saúde, participante do PEC-G.', BR_REQ, ['Português']],
  ['af-138', 'Universidade Federal Rural do Rio de Janeiro', 'Brasil', 'Seropédica, RJ', SUP, 'Grátis', 'https://portal.ufrrj.br', 'Universidade federal gratuita com estudantes africanos em ciências agrárias.', BR_REQ, ['Português']],
  ['af-139', 'Pontifícia Universidade Católica do Rio Grande do Sul', 'Brasil', 'Porto Alegre, RS', SUP, 'R$$$', 'https://www.pucrs.br', 'Universidade privada participante do PEC-G, com estudantes de África lusófona.', BR_REQ, ['Português']],
  // Portugal
  ['af-140', 'Universidade Aberta', 'Portugal', 'Lisboa', 'adultos', '€', 'https://portal.uab.pt', 'Universidade pública de ensino a distância, com muitos estudantes em Angola, Moçambique e Cabo Verde.', ['Candidatura online', 'Diploma do ensino secundário'], ['Português']],
  ['af-141', 'Escola Superior de Enfermagem do Porto', 'Portugal', 'Porto', SUP, '€€', 'https://www.esenf.pt', 'Escola pública de enfermagem com estudantes internacionais de língua portuguesa.', PT_REQ, ['Português']],
  // França
  ['af-142', 'Université Paris-Est Créteil', 'França', 'Créteil', SUP, '€€', 'https://www.u-pec.fr', 'Universidade pública na região de Paris com muitos estudantes africanos.', FR_REQ, ['Francês']],
  ['af-143', 'Université de Reims Champagne-Ardenne', 'França', 'Reims', SUP, '€€', 'https://www.univ-reims.fr', 'Universidade pública com estudantes da África francófona.', FR_REQ, ['Francês']],
  ['af-144', 'Université de Picardie Jules Verne', 'França', 'Amiens', SUP, '€€', 'https://www.u-picardie.fr', 'Universidade pública com estudantes africanos em várias áreas.', FR_REQ, ['Francês']],
  ['af-145', 'Université de Tours', 'França', 'Tours', SUP, '€€', 'https://www.univ-tours.fr', 'Universidade pública com muitos estudantes internacionais do Magrebe e da África Ocidental.', FR_REQ, ['Francês']],
  ['af-146', 'Université d’Orléans', 'França', 'Orléans', SUP, '€€', 'https://www.univ-orleans.fr', 'Universidade pública com estudantes africanos em ciências e direito.', FR_REQ, ['Francês']],
  ['af-147', 'Université de Limoges', 'França', 'Limoges', SUP, '€€', 'https://www.unilim.fr', 'Universidade pública com forte proporção de estudantes africanos.', FR_REQ, ['Francês']],
  ['af-148', 'Université Clermont Auvergne', 'França', 'Clermont-Ferrand', SUP, '€€', 'https://www.uca.fr', 'Universidade pública com estudantes da África francófona.', FR_REQ, ['Francês']],
  ['af-149', 'Université de Perpignan Via Domitia', 'França', 'Perpignan', SUP, '€€', 'https://www.univ-perp.fr', 'Universidade pública com muitos estudantes do Magrebe e da África Subsariana.', FR_REQ, ['Francês']],
  ['af-150', 'Université Jean Moulin Lyon 3', 'França', 'Lyon', SUP, '€€', 'https://www.univ-lyon3.fr', 'Universidade pública de direito, gestão e línguas com estudantes africanos.', FR_REQ, ['Francês']],
  ['af-151', 'Université de Rouen Normandie', 'França', 'Rouen', SUP, '€€', 'https://www.univ-rouen.fr', 'Universidade pública com estudantes internacionais da África francófona.', FR_REQ, ['Francês']],
  // Canadá
  ['af-152', 'Université du Québec à Rimouski', 'Canadá', 'Rimouski, QC', SUP, 'C$$$', 'https://www.uqar.ca', 'Universidade pública francófona com estudantes da África Ocidental.', CA_REQ, ['Francês']],
  ['af-153', 'Université du Québec en Outaouais', 'Canadá', 'Gatineau, QC', SUP, 'C$$$', 'https://uqo.ca', 'Universidade pública francófona perto de Ottawa, com estudantes africanos.', CA_REQ, ['Francês']],
  // Alemanha
  ['af-154', 'Universität Leipzig', 'Alemanha', 'Leipzig', SUP, 'Grátis', 'https://www.uni-leipzig.de', 'Universidade pública sem propinas, com Instituto de Estudos Africanos.', DE_REQ, ['Alemão', 'Inglês']],
  ['af-155', 'Georg-August-Universität Göttingen', 'Alemanha', 'Göttingen', SUP, 'Grátis', 'https://www.uni-goettingen.de', 'Universidade pública sem propinas, com estudantes de África em agricultura e ciências.', DE_REQ, ['Alemão', 'Inglês']],
  ['af-156', 'Universität Duisburg-Essen', 'Alemanha', 'Essen', SUP, 'Grátis', 'https://www.uni-due.de', 'Universidade pública sem propinas, com muitos estudantes internacionais.', DE_REQ, ['Alemão', 'Inglês']],
  ['af-157', 'Ruhr-Universität Bochum', 'Alemanha', 'Bochum', SUP, 'Grátis', 'https://www.ruhr-uni-bochum.de', 'Universidade pública sem propinas, com estudantes de engenharia de África.', DE_REQ, ['Alemão', 'Inglês']],
  ['af-158', 'Universität Bremen', 'Alemanha', 'Bremen', SUP, 'Grátis', 'https://www.uni-bremen.de', 'Universidade pública sem propinas, com mestrados internacionais em inglês.', DE_REQ, ['Alemão', 'Inglês']],
  // Turquia
  ['af-159', 'Universidade Ege', 'Turquia', 'Esmirna', SUP, '$$', 'https://ege.edu.tr', 'Universidade pública com estudantes africanos, incluindo bolseiros Türkiye Bursları.', TR_REQ, ['Turco']],
  ['af-160', 'Universidade Ondokuz Mayıs', 'Turquia', 'Samsun', SUP, '$', 'https://www.omu.edu.tr', 'Universidade pública com grande comunidade de estudantes africanos.', TR_REQ, ['Turco']],
  ['af-161', 'Universidade Erciyes', 'Turquia', 'Kayseri', SUP, '$', 'https://www.erciyes.edu.tr', 'Universidade pública com estudantes de África em medicina e engenharia.', TR_REQ, ['Turco']],
  // China
  ['af-162', 'Xiamen University', 'China', 'Xiamen', SUP, '$$', 'https://www.xmu.edu.cn', 'Universidade pública com bolseiros CSC de vários países africanos.', CN_REQ, ['Chinês', 'Inglês']],
  ['af-163', 'Jilin University', 'China', 'Changchun', SUP, '$$', 'https://www.jlu.edu.cn', 'Universidade pública com cursos de medicina em inglês procurados por estudantes africanos.', CN_REQ, ['Chinês', 'Inglês']],
  ['af-164', 'Nanjing University', 'China', 'Nanquim', SUP, '$$$', 'https://www.nju.edu.cn', 'Universidade de referência com bolsas CSC para estudantes africanos.', CN_REQ, ['Chinês', 'Inglês']],
  // Marrocos
  ['af-165', 'Université Ibn Tofail', 'Marrocos', 'Kénitra', SUP, '€', 'https://www.uit.ac.ma', 'Universidade pública com bolseiros AMCI da África Subsariana.', MA_REQ, ['Francês', 'Árabe']],
  ['af-166', 'Université Abdelmalek Essaâdi', 'Marrocos', 'Tetuão', SUP, '€', 'https://www.uae.ac.ma', 'Universidade pública com estudantes africanos em ciências e engenharia.', MA_REQ, ['Francês', 'Árabe']],
  ['af-167', 'Université Mohammed Premier', 'Marrocos', 'Oujda', SUP, '€', 'https://www.ump.ma', 'Universidade pública com bolseiros AMCI de vários países africanos.', MA_REQ, ['Francês', 'Árabe']],
  // África
  ['af-168', 'Université Félix Houphouët-Boigny', 'Costa do Marfim', 'Abidjan', SUP, '$', 'https://www.univ-fhb.edu.ci', 'A maior universidade da Costa do Marfim, com estudantes da África Ocidental.', AF_REQ, ['Francês']],
  ['af-169', 'Université d’Abomey-Calavi', 'Benim', 'Abomey-Calavi', SUP, '$', 'https://uac.bj', 'A maior universidade do Benim, com estudantes de vários países vizinhos.', AF_REQ, ['Francês']],
  ['af-170', 'University of Botswana', 'Botsuana', 'Gaborone', SUP, '$$', 'https://www.ub.bw', 'Universidade pública com estudantes da região da SADC.', AF_REQ, ['Inglês']],
  ['af-171', 'University of Namibia', 'Namíbia', 'Windhoek', SUP, '$$', 'https://www.unam.edu.na', 'Universidade pública com estudantes de Angola e de outros países da SADC.', AF_REQ, ['Inglês']],
  ['af-172', 'Universidade Eduardo Mondlane', 'Moçambique', 'Maputo', SUP, '$', 'https://www.uem.mz', 'A maior e mais antiga universidade de Moçambique, com estudantes lusófonos.', AF_REQ, ['Português']],
  ['af-173', 'Universidade Agostinho Neto', 'Angola', 'Luanda', SUP, '$', 'https://www.uan.ao', 'A principal universidade pública de Angola.', AF_REQ, ['Português']],
  ['af-174', 'Universidade de Cabo Verde', 'Cabo Verde', 'Praia', SUP, '$', 'https://www.unicv.edu.cv', 'Universidade pública de Cabo Verde, com cooperação com Portugal e o Brasil.', AF_REQ, ['Português']],
  ['af-175', 'University of Mauritius', 'Maurícia', 'Réduit', SUP, '$$', 'https://www.uom.ac.mu', 'Universidade pública com estudantes da África Austral e Oriental.', AF_REQ, ['Inglês', 'Francês']],
  ['af-176', 'Makerere University', 'Uganda', 'Kampala', SUP, '$', 'https://www.mak.ac.ug', 'Uma das universidades mais antigas da África Oriental, com estudantes de toda a região.', AF_REQ, ['Inglês']],
  ['af-177', 'University of Dar es Salaam', 'Tanzânia', 'Dar es Salaam', SUP, '$', 'https://www.udsm.ac.tz', 'A principal universidade pública da Tanzânia, com estudantes da região.', AF_REQ, ['Inglês']],
  ['af-178', 'Addis Ababa University', 'Etiópia', 'Adis Abeba', SUP, '$', 'https://www.aau.edu.et', 'A maior universidade da Etiópia, na cidade sede da União Africana.', AF_REQ, ['Inglês']],
  ['af-179', 'University of the Witwatersrand', 'África do Sul', 'Joanesburgo', SUP, '$$$', 'https://www.wits.ac.za', 'Universidade de investigação com muitos estudantes de outros países africanos.', AF_REQ, ['Inglês']],
  ['af-180', 'University of Cape Town', 'África do Sul', 'Cidade do Cabo', SUP, '$$$', 'https://uct.ac.za', 'A universidade mais bem classificada de África, com estudantes de todo o continente.', AF_REQ, ['Inglês']],
  ['af-181', 'University of Pretoria', 'África do Sul', 'Pretória', SUP, '$$$', 'https://www.up.ac.za', 'Universidade pública com muitos estudantes da SADC e da África Oriental.', AF_REQ, ['Inglês']],
  ['af-182', 'Stellenbosch University', 'África do Sul', 'Stellenbosch', SUP, '$$$', 'https://www.sun.ac.za', 'Universidade de investigação com estudantes de pós-graduação de toda a África.', AF_REQ, ['Inglês', 'Africâner']],
  ['af-183', 'University of South Africa (UNISA)', 'África do Sul', 'Pretória', 'adultos', '$$', 'https://www.unisa.ac.za', 'A maior universidade de ensino a distância de África, com estudantes de todo o continente.', AF_REQ, ['Inglês']],
  ['af-184', 'Ashesi University', 'Gana', 'Berekuso', SUP, '$$$', 'https://www.ashesi.edu.gh', 'Universidade privada com bolsas para estudantes de vários países africanos.', AF_REQ, ['Inglês']],
  // Rússia
  ['af-185', 'Saint Petersburg State University', 'Rússia', 'São Petersburgo', SUP, '$$', 'https://english.spbu.ru', 'Universidade estatal com estudantes africanos através da quota do Governo Russo.', RU_REQ, ['Russo', 'Inglês']],
  ['af-186', 'Ural Federal University', 'Rússia', 'Ecaterimburgo', SUP, '$$', 'https://urfu.ru', 'Universidade federal com muitos estudantes de África em engenharia.', RU_REQ, ['Russo', 'Inglês']],
  // Canadá, Itália, Espanha
  ['af-187', 'Concordia University', 'Canadá', 'Montréal, QC', SUP, 'C$$$$', 'https://www.concordia.ca', 'Universidade anglófona em Montreal com grande comunidade de estudantes africanos.', CA_REQ, ['Inglês']],
  ['af-188', 'York University', 'Canadá', 'Toronto, ON', SUP, 'C$$$$', 'https://www.yorku.ca', 'Universidade pública com campus bilingue e muitos estudantes africanos.', CA_REQ, ['Inglês', 'Francês']],
  ['af-189', 'University of Manitoba', 'Canadá', 'Winnipeg, MB', SUP, 'C$$$', 'https://umanitoba.ca', 'Universidade pública com muitos estudantes da Nigéria e do Gana.', CA_REQ, ['Inglês']],
  ['af-190', 'Universität Stuttgart', 'Alemanha', 'Estugarda', SUP, '€€', 'https://www.uni-stuttgart.de', 'Universidade técnica pública com mestrados internacionais e estudantes de África.', DE_REQ, ['Alemão', 'Inglês']],
];

export const africanFriendlyInstitutions: Institution[] = ROWS.map(([id, name, country, city, category, price_level, official_link, description, admission_requirements, languages]) => ({
  id, name, country, city, category, price_level, official_link, description, admission_requirements, languages,
  amenities: [], application_dates: '', contact_email: '', phone: '',
}));
