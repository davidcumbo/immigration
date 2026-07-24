const fs = require('fs');
const path = 'src/lib/LanguageContext.tsx';
const content = fs.readFileSync(path, 'utf8');
const lines = content.split('\n');
const replacement = [
  "  pricingFlexibilityDesc: { en: 'Define specific prices for each service. The currency is configured individually for each item, allowing total flexibility for national and international fees.', pt: 'Defina preços específicos para cada serviço. A moeda é configurada individualmente para cada item, permitindo flexibilidade total para taxas nacionais e internacionais.', fr: 'Définissez des prix spécifiques pour chaque service.' },",
  "  generalRequest: { en: 'General Request', pt: 'Solicitação Geral', fr: 'Demande générale' },",
  "  servicesSelected: { en: 'services selected', pt: 'serviços selecionados', fr: 'services sélectionnés' },",
  "  baseService: { en: 'Base Service', pt: 'Serviço Base', fr: 'Service de base' },",
  "  strategicProposal: { en: 'STRATEGIC PROPOSAL', pt: 'PROPOSTA ESTRATÉGICA', fr: 'PROPOSITION STRATÉGIQUE' },",
  "  identifiedApplicant: { en: 'IDENTIFIED APPLICANT', pt: 'REQUERENTE IDENTIFICADO', fr: 'DEMANDEUR IDENTIFIÉ' },",
  "  unidentifiedAccount: { en: 'UNIDENTIFIED ACCOUNT', pt: 'CONTA NÃO IDENTIFICADA', fr: 'COMPTE NON IDENTIFIÉ' },",
  "  plan: { en: 'Plan', pt: 'Plano', fr: 'Plan' },",
  "  cancelOrder: { en: 'CANCEL ORDER', pt: 'CANCELAR PEDIDO', fr: 'ANNULER LA COMMANDE' },",
  "  confirmAndSendOrder: { en: 'CONFIRM AND SEND ORDER', pt: 'CONFIRMAR E ENVIAR PEDIDO', fr: 'CONFIRMER ET ENVOYER LA COMMANDE' },",
  "  buildYourPackage: { en: 'Build Your Custom Package', pt: 'Monte Seu Pacote Personalizado', fr: 'Créez votre forfait personnalisé' },",
  "  selectServicesDesc: { en: 'Select and combine the services you need to create a unique proposal.', pt: 'Selecione e combine os serviços que necessita para criar uma proposta única.', fr: 'Sélectionnez et combinez les services dont vous avez besoin pour créer une proposition unique.' },",
  "  strategicHelp: { en: 'Strategic Help', pt: 'Ajuda Estratégica', fr: 'Aide stratégique' },",
  "  normalFlow: { en: 'Normal Flow', pt: 'Fluxo Normal', fr: 'Flux normal' },",
  "  highPriority: { en: 'High Priority', pt: 'Alta Prioridade', fr: 'Haute priorité' },",
  "  deadline: { en: 'Deadline', pt: 'Prazo', fr: 'Délai' },",
  "  deadlineExample: { en: 'e.g. 30 to 60 business days...', pt: 'Ex: 30 a 60 dias úteis...', fr: 'ex : 30 à 60 jours ouvrables...' },",
  "  deadlineExpectationDesc: { en: 'Inform the real expectation of the process.', pt: 'Informe a real expectativa do processo.', fr: 'Informez de l\\'attente réelle du processus.' },",
  "  noneAddedPressEnter: { en: 'None added. Press Enter to add.', pt: 'Nenhum adicionado. Pressione Enter para adicionar.', fr: 'Aucun ajouté. Appuyez sur Entrée pour ajouter.' },",
  "  active: { en: 'Active', pt: 'Ativo', fr: 'Actif' },",
  "  focus: { en: 'Focus', pt: 'Foco', fr: 'Focus' },",
  "  manageProcessSteps: { en: 'Manage Process Steps', pt: 'Gerenciar Etapas do Processo', fr: 'Gérer les étapes du processus' },",
  "  plans: { en: 'Plans', pt: 'Planos', fr: 'Plans' },",
  "  included: { en: 'Included', pt: 'Incluso', fr: 'Inclus' },",
  "  requirementsPlaceholder: { en: 'e.g. Passport valid for 6 months...', pt: 'Ex: Passaporte com 6 meses de validade...', fr: 'Ex : Passeport valide pour 6 mois...' },",
  "  addServiceToFeed: { en: 'Add New Service to Feed', pt: 'Adicionar Novo Serviço ao Feed', fr: 'Ajouter un nouveau service au fil' },",
  "  immutableStructuralPackages: { en: 'Immutable Structural Packages', pt: 'Pacotes Estruturais Imutáveis', fr: 'Forfaits structurels immuables' },",
  "  packagesQualityStandardDesc: { en: 'The benefits of these packages are standardized to ensure the quality of the consultancy. You can adjust only the value and currency charged for each service level.', pt: 'Os benefícios destes pacotes são padronizados para garantir a qualidade da assessoria. Você pode ajustar apenas o valor e a moeda cobrados por cada nível de serviço.', fr: 'Les avantages de ces forfaits sont standardisés pour assurer la qualité du conseil. Vous pouvez ajuster uniquement la valeur et la devise facturées pour chaque niveau de service.' },",
  "  officialImmigrationPlan: { en: 'Official Immigration Plan', pt: 'Plano Oficial de Imigração', fr: 'Plan d\\'immigration officiel' },",
  "  configureCurrency: { en: 'Configure Currency', pt: 'Configurar Moeda', fr: 'Configurer la devise' },",
  "  adjustPriceFees: { en: 'Adjust Price (Fees)', pt: 'Ajustar Preço (Honorários)', fr: 'Ajuster le prix (honoraires)' },",
  "  chatSafetyWarning: { en: 'Safety Warning: Please do not send photos or sensitive content in this chat. For image sharing, use email or other external platforms for your safety and to avoid abuse.', pt: 'Aviso de Segurança: Por favor, não envie fotos ou conteúdo sensível neste chat. Para partilha de imagens, utilize o e-mail ou outras plataformas externas para sua segurança e para evitar abusos.', fr: 'Avertissement de sécurité : Veuillez ne pas enviar de fotos ou de conteúdo sensível neste chat. For image sharing, use email or other external platforms for your safety and to avoid abuse.' },"
];
lines.splice(1136, 9, ...replacement);
fs.writeFileSync(path, lines.join('\n'));
console.log('Fixed LanguageContext.tsx');
