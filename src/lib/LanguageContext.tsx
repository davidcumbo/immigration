
import React, { createContext, useContext, useState, useEffect } from 'react';
import { supabase } from './supabase';

// Extracted translations from translations_recovered.json
export type Language = 'en' | 'pt' | 'fr';

const translations = {
  expand: { en: "Expand", pt: "Expandir", fr: "Développer" },
  collapse: { en: "Collapse", pt: "Recolher", fr: "Réduire" },
  analyzeSituation: { en: "Analyze My Situation", pt: "Analisar Minha Situação", fr: "Analyser ma situation" },
  analyzingSituation: { en: "Analyzing...", pt: "Analisando...", fr: "Analyse en cours..." },
  addIncome: { en: "Add Money", pt: "Adicionar Dinheiro", fr: "Ajouter de l'argent" },
  viewGuide: { en: "View Guide", pt: "Ver Guia", fr: "Voir le guide" },
  income: { en: "Income", pt: "Entradas", fr: "Revenus" },
  title: { en: "Title", pt: "Título", fr: "Titre" },
  name: { en: "Name", pt: "Nome", fr: "Nom" },
  institution: { en: "Institution", pt: "Instituição", fr: "Institution" },
  item: { en: "Item", pt: "Item", fr: "Article" },
  phone: { en: "Phone", pt: "Telefone", fr: "Téléphone" },
  type: { en: "Type", pt: "Tipo", fr: "Type" },
  home: { en: "Home", pt: "Início", fr: "Accueil" },
  search: { en: "Search", pt: "Pesquisar", fr: "Rechercher" },
  relationships: { en: "Dating & Friends", pt: "Namoro & Amizade", fr: "Rencontres & Amis" },
  notifications: { en: "Notifications", pt: "Notificações", fr: "Notifications" },
  noNotifications: { en: "No notifications", pt: "Sem notificações", fr: "Pas de notifications" },
  noNotificationsDesc: { en: "You have no notifications at the moment.", pt: "Você não tem notificações no momento.", fr: "Vous n'avez pas de notifications pour le moment." },
  clearAll: { en: "Clear All", pt: "Limpar Tudo", fr: "Tout effacer" },
  profile: { en: "Profile", pt: "Perfil", fr: "Profil" },
  signIn: { en: "Log In", pt: "Entrar", fr: "Se connecter" },
  signUp: { en: "Sign Up", pt: "Cadastrar", fr: "S'inscrire" },
  logIn: { en: "Log In", pt: "Entrar", fr: "Connexion" },
  signInNow: { en: "Sign In Now", pt: "Entrar Agora", fr: "Se connecter maintenant" },
  signInToAccessFeatures: { en: "Log in to access all platform features.", pt: "Entre para aceder a todas as funcionalidades da plataforma.", fr: "Connectez-vous pour accéder à toutes les fonctionnalités." },
  welcomeBack: { en: "Welcome Back", pt: "Bem-vindo de Volta", fr: "Bon retour" },
  joinEdx: { en: "Join IMMIGRATION7", pt: "Junte-se ao IMMIGRATION7", fr: "Rejoignez IMMIGRATION7" },
  signInDesc: { en: "Log in to your account to continue your journey.", pt: "Faça login na sua conta para continuar a sua jornada.", fr: "Connectez-vous pour continuer votre voyage." },
  signUpDesc: { en: "Create your account and start your international project today.", pt: "Crie a sua conta e comece o seu projeto internacional hoje.", fr: "Créez votre compte et commencez votre projeto aujourd'hui." },
  checkEmailConfirmationTitle: { en: "Check your email", pt: "Verifique o seu email", fr: "Vérifiez vos e-mails" },
  checkEmailConfirmation: { en: "We've sent a confirmation link to your email address. Please verify it to complete your registration.", pt: "Enviámos um link de confirmação para o seu endereço de email. Por favor, verifique-o para concluir o seu registo.", fr: "Nous avons envoyé un lien de confirmation à votre adresse e-mail. Veuillez le vérifier pour terminer votre inscription." },
  backToLogin: { en: "Back to Log In", pt: "Voltar para o Login", fr: "Retour à la connexion" },
  edxLogoAlt: { en: "IMMIGRATION7 Logo", pt: "Logotipo IMMIGRATION7", fr: "Logo IMMIGRATION7" },
  fullNamePlaceholder: { en: "Your Full Name", pt: "Seu Nome Completo", fr: "Votre nom complet" },
  password: { en: "Password", pt: "Senha", fr: "Mot de passe" },
  forgot: { en: "Forgot password?", pt: "Esqueceu a senha?", fr: "Mot de passe oublié ?" },
  resetPassword: { en: "Reset Password", pt: "Recuperar Palavra-passe", fr: "Réinitialiser le mot de passe" },
  sendResetLink: { en: "Send Reset Link", pt: "Enviar Link de Recuperação", fr: "Envoyer le lien de réinitialisation" },
  resetEmailSent: { en: "If an account exists with this email, you will receive a reset link.", pt: "Se existir uma conta com este email, receberá um link de recuperação.", fr: "Si um compte existe avec cet e-mail, vous recevrez un lien de réinitialisation." },
  newPassword: { en: "New Password", pt: "Nova Palavra-passe", fr: "Nouveau mot de passe" },
  confirmNewPassword: { en: "Confirm New Password", pt: "Confirmar Nova Palavra-passe", fr: "Confirmer le nouveau mot de passe" },
  updatePassword: { en: "Update Password", pt: "Atualizar Palavra-passe", fr: "Mettre à jour le mot de passe" },
  passwordUpdatedSuccess: { en: "Password updated successfully!", pt: "Senha atualizada com sucesso!", fr: "Mot de passe mis à jour avec succès !" },
  passwordsDontMatch: { en: "Passwords don't match", pt: "As senhas não coincidem", fr: "Les mots de passe ne correspondent pas" },
  passwordMinLength: { en: "Password must be at least 6 characters", pt: "A senha deve ter pelo menos 6 caracteres", fr: "Le mot de passe doit comporter au moins 6 caractères" },
  enterNewPasswordDesc: { en: "Please enter your new password below to secure your account.", pt: "Por favor, insira a sua nova senha abaixo para proteger a sua conta.", fr: "Veuillez saisir votre nouveau mot de passe ci-dessous pour sécuriser votre compte." },
  redirectingToLogin: { en: "Redirecting to login...", pt: "Redirecionando para o login...", fr: "Redirection vers la connexion..." },
  forgotPasswordDesc: { en: "Enter your email address and we'll send you a link to reset your password.", pt: "Introduza o seu endereço de email e enviaremos um link para recuperar a sua palavra-passe.", fr: "Entrez votre adresse e-mail et nous vous enverrons un lien pour réinitialiser votre mot de passe." },
  dontHaveAccount: { en: "Don't have an account?", pt: "Não tem uma conta?", fr: "Vous n'avez pas de compte ?" },
  alreadyHaveAccount: { en: "Already have an account?", pt: "Já tem uma conta?", fr: "Vous avez déjà un compte ?" },
  secureAuth: { en: "Secure Auth", pt: "Autenticação Segura", fr: "Auth sécurisée" },
  globalAccess: { en: "Global Access", pt: "Acesso Global", fr: "Accès global" },
  errorUploadingAvatar: { en: "Error uploading avatar", pt: "Erro ao carregar avatar", fr: "Erreur de chargement" },
  uploadAvatar: { en: "Upload Avatar", pt: "Carregar Avatar", fr: "Charger l'avatar" },
  community: { en: "Community", pt: "Comunidade", fr: "Communauté" },
  scholarships: { en: "Scholarships", pt: "Bolsas de Estudo", fr: "Bourses d'études" },
  countries: { en: "Countries", pt: "Países", fr: "Pays" },
  destinations: { en: "Destinations", pt: "Destinos", fr: "Destinations" },
  turismo: { en: "Tourism", pt: "Turismo", fr: "Tourisme" },
  shareMomentsDesc: { en: "Share your travel moments with the community.", pt: "Partilhe os seus momentos de viagem com a comunidade.", fr: "Partagez vos moments de voyage avec la communauté." },
  exploreDestinationsDesc: { en: "Discover amazing places for your project.", pt: "Descubra lugares incríveis para o seu projeto.", fr: "Découvrez des endroits incroyables." },
  specialists: { en: "Specialists", pt: "Especialistas", fr: "Spécialistes" },
  dashboard: { en: "Dashboard", pt: "Painel", fr: "Tableau de bord" },
  services: { en: "Services", pt: "Serviços", fr: "Services" },
  process: { en: "Process", pt: "Processo", fr: "Processus" },
  chat: { en: "Chat", pt: "Chat", fr: "Chat" },
  messages: { en: "Messages", pt: "Mensagens", fr: "Messages" },
  more: { en: "More", pt: "Mais", fr: "Plus" },
  programs: { en: "Programs", pt: "Programas", fr: "Programmes" },
  menu: { en: "Menu", pt: "Menu", fr: "Menu" },
  feed: { en: "Feed", pt: "Feed", fr: "Fil d'actualité" },
  accommodations: { en: "Accommodations", pt: "Alojamento", fr: "Logements" },
  jobs: { en: "Jobs", pt: "Empregos", fr: "Emplois" },
  quizzes: { en: "Quizzes", pt: "Quizzes", fr: "Quiz" },
  settings: { en: "Settings", pt: "Configurações", fr: "Paramètres" },
  accountSettings: { en: "Account Settings", pt: "Definições da Conta", fr: "Paramètres du compte" },
  logout: { en: "Logout", pt: "Sair", fr: "Se déconnecter" },
  admin: { en: "Admin", pt: "Painel Admin", fr: "Administration" },
  popular: { en: "Popular", pt: "Popular", fr: "Populaire" },
  marketCentral: { en: "Migrant Market", pt: "Mercado de Emigrantes", fr: "Marché des Émigrés" },
  mercadoAfro: { en: "Migrant Market", pt: "Mercado de Emigrantes", fr: "Marché des Émigrés" },
  verGanhos: { en: "View Earnings", pt: "Ver Ganhos", fr: "Voir les Gains" },
  createPost: { en: "Create Post", pt: "Criar Publicação", fr: "Créer un post" },
  searchPlaceholder: { en: "Search on IMMIGRATION7", pt: "Pesquisar no IMMIGRATION7", fr: "Rechercher sur IMMIGRATION7" },
  
  // Education Sections
  eduInstitutions: { en: "Edu Institutions", pt: "Instituições de Ensino", fr: "Établissements d'enseignement" },
  eduInfantil: { en: "Pre-school", pt: "Ensino Infantil", fr: "Éducation infantile" },
  eduPrimaria: { en: "Primary Education", pt: "Ensino Primário", fr: "Enseignement primaire" },
  eduSecundaria: { en: "Secondary Education", pt: "Ensino Secundário", fr: "Enseignement secondaire" },
  eduTecnico: { en: "Technical Education", pt: "Ensino Técnico", fr: "Enseignement technique" },
  eduSuperior: { en: "Higher Education", pt: "Ensino Superior", fr: "Enseignement supérieur" },
  eduLinguas: { en: "Language Schools", pt: "Escolas de Línguas", fr: "Écoles de langues" },
  eduEspecializada: { en: "Specialized Training", pt: "Formação Especializada", fr: "Formation spécialisée" },
  eduEspecial: { en: "Special Education", pt: "Educação Especial", fr: "Éducation spéciale" },
  eduAdultos: { en: "Adult Education", pt: "Educação de Adultos", fr: "Éducation des adultes" },
  all: { en: "All", pt: "Todos", fr: "Tous" },
  mostKnown: { en: "Most Known", pt: "Mais Conhecidas", fr: "Les plus connues" },
  cheapest: { en: "Cheapest", pt: "Mais Baratas", fr: "Les moins chères" },
  portuguesas: { en: "Portuguese", pt: "Portuguesas", fr: "Portugaises" },
  francesas: { en: "French", pt: "Francesas", fr: "Françaises" },
  brazilian: { en: "Brazilian", pt: "Brasileiras", fr: "Brésiliennes" },
  canadian: { en: "Canadian", pt: "Canadianas", fr: "Canadiennes" },
  british: { en: "British", pt: "Britânicas", fr: "Britanniques" },
  chinese: { en: "Chinese", pt: "Chinesas", fr: "Chinoises" },
  southAfricanEduc: { en: "South African", pt: "Sul Africanas", fr: "Sud-africaines" },
  spanish: { en: "Spanish", pt: "Espanholas", fr: "Espagnoles" },
  german: { en: "German", pt: "Alemãs", fr: "Allemandes" },
  irish: { en: "Irish", pt: "Irlandesas", fr: "Irlandaises" },
  usa: { en: "USA", pt: "EUA", fr: "USA" },
  exploreYourFuture: { en: "Explore Your Academic Future", pt: "Explore o Seu Futuro Académico", fr: "Explorez votre avenir académique" },
  educationDesc: { en: "Find the best educational institutions, from pre-school to higher education, in several countries.", pt: "Encontre as melhores instituições de ensino, desde a educação infantil ao ensino superior, em diversos países.", fr: "Trouvez les meilleurs établissements d'enseignement dans plusieurs pays." },
  searchInstitutions: { en: "Search institution, city or country...", pt: "Pesquisar instituição, cidade ou país...", fr: "Rechercher une institution, une ville ou un pays..." },
  searchingInstitutions: { en: "Searching Institutions...", pt: "Buscando Instituições...", fr: "Recherche d'institutions..." },
  noInstitutionFound: { en: "No institution found", pt: "Nenhuma instituição encontrada", fr: "Aucune institution trouvée" },
  tryChangingFilters: { en: "Try changing the filters or the search.", pt: "Tente alterar os filtros ou a pesquisa.", fr: "Essayez de modifier les filtres ou la recherche." },
  officialWebsite: { en: "Official Website", pt: "Website Oficial", fr: "Site Officiel" },
  aboutInstitution: { en: "About the Institution", pt: "Sobre a Instituição", fr: "À propos de l'institution" },
  foundedIn: { en: "Founded in", pt: "Fundada em", fr: "Fondée en" },
  curriculumLabel: { en: "Curriculum", pt: "Currículo", fr: "Programme" },
  admissionRequirements: { en: "Admission Requirements", pt: "Requisitos de Admissão", fr: "Conditions d'admission" },
  rankingLabel: { en: "Ranking", pt: "Ranking", fr: "Classement" },
  instructionLanguages: { en: "Instruction Languages", pt: "Idiomas de Instrução", fr: "Langues d'enseignement" },
  campusResources: { en: "Campus Resources", pt: "Recursos do Campus", fr: "Ressources du campus" },
  nextDates: { en: "Upcoming Dates", pt: "Próximas Datas", fr: "Dates à venir" },
  visitWebsite: { en: "Visit Website", pt: "Visitar Website", fr: "Visiter le site" },
  needHelpApplication: { en: "Need help with the application process? Contact our support specialists.", pt: "Precisa de ajuda com o processo de candidatura? Entre em contacto com nossos especialistas em suporte.", fr: "Besoin d'aide pour le processus de candidature ? Contactez nos spécialistes." },
  closeDetails: { en: "Close Details", pt: "Fechar Detalhes", fr: "Fermer les détails" },
  contactInfo: { en: "Contact Information", pt: "Informações de Contato", fr: "Coordonnées" },
  like: { en: "Like", pt: "Curtir", fr: "J'aime" },
  comment: { en: "Comment", pt: "Comentar", fr: "Commenter" },
  share: { en: "Share", pt: "Compartilhar", fr: "Partager" },
  post: { en: "Post", pt: "Publicar", fr: "Publier" },
  comments: { en: "Comments", pt: "Comentários", fr: "Commentaires" },
  seeTranslation: { en: "See translation", pt: "Ver tradução", fr: "Voir la traduction" },
  showOriginal: { en: "Show original", pt: "Ver original", fr: "Voir l'original" },
  translating: { en: "Translating...", pt: "Traduzindo...", fr: "Traduction en cours..." },
  postDescription: { en: "Publication Details", pt: "Detalhes da Publicação", fr: "Détails de la publication" },
  viewDescription: { en: "View Details", pt: "Ver Detalhes", fr: "Voir les détails" },
  pilihBahasa: { en: "Select Language", pt: "Selecionar Idioma", fr: "Choisir la langue" },
  seeMore: { en: "See more", pt: "Ver mais", fr: "Voir plus" },
  comment_singular: { en: "comment", pt: "comentário", fr: "commentaire" },
  stamps: { en: "stamps", pt: "carimbos", fr: "tampons" },
  stamp_noun: { en: "stamp", pt: "carimbo", fr: "tampon" },
  yourProfile: { en: "Your Profile", pt: "Seu Perfil", fr: "Votre profil" },
  recommendedExperiences: { en: "Recommended Experiences", pt: "Experiências Recomendadas", fr: "Expériences recommandées" },
  confirmCancel: { en: "Are you sure you want to cancel this booking?", pt: "Tem certeza que deseja cancelar esta reserva?", fr: "Êtes-vous sûr de vouloir annuler cette réservation ?" },
  bookingCancelled: { en: "Booking cancelled successfully", pt: "Reserva cancelada com sucesso", fr: "Réservation annulée avec succès" },
  supportSuccess: { en: "Support request sent! We will contact you soon.", pt: "Pedido de suporte enviado! Entraremos em contacto em breve.", fr: "Demande de support envoyée !" },
  verified_business: { en: "Verified Business", pt: "Negócio Verificado", fr: "Entreprise vérifiée" },
  postTitlePlaceholder: { en: "Title (optional)", pt: "Título (opcional)", fr: "Titre (facultatif)" },
  postContentPlaceholder: { en: "What's the news?", pt: "Quais são as novidades?", fr: "Quelles sont les nouvelles ?" },
  showingTranslation: { en: "Translation available", pt: "Tradução disponível", fr: "Traduction disponible" },
  translate: { en: "Translate Post", pt: "Traduzir Publicação", fr: "Traduire la publication" },
  availableInOtherLanguages: { en: "Original version", pt: "Versão original", fr: "Version originale" },
  january: { en: "January", pt: "Janeiro", fr: "Janvier" },
  february: { en: "February", pt: "Fevereiro", fr: "Février" },
  march: { en: "March", pt: "Março", fr: "Mars" },
  april: { en: "April", pt: "Abril", fr: "Avril" },
  may: { en: "May", pt: "Maio", fr: "Mai" },
  june: { en: "June", pt: "Junho", fr: "Juin" },
  july: { en: "July", pt: "Julho", fr: "Juillet" },
  august: { en: "August", pt: "Agosto", fr: "Août" },
  september: { en: "September", pt: "Setembro", fr: "Septembre" },
  october: { en: "October", pt: "Outubro", fr: "Octobre" },
  november: { en: "November", pt: "Novembro", fr: "Novembre" },
  december: { en: "December", pt: "Dezembro", fr: "Décembre" },
  seeAll: { en: "See all", pt: "Ver tudo", fr: "Voir tout" },
  noMorePosts: { en: "You've reached the end of the feed.", pt: "Você chegou ao fim do feed.", fr: "Vous êtes arrivé à la fin du fil." },
  at: { en: "at", pt: "às", fr: "à" },
  reply: { en: "Reply", pt: "Responder", fr: "Répondre" },
  writeReply: { en: "Write a reply...", pt: "Escrever uma resposta...", fr: "Écrire une réponse..." },
  writeComment: { en: "Write a comment...", pt: "Escrever um comentário...", fr: "Écrire un commentaire..." },
  noComments: { en: "No comments yet.", pt: "Ainda não há comentários.", fr: "Pas encore de commentaires." },
  postPublicity: { en: "Post Publicity", pt: "Publicar Publicidade", fr: "Publier une annonce" },
  publicity: { en: "Publicity", pt: "Publicidade", fr: "Sponsorisé" },
  confirmDeletePublicity: { en: "Delete this story?", pt: "Apagar esta história?", fr: "Supprimer cette story ?" },
  publicityDeleted: { en: "Story deleted successfully", pt: "História apagada com sucesso", fr: "Story supprimée avec succès" },
  deletePublicityError: { en: "Error deleting story", pt: "Erro ao apagar história", fr: "Erreur lors de la suppression de la story" },
  shortDescription: { en: "Short Description", pt: "Descrição Curta", fr: "Description courte" },
  choosePhotoOrVideo: { en: "Choose photo or video", pt: "Escolher foto ou vídeo", fr: "Choisir une photo ou une vidéo" },
  publicityUpload: { en: "Upload Story", pt: "Carregar História", fr: "Télécharger une story" },
  targetScreen: { en: "Target Screen", pt: "Ecrã de Destino", fr: "Écran de destination" },
  descriptionPlaceholder: { en: "Detail what will be announced...", pt: "Detalhe o que será anunciado...", fr: "Détaillez ce qui sera annoncé..." },
  contactPlaceholder: { en: "Link or contact email...", pt: "Link ou e-mail de contacto...", fr: "Lien ou e-mail de contact..." },
  signInToSeeGroups: { en: "Sign in to see your groups", pt: "Entre para ver os seus grupos", fr: "Connectez-vous pour voir vos groupes" },
  noGroupsJoined: { en: "You haven't joined any groups yet.", pt: "Ainda não entrou em nenhum grupo.", fr: "Vous n'avez rejoint aucun groupe." },
  availableServices: { en: "Available Services", pt: "Serviços Disponíveis", fr: "Services disponibles" },
  noServicesAvailable: { en: "No services available at the moment.", pt: "Sem serviços disponíveis no momento.", fr: "Aucun service disponible pour le moment." },
  premiumSupport: { en: "Premium Support", pt: "Suporte Premium", fr: "Support Premium" },
  premiumSupportDesc: { en: "Get priority assistance and exclusive benefits for your international process.", pt: "Obtenha assistência prioritária e benefícios exclusivos para o seu processo internacional.", fr: "Bénéficiez d'une assistance prioritaire et d'avantages exclusifs." },
  upgradeNow: { en: "Upgrade Now", pt: "Atualizar Agora", fr: "Mettre à jour maintenant" },
  aboutUs: { en: "About Us", pt: "Sobre Nós", fr: "À propos de nous" },
  privacy: { en: "Privacy", pt: "Privacidade", fr: "Confidentialité" },
  terms: { en: "Terms", pt: "Termos", fr: "Conditions" },
  help: { en: "Help", pt: "Ajuda", fr: "Aide" },
  careers: { en: "Careers", pt: "Carreiras", fr: "Carrières" },
  blog: { en: "Blog", pt: "Blog", fr: "Blog" },
  managePage: { en: "Manage Page", pt: "Gerenciar Página", fr: "Gérer la page" },
  verificationRequired: { en: "Verification Required", pt: "Verificação Necessária", fr: "Vérification requise" },
  uploadDocsDesc: { en: "Upload your business documents to be verified by our team.", pt: "Carregue os seus documentos de negócio para serem verificados pela nossa equipa.", fr: "Téléchargez vos documents pour vérification." },
  uploadDocs: { en: "Upload Documents", pt: "Carregar Documentos", fr: "Télécharger documents" },
  supportLabel: { en: "Direct Support", pt: "Suporte Direto", fr: "Support direct" },
  administration: { en: "Administration", pt: "Administração", fr: "Administration" },
  teamLabel: { en: "IMMIGRATION7 Team", pt: "Equipa IMMIGRATION7", fr: "Équipe IMMIGRATION7" },
  writeMessage: { en: "Write a message...", pt: "Escrever mensagem...", fr: "Écrire um message..." },
  enterVideoUrl: { en: "Please enter a YouTube video URL", pt: "Por favor, insira o link do vídeo do YouTube", fr: "Veuillez entrer l'URL d'une vídeo YouTube" },
  videoSubmittedForApproval: { en: "Video submitted for approval!", pt: "Vídeo enviado para aprovação!", fr: "Vidéo soumise pour approbation !" },
  errorSubmittingVideo: { en: "Error submitting video post", pt: "Erro ao enviar o vídeo", fr: "Erreur lors de la soumission de la vidéo" },
  photo: { en: "Photo", pt: "Foto", fr: "Photo" },
  video: { en: "Video", pt: "Vídeo", fr: "Vidéo" },
  approve: { en: "Approve", pt: "Aprovar", fr: "Approuver" },
  reject: { en: "Reject", pt: "Rejeitar", fr: "Rejeter" },
  pendingVideos: { en: "Pending Videos", pt: "Vídeos Pendentes", fr: "Vidéos en attente" },
  videoPostDetails: { en: "Video Post Details", pt: "Detalhes da Publicação de Vídeo", fr: "Détails du post vidéo" },
  videoApprovedAndPosted: { en: "Video approved and posted!", pt: "Vídeo aprovado e publicado!", fr: "Vidéo approuvée et publiée !" },
  videoRejected: { en: "Video rejected", pt: "Vídeo rejeitado", fr: "Vidéo rejetée" },
  whatsOnYourMind: { en: "What's on your mind?", pt: "No que você está pensando?", fr: "À quoi pensez-vous ?" },
  startConversationWithAdmin: { en: "Start a conversation with our support team.", pt: "Inicie uma conversa com a nossa equipa de suporte.", fr: "Commencez une conversation avec notre équipe." },
  loading: { en: "Loading...", pt: "Carregando...", fr: "Chargement..." },
  manageJourney: { en: "Manage your international journey", pt: "Gerencie a sua jornada internacional", fr: "Gérez votre parcours international" },
  upcomingConsultations: { en: "Upcoming Consultations", pt: "Próximas Consultas", fr: "Consultations à venir" },
  viewAll: { en: "View All", pt: "Ver Tudo", fr: "Voir tout" },
  businessPages: { en: "Business Pages", pt: "Páginas de Negócio", fr: "Pages d'entreprise" },
  at_time: { en: "at", pt: "às", fr: "à" },
  bookings: { en: "Bookings", pt: "Reservas", fr: "Réservations" },
  groups: { en: "Groups", pt: "Grupos", fr: "Groupes" },
  globalVisaExperts: { en: "Global Visa Experts", pt: "Especialistas em Vistos Globais", fr: "Experts en visas mondiaux" },
  portugal: { en: "Portugal", pt: "Portugal", fr: "Portugal" },
  mockBusinessBio: { en: "A verified immigration and education consultancy dedicated to your success.", pt: "Uma assessoria de imigração e educação verificada e dedicada ao seu sucesso.", fr: "Un cabinet de conseil en immigration et éducation dédié à votre succès." },
  // Adding more from the recovered file...
  startingSystem: { en: "Starting System...", pt: "Iniciando Sistema...", fr: "Démarrage du système..." },
  pricingFlexibilityDesc: { en: 'Define specific prices for each service. The currency is configured individually for each item, allowing total flexibility for national and international fees.', pt: 'Defina preços específicos para cada serviço. A moeda é configurada individualmente para cada item, permitindo flexibilidade total para taxas nacionais e internacionais.', fr: 'Définissez des prix spécifiques pour chaque service.' },
  generalRequest: { en: 'General Request', pt: 'Solicitação Geral', fr: 'Demande générale' },
  servicesSelected: { en: 'services selected', pt: 'serviços selecionados', fr: 'services sélectionnés' },
  baseService: { en: 'Base Service', pt: 'Serviço Base', fr: 'Service de base' },
  strategicProposal: { en: 'STRATEGIC PROPOSAL', pt: 'PROPOSTA ESTRATÉGICA', fr: 'PROPOSITION STRATÉGIQUE' },
  identifiedApplicant: { en: 'IDENTIFIED APPLICANT', pt: 'REQUERENTE IDENTIFICADO', fr: 'DEMANDEUR IDENTIFIÉ' },
  unidentifiedAccount: { en: 'UNIDENTIFIED ACCOUNT', pt: 'CONTA NÃO IDENTIFICADA', fr: 'COMPTE NON IDENTIFIÉ' },
  plan: { en: 'Plan', pt: 'Plano', fr: 'Plan' },
  cancelOrder: { en: 'CANCEL ORDER', pt: 'CANCELAR PEDIDO', fr: 'ANNULER LA COMMANDE' },
  confirmAndSendOrder: { en: 'CONFIRM AND SEND ORDER', pt: 'CONFIRMAR E ENVIAR PEDIDO', fr: 'CONFIRMER ET ENVOYER LA COMMANDE' },
  buildYourPackage: { en: 'Build Your Custom Package', pt: 'Monte Seu Pacote Personalizado', fr: 'Créez votre forfait personnalisé' },
  selectServicesDesc: { en: 'Select and combine the services you need to create a unique proposal.', pt: 'Selecione e combine os serviços que necessita para criar uma proposta única.', fr: 'Sélectionnez et combinez les services dont vous avez besoin pour créer une proposition unique.' },
  strategicHelp: { en: 'Strategic Help', pt: 'Ajuda Estratégica', fr: 'Aide stratégique' },
  normalFlow: { en: 'Normal Flow', pt: 'Fluxo Normal', fr: 'Flux normal' },
  highPriority: { en: 'High Priority', pt: 'Alta Prioridade', fr: 'Haute priorité' },
  deadline: { en: 'Deadline', pt: 'Prazo', fr: 'Délai' },
  deadlineExample: { en: 'e.g. 30 to 60 business days...', pt: 'Ex: 30 a 60 dias úteis...', fr: 'ex : 30 à 60 jours ouvrables...' },
  deadlineExpectationDesc: { en: 'Inform the real expectation of the process.', pt: 'Informe a real expectativa do processo.', fr: 'Informez de l\'attente réelle du processus.' },
  noneAddedPressEnter: { en: 'None added. Press Enter to add.', pt: 'Nenhum adicionado. Pressione Enter para adicionar.', fr: 'Aucun ajouté. Appuyez sur Entrée pour ajouter.' },
  active: { en: 'Active', pt: 'Ativo', fr: 'Actif' },
  focus: { en: 'Focus', pt: 'Foco', fr: 'Focus' },
  manageProcessSteps: { en: 'Manage Process Steps', pt: 'Gerenciar Etapas do Processo', fr: 'Gérer les étapes du processus' },
  plans: { en: 'Plans', pt: 'Planos', fr: 'Plans' },
  included: { en: 'Included', pt: 'Incluso', fr: 'Inclus' },
  requirementsPlaceholder: { en: 'e.g. Passport valid for 6 months...', pt: 'Ex: Passaporte com 6 meses de validade...', fr: 'Ex : Passeport valide pour 6 mois...' },
  addServiceToFeed: { en: 'Add New Service to Feed', pt: 'Adicionar Novo Serviço ao Feed', fr: 'Ajouter um nouveau service au fil' },
  immutableStructuralPackages: { en: 'Immutable Structural Packages', pt: 'Pacotes Estruturais Imutáveis', fr: 'Forfaits structurels immuables' },
  packagesQualityStandardDesc: { en: 'The benefits of these packages are standardized to ensure the quality of the consultancy. You can adjust only the value and currency charged for each service level.', pt: 'Os benefícios destes pacotes são padronizados para garantir a qualidade da assessoria. Você pode ajustar apenas o valor e a moeda cobrados por cada nível de serviço.', fr: 'Les avantages de ces forfaits sont standardisés pour assurer la qualité du conseil. Vous pouvez ajuster uniquement la valeur et la devise facturées pour chaque niveau de service.' },
  officialImmigrationPlan: { en: 'Official Immigration Plan', pt: 'Plano Oficial de Imigração', fr: 'Plan d\'immigration officiel' },
  configureCurrency: { en: 'Configure Currency', pt: 'Configurar Moeda', fr: 'Configurer la devise' },
  adjustPriceFees: { en: 'Adjust Price (Fees)', pt: 'Ajustar Preço (Honorários)', fr: 'Ajuster le prix (honoraires)' },
  chatSafetyWarning: { en: 'Safety Warning: Please do not send photos or sensitive content in this chat. For image sharing, use email or other external platforms for your safety and to avoid abuse.', pt: 'Aviso de Segurança: Por favor, não envie fotos ou conteúdo sensível neste chat. Para partilha de imagens, utilize o e-mail ou outras plataformas externas para sua segurança e para evitar abusos.', fr: 'Avertissement de sécurité : Veuillez ne pas enviar de fotos ou de conteúdo sensível neste chat.' },
  stamp: { en: "Stamp", pt: "Carimbar", fr: "Tamponner" },
  bookConsultation: { en: "Book Consultation", pt: "Marcar Consulta", fr: "Réserver une consultation" },
  viewFullMenu: { en: "VIEW FULL MENU", pt: "VER MENU COMPLETO", fr: "VOIR LE MENU COMPLET" },
  viewServiceMenu: { en: "View Service Menu", pt: "Ver Menu de Serviços", fr: "Voir le menu des services" },
  viewServices: { en: "View Services", pt: "Ver Serviços", fr: "Voir les services" },
  noMenuAvailable: { en: "No Menu Available", pt: "Página sem menu disponível", fr: "Aucun menu disponible" },
  noMenuContactInfo: { en: "Click on the business name to view services or contact them.", pt: "Clique no nome da página para ver serviços ou entrar em contacto.", fr: "Cliquez sur le nom de l'entreprise pour voir les services ou les contacter." },
  editMenu: { en: "Edit Menu", pt: "Editar Menu", fr: "Modifier le menu" },
  createInteractiveMenu: { en: "Create Interactive Menu", pt: "Criar Menu Interativo", fr: "Créer um menu interactif" },

  // Communities
  exploreCommunities: { en: "Explore Communities", pt: "Explore Comunidades", fr: "Explorez les communautés" },
  connectPeopleDesc: { en: "Connect with people who share your international goals.", pt: "Conecte-se com pessoas que partilham os seus objetivos internacionais.", fr: "Connectez-vous avec des personnes qui partagent vos objectifs." },
  searchGroups: { en: "Search groups...", pt: "Pesquisar grupos...", fr: "Rechercher des groupes..." },
  myGroups: { en: "My Groups", pt: "Meus Grupos", fr: "Mes groupes" },
  trending: { en: "Trending", pt: "Tendências", fr: "Tendances" },
  joinGroup: { en: "Join Group", pt: "Entrar no Grupo", fr: "Rejoindre le groupe" },
  leaveGroup: { en: "Leave Group", pt: "Sair do Grupo", fr: "Quitter le groupe" },
  seeGroup: { en: "See Group", pt: "Ver Grupo", fr: "Voir le groupe" },
  members: { en: "members", pt: "membros", fr: "membres" },
  membersBase: { en: "members", pt: "membros", fr: "membres" },

  // Accommodations
  safeAccommodations: { en: "Safe Accommodations", pt: "Alojamento Seguro", fr: "Hébergements sécurisés" },
  findHomeDesc: { en: "Find your home away from home with verified hosts.", pt: "Encontre o seu lar longe de casa com anfitriões verificados.", fr: "Trouvez votre foyer loin de chez vous." },
  searchAccommodations: { en: "Location, property type...", pt: "Localização, tipo de imóvel...", fr: "Emplacement, type de propriété..." },
  sharedRoom: { en: "Shared Room", pt: "Quarto Partilhado", fr: "Chambre partagée" },
  studio: { en: "Studio", pt: "Estúdio / T0", fr: "Studio" },
  apartment: { en: "Apartment", pt: "Apartamento", fr: "Appartement" },
  guestHouse: { en: "Guest House", pt: "Residencial", fr: "Maison d'hôtes" },
  perMonth: { en: "/ month", pt: "/ mês", fr: "/ mois" },
  viewDetails: { en: "View Details", pt: "Ver Detalhes", fr: "Voir les détails" },
  contactHost: { en: "Contact Host", pt: "Contactar Anfitrião", fr: "Contacter l'hôte" },
  searchingAccommodations: { en: "Searching Accommodations...", pt: "Pesquisando Alojamentos...", fr: "Recherche d'hébergements..." },

  // Scholarships
  globalScholarships: { en: "Global Scholarships", pt: "Bolsas de Estudo Globais", fr: "Bourses d'études mondiales" },
  fundingEducationDesc: { en: "Funding your international education journey.", pt: "Financiando a sua jornada educativa internacional.", fr: "Financez votre parcours éducatif international." },
  searchingOpportunities: { en: "Searching Opportunities...", pt: "Buscando Oportunidades...", fr: "Recherche d'opportunités..." },
  careerOpportunitiesDesc: { en: "Find your next career opportunity abroad.", pt: "Encontre a sua próxima oportunidade de carreira no estrangeiro.", fr: "Trouvez votre prochaine opportunité de carreira à l'étranger." },
  searchScholarships: { en: "Degree, field, country...", pt: "Grau, área, país...", fr: "Diplôme, domaine, pays..." },
  fullFunding: { en: "Full Funding", pt: "Financiamento Total", fr: "Financement complet" },
  partialFunding: { en: "Partial Funding", pt: "Financiamento Parcial", fr: "Financement partiel" },
  meritBased: { en: "Merit-based", pt: "Baseado em Mérito", fr: "Basé sur le mérite" },
  undergraduate: { en: "Undergraduate", pt: "Graduação", fr: "Premier cycle" },
  masters: { en: "Masters", pt: "Mestrado", fr: "Master" },
  phd: { en: "PhD", pt: "Doutoramento", fr: "Doctorat" },
  applyNow: { en: "Apply Now", pt: "Candidatar-se", fr: "Postuler maintenant" },
  eligibility: { en: "Eligibility", pt: "Elegibilidade", fr: "Éligibilité" },

  // Destinations
  exploreDestinations: { en: "Explore Destinations", pt: "Explorar Destinos", fr: "Explorez les destinations" },
  explorationEDX: { en: "IMMIGRATION7 EXPLORATION", pt: "EXPLORAÇÃO IMMIGRATION7", fr: "EXPLORATION IMMIGRATION7" },
  destinationCountries: { en: "Destination Countries", pt: "Países de Destino", fr: "Pays de destination" },
  allContinents: { en: "All Continents", pt: "Todos os Continentes", fr: "Tous les continents" },
  anyCost: { en: "Any Cost", pt: "Qualquer Custo", fr: "N'importe quel coût" },
  popularFirst: { en: "Popular First", pt: "Mais Populares", fr: "Les plus populaires" },
  countriesFound: { en: "countries found", pt: "países encontrados", fr: "pays trouvés" },
  globalDestinations: { en: "Global Destinations", pt: "Destinos Globais", fr: "Destinations mondiales" },
  nextChapterDesc: { en: "Your next chapter starts with the right location.", pt: "O seu próximo capítulo começa com a localização certa.", fr: "Votre prochain chapitre commence ici." },
  population: { en: "Population", pt: "População", fr: "Population" },
  language: { en: "Language", pt: "Idioma", fr: "Langue" },
  currency: { en: "Currency", pt: "Moeda", fr: "Devise" },
  visaRequired: { en: "Visa Required", pt: "Visto Necessário", fr: "Visa requis" },
  guides: { en: "Guides", pt: "Guias", fr: "Guides" },
  localTips: { en: "Local Tips", pt: "Dicas Locais", fr: "Conseils locaux" },

  // Jobs
  careersEDX: { en: "IMMIGRATION7 CAREERS", pt: "CARREIRAS IMMIGRATION7", fr: "CARRIÈRES IMMIGRATION7" },
  jobPortal: { en: "Job Portal", pt: "Portal de Empregos", fr: "Portail d'emploi" },
  internationalJobs: { en: "International Jobs", pt: "Empregos Internacionais", fr: "Emplois internationaux" },
  postJob: { en: "Post Job", pt: "Publicar Vaga", fr: "Publier une offre de emploi" },
  jobTitle: { en: "Job Title", pt: "Título da Vaga", fr: "Titre du poste" },
  jobTitlePlaceholder: { en: "e.g. Senior Software Engineer...", pt: "Ex: Engenheiro de Software Sénior...", fr: "ex : Ingénieur logiciel senior..." },
  jobLocationPlaceholder: { en: "City, state or region...", pt: "Cidade, estado ou região...", fr: "Ville, état ou région..." },
  countryPlaceholder: { en: "Country of the vacancy...", pt: "País da vaga...", fr: "Pays du poste..." },
  jobDescription: { en: "Job Description", pt: "Descrição da Vaga", fr: "Description du poste" },
  jobDescPlaceholder: { en: "Detail the requirements, benefits and responsibilities...", pt: "Detalhe os requisitos, benefícios e responsabilidades...", fr: "Détaillez les exigences, les avantages et les responsabilités..." },
  publishing: { en: "Publishing...", pt: "Publicando...", fr: "Publication..." },
  publish: { en: "Publish", pt: "Publicar", fr: "Publier" },
  launchCareerDesc: { en: "Launch your career on a global scale.", pt: "Lance a sua carreira numa escala global.", fr: "Lancez votre carrière à l'échelle mondiale." },
  searchJobs: { en: "Role, company, city...", pt: "Cargo, empresa, cidade...", fr: "Poste, entreprise, ville..." },
  fullTime: { en: "Full-time", pt: "Tempo Integral", fr: "Temps plein" },
  remote: { en: "Remote", pt: "Remoto", fr: "À distance" },
  internship: { en: "Internship", pt: "Estágio", fr: "Stage" },
  contract: { en: "Contract", pt: "Contrato", fr: "Contrat" },
  easyApply: { en: "Easy Apply", pt: "Candidatura Rápida", fr: "Postuler facilement" },
  saveJob: { en: "Save Job", pt: "Guardar Vaga", fr: "Enregistrer l'offre" },

  // Specialists
  expertGuidance: { en: "Expert Guidance", pt: "Orientação Especializada", fr: "Conseils d'experts" },
  expertsEDX: { en: "IMMIGRATION7 EXPERTS", pt: "ESPECIALISTAS IMMIGRATION7", fr: "EXPERTS IMMIGRATION7" },
  internationalSpecialists: { en: "International Specialists", pt: "Especialistas Internacionais", fr: "Spécialistes internacionais" },
  searchingSpecialists: { en: "Searching Specialists...", pt: "Buscando Especialistas...", fr: "Recherche de spécialistes..." },
  connectSpecialistsDesc: { en: "Connect with certified specialists for your process.", pt: "Conecte-se com especialistas certificados para o seu processo.", fr: "Connectez-vous avec des spécialistes certifiés." },
  immigration: { en: "Immigration", pt: "Imigração", fr: "Immigration" },
  education: { en: "Education", pt: "Educação", fr: "Éducation" },
  legal: { en: "Legal", pt: "Jurídico", fr: "Juridique" },
  finance: { en: "Finance", pt: "Finanças", fr: "Finance" },
  available: { en: "Available", pt: "Disponível", fr: "Disponible" },
  bookAppointment: { en: "Book Appointment", pt: "Marcar Agendamento", fr: "Prendre rendez-vous" },
  sendMessage: { en: "Send Message", pt: "Enviar Mensagem", fr: "Envoyer um message" },
  stamped: { en: "Stamped", pt: "Carimbado", fr: "Tamponné" },
  reviewSubmitted: { en: "Review submitted successfully!", pt: "Avaliação enviada com sucesso!", fr: "Avis envoyé avec succès !" },
  errorSubmittingReview: { en: "Error submitting review", pt: "Erro ao enviar avaliação", fr: "Erreur lors de l'envoi de l'avis" },
  errorUpdatingStatus: { en: "Error updating status", pt: "Erro ao atualizar estado", fr: "Erreur lors de la mise à jour du statut" },
  profileUpdated: { en: "Profile updated successfully!", pt: "Perfil atualizado com sucesso!", fr: "Profil mis à jour avec succès !" },
  errorUpdatingProfile: { en: "Error updating profile", pt: "Erro ao atualizar perfil", fr: "Erreur lors de la mise à jour du perfil" },
  menuSaved: { en: "Interactive menu saved successfully!", pt: "Menu interativo salvo com sucesso!", fr: "Menu interactif enregistré avec succès !" },
  errorSavingMenu: { en: "Error saving interactive menu", pt: "Erro ao salvar menu interativo", fr: "Erreur lors de l'enregistrement du menu interactif" },
  postCreated: { en: "Post created successfully!", pt: "Publicação criada com sucesso!", fr: "Publication créée avec succès !" },
  errorPosting: { en: "Error posting", pt: "Erro ao publicar", fr: "Erreur lors de la publication" },
  serviceCreated: { en: "Service created successfully!", pt: "Serviço criado com sucesso!", fr: "Service créé avec succès !" },
  errorCreatingService: { en: "Error creating service", pt: "Erro ao criar serviço", fr: "Erreur lors de la création du service" },
  confirmDeleteService: { en: "Are you sure you want to delete this service?", pt: "Tem certeza que deseja apagar este serviço?", fr: "Êtes-vous sûr de vouloir supprimer ce service ?" },
  serviceDeleted: { en: "Service deleted successfully", pt: "Serviço apagado com sucesso", fr: "Service supprimé avec succès" },
  errorDeletingService: { en: "Error deleting service", pt: "Erro ao apagar serviço", fr: "Erreur lors de la suppression du service" },
  activationRequestSent: { en: "Activation request sent successfully!", pt: "Solicitação de ativação enviada com sucesso!", fr: "Demande d'activation envoyée avec succès !" },
  errorRequestingActivation: { en: "Error requesting activation.", pt: "Erro ao solicitar ativação.", fr: "Erreur lors de la demande d'activation." },
  pageUnavailable: { en: "Page Unavailable", pt: "Página Indisponível", fr: "Page indisponible" },
  businessDeactivatedByAdmin: { en: "This page has been deactivated by the administration.", pt: "Esta página foi desativada pela administração.", fr: "Cette page a été désactivée par l'administration." },
  backToSpecialists: { en: "Back to Specialists", pt: "Voltar para Especialistas", fr: "Retour aux spécialistes" },
  back: { en: "Back", pt: "Voltar", fr: "Retour" },
  bookNow: { en: "Book Now", pt: "Reservar Agora", fr: "Réserver maintenant" },
  intro: { en: "About", pt: "Sobre", fr: "À propos" },
  editProfile: { en: "Edit Profile", pt: "Editar Perfil", fr: "Modifier le profil" },
  reviewsCount: { en: "reviews", pt: "avaliações", fr: "avis" },
  addService: { en: "New Service", pt: "Novo Serviço", fr: "Nouveau Service" },
  createMenu: { en: "Create Interactive Menu", pt: "Criar Menu Interativo", fr: "Créer un menu interactif" },
  featured: { en: "Featured", pt: "Destaque", fr: "En vedette" },
  postPhotoVideo: { en: "Photo/Video", pt: "Foto/Vídeo", fr: "Photo/Vidéo" },
  posting: { en: "Posting...", pt: "A publicar...", fr: "Publication en cours..." },
  postNow: { en: "Post Now", pt: "Postar Agora", fr: "Publier maintenant" },
  noPostsYet: { en: "No posts yet.", pt: "Ainda não há publicações.", fr: "Pas encore de publications." },
  deleteService: { en: "Delete Service", pt: "Excluir Serviço", fr: "Supprimer" },
  contact: { en: "Contact", pt: "Contacto", fr: "Contact" },
  appointments: { en: "Appointments", pt: "Agendamentos", fr: "Rendez-vous" },
  pendingRequests: { en: "Pending Requests", pt: "Pedidos Pendentes", fr: "Demandes en attente" },
  message: { en: "Message", pt: "Mensagem", fr: "Message" },
  confirmedAppointments: { en: "Confirmed Appointments", pt: "Agendamentos Confirmados", fr: "Rendez-vous confirmés" },
  confirmed: { en: "Confirmed", pt: "Confirmado", fr: "Confirmé" },
  cancel: { en: "Cancel", pt: "Cancelar", fr: "Annuler" },
  noBookingsYet: { en: "No appointments yet.", pt: "Ainda não há agendamentos.", fr: "Pas encore de rendez-vous." },
  basedOnVerifiedReviews: { en: "Based on verified reviews", pt: "Baseado em avaliações verificadas", fr: "Basé sur des avis vérifiés" },
  evaluate: { en: "Evaluate", pt: "Avaliar", fr: "Évaluer" },
  user: { en: "User", pt: "Utilizador", fr: "Utilisateur" },
  createService: { en: "Create Service", pt: "Criar Serviço", fr: "Créer um service" },
  serviceName: { en: "Service Name", pt: "Nome do Serviço", fr: "Nom du service" },
  serviceNamePlaceholder: { en: "e.g. CPLP Visa Consultation", pt: "ex: Consulta de Visto CPLP", fr: "ex: Consultation visa CPLP" },
  description: { en: "Description", pt: "Descrição", fr: "Description" },
  serviceDescriptionPlaceholder: { en: "Detail all items and services included in this offering...", pt: "Detalhe todos os itens e serviços inclusos neste atendimento...", fr: "Détaillez tous les éléments et services inclus dans cette offre..." },
  price: { en: "Price", pt: "Preço", fr: "Prix" },
  kwanza: { en: "Kwanza", pt: "Kwanza", fr: "Kwanza" },
  dollar: { en: "Dollar", pt: "Dólar", fr: "Dollar" },
  euro: { en: "Euro", pt: "Euro", fr: "Euro" },
  rand: { en: "Rand", pt: "Rand", fr: "Rand" },
  meticais: { en: "Meticais", pt: "Meticais", fr: "Meticais" },
  duration: { en: "Duration", pt: "Duração", fr: "Durée" },
  availableDays: { en: "Available Days", pt: "Dias Disponíveis", fr: "Jours disponibles" },
  availableHours: { en: "Available Hours", pt: "Horas Disponíveis", fr: "Heures disponibles" },
  typeYourMessage: { en: "Type your message...", pt: "Digite sua mensagem...", fr: "Tapez votre message..." },
  send: { en: "Send", pt: "Enviar", fr: "Envoyer" },
  yourRating: { en: "Your Rating", pt: "Sua Avaliação", fr: "Votre note" },
  yourComment: { en: "Your Comment", pt: "Seu Comentário", fr: "Votre commentaire" },
  reviewPlaceholder: { en: "Write about your experience...", pt: "Escreva sobre sua experiência...", fr: "Écrivez sur votre expérience..." },
  submit: { en: "Submit", pt: "Enviar", fr: "Envoyer" },
  editBusinessProfile: { en: "Edit Business Profile", pt: "Editar Perfil de Negócio", fr: "Modifier le perfil d'entreprise" },
  businessNameLabel: { en: "Business Name", pt: "Nome do Negócio", fr: "Nom de l'entreprise" },
  continent: { en: "Continent", pt: "Continente", fr: "Continent" },
  selectContinent: { en: "Select Continent", pt: "Selecionar Continente", fr: "Choisir le continent" },
  country: { en: "Country", pt: "País", fr: "Pays" },
  selectCountry: { en: "Select Country", pt: "Selecionar País", fr: "Choisir le pays" },
  businessAddressLabel: { en: "Address", pt: "Endereço", fr: "Adresse" },
  businessLogoLabel: { en: "Logo", pt: "Logótipo", fr: "Logo" },
  businessCoverLabel: { en: "Cover Image", pt: "Imagem de Capa", fr: "Image de couverture" },
  bio: { en: "Bio", pt: "Biografia", fr: "Bio" },
  editConfirmationTitle: { en: "Update Business Profile", pt: "Atualizar Perfil de Negócio", fr: "Mettre à jour le profil d'entreprise" },
  editConfirmationDesc: { en: "Your profile will be temporarily deactivated while we review the updates. This can take up to 7 days.", pt: "Seu perfil será desativado temporariamente enquanto revisamos as atualizações. Isso pode levar até 7 dias.", fr: "Votre profil sera temporairement désactivé pendant que nous examinons les mises à jour. Cela peut prendre jusqu'à 7 jours." },
  iAgreeUpdate: { en: "I agree, I want to update", pt: "Concordo, quero atualizar", fr: "Je suis d'accord, je veux mettre à jour" },
  activationTimeWarning: { en: "Activation can take up to 7 days", pt: "A ativação pode levar até 7 dias", fr: "L'activation peut prendre jusqu'à 7 jours" },
  activationRejected: { en: "Activation Rejected", pt: "Ativação Rejeitada", fr: "Activation refusée" },
  activationRejectedDesc: { en: "Your activation request has been rejected. Please contact our support team.", pt: "Seu pedido de ativação foi rejeitado. Por favor, entre em contato com nossa equipe de suporte.", fr: "Votre demande d'activation a été refusée. Veuillez contacter notre équipe d'assistance." },
  contactSupport: { en: "Contact Support", pt: "Contactar Suporte", fr: "Contacter le support" },
  close: { en: "Close", pt: "Fechar", fr: "Fermer" },
  minutes: { en: "Minutes", pt: "Minutos", fr: "Minutes" },
  hours: { en: "Hours", pt: "Horas", fr: "Heures" },
  days: { en: "Days", pt: "Dias", fr: "Jours" },
  months: { en: "Months", pt: "Meses", fr: "Mois" },
  monday: { en: "Monday", pt: "Segunda-feira", fr: "Lundi" },
  tuesday: { en: "Tuesday", pt: "Terça-feira", fr: "Mardi" },
  wednesday: { en: "Wednesday", pt: "Quarta-feira", fr: "Mercredi" },
  thursday: { en: "Thursday", pt: "Quinta-feira", fr: "Jeudi" },
  friday: { en: "Friday", pt: "Sexta-feira", fr: "Vendredi" },
  saturday: { en: "Saturday", pt: "Sábado", fr: "Samedi" },
  sunday: { en: "Sunday", pt: "Domingo", fr: "Dimanche" },
  loadingProfile: { en: "Loading profile...", pt: "A carregar perfil...", fr: "Chargement du profil..." },
  profileNotFound: { en: "Profile not found", pt: "Perfil não encontrado", fr: "Profil introuvable" },
  locationLabel: { en: "Location", pt: "Localização", fr: "Localisation" },
  joinedIn: { en: "Joined in", pt: "Entrou em", fr: "Inscrit en" },
  memberSince: { en: "Member since", pt: "Membro desde", fr: "Membre depuis" },
  registerAsSpecialist: { en: "Register as Specialist", pt: "Registar como Especialista", fr: "S'inscrire comme spécialiste" },
  accessBusinessProfile: { en: "Access Business Profile", pt: "Aceder ao Perfil de Negócio", fr: "Accéder au profil d'entreprise" },
  profileRejected: { en: "Profile Rejected", pt: "Perfil Rejeitado", fr: "Profil rejeté" },
  profileDeactivated: { en: "Profile Deactivated", pt: "Perfil Desativado", fr: "Profil désactivé" },
  profilePendingApproval: { en: "Pending Approval", pt: "Aguardando Aprovação", fr: "En attente d'approbation" },
  requestActivation: { en: "Request Activation", pt: "Pedir Ativação", fr: "Demander l'activation" },
  activationRequested: { en: "Activation Requested", pt: "Ativação Solicitada", fr: "Activation demandée" },
  userNoPosts: { en: "This user hasn't posted anything yet.", pt: "Este utilizador ainda não publicou nada.", fr: "Cet utilisateur n'a encore rien publié." },
  noReservationsYet: { en: "No reservations yet.", pt: "Ainda não há reservas.", fr: "Pas encore de réservations." },
  myReservations: { en: "My Reservations", pt: "Minhas Reservas", fr: "Mes réservations" },
  visitSite: { en: "Visit Website", pt: "Visitar Website", fr: "Visiter le site" },
  sponsored: { en: "Sponsored", pt: "Patrocinado", fr: "Sponsorisé" },
  adminRole: { en: "ADMIN", pt: "ADMIN", fr: "ADMIN" },
  geminiKeySaved: { en: "Gemini Key Saved", pt: "Chave Gemini Guardada", fr: "Clé Gemini enregistrée" },
  confirmDeleteBooking: { en: "Are you sure you want to delete this booking?", pt: "Tem certeza que deseja apagar esta reserva?", fr: "Êtes-vous sûr de vouloir supprimer cette réservation ?" },
  errorUploadingImage: { en: "Error uploading image", pt: "Erro ao carregar imagem", fr: "Erreur lors du téléchargement de l'image" },
  anonymous: { en: "Anonymous", pt: "Anónimo", fr: "Anonyme" },
  posts: { en: "Posts", pt: "Publicações", fr: "Publications" },
  mockUserName: { en: "User name", pt: "Nome do utilizador", fr: "Nom d'utilisateur" },
  manageAccountSettings: { en: "Manage your account settings and preferences.", pt: "Gira as definições da sua conta e preferências.", fr: "Gérez les paramètres et les préférences de votre compte." },
  specialistSettings: { en: "Specialist Settings", pt: "Definições do Especialista", fr: "Paramètres du spécialiste" },
  account: { en: "Account", pt: "Conta", fr: "Compte" },
  preferences: { en: "Preferences", pt: "Preferências", fr: "Préférences" },
  profileInfo: { en: "Profile Information", pt: "Informações do Perfil", fr: "Informations sur le profil" },
  changePhoto: { en: "Change Photo", pt: "Alterar Foto", fr: "Changer la photo" },
  saving: { en: "Saving...", pt: "A guardar...", fr: "Enregistrement..." },
  profileSavedSuccessfully: { en: "Profile saved successfully!", pt: "Perfil guardado com sucesso!", fr: "Profil enregistré avec succès !" },
  accountSecurity: { en: "Account Security", pt: "Segurança da Conta", fr: "Sécurité du compte" },
  emailAddress: { en: "Email Address", pt: "Endereço de Email", fr: "Adresse e-mail" },
  verified: { en: "Verified", pt: "Verificado", fr: "Vérifié" },
  connectedAccounts: { en: "Connected Accounts", pt: "Contas Conectadas", fr: "Comptes connectés" },
  loginViaGoogle: { en: "Login via Google", pt: "Login via Google", fr: "Connexion via Google" },
  dangerZone: { en: "Danger Zone", pt: "Zona de Perigo", fr: "Zone de danger" },
  permanentAccountAction: { en: "These actions are permanent and cannot be undone.", pt: "Estas ações são permanentes e não podem ser desfeitas.", fr: "Ces actions sont permanentes et ne peuvent pas être annulées." },
  confirmAccountDeactivation: { en: "Are you sure you want to deactivate your account?", pt: "Tem certeza que deseja desativar a sua conta?", fr: "Êtes-vous sûr de vouloir désactiver votre compte ?" },
  contactSupportToDeactivate: { en: "Please contact support to deactivate your account.", pt: "Por favor, contacte o suporte para desativar a sua conta.", fr: "Veuillez contacter le support pour désactiver votre compte." },
  deactivateAccount: { en: "Deactivate Account", pt: "Desativar Conta", fr: "Désactiver le compte" },
  emailNotifications: { en: "Email Notifications", pt: "Notificações por Email", fr: "Notifications par e-mail" },
  pushNotifications: { en: "Push Notifications", pt: "Notificações Push", fr: "Notifications push" },
  fullName: { en: "Full Name", pt: "Nome Completo", fr: "Nom complet" },
  manageAccountSettingsDesc: { en: "Manage your account settings and preferences.", pt: "Gira as definições da sua conta e preferências.", fr: "Gérez les paramètres et les préférences de votre compte." },
  avatarRequirements: { en: "JPG, PNG or WebP. Max 5MB.", pt: "JPG, PNG ou WebP. Máx 5MB.", fr: "JPG, PNG ou WebP. Max 5 Mo." },
  delete: { en: "Delete", pt: "Eliminar", fr: "Supprimer" },
  specialistUnavailable: { en: "Specialist currently unavailable", pt: "Especialista indisponível de momento", fr: "Spécialiste actuellement indisponible" },
  viewOtherSpecialists: { en: "View other specialists", pt: "Ver outros especialistas", fr: "Voir d'autres spécialistes" },
  messageBusiness: { en: "Message Business", pt: "Mensagem para o Negócio", fr: "Contacter l'entreprise" },
  rejected: { en: "Rejected", pt: "Rejeitado", fr: "Rejeté" },
  pending: { en: "Pending", pt: "Pendente", fr: "En attente" },
  registerBusinessDesc: {
    en: "Register as a specialist and offer your professional services on our platform.",
    pt: "Registe-se como especialista e ofereça os seus serviços profissionais na nossa plataforma.",
    fr: "Inscrivez-vous en tant que spécialiste et proposez vos services professionnels sur notre plateforme."
  },
  reviewAndSubmit: {
    en: "Review & Submit",
    pt: "Revisão e Envio",
    fr: "Révision et envoi"
  },
  reviewDetails: {
    en: "Review Details",
    pt: "Rever Detalhes",
    fr: "Détails de l'examen"
  },
  reviewTitle: {
    en: "Review Your Application",
    pt: "Reveja a sua Candidatura",
    fr: "Révisez votre candidature"
  },
  reviewDesc: {
    en: "Please verify all information before completing your registration. You can go back to make changes if necessary.",
    pt: "Por favor, verifique todas as informações antes de concluir o seu registo. Pode voltar atrás para fazer alterações se necessário.",
    fr: "Veuillez vérifier toutes les informations avant de finaliser votre inscription. Vous pouvez revenir en arrière pour apporter des modifications si nécessaire."
  },
  basicInfo: {
    en: "Basic Information",
    pt: "Informações Básicas",
    fr: "Informations de base"
  },
  businessName: {
    en: "Business Name",
    pt: "Nome do Negócio / Nome Profissional",
    fr: "Nom de l'entreprise"
  },
  selectMultiple: {
    en: "select multiple",
    pt: "selecionar múltiplos",
    fr: "sélectionner plusieurs"
  },
  aboutBusiness: {
    en: "About Your Business / Professional Bio",
    pt: "Sobre o seu Negócio / Biografia Profissional",
    fr: "À propos de votre entreprise / Bio professionnelle"
  },
  aboutBusinessPlaceholder: {
    en: "Describe your professional background, services, and how you can help migrants...",
    pt: "Descreva a sua experiência profissional, serviços e como pode ajudar os imigrantes...",
    fr: "Décrivez votre parcours professionnel, vos services et comment vous pouvez aider les migrants..."
  },
  locationAndContact: {
    en: "Location & Contact Information",
    pt: "Localização e Contacto",
    fr: "Localisation et contact"
  },
  fullAddress: {
    en: "Full Address",
    pt: "Endereço Completo",
    fr: "Adresse complète"
  },
  emailContact: {
    en: "Contact Email",
    pt: "E-mail de Contacto",
    fr: "E-mail de contact"
  },
  phoneContact: {
    en: "Contact Phone Number",
    pt: "Telefone de Contacto",
    fr: "Téléphone de contact"
  },
  visualIdentity: {
    en: "Visual Identity",
    pt: "Identidade Visual",
    fr: "Identité visuelle"
  },
  logo: {
    en: "Logo / Professional Avatar",
    pt: "Logótipo / Foto de Perfil",
    fr: "Logo / Photo de profil"
  },
  coverImage: {
    en: "Cover Image / Banner",
    pt: "Imagem de Capa / Banner",
    fr: "Image de couverture / Bannière"
  },
  verificationNotice: {
    en: "To ensure the quality of our platform, all specialist profiles go through a review and verification process. Your profile will be analyzed by our administration team before becoming fully visible to the public.",
    pt: "Para garantir a qualidade da nossa plataforma, todos os perfis de especialistas passam por um processo de revisão e verificação. O seu perfil será analisado pela nossa equipa de administração antes de se tornar totalmente visível ao público.",
    fr: "Pour garantir la qualité de notre plateforme, tous les profils de spécialistes passent par un processus d'examen et de vérification. Votre profil sera analysé par notre équipe d'administration avant de devenir pleinement visible au public."
  },
  completeRegistration: {
    en: "Complete Registration",
    pt: "Concluir Registo",
    fr: "Compléter l'inscription"
  },
  alreadyHaveBusiness: {
    en: "You already have a registered business profile.",
    pt: "Já tem um perfil de negócio registado.",
    fr: "Vous avez déjà un profil d'entreprise enregistré."
  },
  maxCategoriesReached: {
    en: "You can select up to 5 categories.",
    pt: "Pode selecionar no máximo 5 categorias.",
    fr: "Vous pouvez sélectionner jusqu'à 5 catégories."
  },
  fillAllRequiredFields: {
    en: "Please fill in all required fields.",
    pt: "Por favor, preencha todos os campos obrigatórios.",
    fr: "Veuillez remplir tous les campos obrigatórios."
  },
  businessRegistrationSuccess: {
    en: "Registration submitted successfully! Your profile is pending administrative review.",
    pt: "Registo enviado com sucesso! O seu perfil está pendente de revisão administrativa.",
    fr: "Inscription soumise avec succès ! Votre profil est en attente d'examen administratif."
  },
  errorRegisteringBusiness: {
    en: "Error registering as a specialist. Please try again.",
    pt: "Erro ao registar-se como especialista. Por favor, tente novamente.",
    fr: "Erreur lors de l'inscription en tant que spécialiste. Veuillez réessayer."
  },
  appearance: { en: "Appearance", pt: "Aparência", fr: "Apparence" },
  darkMode: { en: "Dark", pt: "Escuro", fr: "Sombre" },
  lightMode: { en: "Light", pt: "Claro", fr: "Clair" },
  editSpecialistDesc: {
    en: "Edit your specialist page information.",
    pt: "Edite as informações da sua página de especialista.",
    fr: "Modifiez les informations de votre page spécialiste."
  },
  specialistChangesNotice: {
    en: "Changes will be visible on your public specialist page.",
    pt: "As alterações serão visíveis na sua página pública de especialista.",
    fr: "Les modifications seront visibles sur votre page spécialiste publique."
  },

  // My Journey Page
  myJourney: { en: "My Journey", pt: "Minha Jornada", fr: "Mon parcours" },
  myPurpose: { en: "My Purpose", pt: "Meu Propósito", fr: "Mon but" },
  visionMotivation: { en: "Your Vision & Motivation", pt: "Sua Visão e Motivação", fr: "Votre vision et motivation" },
  interviewPrep: { en: "Interview Prep", pt: "Preparação para Entrevista", fr: "Préparation aux entretiens" },
  missingDocsAlert: { en: "Missing Documents", pt: "Documentos Faltando", fr: "Documents manquants" },
  lowBalanceAlert: { en: "Low Balance", pt: "Saldo Baixo", fr: "Solde faible" },
  level1Progress: { en: "Level 1 Progress", pt: "Progresso Nível 1", fr: "Progrès Niveau 1" },
  level2Progress: { en: "Level 2 Progress", pt: "Progresso Nível 2", fr: "Progrès Niveau 2" },
  goalsObjective: { en: "Goal Type", pt: "Tipo de Objetivo", fr: "Type d'objectif" },
  timeExpectation: { en: "Time Expectation", pt: "Expectativa de Tempo", fr: "Délai prévu" },
  daysUntilDeparture: { en: "Days to Departure", pt: "Dias até Partida", fr: "Jours jusqu'au départ" },
  departureDate: { en: "Departure Date", pt: "Data de Viagem", fr: "Date de départ" },
  selectOption: { en: "Select...", pt: "Selecione...", fr: "Choisir..." },
  detailedReport: { en: "Detailed Report", pt: "Relato Detalhado", fr: "Rapport détaillé" },
  purposePlaceholder: { en: "Write what motivates you to emigrate, your dreams and goals...", pt: "Escreva aqui o que te motiva a emigrar, seus sonhos e objetivos...", fr: "Écrivez ce qui vous motive à émigrer, vos rêves et objectifs..." },
  setTravelDate: { en: "Set Travel Date", pt: "Definir Data de Viagem", fr: "Définir la date de voyage" },
  daysRemaining: { en: "Days remaining", pt: "Dias restantes", fr: "Jours restants" },
  documentsPending: { en: "documents pending", pt: "documentos pendentes", fr: "documents en attente" },
  onLevel: { en: "on Level", pt: "no Nível", fr: "au Niveau" },
  currentBalance: { en: "Current Balance", pt: "Saldo Atual", fr: "Solde actuel" },
  addFunds: { en: "Add Funds", pt: "Adicionar Fundos", fr: "Ajouter des fonds" },
  youHave: { en: "You have", pt: "Você tem", fr: "Vous avez" },
  levelOne: { en: "Level 1", pt: "Nível 1", fr: "Niveau 1" },
  levelTwo: { en: "Level 2", pt: "Nível 2", fr: "Niveau 2" },
  origin: { en: "Origin", pt: "Origem", fr: "Origine" },
  destination: { en: "Destination", pt: "Destino", fr: "Destination" },
  allSetForLevel: { en: "All set for", pt: "Tudo pronto para", fr: "Tout est prêt pour" },
  backToLevel: { en: "Back to", pt: "Voltar para", fr: "Retour à" },
  didNotUpload: { en: "You haven't uploaded", pt: "Você ainda não enviou", fr: "Vous n'avez pas envoyé" },
  mandatoryDocuments: { en: "mandatory documents for", pt: "documentos obrigatórios para", fr: "documents obligatoires pour" },
  allSetForLevel1: { en: "All set for Level 1?", pt: "Tudo pronto para o Nível 1?", fr: "Tout est prêt pour le Niveau 1 ?" },
  docsApprovedCanStart: { en: "Once all your documents are approved by our AI, you'll be able to officially start your process.", pt: "Assim que todos os seus documentos forem aprovados pela nossa IA, você poderá dar entrada oficialmente no seu processo.", fr: "Une fois tous vos documents approuvés par notre IA, vous pourrez oficialmente démarrer votre processus." },
  documentsMissing: { en: "Missing Documents", pt: "Documentos em falta", fr: "Documents manquants" },
};

interface LanguageContextType {
  t: (key: string) => string;
  translateValue: (value: any) => string;
  language: Language;
  setLanguage: (lang: Language) => void;
}

const LanguageContext = createContext<LanguageContextType | null>(null);

export const LanguageProvider = ({ children }: { children: React.ReactNode }) => {
  // English (en) is the principal language of the platform
  const [language, setLanguage] = useState<Language>(() => {
    const stored = localStorage.getItem('language') as Language | null;
    // Always default to English if no preference is set
    return stored && ['en', 'pt', 'fr'].includes(stored) ? stored : 'en';
  });

  useEffect(() => {
    localStorage.setItem('language', language);
  }, [language]);

  // Load language preference from database when user logs in (default to English)
  useEffect(() => {
    const loadUserLanguagePreference = async () => {
      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (user) {
          const { data: profile } = await supabase
            .from('profiles')
            .select('preferred_language')
            .eq('id', user.id)
            .single();

          // Always use English unless user has explicitly selected another language
          const prefLang = profile?.preferred_language || 'en';
          if (['en', 'pt', 'fr'].includes(prefLang)) {
            setLanguage(prefLang as Language);
          } else {
            setLanguage('en'); // Fallback to English for any invalid values
          }
        }
      } catch (err) {
        console.debug('Could not load user language preference');
      }
    };

    loadUserLanguagePreference();
  }, []);

  // Save language preference to database when changed
  const setLanguageWithSync = async (lang: Language) => {
    setLanguage(lang);

    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (user) {
        await supabase
          .from('profiles')
          .update({ preferred_language: lang })
          .eq('id', user.id);
      }
    } catch (err) {
      console.debug('Could not save language preference to database');
    }
  };

  // Translation function: always falls back to English if translation missing
  const t = (key: string) => {
    if (!translations[key]) return key;
    // Ensure we always have an English version as fallback (principal language)
    return translations[key][language] || translations[key]['en'] || key;
  };

  const translateValue = (value: any) => {
    if (!value) return '';
    if (typeof value === 'string') return value;
    return value[language] || value['en'] || (typeof value === 'object' ? Object.values(value)[0] : String(value));
  };

  return (
    <LanguageContext.Provider value={{ t, translateValue, language, setLanguage: setLanguageWithSync }}>
      {children}
    </LanguageContext.Provider>
  );
};

export const useLanguage = () => {
  const context = useContext(LanguageContext);
  if (!context) {
    throw new Error('useLanguage must be used within a LanguageProvider');
  }
  return context;
};
