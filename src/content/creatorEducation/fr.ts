/**
 * Creator education — one language pack (lazy-loaded on the page).
 * Keep packs separate so a weak network only downloads the delivery language.
 */
import {
  SERVICE_CREATE_MIN_COMPANIONS,
  SPECIALIST_MIN_COMPANIONS,
} from '../../lib/specialistCompanions';
import type { CreatorEducationGuide } from './types';
import { buildSections } from './shared';

const COMPANIONS_SPECIALIST = SPECIALIST_MIN_COMPANIONS;
const COMPANIONS_SERVICES = SERVICE_CREATE_MIN_COMPANIONS;

export const guide: CreatorEducationGuide = {
  title: 'Formation créateur',
  heroTitle: 'Formation pour les CRÉATEURS DE HIMMIH TRIP.',
  seoDescription: 'Formation pour créateurs HIMMIH TRIP : compagnons, chats de communauté, rendez-vous, services, engagement, recommandations d’articles, vidéos YouTube et règles — guide clair pour spécialistes.',
  intro: 'Guide pratique du tableau de bord spécialiste : **compagnons**, **rendez-vous**, **services**, **horaires**, **mentorat**, **engagement**, **recommandations d’articles**, **vidéos YouTube** et règles. Écrit pour les débutants — lecture claire, étapes concrètes, sans jargon inutile.',
  themeLabel: 'Thème',
  searchPlaceholder: 'Rechercher dans la formation…',
  filterThemes: 'Thèmes de la formation',
  filterAll: 'Tous les thèmes',
  emptySearch: 'Aucun thème ne correspond à la recherche. Essaie d’autres mots ou efface le filtre.',
  ctaPanfilo: 'Ouvrir la page Panfilo.ai',
  ctaBusiness: 'Ouvrir HIMMIH Business',
  ctaAds: 'Ouvrir HIMMIH Ads',
  ctaServices: 'Aller aux Services',
  ctaSchedule: 'Aller aux Horaires',
  sections: buildSections([
    {
      heading: 'Par où commencer',
      quote: 'D’abord la **confiance** du profil ; ensuite le rythme de publication ; la monétisation seulement après.',
      paragraphs: [
        'Le tableau de bord rassemble le quotidien d’un spécialiste : publier, répondre, recevoir des **rendez-vous** et voir ce qui fonctionne.',
        'Tu n’as pas besoin de tout maîtriser le premier jour. Traite chaque thème comme une courte leçon.',
        'La vue d’ensemble est ta carte : semaine, analyses, communauté, **services** et monétisation.',
        'Si la page n’est pas encore **vérifiée**, priorise une identité vraie, une photo claire et une description honnête.',
      ],
      items: [
        'Vérifie que ta **page spécialiste** est active.',
        'Complète nom, photo et couverture.',
        'Publie régulièrement et réponds clairement.',
        'Bloque 15 minutes par jour pour les **commentaires** et les demandes.',
        'Reviens à ce guide quand tu changes d’étape.',
      ],
    },
    {
      heading: 'Attirer plus de **compagnons**',
      quote: 'Les **compagnons** naissent de la **confiance** et d’une vraie conversation — jamais de raccourcis.',
      paragraphs: [
        `Sur **HIMMIH TRIP**, les « **compagnons** » t’accompagnent. Il en faut au moins ${COMPANIONS_SPECIALIST} pour enregistrer une **page spécialiste**, et ${COMPANIONS_SERVICES} pour créer des **services**.`,
        'La croissance durable vient d’un contenu utile, d’une présence régulière et des réponses aux **commentaires**.',
        'Participe fortement aux **chats de communauté** qui ciblent ton public : réponds, soutiens et montre ton travail avec respect. Tu gagnes de la **confiance**, tu crées de la **sécurité** et tu ajoutes des **compagnons** — ainsi n’importe qui peut demander tes **services** facilement.',
        'Qui se sent entendu t’accompagne plus facilement.',
        'Partage ta page publique et ton travail. Ne demande jamais de données sensibles en échange d’un suivi.',
      ],
      items: [
        'Choisis les **chats de communauté** de ton public et sois présent chaque jour avec des réponses utiles.',
        'Publie des posts et **Shorts** qui répondent à de vraies questions.',
        'Réponds aux **commentaires** de cette semaine.',
        'Garde un rythme d’histoires et de publications.',
        'Explique dans le profil l’aide que tu donnes — et ce que tu ne fais pas.',
        'Évite les artifices : des chiffres gonflés détruisent la **confiance**.',
      ],
      alerts: [
        'Évite autant que possible de donner une **mauvaise impression** ou de la **méfiance**. Les membres peuvent te **signaler** et cela nuit à ton compte. Dans les cas graves — **harcèlement**, abus de **services** ou **menaces** — tu peux être localisé et **répondre pénalement**. **HIMMIH** a le contrôle de tout. Le meilleur chemin est de travailler, soutenir et générer des **revenus** — c’est ce qui compte.',
      ],
    },
    {
      heading: 'Obtenir plus de **rendez-vous**',
      quote: 'Un **rendez-vous** clair (service + prix + créneau) réduit l’hésitation.',
      paragraphs: [
        'Un **rendez-vous** a lieu quand un membre choisit un de tes **services** et un créneau libre.',
        'Plus le titre, la description, la durée, le prix et la disponibilité sont clairs, plus c’est facile de réserver.',
        'Les **rendez-vous** approuvés et terminés sont le signal le plus fort que ton travail aide des personnes réelles.',
        'Répondre lentement aux demandes refroidit la décision.',
      ],
      items: [
        'Crée des **services** faciles à comprendre.',
        'Tiens l’horaire hebdomadaire à jour.',
        'Réponds vite dans l’**Agenda**.',
        'Après la séance, invite poliment un avis.',
        'Si tu dois faire une pause, mets le service en pause.',
      ],
    },
    {
      heading: 'Utiliser la plateforme comme créateur ou spécialiste',
      quote: 'Le créateur publie ; le spécialiste ajoute **services**, **agenda** et responsabilité professionnelle.',
      paragraphs: [
        'Comme créateur tu publies dans le fil, les **Shorts** et les histoires. Comme spécialiste tu ajoutes **services**, **agenda**, **Finances** et **Mode Panfilo.ai** (**page vérifiée**).',
        'Le tableau résume la semaine.',
        'Traite contenu et service comme une seule activité.',
        'Garde des prix honnêtes et stables.',
      ],
      items: [
        'Analyses : vues, **engagement** et **compagnons**.',
        'Contenu : dernière publication et rythme.',
        'Communauté : **commentaires** sans réponse cette semaine.',
        '**Services** et **Agenda** : réservé et en attente.',
        '**Mode Panfilo.ai** : **page vérifiée** uniquement.',
      ],
    },
    {
      heading: '**Services** et **horaires**',
      quote: 'Un calendrier propre vaut mieux que dix **services** confus.',
      paragraphs: [
        'Un service est ce que le membre réserve.',
        'L’horaire est un calendrier hebdomadaire unique partagé par tous tes **services**.',
        `Tu ne peux créer des **services** qu’avec au moins ${COMPANIONS_SERVICES} **compagnons**.`,
        'Définis durée, prix, devise et confirmation automatique ou manuelle.',
      ],
      items: [
        'Écris ce qu’il faut apporter et ce qui n’est pas inclus.',
        'Mets un service en pause pour stopper les nouvelles réservations.',
        'Ne supprime pas un service avec des **rendez-vous** à venir.',
        'Revois l’horaire en début de semaine.',
        'Aligne fuseau et durée sur ta journée réelle.',
      ],
    },
    {
      heading: '**Mentorat** en ligne (chat et vidéo **face à face**)',
      quote: 'La salle vidéo est pour les **rendez-vous** approuvés ; ton accord professionnel reste le tien.',
      paragraphs: [
        'Tu peux aider par message et, quand le service et le **rendez-vous** le permettent, par appel vidéo dans **HIMMIH TRIP**.',
        'La salle vidéo de la plateforme est réservée aux **rendez-vous** vidéo approuvés.',
        'Le paiement se discute entre toi et le membre.',
        'Reste professionnel : jamais de mots de passe ni de codes bancaires hors des flux sûrs.',
      ],
      items: [
        'Explique ce qui est inclus.',
        'Rejoins l’appel seulement si le **rendez-vous** est approuvé.',
        'Si tu ne peux pas venir, préviens tôt et reporte.',
        'Termine par des prochaines étapes écrites.',
        'Ne partage jamais les données d’un client sans besoin et consentement.',
      ],
      alerts: [
        'Dans le mentorat et le chat, évite toute attitude qui crée de la **méfiance**. Les **signalements** touchent le compte ; le **harcèlement**, l’abus de **services** et les **menaces** peuvent avoir des **conséquences pénales** — **HIMMIH** a le contrôle de tout. Concentre-toi sur un bon soutien et des **revenus** issus d’un travail sérieux.',
      ],
    },
    {
      heading: '**Engagement** et l’importance des **commentaires**',
      quote: 'Un commentaire auquel on répond invite à la question suivante — et souvent à un **rendez-vous**.',
      paragraphs: [
        'L’**engagement**, ce sont likes, **commentaires**, partages et vues. Ce n’est pas un concours de vanité.',
        'Répondre multiplie la portée : les gens reviennent vers qui converse.',
        'Dans les **chats de communauté** de ton public, participe fortement et souvent : aide sans pression, explique clairement et montre que l’on peut te faire confiance. Cette présence crée de la **sécurité**, plus de **compagnons** et des demandes de **service** naturelles.',
        'Priorise les **commentaires** sans réponse de cette semaine.',
        'Tu peux inviter à la bonne consultation sans pression.',
      ],
      items: [
        'Réserve du temps chaque jour pour les **commentaires** et les **chats de communauté** de ton public.',
        'Pas d’insultes, de spam ni de données privées de tiers dans les **commentaires** ou les chats.',
        'Si la question est complexe, oriente vers le bon service.',
        'Remercie les retours utiles.',
        'Mesure la qualité : les conversations qui deviennent **rendez-vous** comptent plus.',
      ],
      alerts: [
        'Une mauvaise impression et la méfiance détruisent ton travail. Évite-les autant que possible : les **signalements** nuisent au compte ; le **harcèlement**, l’abus de **services** et les **menaces** peuvent entraîner une **responsabilité pénale** — **HIMMIH** a le contrôle de tout. Travaille, soutiens et génère des **revenus** : c’est ce qui compte.',
      ],
    },
    {
      heading: 'Grandir vite avec des **articles recommandés**',
      quote: 'Chaque **Oui** sur ton article ouvre ton profil, tes posts et Shorts aux compagnons et accompagnés de celui qui t’a recommandé.',
      paragraphs: [
        'Sur tes articles, la plateforme demande en haut et en bas : **« Recommandes-tu ce contenu ? »** avec **Oui** ou **Non**.',
        'Plus de lecteurs disent **Oui**, plus les **compagnons** et **accompagnés** de ces personnes voient tes articles, posts, Shorts et profil dans leurs fils — c’est ainsi que tu montes pour beaucoup de monde, de façon organique.',
        'Les **avis** clients sur ta page **restreignent** cet élan : même avec beaucoup de **Oui**, une moyenne faible coupe la portée. Soigne le service et les avis autant que les publications.',
        'Écris des articles utiles et honnêtes ; la question de recommandation est déjà dans le lecteur. Pas de raccourcis ni d’échanges de votes hors règles.',
      ],
      items: [
        'Publie des articles clairs sur ce que tu aides vraiment.',
        'Réponds aux commentaires de l’article — la conversation amène plus de lectures et plus de **Oui**.',
        'Garde des **avis** clients solides : ils protègent ou limitent les recommandations.',
        'Associe articles, posts, Shorts et **vidéos YouTube** : l’élan social diffuse tout ton contenu.',
        'Lis cette formation et regarde le tableau après chaque article fort.',
      ],
    },
    {
      heading: 'Publier des **vidéos YouTube** et grandir sur deux plateformes',
      quote: 'Relier ton canal au fil est un **différentiel** de **HIMMIH TRIP** : tu élèves les **vues YouTube** tout en grandissant ici. Tu ne trouveras pas ce modèle sur un autre espace social.',
      paragraphs: [
        'Sur **HIMMIH TRIP**, tu n’envoies pas le fichier vidéo : tu publies le **lien** d’une vidéo **YouTube** déjà présente sur ton canal. Les membres la regardent dans le fil ; le contenu reste disponible sur **YouTube**. Tu grandis ainsi sur **deux plateformes** avec un seul effort créatif.',
        'Comment publier : ouvre **Créer une publication**. Dans le compositeur, choisis le type **Vidéo**. Colle le lien obtenu via **Partager** sur **YouTube** et confirme l’aperçu. Écris le **titre** (obligatoire) et, si tu veux, une description. Remplis les **hashtags** et la **phrase de direction** — toutes deux obligatoires, pour que les Paths montrent la vidéo à qui cherche ce thème. Choisis des groupes si utile, puis appuie sur **Publier**. Une fois publiée, une publication vidéo **ne peut pas être modifiée**.',
        'Un contenu utile et bien fait amène beaucoup de **vues YouTube depuis HIMMIH TRIP** : chaque lecture et chaque conversation dans le fil envoient de l’attention vers ton canal. Soigne le titre, la clarté et l’utilité — la **confiance** et les **gains** montent ici et à l’extérieur. **HIMMIH TRIP** est le meilleur endroit pour grandir avec ta **créativité**.',
      ],
      items: [
        'Dans le compositeur, choisis **Vidéo** et colle uniquement des liens **YouTube** valides ; l’aperçu confirme que le lien est correct.',
        'Remplis **titre**, **hashtags** et **phrase de direction** avant de **Publier** — sans cela la plateforme n’accepte pas la vidéo.',
        'Aligne le titre avec ce que la vidéo sur le canal apporte vraiment : la **confiance** traverse les deux plateformes.',
        'Réponds aux **commentaires** dans le fil : la conversation sur **HIMMIH TRIP** renforce aussi ceux qui te suivent sur **YouTube**.',
        'Traite chaque vidéo comme un contenu solide : une qualité stable multiplie les **vues YouTube** qui partent d’ici.',
        'Combine vidéos, posts, Shorts et articles ; regarde le tableau après chaque publication.',
      ],
    },
    {
      heading: 'Règles pour ne pas être **banni** ou **restreint**',
      quote: 'Promets seulement ce que la plateforme et ton éthique te permettent de tenir.',
      paragraphs: [
        'La plateforme protège membres et spécialistes. Les manquements graves peuvent restreindre la page ou bannir le compte.',
        'Ne promets pas de visas, ne te fais pas passer pour une autorité, ne demande pas de paiements cachés dans le chat.',
        'Garde page et contenu véridiques.',
        'Traite les données clients avec soin.',
      ],
      items: [
        'Pas de contenu illégal, de haine, de spam ni de matériel sexuel impliquant des mineurs.',
        'Ne contourne pas blocages, signalements ou décisions de modération.',
        'Si la page est désactivée, lis le message de l’équipe et corrige.',
        'Documente clairement les accords importants.',
        'En cas de doute, choisis l’option la plus transparente.',
      ],
      alerts: [
        'Évite toujours la **mauvaise impression** et la **méfiance** : les membres peuvent **signaler** et nuire à ton compte. Dans les cas graves — **harcèlement**, abus de **services**, **menaces** — tu peux être localisé facilement et **répondre pénalement**. **HIMMIH** a le contrôle de tout. Le mieux est de travailler, soutenir et générer des **revenus** — c’est ce qui compte.',
      ],
    },
    {
      heading: 'Préparer le parcours d’un client avec **Panfilo.ai**',
      quote: 'Tu guides l’humain ; **Panfilo.ai** aide le membre à préparer le parcours en parallèle.',
      paragraphs: [
        'Comme spécialiste tu peux guider le client pendant que le membre prépare son parcours avec **Panfilo.ai**.',
        'Le **Mode Panfilo.ai** laisse **Panfilo.ai** te demander des **propositions**.',
        'Il faut une **page vérifiée** ; tu choisis si tu reçois des demandes.',
        'Réponds avec une proposition claire : périmètre, délai et prix. Jamais de mot de passe ni de paiement dans le chat **Panfilo.ai**.',
      ],
      items: [
        'Ouvre la page **Panfilo.ai** pour voir ce que le membre connaît déjà.',
        'Garde des **propositions** honnêtes.',
        'Le paiement se discute comme pour les autres **rendez-vous**.',
        'Si un ajustement est demandé, réponds clairement.',
        'Utilise le **Mode Panfilo.ai** seulement si tu peux tenir.',
      ],
    },
    {
      heading: '**HIMMIH Business**',
      quote: 'Organisations, équipes et Talent vivent dans Business — avec une connexion dédiée.',
      paragraphs: [
        '**HIMMIH Business** est l’espace des organisations : plans, équipe, Talent, **Panfilo.ai** pour les entreprises et boutique.',
        'Si tu représentes une organisation, tu peux ouvrir Business depuis ici.',
        'La connexion passe par un accès dédié.',
        'Plans et permissions décident ce que l’équipe peut faire.',
      ],
      items: [
        'Utilise le bouton seulement si tu es le bon contact.',
        'Ne mélange pas ta **page spécialiste** personnelle et le compte organisation.',
        'Lis les politiques internes avant de publier des offres.',
        '**Panfilo.ai** pour entreprises dépense l’enveloppe de l’organisation.',
      ],
    },
    {
      heading: 'HIMMIH Ads',
      quote: 'Les annonces élargissent la portée ; les politiques définissent ce qui peut être promu.',
      paragraphs: [
        '**HIMMIH Ads** est le gestionnaire de publicités conforme aux politiques **HIMMIH TRIP**.',
        'Des règles plus strictes s’appliquent aux sujets sensibles.',
        'Pour toucher plus de personnes, ouvre Ads via le bouton ci-dessous.',
        'Une bonne annonce renforce un contenu honnête ; elle ne remplace ni la **confiance** ni les **commentaires**.',
      ],
      items: [
        'Commence avec un objectif clair.',
        'Aligne le créatif sur ce que ton profil offre vraiment.',
        'Surveille les résultats et pause ce qui ne sert pas.',
        'N’utilise jamais les annonces pour des promesses interdites.',
      ],
    },
  ]),
};

export default guide;
