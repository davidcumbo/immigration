
import React, { createContext, useContext, useState, useEffect } from 'react';
import { supabase } from './supabase';

// Extracted translations from translations_recovered.json
export type Language = 'en' | 'pt' | 'fr' | 'es';

const translations = {
  expand: { en: "Expand", pt: "Expandir", fr: "Développer", es: "Expandir" },
  collapse: { en: "Collapse", pt: "Recolher", fr: "Réduire", es: "Contraer" },
  analyzeSituation: { en: "Analyze My Situation", pt: "Analisar Minha Situação", fr: "Analyser ma situation", es: "Analizar Mi Situación" },
  analyzingSituation: { en: "Analyzing...", pt: "Analisando...", fr: "Analyse en cours...", es: "Analizando..." },
  addIncome: { en: "Add Money", pt: "Adicionar Dinheiro", fr: "Ajouter de l'argent", es: "Agregar Dinero" },
  viewGuide: { en: "View Guide", pt: "Ver Guia", fr: "Voir le guide", es: "Ver Guía" },
  income: { en: "Income", pt: "Entradas", fr: "Revenus", es: "Ingresos" },
  title: { en: "Title", pt: "Título", fr: "Titre", es: "Título" },
  name: { en: "Name", pt: "Nome", fr: "Nom", es: "Nombre" },
  institution: { en: "Institution", pt: "Instituição", fr: "Institution", es: "Institución" },
  item: { en: "Item", pt: "Item", fr: "Article", es: "Artículo" },
  phone: { en: "Phone", pt: "Telefone", fr: "Téléphone", es: "Teléfono" },
  type: { en: "Type", pt: "Tipo", fr: "Type", es: "Tipo" },
  home: { en: "Home", pt: "Início", fr: "Accueil", es: "Inicio" },
  search: { en: "Search", pt: "Pesquisar", fr: "Rechercher", es: "Buscar" },
  relationships: { en: "Dating & Friends", pt: "Namoro & Amizade", fr: "Rencontres & Amis", es: "Citas y Amistad" },
  notifications: { en: "Notifications", pt: "Notificações", fr: "Notifications", es: "Notificaciones" },
  noNotifications: { en: "No notifications", pt: "Sem notificações", fr: "Pas de notifications", es: "Sin notificaciones" },
  noNotificationsDesc: { en: "You have no notifications at the moment.", pt: "Você não tem notificações no momento.", fr: "Vous n'avez pas de notifications pour le moment.", es: "No tienes notificaciones en este momento." },
  clearAll: { en: "Clear All", pt: "Limpar Tudo", fr: "Tout effacer", es: "Borrar Todo" },
  profile: { en: "Profile", pt: "Perfil", fr: "Profil", es: "Perfil" },
  signIn: { en: "Log In", pt: "Entrar", fr: "Se connecter", es: "Iniciar Sesión" },
  signUp: { en: "Sign Up", pt: "Cadastrar", fr: "S'inscrire", es: "Registrarse" },
  logIn: { en: "Log In", pt: "Entrar", fr: "Connexion", es: "Iniciar Sesión" },
  signInNow: { en: "Sign In Now", pt: "Entrar Agora", fr: "Se connecter maintenant", es: "Iniciar Sesión Ahora" },
  signInToAccessFeatures: { en: "Log in to access all platform features.", pt: "Entre para aceder a todas as funcionalidades da plataforma.", fr: "Connectez-vous pour accéder à toutes les fonctionnalités.", es: "Inicia sesión para acceder a todas las funciones de la plataforma." },
  welcomeBack: { en: "Welcome Back", pt: "Bem-vindo de Volta", fr: "Bon retour", es: "Bienvenido de Vuelta" },
  joinEdx: { en: "Join IMMIGRATION7", pt: "Junte-se ao IMMIGRATION7", fr: "Rejoignez IMMIGRATION7", es: "Únete a IMMIGRATION7" },
  signInDesc: { en: "Log in to your account to continue your journey.", pt: "Faça login na sua conta para continuar a sua jornada.", fr: "Connectez-vous pour continuer votre voyage.", es: "Inicia sesión en tu cuenta para continuar tu viaje." },
  signUpDesc: { en: "Create your account and start your international project today.", pt: "Crie a sua conta e comece o seu projeto internacional hoje.", fr: "Créez votre compte et commencez votre projeto aujourd'hui.", es: "Crea tu cuenta y comienza hoy tu proyecto internacional." },
  checkEmailConfirmationTitle: { en: "Check your email", pt: "Verifique o seu email", fr: "Vérifiez vos e-mails", es: "Revisa tu correo" },
  checkEmailConfirmation: { en: "We've sent a confirmation link to your email address. Please verify it to complete your registration.", pt: "Enviámos um link de confirmação para o seu endereço de email. Por favor, verifique-o para concluir o seu registo.", fr: "Nous avons envoyé un lien de confirmation à votre adresse e-mail. Veuillez le vérifier pour terminer votre inscription.", es: "Hemos enviado un enlace de confirmación a tu dirección de correo. Por favor verifícalo para completar tu registro." },
  backToLogin: { en: "Back to Log In", pt: "Voltar para o Login", fr: "Retour à la connexion", es: "Volver a Iniciar Sesión" },
  edxLogoAlt: { en: "IMMIGRATION7 Logo", pt: "Logotipo IMMIGRATION7", fr: "Logo IMMIGRATION7", es: "Logo IMMIGRATION7" },
  fullNamePlaceholder: { en: "Your Full Name", pt: "Seu Nome Completo", fr: "Votre nom complet", es: "Tu Nombre Completo" },
  password: { en: "Password", pt: "Senha", fr: "Mot de passe", es: "Contraseña" },
  forgot: { en: "Forgot password?", pt: "Esqueceu a senha?", fr: "Mot de passe oublié ?", es: "¿Olvidaste tu contraseña?" },
  resetPassword: { en: "Reset Password", pt: "Recuperar Palavra-passe", fr: "Réinitialiser le mot de passe", es: "Restablecer Contraseña" },
  sendResetLink: { en: "Send Reset Link", pt: "Enviar Link de Recuperação", fr: "Envoyer le lien de réinitialisation", es: "Enviar Enlace de Recuperación" },
  resetEmailSent: { en: "If an account exists with this email, you will receive a reset link.", pt: "Se existir uma conta com este email, receberá um link de recuperação.", fr: "Si um compte existe avec cet e-mail, vous recevrez un lien de réinitialisation.", es: "Si existe una cuenta con este correo, recibirás un enlace de recuperación." },
  newPassword: { en: "New Password", pt: "Nova Palavra-passe", fr: "Nouveau mot de passe", es: "Nueva Contraseña" },
  confirmNewPassword: { en: "Confirm New Password", pt: "Confirmar Nova Palavra-passe", fr: "Confirmer le nouveau mot de passe", es: "Confirmar Nueva Contraseña" },
  updatePassword: { en: "Update Password", pt: "Atualizar Palavra-passe", fr: "Mettre à jour le mot de passe", es: "Actualizar Contraseña" },
  passwordUpdatedSuccess: { en: "Password updated successfully!", pt: "Senha atualizada com sucesso!", fr: "Mot de passe mis à jour avec succès !", es: "¡Contraseña actualizada con éxito!" },
  passwordsDontMatch: { en: "Passwords don't match", pt: "As senhas não coincidem", fr: "Les mots de passe ne correspondent pas", es: "Las contraseñas no coinciden" },
  passwordMinLength: { en: "Password must be at least 6 characters", pt: "A senha deve ter pelo menos 6 caracteres", fr: "Le mot de passe doit comporter au moins 6 caractères", es: "La contraseña debe tener al menos 6 caracteres" },
  enterNewPasswordDesc: { en: "Please enter your new password below to secure your account.", pt: "Por favor, insira a sua nova senha abaixo para proteger a sua conta.", fr: "Veuillez saisir votre nouveau mot de passe ci-dessous pour sécuriser votre compte.", es: "Por favor, introduce tu nueva contraseña abajo para proteger tu cuenta." },
  redirectingToLogin: { en: "Redirecting to login...", pt: "Redirecionando para o login...", fr: "Redirection vers la connexion...", es: "Redirigiendo al inicio de sesión..." },
  forgotPasswordDesc: { en: "Enter your email address and we'll send you a link to reset your password.", pt: "Introduza o seu endereço de email e enviaremos um link para recuperar a sua palavra-passe.", fr: "Entrez votre adresse e-mail et nous vous enverrons un lien pour réinitialiser votre mot de passe.", es: "Introduce tu dirección de correo y te enviaremos un enlace para restablecer tu contraseña." },
  dontHaveAccount: { en: "Don't have an account?", pt: "Não tem uma conta?", fr: "Vous n'avez pas de compte ?", es: "¿No tienes una cuenta?" },
  alreadyHaveAccount: { en: "Already have an account?", pt: "Já tem uma conta?", fr: "Vous avez déjà un compte ?", es: "¿Ya tienes una cuenta?" },
  secureAuth: { en: "Secure Auth", pt: "Autenticação Segura", fr: "Auth sécurisée", es: "Autenticación Segura" },
  globalAccess: { en: "Global Access", pt: "Acesso Global", fr: "Accès global", es: "Acceso Global" },
  errorUploadingAvatar: { en: "Error uploading avatar", pt: "Erro ao carregar avatar", fr: "Erreur de chargement", es: "Error al subir el avatar" },
  uploadAvatar: { en: "Upload Avatar", pt: "Carregar Avatar", fr: "Charger l'avatar", es: "Subir Avatar" },
  community: { en: "Community", pt: "Comunidade", fr: "Communauté", es: "Comunidad" },
  scholarships: { en: "Scholarships", pt: "Bolsas de Estudo", fr: "Bourses d'études", es: "Becas" },
  countries: { en: "Countries", pt: "Países", fr: "Pays", es: "Países" },
  destinations: { en: "Destinations", pt: "Destinos", fr: "Destinations", es: "Destinos" },
  turismo: { en: "Tourism", pt: "Turismo", fr: "Tourisme", es: "Turismo" },
  shareMomentsDesc: { en: "Share your travel moments with the community.", pt: "Partilhe os seus momentos de viagem com a comunidade.", fr: "Partagez vos moments de voyage avec la communauté.", es: "Comparte tus momentos de viaje con la comunidad." },
  exploreDestinationsDesc: { en: "Discover amazing places for your project.", pt: "Descubra lugares incríveis para o seu projeto.", fr: "Découvrez des endroits incroyables.", es: "Descubre lugares increíbles para tu proyecto." },
  specialists: { en: "Specialists", pt: "Especialistas", fr: "Spécialistes", es: "Especialistas" },
  dashboard: { en: "Dashboard", pt: "Painel", fr: "Tableau de bord", es: "Panel" },
  services: { en: "Services", pt: "Serviços", fr: "Services", es: "Servicios" },
  process: { en: "Process", pt: "Processo", fr: "Processus", es: "Proceso" },
  chat: { en: "Chat", pt: "Chat", fr: "Chat", es: "Chat" },
  messages: { en: "Messages", pt: "Mensagens", fr: "Messages", es: "Mensajes" },
  more: { en: "More", pt: "Mais", fr: "Plus", es: "Más" },
  programs: { en: "Programs", pt: "Programas", fr: "Programmes", es: "Programas" },
  menu: { en: "Menu", pt: "Menu", fr: "Menu", es: "Menú" },
  feed: { en: "Feed", pt: "Feed", fr: "Fil d'actualité", es: "Feed" },
  accommodations: { en: "Accommodations", pt: "Alojamento", fr: "Logements", es: "Alojamientos" },
  jobs: { en: "Jobs", pt: "Empregos", fr: "Emplois", es: "Empleos" },
  quizzes: { en: "Quizzes", pt: "Quizzes", fr: "Quiz", es: "Cuestionarios" },
  settings: { en: "Settings", pt: "Configurações", fr: "Paramètres", es: "Configuración" },
  accountSettings: { en: "Account Settings", pt: "Definições da Conta", fr: "Paramètres du compte", es: "Configuración de la Cuenta" },
  logout: { en: "Logout", pt: "Sair", fr: "Se déconnecter", es: "Cerrar Sesión" },
  admin: { en: "Admin", pt: "Painel Admin", fr: "Administration", es: "Panel Admin" },
  popular: { en: "Popular", pt: "Popular", fr: "Populaire", es: "Popular" },
  marketCentral: { en: "Migrant Market", pt: "Mercado de Emigrantes", fr: "Marché des Émigrés", es: "Mercado de Migrantes" },
  mercadoAfro: { en: "Migrant Market", pt: "Mercado de Emigrantes", fr: "Marché des Émigrés", es: "Mercado de Migrantes" },
  verGanhos: { en: "View Earnings", pt: "Ver Ganhos", fr: "Voir les Gains", es: "Ver Ganancias" },
  createPost: { en: "Create Post", pt: "Criar Publicação", fr: "Créer un post", es: "Crear Publicación" },
  searchPlaceholder: { en: "Search on IMMIGRATION7", pt: "Pesquisar no IMMIGRATION7", fr: "Rechercher sur IMMIGRATION7", es: "Buscar en IMMIGRATION7" },
  
  // Education Sections
  eduInstitutions: { en: "Edu Institutions", pt: "Instituições de Ensino", fr: "Établissements d'enseignement", es: "Instituciones Educativas" },
  eduInfantil: { en: "Pre-school", pt: "Ensino Infantil", fr: "Éducation infantile", es: "Educación Infantil" },
  eduPrimaria: { en: "Primary Education", pt: "Ensino Primário", fr: "Enseignement primaire", es: "Educación Primaria" },
  eduSecundaria: { en: "Secondary Education", pt: "Ensino Secundário", fr: "Enseignement secondaire", es: "Educación Secundaria" },
  eduTecnico: { en: "Technical Education", pt: "Ensino Técnico", fr: "Enseignement technique", es: "Educación Técnica" },
  eduSuperior: { en: "Higher Education", pt: "Ensino Superior", fr: "Enseignement supérieur", es: "Educación Superior" },
  eduLinguas: { en: "Language Schools", pt: "Escolas de Línguas", fr: "Écoles de langues", es: "Escuelas de Idiomas" },
  eduEspecializada: { en: "Specialized Training", pt: "Formação Especializada", fr: "Formation spécialisée", es: "Formación Especializada" },
  eduEspecial: { en: "Special Education", pt: "Educação Especial", fr: "Éducation spéciale", es: "Educación Especial" },
  eduAdultos: { en: "Adult Education", pt: "Educação de Adultos", fr: "Éducation des adultes", es: "Educación de Adultos" },
  all: { en: "All", pt: "Todos", fr: "Tous", es: "Todos" },
  mostKnown: { en: "Most Known", pt: "Mais Conhecidas", fr: "Les plus connues", es: "Más Conocidas" },
  cheapest: { en: "Cheapest", pt: "Mais Baratas", fr: "Les moins chères", es: "Más Baratas" },
  portuguesas: { en: "Portuguese", pt: "Portuguesas", fr: "Portugaises", es: "Portuguesas" },
  francesas: { en: "French", pt: "Francesas", fr: "Françaises", es: "Francesas" },
  brazilian: { en: "Brazilian", pt: "Brasileiras", fr: "Brésiliennes", es: "Brasileñas" },
  canadian: { en: "Canadian", pt: "Canadianas", fr: "Canadiennes", es: "Canadienses" },
  british: { en: "British", pt: "Britânicas", fr: "Britanniques", es: "Británicas" },
  chinese: { en: "Chinese", pt: "Chinesas", fr: "Chinoises", es: "Chinas" },
  southAfricanEduc: { en: "South African", pt: "Sul Africanas", fr: "Sud-africaines", es: "Sudafricanas" },
  spanish: { en: "Spanish", pt: "Espanholas", fr: "Espagnoles", es: "Españolas" },
  german: { en: "German", pt: "Alemãs", fr: "Allemandes", es: "Alemanas" },
  irish: { en: "Irish", pt: "Irlandesas", fr: "Irlandaises", es: "Irlandesas" },
  usa: { en: "USA", pt: "EUA", fr: "USA", es: "EE.UU." },
  exploreYourFuture: { en: "Explore Your Academic Future", pt: "Explore o Seu Futuro Académico", fr: "Explorez votre avenir académique", es: "Explora Tu Futuro Académico" },
  educationDesc: { en: "Find the best educational institutions, from pre-school to higher education, in several countries.", pt: "Encontre as melhores instituições de ensino, desde a educação infantil ao ensino superior, em diversos países.", fr: "Trouvez les meilleurs établissements d'enseignement dans plusieurs pays.", es: "Encuentra las mejores instituciones educativas, desde preescolar hasta educación superior, en varios países." },
  searchInstitutions: { en: "Search institution, city or country...", pt: "Pesquisar instituição, cidade ou país...", fr: "Rechercher une institution, une ville ou un pays...", es: "Buscar institución, ciudad o país..." },
  searchingInstitutions: { en: "Searching Institutions...", pt: "Buscando Instituições...", fr: "Recherche d'institutions...", es: "Buscando Instituciones..." },
  noInstitutionFound: { en: "No institution found", pt: "Nenhuma instituição encontrada", fr: "Aucune institution trouvée", es: "No se encontró ninguna institución" },
  tryChangingFilters: { en: "Try changing the filters or the search.", pt: "Tente alterar os filtros ou a pesquisa.", fr: "Essayez de modifier les filtres ou la recherche.", es: "Intenta cambiar los filtros o la búsqueda." },
  officialWebsite: { en: "Official Website", pt: "Website Oficial", fr: "Site Officiel", es: "Sitio Web Oficial" },
  aboutInstitution: { en: "About the Institution", pt: "Sobre a Instituição", fr: "À propos de l'institution", es: "Sobre la Institución" },
  foundedIn: { en: "Founded in", pt: "Fundada em", fr: "Fondée en", es: "Fundada en" },
  curriculumLabel: { en: "Curriculum", pt: "Currículo", fr: "Programme", es: "Currículo" },
  admissionRequirements: { en: "Admission Requirements", pt: "Requisitos de Admissão", fr: "Conditions d'admission", es: "Requisitos de Admisión" },
  rankingLabel: { en: "Ranking", pt: "Ranking", fr: "Classement", es: "Ranking" },
  instructionLanguages: { en: "Instruction Languages", pt: "Idiomas de Instrução", fr: "Langues d'enseignement", es: "Idiomas de Instrucción" },
  campusResources: { en: "Campus Resources", pt: "Recursos do Campus", fr: "Ressources du campus", es: "Recursos del Campus" },
  nextDates: { en: "Upcoming Dates", pt: "Próximas Datas", fr: "Dates à venir", es: "Próximas Fechas" },
  visitWebsite: { en: "Visit Website", pt: "Visitar Website", fr: "Visiter le site", es: "Visitar Sitio Web" },
  needHelpApplication: { en: "Need help with the application process? Contact our support specialists.", pt: "Precisa de ajuda com o processo de candidatura? Entre em contacto com nossos especialistas em suporte.", fr: "Besoin d'aide pour le processus de candidature ? Contactez nos spécialistes.", es: "¿Necesitas ayuda con el proceso de solicitud? Contacta a nuestros especialistas de soporte." },
  closeDetails: { en: "Close Details", pt: "Fechar Detalhes", fr: "Fermer les détails", es: "Cerrar Detalles" },
  contactInfo: { en: "Contact Information", pt: "Informações de Contato", fr: "Coordonnées", es: "Información de Contacto" },
  like: { en: "Like", pt: "Curtir", fr: "J'aime", es: "Me gusta" },
  comment: { en: "Comment", pt: "Comentar", fr: "Commenter", es: "Comentar" },
  share: { en: "Share", pt: "Compartilhar", fr: "Partager", es: "Compartir" },
  post: { en: "Post", pt: "Publicar", fr: "Publier", es: "Publicar" },
  comments: { en: "Comments", pt: "Comentários", fr: "Commentaires", es: "Comentarios" },
  seeTranslation: { en: "See translation", pt: "Ver tradução", fr: "Voir la traduction", es: "Ver traducción" },
  showOriginal: { en: "Show original", pt: "Ver original", fr: "Voir l'original", es: "Ver original" },
  translating: { en: "Translating...", pt: "Traduzindo...", fr: "Traduction en cours...", es: "Traduciendo..." },
  postDescription: { en: "Publication Details", pt: "Detalhes da Publicação", fr: "Détails de la publication", es: "Detalles de la Publicación" },
  viewDescription: { en: "View Details", pt: "Ver Detalhes", fr: "Voir les détails", es: "Ver Detalles" },
  pilihBahasa: { en: "Select Language", pt: "Selecionar Idioma", fr: "Choisir la langue", es: "Seleccionar Idioma" },
  seeMore: { en: "See more", pt: "Ver mais", fr: "Voir plus", es: "Ver más" },
  comment_singular: { en: "comment", pt: "comentário", fr: "commentaire", es: "comentario" },
  stamps: { en: "stamps", pt: "carimbos", fr: "tampons", es: "sellos" },
  stamp_noun: { en: "stamp", pt: "carimbo", fr: "tampon", es: "sello" },
  yourProfile: { en: "Your Profile", pt: "Seu Perfil", fr: "Votre profil", es: "Tu Perfil" },
  recommendedExperiences: { en: "Recommended Experiences", pt: "Experiências Recomendadas", fr: "Expériences recommandées", es: "Experiencias Recomendadas" },
  confirmCancel: { en: "Are you sure you want to cancel this booking?", pt: "Tem certeza que deseja cancelar esta reserva?", fr: "Êtes-vous sûr de vouloir annuler cette réservation ?", es: "¿Estás seguro de que deseas cancelar esta reserva?" },
  bookingCancelled: { en: "Booking cancelled successfully", pt: "Reserva cancelada com sucesso", fr: "Réservation annulée avec succès", es: "Reserva cancelada con éxito" },
  supportSuccess: { en: "Support request sent! We will contact you soon.", pt: "Pedido de suporte enviado! Entraremos em contacto em breve.", fr: "Demande de support envoyée !", es: "¡Solicitud de soporte enviada! Nos pondremos en contacto pronto." },
  verified_business: { en: "Verified Business", pt: "Negócio Verificado", fr: "Entreprise vérifiée", es: "Negocio Verificado" },
  postTitlePlaceholder: { en: "Title (optional)", pt: "Título (opcional)", fr: "Titre (facultatif)", es: "Título (opcional)" },
  postContentPlaceholder: { en: "What's the news?", pt: "Quais são as novidades?", fr: "Quelles sont les nouvelles ?", es: "¿Cuáles son las novedades?" },
  showingTranslation: { en: "Translation available", pt: "Tradução disponível", fr: "Traduction disponible", es: "Traducción disponible" },
  translate: { en: "Translate Post", pt: "Traduzir Publicação", fr: "Traduire la publication", es: "Traducir Publicación" },
  availableInOtherLanguages: { en: "Original version", pt: "Versão original", fr: "Version originale", es: "Versión original" },
  january: { en: "January", pt: "Janeiro", fr: "Janvier", es: "Enero" },
  february: { en: "February", pt: "Fevereiro", fr: "Février", es: "Febrero" },
  march: { en: "March", pt: "Março", fr: "Mars", es: "Marzo" },
  april: { en: "April", pt: "Abril", fr: "Avril", es: "Abril" },
  may: { en: "May", pt: "Maio", fr: "Mai", es: "Mayo" },
  june: { en: "June", pt: "Junho", fr: "Juin", es: "Junio" },
  july: { en: "July", pt: "Julho", fr: "Juillet", es: "Julio" },
  august: { en: "August", pt: "Agosto", fr: "Août", es: "Agosto" },
  september: { en: "September", pt: "Setembro", fr: "Septembre", es: "Septiembre" },
  october: { en: "October", pt: "Outubro", fr: "Octobre", es: "Octubre" },
  november: { en: "November", pt: "Novembro", fr: "Novembre", es: "Noviembre" },
  december: { en: "December", pt: "Dezembro", fr: "Décembre", es: "Diciembre" },
  seeAll: { en: "See all", pt: "Ver tudo", fr: "Voir tout", es: "Ver todo" },
  noMorePosts: { en: "You've reached the end of the feed.", pt: "Você chegou ao fim do feed.", fr: "Vous êtes arrivé à la fin du fil.", es: "Has llegado al final del feed." },
  at: { en: "at", pt: "às", fr: "à", es: "a las" },
  reply: { en: "Reply", pt: "Responder", fr: "Répondre", es: "Responder" },
  writeReply: { en: "Write a reply...", pt: "Escrever uma resposta...", fr: "Écrire une réponse...", es: "Escribir una respuesta..." },
  writeComment: { en: "Write a comment...", pt: "Escrever um comentário...", fr: "Écrire un commentaire...", es: "Escribir un comentario..." },
  noComments: { en: "No comments yet.", pt: "Ainda não há comentários.", fr: "Pas encore de commentaires.", es: "Aún no hay comentarios." },
  postPublicity: { en: "Post Publicity", pt: "Publicar Publicidade", fr: "Publier une annonce", es: "Publicar Anuncio" },
  publicity: { en: "Publicity", pt: "Publicidade", fr: "Sponsorisé", es: "Publicidad" },
  confirmDeletePublicity: { en: "Delete this story?", pt: "Apagar esta história?", fr: "Supprimer cette story ?", es: "¿Eliminar esta historia?" },
  publicityDeleted: { en: "Story deleted successfully", pt: "História apagada com sucesso", fr: "Story supprimée avec succès", es: "Historia eliminada con éxito" },
  deletePublicityError: { en: "Error deleting story", pt: "Erro ao apagar história", fr: "Erreur lors de la suppression de la story", es: "Error al eliminar la historia" },
  shortDescription: { en: "Short Description", pt: "Descrição Curta", fr: "Description courte", es: "Descripción Corta" },
  choosePhotoOrVideo: { en: "Choose photo or video", pt: "Escolher foto ou vídeo", fr: "Choisir une photo ou une vidéo", es: "Elegir foto o video" },
  publicityUpload: { en: "Upload Story", pt: "Carregar História", fr: "Télécharger une story", es: "Subir Historia" },
  targetScreen: { en: "Target Screen", pt: "Ecrã de Destino", fr: "Écran de destination", es: "Pantalla de Destino" },
  descriptionPlaceholder: { en: "Detail what will be announced...", pt: "Detalhe o que será anunciado...", fr: "Détaillez ce qui sera annoncé...", es: "Detalla lo que se anunciará..." },
  contactPlaceholder: { en: "Link or contact email...", pt: "Link ou e-mail de contacto...", fr: "Lien ou e-mail de contact...", es: "Enlace o correo de contacto..." },
  signInToSeeGroups: { en: "Sign in to see your groups", pt: "Entre para ver os seus grupos", fr: "Connectez-vous pour voir vos groupes", es: "Inicia sesión para ver tus grupos" },
  noGroupsJoined: { en: "You haven't joined any groups yet.", pt: "Ainda não entrou em nenhum grupo.", fr: "Vous n'avez rejoint aucun groupe.", es: "Aún no te has unido a ningún grupo." },
  availableServices: { en: "Available Services", pt: "Serviços Disponíveis", fr: "Services disponibles", es: "Servicios Disponibles" },
  noServicesAvailable: { en: "No services available at the moment.", pt: "Sem serviços disponíveis no momento.", fr: "Aucun service disponible pour le moment.", es: "No hay servicios disponibles en este momento." },
  premiumSupport: { en: "Premium Support", pt: "Suporte Premium", fr: "Support Premium", es: "Soporte Premium" },
  premiumSupportDesc: { en: "Get priority assistance and exclusive benefits for your international process.", pt: "Obtenha assistência prioritária e benefícios exclusivos para o seu processo internacional.", fr: "Bénéficiez d'une assistance prioritaire et d'avantages exclusifs.", es: "Obtén asistencia prioritaria y beneficios exclusivos para tu proceso internacional." },
  upgradeNow: { en: "Upgrade Now", pt: "Atualizar Agora", fr: "Mettre à jour maintenant", es: "Actualizar Ahora" },
  aboutUs: { en: "About Us", pt: "Sobre Nós", fr: "À propos de nous", es: "Sobre Nosotros" },
  privacy: { en: "Privacy", pt: "Privacidade", fr: "Confidentialité", es: "Privacidad" },
  terms: { en: "Terms", pt: "Termos", fr: "Conditions", es: "Términos" },
  help: { en: "Help", pt: "Ajuda", fr: "Aide", es: "Ayuda" },
  careers: { en: "Careers", pt: "Carreiras", fr: "Carrières", es: "Carreras" },
  blog: { en: "Blog", pt: "Blog", fr: "Blog", es: "Blog" },
  managePage: { en: "Manage Page", pt: "Gerenciar Página", fr: "Gérer la page", es: "Gestionar Página" },
  verificationRequired: { en: "Verification Required", pt: "Verificação Necessária", fr: "Vérification requise", es: "Verificación Requerida" },
  uploadDocsDesc: { en: "Upload your business documents to be verified by our team.", pt: "Carregue os seus documentos de negócio para serem verificados pela nossa equipa.", fr: "Téléchargez vos documents pour vérification.", es: "Sube tus documentos de negocio para ser verificados por nuestro equipo." },
  uploadDocs: { en: "Upload Documents", pt: "Carregar Documentos", fr: "Télécharger documents", es: "Subir Documentos" },
  supportLabel: { en: "Direct Support", pt: "Suporte Direto", fr: "Support direct", es: "Soporte Directo" },
  administration: { en: "Administration", pt: "Administração", fr: "Administration", es: "Administración" },
  teamLabel: { en: "IMMIGRATION7 Team", pt: "Equipa IMMIGRATION7", fr: "Équipe IMMIGRATION7", es: "Equipo IMMIGRATION7" },
  writeMessage: { en: "Write a message...", pt: "Escrever mensagem...", fr: "Écrire um message...", es: "Escribir un mensaje..." },
  enterVideoUrl: { en: "Please enter a YouTube video URL", pt: "Por favor, insira o link do vídeo do YouTube", fr: "Veuillez entrer l'URL d'une vídeo YouTube", es: "Por favor, introduce la URL de un video de YouTube" },
  videoSubmittedForApproval: { en: "Video submitted for approval!", pt: "Vídeo enviado para aprovação!", fr: "Vidéo soumise pour approbation !", es: "¡Video enviado para aprobación!" },
  errorSubmittingVideo: { en: "Error submitting video post", pt: "Erro ao enviar o vídeo", fr: "Erreur lors de la soumission de la vidéo", es: "Error al enviar el video" },
  photo: { en: "Photo", pt: "Foto", fr: "Photo", es: "Foto" },
  video: { en: "Video", pt: "Vídeo", fr: "Vidéo", es: "Video" },
  approve: { en: "Approve", pt: "Aprovar", fr: "Approuver", es: "Aprobar" },
  reject: { en: "Reject", pt: "Rejeitar", fr: "Rejeter", es: "Rechazar" },
  pendingVideos: { en: "Pending Videos", pt: "Vídeos Pendentes", fr: "Vidéos en attente", es: "Videos Pendientes" },
  videoPostDetails: { en: "Video Post Details", pt: "Detalhes da Publicação de Vídeo", fr: "Détails du post vidéo", es: "Detalles de la Publicación de Video" },
  videoApprovedAndPosted: { en: "Video approved and posted!", pt: "Vídeo aprovado e publicado!", fr: "Vidéo approuvée et publiée !", es: "¡Video aprobado y publicado!" },
  videoRejected: { en: "Video rejected", pt: "Vídeo rejeitado", fr: "Vidéo rejetée", es: "Video rechazado" },
  whatsOnYourMind: { en: "What's on your mind?", pt: "No que você está pensando?", fr: "À quoi pensez-vous ?", es: "¿Qué estás pensando?" },
  startConversationWithAdmin: { en: "Start a conversation with our support team.", pt: "Inicie uma conversa com a nossa equipa de suporte.", fr: "Commencez une conversation avec notre équipe.", es: "Inicia una conversación con nuestro equipo de soporte." },
  loading: { en: "Loading...", pt: "Carregando...", fr: "Chargement...", es: "Cargando..." },
  manageJourney: { en: "Manage your international journey", pt: "Gerencie a sua jornada internacional", fr: "Gérez votre parcours international", es: "Gestiona tu viaje internacional" },
  upcomingConsultations: { en: "Upcoming Consultations", pt: "Próximas Consultas", fr: "Consultations à venir", es: "Próximas Consultas" },
  viewAll: { en: "View All", pt: "Ver Tudo", fr: "Voir tout", es: "Ver Todo" },
  businessPages: { en: "Business Pages", pt: "Páginas de Negócio", fr: "Pages d'entreprise", es: "Páginas de Negocio" },
  at_time: { en: "at", pt: "às", fr: "à", es: "a las" },
  bookings: { en: "Bookings", pt: "Reservas", fr: "Réservations", es: "Reservas" },
  groups: { en: "Groups", pt: "Grupos", fr: "Groupes", es: "Grupos" },
  globalVisaExperts: { en: "Global Visa Experts", pt: "Especialistas em Vistos Globais", fr: "Experts en visas mondiaux", es: "Expertos en Visados Globales" },
  portugal: { en: "Portugal", pt: "Portugal", fr: "Portugal", es: "Portugal" },
  mockBusinessBio: { en: "A verified immigration and education consultancy dedicated to your success.", pt: "Uma assessoria de imigração e educação verificada e dedicada ao seu sucesso.", fr: "Un cabinet de conseil en immigration et éducation dédié à votre succès.", es: "Una consultoría de inmigración y educación verificada dedicada a tu éxito." },
  // Adding more from the recovered file...
  startingSystem: { en: "Starting System...", pt: "Iniciando Sistema...", fr: "Démarrage du système...", es: "Iniciando Sistema..." },
  pricingFlexibilityDesc: { en: 'Define specific prices for each service. The currency is configured individually for each item, allowing total flexibility for national and international fees.', pt: 'Defina preços específicos para cada serviço. A moeda é configurada individualmente para cada item, permitindo flexibilidade total para taxas nacionais e internacionais.', fr: 'Définissez des prix spécifiques pour chaque service.', es: 'Define precios específicos para cada servicio. La moneda se configura individualmente para cada artículo, permitiendo total flexibilidad para tarifas nacionales e internacionales.' },
  generalRequest: { en: 'General Request', pt: 'Solicitação Geral', fr: 'Demande générale', es: 'Solicitud General' },
  servicesSelected: { en: 'services selected', pt: 'serviços selecionados', fr: 'services sélectionnés', es: 'servicios seleccionados' },
  baseService: { en: 'Base Service', pt: 'Serviço Base', fr: 'Service de base', es: 'Servicio Base' },
  strategicProposal: { en: 'STRATEGIC PROPOSAL', pt: 'PROPOSTA ESTRATÉGICA', fr: 'PROPOSITION STRATÉGIQUE', es: 'PROPUESTA ESTRATÉGICA' },
  identifiedApplicant: { en: 'IDENTIFIED APPLICANT', pt: 'REQUERENTE IDENTIFICADO', fr: 'DEMANDEUR IDENTIFIÉ', es: 'SOLICITANTE IDENTIFICADO' },
  unidentifiedAccount: { en: 'UNIDENTIFIED ACCOUNT', pt: 'CONTA NÃO IDENTIFICADA', fr: 'COMPTE NON IDENTIFIÉ', es: 'CUENTA NO IDENTIFICADA' },
  plan: { en: 'Plan', pt: 'Plano', fr: 'Plan', es: 'Plan' },
  cancelOrder: { en: 'CANCEL ORDER', pt: 'CANCELAR PEDIDO', fr: 'ANNULER LA COMMANDE', es: 'CANCELAR PEDIDO' },
  confirmAndSendOrder: { en: 'CONFIRM AND SEND ORDER', pt: 'CONFIRMAR E ENVIAR PEDIDO', fr: 'CONFIRMER ET ENVOYER LA COMMANDE', es: 'CONFIRMAR Y ENVIAR PEDIDO' },
  buildYourPackage: { en: 'Build Your Custom Package', pt: 'Monte Seu Pacote Personalizado', fr: 'Créez votre forfait personnalisé', es: 'Crea Tu Paquete Personalizado' },
  selectServicesDesc: { en: 'Select and combine the services you need to create a unique proposal.', pt: 'Selecione e combine os serviços que necessita para criar uma proposta única.', fr: 'Sélectionnez et combinez les services dont vous avez besoin pour créer une proposition unique.', es: 'Selecciona y combina los servicios que necesitas para crear una propuesta única.' },
  strategicHelp: { en: 'Strategic Help', pt: 'Ajuda Estratégica', fr: 'Aide stratégique', es: 'Ayuda Estratégica' },
  normalFlow: { en: 'Normal Flow', pt: 'Fluxo Normal', fr: 'Flux normal', es: 'Flujo Normal' },
  highPriority: { en: 'High Priority', pt: 'Alta Prioridade', fr: 'Haute priorité', es: 'Alta Prioridad' },
  deadline: { en: 'Deadline', pt: 'Prazo', fr: 'Délai', es: 'Plazo' },
  deadlineExample: { en: 'e.g. 30 to 60 business days...', pt: 'Ex: 30 a 60 dias úteis...', fr: 'ex : 30 à 60 jours ouvrables...', es: 'ej: 30 a 60 días hábiles...' },
  deadlineExpectationDesc: { en: 'Inform the real expectation of the process.', pt: 'Informe a real expectativa do processo.', fr: 'Informez de l\'attente réelle du processus.', es: 'Informa la expectativa real del proceso.' },
  noneAddedPressEnter: { en: 'None added. Press Enter to add.', pt: 'Nenhum adicionado. Pressione Enter para adicionar.', fr: 'Aucun ajouté. Appuyez sur Entrée pour ajouter.', es: 'Ninguno agregado. Presiona Enter para agregar.' },
  active: { en: 'Active', pt: 'Ativo', fr: 'Actif', es: 'Activo' },
  focus: { en: 'Focus', pt: 'Foco', fr: 'Focus', es: 'Enfoque' },
  manageProcessSteps: { en: 'Manage Process Steps', pt: 'Gerenciar Etapas do Processo', fr: 'Gérer les étapes du processus', es: 'Gestionar Etapas del Proceso' },
  plans: { en: 'Plans', pt: 'Planos', fr: 'Plans', es: 'Planes' },
  included: { en: 'Included', pt: 'Incluso', fr: 'Inclus', es: 'Incluido' },
  requirementsPlaceholder: { en: 'e.g. Passport valid for 6 months...', pt: 'Ex: Passaporte com 6 meses de validade...', fr: 'Ex : Passeport valide pour 6 mois...', es: 'ej: Pasaporte con vigencia de 6 meses...' },
  addServiceToFeed: { en: 'Add New Service to Feed', pt: 'Adicionar Novo Serviço ao Feed', fr: 'Ajouter um nouveau service au fil', es: 'Agregar Nuevo Servicio al Feed' },
  immutableStructuralPackages: { en: 'Immutable Structural Packages', pt: 'Pacotes Estruturais Imutáveis', fr: 'Forfaits structurels immuables', es: 'Paquetes Estructurales Inmutables' },
  packagesQualityStandardDesc: { en: 'The benefits of these packages are standardized to ensure the quality of the consultancy. You can adjust only the value and currency charged for each service level.', pt: 'Os benefícios destes pacotes são padronizados para garantir a qualidade da assessoria. Você pode ajustar apenas o valor e a moeda cobrados por cada nível de serviço.', fr: 'Les avantages de ces forfaits sont standardisés pour assurer la qualité du conseil. Vous pouvez ajuster uniquement la valeur et la devise facturées pour chaque niveau de service.', es: 'Los beneficios de estos paquetes están estandarizados para garantizar la calidad de la consultoría. Solo puedes ajustar el valor y la moneda cobrados por cada nivel de servicio.' },
  officialImmigrationPlan: { en: 'Official Immigration Plan', pt: 'Plano Oficial de Imigração', fr: 'Plan d\'immigration officiel', es: 'Plan Oficial de Inmigración' },
  configureCurrency: { en: 'Configure Currency', pt: 'Configurar Moeda', fr: 'Configurer la devise', es: 'Configurar Moneda' },
  adjustPriceFees: { en: 'Adjust Price (Fees)', pt: 'Ajustar Preço (Honorários)', fr: 'Ajuster le prix (honoraires)', es: 'Ajustar Precio (Honorarios)' },
  chatSafetyWarning: { en: 'Safety Warning: Please do not send photos or sensitive content in this chat. For image sharing, use email or other external platforms for your safety and to avoid abuse.', pt: 'Aviso de Segurança: Por favor, não envie fotos ou conteúdo sensível neste chat. Para partilha de imagens, utilize o e-mail ou outras plataformas externas para sua segurança e para evitar abusos.', fr: 'Avertissement de sécurité : Veuillez ne pas enviar de fotos ou de conteúdo sensível neste chat.', es: 'Aviso de Seguridad: Por favor, no envíes fotos ni contenido sensible en este chat. Para compartir imágenes, usa el correo electrónico u otras plataformas externas para tu seguridad y para evitar abusos.' },
  stamp: { en: "Stamp", pt: "Carimbar", fr: "Tamponner", es: "Sellar" },
  bookConsultation: { en: "Book Consultation", pt: "Marcar Consulta", fr: "Réserver une consultation", es: "Reservar Consulta" },
  viewFullMenu: { en: "VIEW FULL MENU", pt: "VER MENU COMPLETO", fr: "VOIR LE MENU COMPLET", es: "VER MENÚ COMPLETO" },
  viewServiceMenu: { en: "View Service Menu", pt: "Ver Menu de Serviços", fr: "Voir le menu des services", es: "Ver Menú de Servicios" },
  viewServices: { en: "View Services", pt: "Ver Serviços", fr: "Voir les services", es: "Ver Servicios" },
  noMenuAvailable: { en: "No Menu Available", pt: "Página sem menu disponível", fr: "Aucun menu disponible", es: "Sin Menú Disponible" },
  noMenuContactInfo: { en: "Click on the business name to view services or contact them.", pt: "Clique no nome da página para ver serviços ou entrar em contacto.", fr: "Cliquez sur le nom de l'entreprise pour voir les services ou les contacter.", es: "Haz clic en el nombre del negocio para ver servicios o contactarlos." },
  editMenu: { en: "Edit Menu", pt: "Editar Menu", fr: "Modifier le menu", es: "Editar Menú" },
  createInteractiveMenu: { en: "Create Interactive Menu", pt: "Criar Menu Interativo", fr: "Créer um menu interactif", es: "Crear Menú Interactivo" },

  // Communities
  exploreCommunities: { en: "Explore Communities", pt: "Explore Comunidades", fr: "Explorez les communautés", es: "Explorar Comunidades" },
  connectPeopleDesc: { en: "Connect with people who share your international goals.", pt: "Conecte-se com pessoas que partilham os seus objetivos internacionais.", fr: "Connectez-vous avec des personnes qui partagent vos objectifs.", es: "Conéctate con personas que comparten tus objetivos internacionales." },
  searchGroups: { en: "Search groups...", pt: "Pesquisar grupos...", fr: "Rechercher des groupes...", es: "Buscar grupos..." },
  myGroups: { en: "My Groups", pt: "Meus Grupos", fr: "Mes groupes", es: "Mis Grupos" },
  trending: { en: "Trending", pt: "Tendências", fr: "Tendances", es: "Tendencias" },
  joinGroup: { en: "Join Group", pt: "Entrar no Grupo", fr: "Rejoindre le groupe", es: "Unirse al Grupo" },
  leaveGroup: { en: "Leave Group", pt: "Sair do Grupo", fr: "Quitter le groupe", es: "Salir del Grupo" },
  seeGroup: { en: "See Group", pt: "Ver Grupo", fr: "Voir le groupe", es: "Ver Grupo" },
  members: { en: "members", pt: "membros", fr: "membres", es: "miembros" },
  membersBase: { en: "members", pt: "membros", fr: "membres", es: "miembros" },

  // Accommodations
  safeAccommodations: { en: "Safe Accommodations", pt: "Alojamento Seguro", fr: "Hébergements sécurisés", es: "Alojamientos Seguros" },
  findHomeDesc: { en: "Find your home away from home with verified hosts.", pt: "Encontre o seu lar longe de casa com anfitriões verificados.", fr: "Trouvez votre foyer loin de chez vous.", es: "Encuentra tu hogar lejos de casa con anfitriones verificados." },
  searchAccommodations: { en: "Location, property type...", pt: "Localização, tipo de imóvel...", fr: "Emplacement, type de propriété...", es: "Ubicación, tipo de propiedad..." },
  sharedRoom: { en: "Shared Room", pt: "Quarto Partilhado", fr: "Chambre partagée", es: "Habitación Compartida" },
  studio: { en: "Studio", pt: "Estúdio / T0", fr: "Studio", es: "Estudio" },
  apartment: { en: "Apartment", pt: "Apartamento", fr: "Appartement", es: "Apartamento" },
  guestHouse: { en: "Guest House", pt: "Residencial", fr: "Maison d'hôtes", es: "Casa de Huéspedes" },
  perMonth: { en: "/ month", pt: "/ mês", fr: "/ mois", es: "/ mes" },
  viewDetails: { en: "View Details", pt: "Ver Detalhes", fr: "Voir les détails", es: "Ver Detalles" },
  contactHost: { en: "Contact Host", pt: "Contactar Anfitrião", fr: "Contacter l'hôte", es: "Contactar Anfitrión" },
  searchingAccommodations: { en: "Searching Accommodations...", pt: "Pesquisando Alojamentos...", fr: "Recherche d'hébergements...", es: "Buscando Alojamientos..." },

  // Scholarships
  globalScholarships: { en: "Global Scholarships", pt: "Bolsas de Estudo Globais", fr: "Bourses d'études mondiales", es: "Becas Globales" },
  fundingEducationDesc: { en: "Funding your international education journey.", pt: "Financiando a sua jornada educativa internacional.", fr: "Financez votre parcours éducatif international.", es: "Financiando tu viaje educativo internacional." },
  searchingOpportunities: { en: "Searching Opportunities...", pt: "Buscando Oportunidades...", fr: "Recherche d'opportunités...", es: "Buscando Oportunidades..." },
  careerOpportunitiesDesc: { en: "Find your next career opportunity abroad.", pt: "Encontre a sua próxima oportunidade de carreira no estrangeiro.", fr: "Trouvez votre prochaine opportunité de carreira à l'étranger.", es: "Encuentra tu próxima oportunidad de carrera en el extranjero." },
  searchScholarships: { en: "Degree, field, country...", pt: "Grau, área, país...", fr: "Diplôme, domaine, pays...", es: "Título, área, país..." },
  fullFunding: { en: "Full Funding", pt: "Financiamento Total", fr: "Financement complet", es: "Financiamiento Total" },
  partialFunding: { en: "Partial Funding", pt: "Financiamento Parcial", fr: "Financement partiel", es: "Financiamiento Parcial" },
  meritBased: { en: "Merit-based", pt: "Baseado em Mérito", fr: "Basé sur le mérite", es: "Basado en Mérito" },
  undergraduate: { en: "Undergraduate", pt: "Graduação", fr: "Premier cycle", es: "Pregrado" },
  masters: { en: "Masters", pt: "Mestrado", fr: "Master", es: "Maestría" },
  phd: { en: "PhD", pt: "Doutoramento", fr: "Doctorat", es: "Doctorado" },
  applyNow: { en: "Apply Now", pt: "Candidatar-se", fr: "Postuler maintenant", es: "Aplicar Ahora" },
  eligibility: { en: "Eligibility", pt: "Elegibilidade", fr: "Éligibilité", es: "Elegibilidad" },

  // Destinations
  exploreDestinations: { en: "Explore Destinations", pt: "Explorar Destinos", fr: "Explorez les destinations", es: "Explorar Destinos" },
  explorationEDX: { en: "IMMIGRATION7 EXPLORATION", pt: "EXPLORAÇÃO IMMIGRATION7", fr: "EXPLORATION IMMIGRATION7", es: "EXPLORACIÓN IMMIGRATION7" },
  destinationCountries: { en: "Destination Countries", pt: "Países de Destino", fr: "Pays de destination", es: "Países de Destino" },
  allContinents: { en: "All Continents", pt: "Todos os Continentes", fr: "Tous les continents", es: "Todos los Continentes" },
  anyCost: { en: "Any Cost", pt: "Qualquer Custo", fr: "N'importe quel coût", es: "Cualquier Costo" },
  popularFirst: { en: "Popular First", pt: "Mais Populares", fr: "Les plus populaires", es: "Más Populares" },
  countriesFound: { en: "countries found", pt: "países encontrados", fr: "pays trouvés", es: "países encontrados" },
  globalDestinations: { en: "Global Destinations", pt: "Destinos Globais", fr: "Destinations mondiales", es: "Destinos Globales" },
  nextChapterDesc: { en: "Your next chapter starts with the right location.", pt: "O seu próximo capítulo começa com a localização certa.", fr: "Votre prochain chapitre commence ici.", es: "Tu próximo capítulo comienza con la ubicación correcta." },
  population: { en: "Population", pt: "População", fr: "Population", es: "Población" },
  language: { en: "Language", pt: "Idioma", fr: "Langue", es: "Idioma" },
  currency: { en: "Currency", pt: "Moeda", fr: "Devise", es: "Moneda" },
  visaRequired: { en: "Visa Required", pt: "Visto Necessário", fr: "Visa requis", es: "Visado Requerido" },
  guides: { en: "Guides", pt: "Guias", fr: "Guides", es: "Guías" },
  localTips: { en: "Local Tips", pt: "Dicas Locais", fr: "Conseils locaux", es: "Consejos Locales" },

  // Jobs
  careersEDX: { en: "IMMIGRATION7 CAREERS", pt: "CARREIRAS IMMIGRATION7", fr: "CARRIÈRES IMMIGRATION7", es: "CARRERAS IMMIGRATION7" },
  jobPortal: { en: "Job Portal", pt: "Portal de Empregos", fr: "Portail d'emploi", es: "Portal de Empleos" },
  internationalJobs: { en: "International Jobs", pt: "Empregos Internacionais", fr: "Emplois internationaux", es: "Empleos Internacionales" },
  postJob: { en: "Post Job", pt: "Publicar Vaga", fr: "Publier une offre de emploi", es: "Publicar Vacante" },
  jobTitle: { en: "Job Title", pt: "Título da Vaga", fr: "Titre du poste", es: "Título del Puesto" },
  jobTitlePlaceholder: { en: "e.g. Senior Software Engineer...", pt: "Ex: Engenheiro de Software Sénior...", fr: "ex : Ingénieur logiciel senior...", es: "ej: Ingeniero de Software Senior..." },
  jobLocationPlaceholder: { en: "City, state or region...", pt: "Cidade, estado ou região...", fr: "Ville, état ou région...", es: "Ciudad, estado o región..." },
  countryPlaceholder: { en: "Country of the vacancy...", pt: "País da vaga...", fr: "Pays du poste...", es: "País de la vacante..." },
  jobDescription: { en: "Job Description", pt: "Descrição da Vaga", fr: "Description du poste", es: "Descripción del Puesto" },
  jobDescPlaceholder: { en: "Detail the requirements, benefits and responsibilities...", pt: "Detalhe os requisitos, benefícios e responsabilidades...", fr: "Détaillez les exigences, les avantages et les responsabilités...", es: "Detalla los requisitos, beneficios y responsabilidades..." },
  publishing: { en: "Publishing...", pt: "Publicando...", fr: "Publication...", es: "Publicando..." },
  publish: { en: "Publish", pt: "Publicar", fr: "Publier", es: "Publicar" },
  launchCareerDesc: { en: "Launch your career on a global scale.", pt: "Lance a sua carreira numa escala global.", fr: "Lancez votre carrière à l'échelle mondiale.", es: "Lanza tu carrera a escala global." },
  searchJobs: { en: "Role, company, city...", pt: "Cargo, empresa, cidade...", fr: "Poste, entreprise, ville...", es: "Puesto, empresa, ciudad..." },
  fullTime: { en: "Full-time", pt: "Tempo Integral", fr: "Temps plein", es: "Tiempo Completo" },
  remote: { en: "Remote", pt: "Remoto", fr: "À distance", es: "Remoto" },
  internship: { en: "Internship", pt: "Estágio", fr: "Stage", es: "Prácticas" },
  contract: { en: "Contract", pt: "Contrato", fr: "Contrat", es: "Contrato" },
  easyApply: { en: "Easy Apply", pt: "Candidatura Rápida", fr: "Postuler facilement", es: "Postulación Rápida" },
  saveJob: { en: "Save Job", pt: "Guardar Vaga", fr: "Enregistrer l'offre", es: "Guardar Vacante" },

  // Specialists
  expertGuidance: { en: "Expert Guidance", pt: "Orientação Especializada", fr: "Conseils d'experts", es: "Orientación Experta" },
  expertsEDX: { en: "IMMIGRATION7 EXPERTS", pt: "ESPECIALISTAS IMMIGRATION7", fr: "EXPERTS IMMIGRATION7", es: "EXPERTOS IMMIGRATION7" },
  internationalSpecialists: { en: "International Specialists", pt: "Especialistas Internacionais", fr: "Spécialistes internacionais", es: "Especialistas Internacionales" },
  searchingSpecialists: { en: "Searching Specialists...", pt: "Buscando Especialistas...", fr: "Recherche de spécialistes...", es: "Buscando Especialistas..." },
  connectSpecialistsDesc: { en: "Connect with certified specialists for your process.", pt: "Conecte-se com especialistas certificados para o seu processo.", fr: "Connectez-vous avec des spécialistes certifiés.", es: "Conéctate con especialistas certificados para tu proceso." },
  immigration: { en: "Immigration", pt: "Imigração", fr: "Immigration", es: "Inmigración" },
  education: { en: "Education", pt: "Educação", fr: "Éducation", es: "Educación" },
  legal: { en: "Legal", pt: "Jurídico", fr: "Juridique", es: "Legal" },
  finance: { en: "Finance", pt: "Finanças", fr: "Finance", es: "Finanzas" },
  available: { en: "Available", pt: "Disponível", fr: "Disponible", es: "Disponible" },
  bookAppointment: { en: "Book Appointment", pt: "Marcar Agendamento", fr: "Prendre rendez-vous", es: "Reservar Cita" },
  sendMessage: { en: "Send Message", pt: "Enviar Mensagem", fr: "Envoyer um message", es: "Enviar Mensaje" },
  stamped: { en: "Stamped", pt: "Carimbado", fr: "Tamponné", es: "Sellado" },
  reviewSubmitted: { en: "Review submitted successfully!", pt: "Avaliação enviada com sucesso!", fr: "Avis envoyé avec succès !", es: "¡Reseña enviada con éxito!" },
  errorSubmittingReview: { en: "Error submitting review", pt: "Erro ao enviar avaliação", fr: "Erreur lors de l'envoi de l'avis", es: "Error al enviar la reseña" },
  errorUpdatingStatus: { en: "Error updating status", pt: "Erro ao atualizar estado", fr: "Erreur lors de la mise à jour du statut", es: "Error al actualizar el estado" },
  profileUpdated: { en: "Profile updated successfully!", pt: "Perfil atualizado com sucesso!", fr: "Profil mis à jour avec succès !", es: "¡Perfil actualizado con éxito!" },
  errorUpdatingProfile: { en: "Error updating profile", pt: "Erro ao atualizar perfil", fr: "Erreur lors de la mise à jour du perfil", es: "Error al actualizar el perfil" },
  menuSaved: { en: "Interactive menu saved successfully!", pt: "Menu interativo salvo com sucesso!", fr: "Menu interactif enregistré avec succès !", es: "¡Menú interactivo guardado con éxito!" },
  errorSavingMenu: { en: "Error saving interactive menu", pt: "Erro ao salvar menu interativo", fr: "Erreur lors de l'enregistrement du menu interactif", es: "Error al guardar el menú interactivo" },
  postCreated: { en: "Post created successfully!", pt: "Publicação criada com sucesso!", fr: "Publication créée avec succès !", es: "¡Publicación creada con éxito!" },
  errorPosting: { en: "Error posting", pt: "Erro ao publicar", fr: "Erreur lors de la publication", es: "Error al publicar" },
  serviceCreated: { en: "Service created successfully!", pt: "Serviço criado com sucesso!", fr: "Service créé avec succès !", es: "¡Servicio creado con éxito!" },
  errorCreatingService: { en: "Error creating service", pt: "Erro ao criar serviço", fr: "Erreur lors de la création du service", es: "Error al crear el servicio" },
  confirmDeleteService: { en: "Are you sure you want to delete this service?", pt: "Tem certeza que deseja apagar este serviço?", fr: "Êtes-vous sûr de vouloir supprimer ce service ?", es: "¿Estás seguro de que deseas eliminar este servicio?" },
  serviceDeleted: { en: "Service deleted successfully", pt: "Serviço apagado com sucesso", fr: "Service supprimé avec succès", es: "Servicio eliminado con éxito" },
  errorDeletingService: { en: "Error deleting service", pt: "Erro ao apagar serviço", fr: "Erreur lors de la suppression du service", es: "Error al eliminar el servicio" },
  activationRequestSent: { en: "Activation request sent successfully!", pt: "Solicitação de ativação enviada com sucesso!", fr: "Demande d'activation envoyée avec succès !", es: "¡Solicitud de activación enviada con éxito!" },
  errorRequestingActivation: { en: "Error requesting activation.", pt: "Erro ao solicitar ativação.", fr: "Erreur lors de la demande d'activation.", es: "Error al solicitar la activación." },
  pageUnavailable: { en: "Page Unavailable", pt: "Página Indisponível", fr: "Page indisponible", es: "Página No Disponible" },
  businessDeactivatedByAdmin: { en: "This page has been deactivated by the administration.", pt: "Esta página foi desativada pela administração.", fr: "Cette page a été désactivée par l'administration.", es: "Esta página ha sido desactivada por la administración." },
  backToSpecialists: { en: "Back to Specialists", pt: "Voltar para Especialistas", fr: "Retour aux spécialistes", es: "Volver a Especialistas" },
  back: { en: "Back", pt: "Voltar", fr: "Retour", es: "Atrás" },
  bookNow: { en: "Book Now", pt: "Reservar Agora", fr: "Réserver maintenant", es: "Reservar Ahora" },
  intro: { en: "About", pt: "Sobre", fr: "À propos", es: "Acerca de" },
  editProfile: { en: "Edit Profile", pt: "Editar Perfil", fr: "Modifier le profil", es: "Editar Perfil" },
  reviewsCount: { en: "reviews", pt: "avaliações", fr: "avis", es: "reseñas" },
  addService: { en: "New Service", pt: "Novo Serviço", fr: "Nouveau Service", es: "Nuevo Servicio" },
  createMenu: { en: "Create Interactive Menu", pt: "Criar Menu Interativo", fr: "Créer un menu interactif", es: "Crear Menú Interactivo" },
  featured: { en: "Featured", pt: "Destaque", fr: "En vedette", es: "Destacado" },
  postPhotoVideo: { en: "Photo/Video", pt: "Foto/Vídeo", fr: "Photo/Vidéo", es: "Foto/Video" },
  posting: { en: "Posting...", pt: "A publicar...", fr: "Publication en cours...", es: "Publicando..." },
  postNow: { en: "Post Now", pt: "Postar Agora", fr: "Publier maintenant", es: "Publicar Ahora" },
  noPostsYet: { en: "No posts yet.", pt: "Ainda não há publicações.", fr: "Pas encore de publications.", es: "Aún no hay publicaciones." },
  deleteService: { en: "Delete Service", pt: "Excluir Serviço", fr: "Supprimer", es: "Eliminar Servicio" },
  contact: { en: "Contact", pt: "Contacto", fr: "Contact", es: "Contacto" },
  appointments: { en: "Appointments", pt: "Agendamentos", fr: "Rendez-vous", es: "Citas" },
  pendingRequests: { en: "Pending Requests", pt: "Pedidos Pendentes", fr: "Demandes en attente", es: "Solicitudes Pendientes" },
  message: { en: "Message", pt: "Mensagem", fr: "Message", es: "Mensaje" },
  confirmedAppointments: { en: "Confirmed Appointments", pt: "Agendamentos Confirmados", fr: "Rendez-vous confirmés", es: "Citas Confirmadas" },
  confirmed: { en: "Confirmed", pt: "Confirmado", fr: "Confirmé", es: "Confirmado" },
  cancel: { en: "Cancel", pt: "Cancelar", fr: "Annuler", es: "Cancelar" },
  noBookingsYet: { en: "No appointments yet.", pt: "Ainda não há agendamentos.", fr: "Pas encore de rendez-vous.", es: "Aún no hay citas." },
  basedOnVerifiedReviews: { en: "Based on verified reviews", pt: "Baseado em avaliações verificadas", fr: "Basé sur des avis vérifiés", es: "Basado en reseñas verificadas" },
  evaluate: { en: "Evaluate", pt: "Avaliar", fr: "Évaluer", es: "Evaluar" },
  user: { en: "User", pt: "Utilizador", fr: "Utilisateur", es: "Usuario" },
  createService: { en: "Create Service", pt: "Criar Serviço", fr: "Créer um service", es: "Crear Servicio" },
  serviceName: { en: "Service Name", pt: "Nome do Serviço", fr: "Nom du service", es: "Nombre del Servicio" },
  serviceNamePlaceholder: { en: "e.g. CPLP Visa Consultation", pt: "ex: Consulta de Visto CPLP", fr: "ex: Consultation visa CPLP", es: "ej: Consulta de Visado CPLP" },
  description: { en: "Description", pt: "Descrição", fr: "Description", es: "Descripción" },
  serviceDescriptionPlaceholder: { en: "Detail all items and services included in this offering...", pt: "Detalhe todos os itens e serviços inclusos neste atendimento...", fr: "Détaillez tous les éléments et services inclus dans cette offre...", es: "Detalla todos los artículos y servicios incluidos en esta oferta..." },
  price: { en: "Price", pt: "Preço", fr: "Prix", es: "Precio" },
  kwanza: { en: "Kwanza", pt: "Kwanza", fr: "Kwanza", es: "Kwanza" },
  dollar: { en: "Dollar", pt: "Dólar", fr: "Dollar", es: "Dólar" },
  euro: { en: "Euro", pt: "Euro", fr: "Euro", es: "Euro" },
  rand: { en: "Rand", pt: "Rand", fr: "Rand", es: "Rand" },
  meticais: { en: "Meticais", pt: "Meticais", fr: "Meticais", es: "Meticales" },
  duration: { en: "Duration", pt: "Duração", fr: "Durée", es: "Duración" },
  availableDays: { en: "Available Days", pt: "Dias Disponíveis", fr: "Jours disponibles", es: "Días Disponibles" },
  availableHours: { en: "Available Hours", pt: "Horas Disponíveis", fr: "Heures disponibles", es: "Horas Disponibles" },
  typeYourMessage: { en: "Type your message...", pt: "Digite sua mensagem...", fr: "Tapez votre message...", es: "Escribe tu mensaje..." },
  send: { en: "Send", pt: "Enviar", fr: "Envoyer", es: "Enviar" },
  yourRating: { en: "Your Rating", pt: "Sua Avaliação", fr: "Votre note", es: "Tu Calificación" },
  yourComment: { en: "Your Comment", pt: "Seu Comentário", fr: "Votre commentaire", es: "Tu Comentario" },
  reviewPlaceholder: { en: "Write about your experience...", pt: "Escreva sobre sua experiência...", fr: "Écrivez sur votre expérience...", es: "Escribe sobre tu experiencia..." },
  submit: { en: "Submit", pt: "Enviar", fr: "Envoyer", es: "Enviar" },
  editBusinessProfile: { en: "Edit Business Profile", pt: "Editar Perfil de Negócio", fr: "Modifier le perfil d'entreprise", es: "Editar Perfil de Negocio" },
  businessNameLabel: { en: "Business Name", pt: "Nome do Negócio", fr: "Nom de l'entreprise", es: "Nombre del Negocio" },
  continent: { en: "Continent", pt: "Continente", fr: "Continent", es: "Continente" },
  selectContinent: { en: "Select Continent", pt: "Selecionar Continente", fr: "Choisir le continent", es: "Seleccionar Continente" },
  country: { en: "Country", pt: "País", fr: "Pays", es: "País" },
  selectCountry: { en: "Select Country", pt: "Selecionar País", fr: "Choisir le pays", es: "Seleccionar País" },
  businessAddressLabel: { en: "Address", pt: "Endereço", fr: "Adresse", es: "Dirección" },
  businessLogoLabel: { en: "Logo", pt: "Logótipo", fr: "Logo", es: "Logo" },
  businessCoverLabel: { en: "Cover Image", pt: "Imagem de Capa", fr: "Image de couverture", es: "Imagen de Portada" },
  bio: { en: "Bio", pt: "Biografia", fr: "Bio", es: "Biografía" },
  editConfirmationTitle: { en: "Update Business Profile", pt: "Atualizar Perfil de Negócio", fr: "Mettre à jour le profil d'entreprise", es: "Actualizar Perfil de Negocio" },
  editConfirmationDesc: { en: "Your profile will be temporarily deactivated while we review the updates. This can take up to 7 days.", pt: "Seu perfil será desativado temporariamente enquanto revisamos as atualizações. Isso pode levar até 7 dias.", fr: "Votre profil sera temporairement désactivé pendant que nous examinons les mises à jour. Cela peut prendre jusqu'à 7 jours.", es: "Tu perfil se desactivará temporalmente mientras revisamos las actualizaciones. Esto puede tardar hasta 7 días." },
  iAgreeUpdate: { en: "I agree, I want to update", pt: "Concordo, quero atualizar", fr: "Je suis d'accord, je veux mettre à jour", es: "Acepto, quiero actualizar" },
  activationTimeWarning: { en: "Activation can take up to 7 days", pt: "A ativação pode levar até 7 dias", fr: "L'activation peut prendre jusqu'à 7 jours", es: "La activación puede tardar hasta 7 días" },
  activationRejected: { en: "Activation Rejected", pt: "Ativação Rejeitada", fr: "Activation refusée", es: "Activación Rechazada" },
  activationRejectedDesc: { en: "Your activation request has been rejected. Please contact our support team.", pt: "Seu pedido de ativação foi rejeitado. Por favor, entre em contato com nossa equipe de suporte.", fr: "Votre demande d'activation a été refusée. Veuillez contacter notre équipe d'assistance.", es: "Tu solicitud de activación ha sido rechazada. Por favor, contacta a nuestro equipo de soporte." },
  contactSupport: { en: "Contact Support", pt: "Contactar Suporte", fr: "Contacter le support", es: "Contactar Soporte" },
  close: { en: "Close", pt: "Fechar", fr: "Fermer", es: "Cerrar" },
  minutes: { en: "Minutes", pt: "Minutos", fr: "Minutes", es: "Minutos" },
  hours: { en: "Hours", pt: "Horas", fr: "Heures", es: "Horas" },
  days: { en: "Days", pt: "Dias", fr: "Jours", es: "Días" },
  months: { en: "Months", pt: "Meses", fr: "Mois", es: "Meses" },
  monday: { en: "Monday", pt: "Segunda-feira", fr: "Lundi", es: "Lunes" },
  tuesday: { en: "Tuesday", pt: "Terça-feira", fr: "Mardi", es: "Martes" },
  wednesday: { en: "Wednesday", pt: "Quarta-feira", fr: "Mercredi", es: "Miércoles" },
  thursday: { en: "Thursday", pt: "Quinta-feira", fr: "Jeudi", es: "Jueves" },
  friday: { en: "Friday", pt: "Sexta-feira", fr: "Vendredi", es: "Viernes" },
  saturday: { en: "Saturday", pt: "Sábado", fr: "Samedi", es: "Sábado" },
  sunday: { en: "Sunday", pt: "Domingo", fr: "Dimanche", es: "Domingo" },
  loadingProfile: { en: "Loading profile...", pt: "A carregar perfil...", fr: "Chargement du profil...", es: "Cargando perfil..." },
  profileNotFound: { en: "Profile not found", pt: "Perfil não encontrado", fr: "Profil introuvable", es: "Perfil no encontrado" },
  locationLabel: { en: "Location", pt: "Localização", fr: "Localisation", es: "Ubicación" },
  joinedIn: { en: "Joined in", pt: "Entrou em", fr: "Inscrit en", es: "Se unió en" },
  memberSince: { en: "Member since", pt: "Membro desde", fr: "Membre depuis", es: "Miembro desde" },
  registerAsSpecialist: { en: "Register as Specialist", pt: "Registar como Especialista", fr: "S'inscrire comme spécialiste", es: "Registrarse como Especialista" },
  accessBusinessProfile: { en: "Access Business Profile", pt: "Aceder ao Perfil de Negócio", fr: "Accéder au profil d'entreprise", es: "Acceder al Perfil de Negocio" },
  profileRejected: { en: "Profile Rejected", pt: "Perfil Rejeitado", fr: "Profil rejeté", es: "Perfil Rechazado" },
  profileDeactivated: { en: "Profile Deactivated", pt: "Perfil Desativado", fr: "Profil désactivé", es: "Perfil Desactivado" },
  profilePendingApproval: { en: "Pending Approval", pt: "Aguardando Aprovação", fr: "En attente d'approbation", es: "Pendiente de Aprobación" },
  requestActivation: { en: "Request Activation", pt: "Pedir Ativação", fr: "Demander l'activation", es: "Solicitar Activación" },
  activationRequested: { en: "Activation Requested", pt: "Ativação Solicitada", fr: "Activation demandée", es: "Activación Solicitada" },
  userNoPosts: { en: "This user hasn't posted anything yet.", pt: "Este utilizador ainda não publicou nada.", fr: "Cet utilisateur n'a encore rien publié.", es: "Este usuario aún no ha publicado nada." },
  noReservationsYet: { en: "No reservations yet.", pt: "Ainda não há reservas.", fr: "Pas encore de réservations.", es: "Aún no hay reservas." },
  myReservations: { en: "My Reservations", pt: "Minhas Reservas", fr: "Mes réservations", es: "Mis Reservas" },
  visitSite: { en: "Visit Website", pt: "Visitar Website", fr: "Visiter le site", es: "Visitar Sitio Web" },
  sponsored: { en: "Sponsored", pt: "Patrocinado", fr: "Sponsorisé", es: "Patrocinado" },
  adminRole: { en: "ADMIN", pt: "ADMIN", fr: "ADMIN", es: "ADMIN" },
  geminiKeySaved: { en: "Gemini Key Saved", pt: "Chave Gemini Guardada", fr: "Clé Gemini enregistrée", es: "Clave Gemini Guardada" },
  confirmDeleteBooking: { en: "Are you sure you want to delete this booking?", pt: "Tem certeza que deseja apagar esta reserva?", fr: "Êtes-vous sûr de vouloir supprimer cette réservation ?", es: "¿Estás seguro de que deseas eliminar esta reserva?" },
  errorUploadingImage: { en: "Error uploading image", pt: "Erro ao carregar imagem", fr: "Erreur lors du téléchargement de l'image", es: "Error al subir la imagen" },
  anonymous: { en: "Anonymous", pt: "Anónimo", fr: "Anonyme", es: "Anónimo" },
  posts: { en: "Posts", pt: "Publicações", fr: "Publications", es: "Publicaciones" },
  mockUserName: { en: "User name", pt: "Nome do utilizador", fr: "Nom d'utilisateur", es: "Nombre de usuario" },
  manageAccountSettings: { en: "Manage your account settings and preferences.", pt: "Gira as definições da sua conta e preferências.", fr: "Gérez les paramètres et les préférences de votre compte.", es: "Gestiona la configuración y preferencias de tu cuenta." },
  specialistSettings: { en: "Specialist Settings", pt: "Definições do Especialista", fr: "Paramètres du spécialiste", es: "Configuración del Especialista" },
  account: { en: "Account", pt: "Conta", fr: "Compte", es: "Cuenta" },
  preferences: { en: "Preferences", pt: "Preferências", fr: "Préférences", es: "Preferencias" },
  profileInfo: { en: "Profile Information", pt: "Informações do Perfil", fr: "Informations sur le profil", es: "Información del Perfil" },
  changePhoto: { en: "Change Photo", pt: "Alterar Foto", fr: "Changer la photo", es: "Cambiar Foto" },
  saving: { en: "Saving...", pt: "A guardar...", fr: "Enregistrement...", es: "Guardando..." },
  profileSavedSuccessfully: { en: "Profile saved successfully!", pt: "Perfil guardado com sucesso!", fr: "Profil enregistré avec succès !", es: "¡Perfil guardado con éxito!" },
  accountSecurity: { en: "Account Security", pt: "Segurança da Conta", fr: "Sécurité du compte", es: "Seguridad de la Cuenta" },
  emailAddress: { en: "Email Address", pt: "Endereço de Email", fr: "Adresse e-mail", es: "Dirección de Correo" },
  verified: { en: "Verified", pt: "Verificado", fr: "Vérifié", es: "Verificado" },
  connectedAccounts: { en: "Connected Accounts", pt: "Contas Conectadas", fr: "Comptes connectés", es: "Cuentas Conectadas" },
  loginViaGoogle: { en: "Login via Google", pt: "Login via Google", fr: "Connexion via Google", es: "Iniciar sesión con Google" },
  dangerZone: { en: "Danger Zone", pt: "Zona de Perigo", fr: "Zone de danger", es: "Zona de Peligro" },
  permanentAccountAction: { en: "These actions are permanent and cannot be undone.", pt: "Estas ações são permanentes e não podem ser desfeitas.", fr: "Ces actions sont permanentes et ne peuvent pas être annulées.", es: "Estas acciones son permanentes y no se pueden deshacer." },
  confirmAccountDeactivation: { en: "Are you sure you want to deactivate your account?", pt: "Tem certeza que deseja desativar a sua conta?", fr: "Êtes-vous sûr de vouloir désactiver votre compte ?", es: "¿Estás seguro de que deseas desactivar tu cuenta?" },
  contactSupportToDeactivate: { en: "Please contact support to deactivate your account.", pt: "Por favor, contacte o suporte para desativar a sua conta.", fr: "Veuillez contacter le support pour désactiver votre compte.", es: "Por favor, contacta a soporte para desactivar tu cuenta." },
  deactivateAccount: { en: "Deactivate Account", pt: "Desativar Conta", fr: "Désactiver le compte", es: "Desactivar Cuenta" },
  emailNotifications: { en: "Email Notifications", pt: "Notificações por Email", fr: "Notifications par e-mail", es: "Notificaciones por Correo" },
  pushNotifications: { en: "Push Notifications", pt: "Notificações Push", fr: "Notifications push", es: "Notificaciones Push" },
  fullName: { en: "Full Name", pt: "Nome Completo", fr: "Nom complet", es: "Nombre Completo" },
  manageAccountSettingsDesc: { en: "Manage your account settings and preferences.", pt: "Gira as definições da sua conta e preferências.", fr: "Gérez les paramètres et les préférences de votre compte.", es: "Gestiona la configuración y preferencias de tu cuenta." },
  avatarRequirements: { en: "JPG, PNG or WebP. Max 5MB.", pt: "JPG, PNG ou WebP. Máx 5MB.", fr: "JPG, PNG ou WebP. Max 5 Mo.", es: "JPG, PNG o WebP. Máx 5MB." },
  delete: { en: "Delete", pt: "Eliminar", fr: "Supprimer", es: "Eliminar" },
  specialistUnavailable: { en: "Specialist currently unavailable", pt: "Especialista indisponível de momento", fr: "Spécialiste actuellement indisponible", es: "Especialista actualmente no disponible" },
  viewOtherSpecialists: { en: "View other specialists", pt: "Ver outros especialistas", fr: "Voir d'autres spécialistes", es: "Ver otros especialistas" },
  messageBusiness: { en: "Message Business", pt: "Mensagem para o Negócio", fr: "Contacter l'entreprise", es: "Mensaje para el Negocio" },
  rejected: { en: "Rejected", pt: "Rejeitado", fr: "Rejeté", es: "Rechazado" },
  pending: { en: "Pending", pt: "Pendente", fr: "En attente", es: "Pendiente" },
  registerBusinessDesc: {
    en: "Register as a specialist and offer your professional services on our platform.",
    pt: "Registe-se como especialista e ofereça os seus serviços profissionais na nossa plataforma.",
    fr: "Inscrivez-vous en tant que spécialiste et proposez vos services professionnels sur notre plateforme.", es: "Regístrate como especialista y ofrece tus servicios profesionales en nuestra plataforma."
  },
  reviewAndSubmit: {
    en: "Review & Submit",
    pt: "Revisão e Envio",
    fr: "Révision et envoi", es: "Revisar y Enviar"
  },
  reviewDetails: {
    en: "Review Details",
    pt: "Rever Detalhes",
    fr: "Détails de l'examen", es: "Revisar Detalles"
  },
  reviewTitle: {
    en: "Review Your Application",
    pt: "Reveja a sua Candidatura",
    fr: "Révisez votre candidature", es: "Revisa tu Solicitud"
  },
  reviewDesc: {
    en: "Please verify all information before completing your registration. You can go back to make changes if necessary.",
    pt: "Por favor, verifique todas as informações antes de concluir o seu registo. Pode voltar atrás para fazer alterações se necessário.",
    fr: "Veuillez vérifier toutes les informations avant de finaliser votre inscription. Vous pouvez revenir en arrière pour apporter des modifications si nécessaire.", es: "Por favor, verifica toda la información antes de completar tu registro. Puedes volver atrás para hacer cambios si es necesario."
  },
  basicInfo: {
    en: "Basic Information",
    pt: "Informações Básicas",
    fr: "Informations de base", es: "Información Básica"
  },
  businessName: {
    en: "Business Name",
    pt: "Nome do Negócio / Nome Profissional",
    fr: "Nom de l'entreprise", es: "Nombre del Negocio / Nombre Profesional"
  },
  selectMultiple: {
    en: "select multiple",
    pt: "selecionar múltiplos",
    fr: "sélectionner plusieurs", es: "seleccionar múltiples"
  },
  aboutBusiness: {
    en: "About Your Business / Professional Bio",
    pt: "Sobre o seu Negócio / Biografia Profissional",
    fr: "À propos de votre entreprise / Bio professionnelle", es: "Sobre Tu Negocio / Biografía Profesional"
  },
  aboutBusinessPlaceholder: {
    en: "Describe your professional background, services, and how you can help migrants...",
    pt: "Descreva a sua experiência profissional, serviços e como pode ajudar os imigrantes...",
    fr: "Décrivez votre parcours professionnel, vos services et comment vous pouvez aider les migrants...", es: "Describe tu experiencia profesional, servicios y cómo puedes ayudar a los migrantes..."
  },
  locationAndContact: {
    en: "Location & Contact Information",
    pt: "Localização e Contacto",
    fr: "Localisation et contact", es: "Ubicación e Información de Contacto"
  },
  fullAddress: {
    en: "Full Address",
    pt: "Endereço Completo",
    fr: "Adresse complète", es: "Dirección Completa"
  },
  emailContact: {
    en: "Contact Email",
    pt: "E-mail de Contacto",
    fr: "E-mail de contact", es: "Correo de Contacto"
  },
  phoneContact: {
    en: "Contact Phone Number",
    pt: "Telefone de Contacto",
    fr: "Téléphone de contact", es: "Teléfono de Contacto"
  },
  visualIdentity: {
    en: "Visual Identity",
    pt: "Identidade Visual",
    fr: "Identité visuelle", es: "Identidad Visual"
  },
  logo: {
    en: "Logo / Professional Avatar",
    pt: "Logótipo / Foto de Perfil",
    fr: "Logo / Photo de profil", es: "Logo / Avatar Profesional"
  },
  coverImage: {
    en: "Cover Image / Banner",
    pt: "Imagem de Capa / Banner",
    fr: "Image de couverture / Bannière", es: "Imagen de Portada / Banner"
  },
  verificationNotice: {
    en: "To ensure the quality of our platform, all specialist profiles go through a review and verification process. Your profile will be analyzed by our administration team before becoming fully visible to the public.",
    pt: "Para garantir a qualidade da nossa plataforma, todos os perfis de especialistas passam por um processo de revisão e verificação. O seu perfil será analisado pela nossa equipa de administração antes de se tornar totalmente visível ao público.",
    fr: "Pour garantir la qualité de notre plateforme, tous les profils de spécialistes passent par un processus d'examen et de vérification. Votre profil sera analysé par notre équipe d'administration avant de devenir pleinement visible au public.", es: "Para garantizar la calidad de nuestra plataforma, todos los perfiles de especialistas pasan por un proceso de revisión y verificación. Tu perfil será analizado por nuestro equipo de administración antes de ser totalmente visible al público."
  },
  completeRegistration: {
    en: "Complete Registration",
    pt: "Concluir Registo",
    fr: "Compléter l'inscription", es: "Completar Registro"
  },
  alreadyHaveBusiness: {
    en: "You already have a registered business profile.",
    pt: "Já tem um perfil de negócio registado.",
    fr: "Vous avez déjà un profil d'entreprise enregistré.", es: "Ya tienes un perfil de negocio registrado."
  },
  maxCategoriesReached: {
    en: "You can select up to 5 categories.",
    pt: "Pode selecionar no máximo 5 categorias.",
    fr: "Vous pouvez sélectionner jusqu'à 5 catégories.", es: "Puedes seleccionar hasta 5 categorías."
  },
  fillAllRequiredFields: {
    en: "Please fill in all required fields.",
    pt: "Por favor, preencha todos os campos obrigatórios.",
    fr: "Veuillez remplir tous les campos obrigatórios.", es: "Por favor, completa todos los campos requeridos."
  },
  businessRegistrationSuccess: {
    en: "Registration submitted successfully! Your profile is pending administrative review.",
    pt: "Registo enviado com sucesso! O seu perfil está pendente de revisão administrativa.",
    fr: "Inscription soumise avec succès ! Votre profil est en attente d'examen administratif.", es: "¡Registro enviado con éxito! Tu perfil está pendiente de revisión administrativa."
  },
  errorRegisteringBusiness: {
    en: "Error registering as a specialist. Please try again.",
    pt: "Erro ao registar-se como especialista. Por favor, tente novamente.",
    fr: "Erreur lors de l'inscription en tant que spécialiste. Veuillez réessayer.", es: "Error al registrarse como especialista. Por favor, inténtalo de nuevo."
  },
  appearance: { en: "Appearance", pt: "Aparência", fr: "Apparence", es: "Apariencia" },
  darkMode: { en: "Dark", pt: "Escuro", fr: "Sombre", es: "Oscuro" },
  lightMode: { en: "Light", pt: "Claro", fr: "Clair", es: "Claro" },
  editSpecialistDesc: {
    en: "Edit your specialist page information.",
    pt: "Edite as informações da sua página de especialista.",
    fr: "Modifiez les informations de votre page spécialiste.", es: "Edita la información de tu página de especialista."
  },
  specialistChangesNotice: {
    en: "Changes will be visible on your public specialist page.",
    pt: "As alterações serão visíveis na sua página pública de especialista.",
    fr: "Les modifications seront visibles sur votre page spécialiste publique.", es: "Los cambios serán visibles en tu página pública de especialista."
  },

  // My Journey Page
  myJourney: { en: "My Journey", pt: "Minha Jornada", fr: "Mon parcours", es: "Mi Viaje" },
  myPurpose: { en: "My Purpose", pt: "Meu Propósito", fr: "Mon but", es: "Mi Propósito" },
  visionMotivation: { en: "Your Vision & Motivation", pt: "Sua Visão e Motivação", fr: "Votre vision et motivation", es: "Tu Visión y Motivación" },
  interviewPrep: { en: "Interview Prep", pt: "Preparação para Entrevista", fr: "Préparation aux entretiens", es: "Preparación para Entrevista" },
  missingDocsAlert: { en: "Missing Documents", pt: "Documentos Faltando", fr: "Documents manquants", es: "Documentos Faltantes" },
  lowBalanceAlert: { en: "Low Balance", pt: "Saldo Baixo", fr: "Solde faible", es: "Saldo Bajo" },
  level1Progress: { en: "Level 1 Progress", pt: "Progresso Nível 1", fr: "Progrès Niveau 1", es: "Progreso Nivel 1" },
  level2Progress: { en: "Level 2 Progress", pt: "Progresso Nível 2", fr: "Progrès Niveau 2", es: "Progreso Nivel 2" },
  goalsObjective: { en: "Goal Type", pt: "Tipo de Objetivo", fr: "Type d'objectif", es: "Tipo de Objetivo" },
  timeExpectation: { en: "Time Expectation", pt: "Expectativa de Tempo", fr: "Délai prévu", es: "Expectativa de Tiempo" },
  daysUntilDeparture: { en: "Days to Departure", pt: "Dias até Partida", fr: "Jours jusqu'au départ", es: "Días para la Partida" },
  departureDate: { en: "Departure Date", pt: "Data de Viagem", fr: "Date de départ", es: "Fecha de Viaje" },
  selectOption: { en: "Select...", pt: "Selecione...", fr: "Choisir...", es: "Seleccionar..." },
  detailedReport: { en: "Detailed Report", pt: "Relato Detalhado", fr: "Rapport détaillé", es: "Informe Detallado" },
  purposePlaceholder: { en: "Write what motivates you to emigrate, your dreams and goals...", pt: "Escreva aqui o que te motiva a emigrar, seus sonhos e objetivos...", fr: "Écrivez ce qui vous motive à émigrer, vos rêves et objectifs...", es: "Escribe qué te motiva a emigrar, tus sueños y objetivos..." },
  setTravelDate: { en: "Set Travel Date", pt: "Definir Data de Viagem", fr: "Définir la date de voyage", es: "Establecer Fecha de Viaje" },
  daysRemaining: { en: "Days remaining", pt: "Dias restantes", fr: "Jours restants", es: "Días restantes" },
  documentsPending: { en: "documents pending", pt: "documentos pendentes", fr: "documents en attente", es: "documentos pendientes" },
  onLevel: { en: "on Level", pt: "no Nível", fr: "au Niveau", es: "en el Nivel" },
  currentBalance: { en: "Current Balance", pt: "Saldo Atual", fr: "Solde actuel", es: "Saldo Actual" },
  addFunds: { en: "Add Funds", pt: "Adicionar Fundos", fr: "Ajouter des fonds", es: "Agregar Fondos" },
  youHave: { en: "You have", pt: "Você tem", fr: "Vous avez", es: "Tienes" },
  levelOne: { en: "Level 1", pt: "Nível 1", fr: "Niveau 1", es: "Nivel 1" },
  levelTwo: { en: "Level 2", pt: "Nível 2", fr: "Niveau 2", es: "Nivel 2" },
  origin: { en: "Origin", pt: "Origem", fr: "Origine", es: "Origen" },
  destination: { en: "Destination", pt: "Destino", fr: "Destination", es: "Destino" },
  allSetForLevel: { en: "All set for", pt: "Tudo pronto para", fr: "Tout est prêt pour", es: "Todo listo para" },
  backToLevel: { en: "Back to", pt: "Voltar para", fr: "Retour à", es: "Volver a" },
  didNotUpload: { en: "You haven't uploaded", pt: "Você ainda não enviou", fr: "Vous n'avez pas envoyé", es: "Aún no has subido" },
  mandatoryDocuments: { en: "mandatory documents for", pt: "documentos obrigatórios para", fr: "documents obligatoires pour", es: "documentos obligatorios para" },
  allSetForLevel1: { en: "All set for Level 1?", pt: "Tudo pronto para o Nível 1?", fr: "Tout est prêt pour le Niveau 1 ?", es: "¿Todo listo para el Nivel 1?" },
  docsApprovedCanStart: { en: "Once all your documents are approved by our AI, you'll be able to officially start your process.", pt: "Assim que todos os seus documentos forem aprovados pela nossa IA, você poderá dar entrada oficialmente no seu processo.", fr: "Une fois tous vos documents approuvés par notre IA, vous pourrez oficialmente démarrer votre processus.", es: "Una vez que todos tus documentos sean aprobados por nuestra IA, podrás iniciar oficialmente tu proceso." },
  documentsMissing: { en: "Missing Documents", pt: "Documentos em falta", fr: "Documents manquants", es: "Documentos Faltantes" },

  // --- AI credits ---
  aiCredits: { en: "AI Credits", pt: "Créditos de IA", fr: "Crédits IA", es: "Créditos de IA" },
  creditsPageSubtitle: { en: "Manage your balance, buy credits and track your AI usage.", pt: "Gere o teu saldo, compra créditos e acompanha o teu uso de IA.", fr: "Gérez votre solde, achetez des crédits et suivez votre utilisation de l'IA.", es: "Gestiona tu saldo, compra créditos y controla tu uso de IA." },
  currentBalanceLabel: { en: "Current balance", pt: "Saldo atual", fr: "Solde actuel", es: "Saldo actual" },
  creditsUnit: { en: "credits", pt: "créditos", fr: "crédits", es: "créditos" },
  totalPurchased: { en: "Total purchased", pt: "Total comprado", fr: "Total acheté", es: "Total comprado" },
  totalUsed: { en: "Total used", pt: "Total usado", fr: "Total utilisé", es: "Total usado" },
  buyCredits: { en: "Buy Credits", pt: "Comprar Créditos", fr: "Acheter des crédits", es: "Comprar Créditos" },
  buyCreditsDesc: { en: "Pick a pack. Payment is handled securely by Stripe.", pt: "Escolhe um pacote. O pagamento é processado com segurança pela Stripe.", fr: "Choisissez un pack. Le paiement est traité en toute sécurité par Stripe.", es: "Elige un paquete. El pago se procesa de forma segura mediante Stripe." },
  noPackagesAvailable: { en: "No credit packs are available right now.", pt: "Não há pacotes de créditos disponíveis de momento.", fr: "Aucun pack de crédits n'est disponible pour le moment.", es: "No hay paquetes de créditos disponibles en este momento." },
  buyNow: { en: "Buy now", pt: "Comprar agora", fr: "Acheter", es: "Comprar ahora" },
  creditsCosts: { en: "What each action costs", pt: "Quanto custa cada ação", fr: "Coût de chaque action", es: "Cuánto cuesta cada acción" },
  usageHistory: { en: "Usage history", pt: "Histórico de uso", fr: "Historique d'utilisation", es: "Historial de uso" },
  purchaseHistory: { en: "Purchase history", pt: "Histórico de compras", fr: "Historique des achats", es: "Historial de compras" },
  noTransactionsYet: { en: "No activity yet.", pt: "Ainda sem atividade.", fr: "Aucune activité pour l'instant.", es: "Sin actividad todavía." },
  noPurchasesYet: { en: "No purchases yet.", pt: "Ainda sem compras.", fr: "Aucun achat pour l'instant.", es: "Sin compras todavía." },
  creditsTxPurchase: { en: "Credit purchase", pt: "Compra de créditos", fr: "Achat de crédits", es: "Compra de créditos" },
  creditsTxRefund: { en: "Refund", pt: "Reembolso", fr: "Remboursement", es: "Reembolso" },
  creditsTxAdminGrant: { en: "Credits granted by admin", pt: "Créditos atribuídos pelo admin", fr: "Crédits accordés par l'admin", es: "Créditos otorgados por el admin" },
  creditsTxAdminAdjustment: { en: "Admin adjustment", pt: "Ajuste do admin", fr: "Ajustement admin", es: "Ajuste del admin" },
  creditsTxChat: { en: "AI chat message", pt: "Mensagem de chat de IA", fr: "Message de chat IA", es: "Mensaje de chat de IA" },
  creditsTxGenerate: { en: "AI generation", pt: "Geração de IA", fr: "Génération IA", es: "Generación de IA" },
  creditsTxVision: { en: "Document/photo analysis", pt: "Análise de documento/foto", fr: "Analyse de document/photo", es: "Análisis de documento/foto" },
  creditsTxUsage: { en: "AI usage", pt: "Uso de IA", fr: "Utilisation IA", es: "Uso de IA" },
  featureGlmChat: { en: "AI chat message", pt: "Mensagem de chat de IA", fr: "Message de chat IA", es: "Mensaje de chat de IA" },
  featureGeminiGenerate: { en: "Document generation, interview prep, situation analysis", pt: "Geração de documentos, preparação de entrevista, análise de situação", fr: "Génération de documents, préparation d'entretien, analyse de situation", es: "Generación de documentos, preparación de entrevista, análisis de situación" },
  featureGeminiVision: { en: "Document and photo analysis", pt: "Análise de documentos e fotos", fr: "Analyse de documents et photos", es: "Análisis de documentos y fotos" },
  checkoutProcessing: { en: "Confirming your payment...", pt: "A confirmar o teu pagamento...", fr: "Confirmation de votre paiement...", es: "Confirmando tu pago..." },
  checkoutSuccess: { en: "Payment confirmed! Your credits have been added.", pt: "Pagamento confirmado! Os teus créditos foram adicionados.", fr: "Paiement confirmé ! Vos crédits ont été ajoutés.", es: "¡Pago confirmado! Tus créditos han sido añadidos." },
  checkoutStillProcessing: { en: "Payment received. Your credits will appear shortly.", pt: "Pagamento recebido. Os teus créditos aparecerão em breve.", fr: "Paiement reçu. Vos crédits apparaîtront sous peu.", es: "Pago recibido. Tus créditos aparecerán en breve." },
  checkoutCancelled: { en: "Payment cancelled. No charge was made.", pt: "Pagamento cancelado. Não foi feita nenhuma cobrança.", fr: "Paiement annulé. Aucun frais n'a été prélevé.", es: "Pago cancelado. No se realizó ningún cargo." },
  lowBalanceWarning: { en: "You're running low on AI credits.", pt: "Estás com poucos créditos de IA.", fr: "Vos crédits IA sont presque épuisés.", es: "Te quedan pocos créditos de IA." },
  statusCompleted: { en: "Completed", pt: "Concluído", fr: "Terminé", es: "Completado" },
  statusPending: { en: "Pending", pt: "Pendente", fr: "En attente", es: "Pendiente" },
  statusExpired: { en: "Expired", pt: "Expirado", fr: "Expiré", es: "Expirado" },
  statusFailed: { en: "Failed", pt: "Falhou", fr: "Échoué", es: "Fallido" },
  statusRefunded: { en: "Refunded", pt: "Reembolsado", fr: "Remboursé", es: "Reembolsado" },

  // --- Admin: credits management ---
  adminCreditsTab: { en: "Credits", pt: "Créditos", fr: "Crédits", es: "Créditos" },
  adminCreditsOverview: { en: "Revenue & usage", pt: "Receita e uso", fr: "Revenus et utilisation", es: "Ingresos y uso" },
  adminTotalRevenue: { en: "Total revenue", pt: "Receita total", fr: "Revenu total", es: "Ingresos totales" },
  adminTotalCreditsSold: { en: "Credits sold", pt: "Créditos vendidos", fr: "Crédits vendus", es: "Créditos vendidos" },
  adminTotalCreditsUsed: { en: "Credits used", pt: "Créditos usados", fr: "Crédits utilisés", es: "Créditos usados" },
  adminUserBalances: { en: "User balances", pt: "Saldos dos utilizadores", fr: "Soldes des utilisateurs", es: "Saldos de usuarios" },
  adminAdjustCredits: { en: "Adjust credits", pt: "Ajustar créditos", fr: "Ajuster les crédits", es: "Ajustar créditos" },
  adminAdjustCreditsFor: { en: "Adjust credits for", pt: "Ajustar créditos de", fr: "Ajuster les crédits de", es: "Ajustar créditos de" },
  adminAmountHint: { en: "Positive to grant, negative to remove.", pt: "Positivo para atribuir, negativo para remover.", fr: "Positif pour accorder, négatif pour retirer.", es: "Positivo para otorgar, negativo para quitar." },
  adminReasonRequired: { en: "Reason (required, kept in the audit log)", pt: "Motivo (obrigatório, guardado no registo de auditoria)", fr: "Raison (obligatoire, conservée dans le journal d'audit)", es: "Motivo (obligatorio, guardado en el registro de auditoría)" },
  adminCreditsAdjusted: { en: "Credits adjusted successfully.", pt: "Créditos ajustados com sucesso.", fr: "Crédits ajustés avec succès.", es: "Créditos ajustados con éxito." },
  adminManagePackages: { en: "Credit packs", pt: "Pacotes de créditos", fr: "Packs de crédits", es: "Paquetes de créditos" },
  adminPackagesHint: { en: "Create the Price in your Stripe dashboard first, then paste its ID here.", pt: "Cria primeiro o Price no painel da Stripe e cola aqui o ID.", fr: "Créez d'abord le Price dans votre tableau de bord Stripe, puis collez son ID ici.", es: "Crea primero el Price en tu panel de Stripe y pega aquí su ID." },
  adminManageCosts: { en: "Cost per action", pt: "Custo por ação", fr: "Coût par action", es: "Costo por acción" },
  adminNewPackage: { en: "New pack", pt: "Novo pacote", fr: "Nouveau pack", es: "Nuevo paquete" },
  adminPackageName: { en: "Pack name", pt: "Nome do pacote", fr: "Nom du pack", es: "Nombre del paquete" },
  adminCreditsAmount: { en: "Credits", pt: "Créditos", fr: "Crédits", es: "Créditos" },
  adminPriceCents: { en: "Price (in cents)", pt: "Preço (em cêntimos)", fr: "Prix (en centimes)", es: "Precio (en céntimos)" },
  adminStripePriceId: { en: "Stripe Price ID", pt: "Stripe Price ID", fr: "ID Stripe Price", es: "ID de Stripe Price" },
  adminActive: { en: "Active", pt: "Ativo", fr: "Actif", es: "Activo" },
  adminInactive: { en: "Inactive", pt: "Inativo", fr: "Inactif", es: "Inactivo" },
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
    return stored && ['en', 'pt', 'fr', 'es'].includes(stored) ? stored : 'en';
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
          if (['en', 'pt', 'fr', 'es'].includes(prefLang)) {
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
