/**
 * Panfilo.ai guide — one language pack (lazy-loaded on the page).
 */
import type { PanfiloGuide } from './types';
import { sections } from './shared';

export const guide: PanfiloGuide = {
  kicker: 'HIMMIH TRIP',
  title: 'PANFILO.ai',
  heroTitle: 'Le profil de **Panfilo.ai** sur HIMMIH TRIP.',
  intro: '**Panfilo.ai** est l’assistant de **HIMMIH TRIP** pour qui prépare un voyage, des études, un travail ou une vie dans un autre pays. Il aide à comprendre le dossier, à ranger ce qui manque et à préparer chaque étape. Il **ne décide pas** d’un visa et **ne remplace** ni un avocat ni une autorité.',
  themeLabel: 'Thème',
  searchPlaceholder: 'Rechercher dans le guide…',
  filterThemes: 'Thèmes du guide',
  filterAll: 'Tous les thèmes',
  emptySearch: 'Aucun thème ne correspond à la recherche. Essaie d’autres mots ou efface le filtre.',
  sections: sections([
    {
      heading: 'Ce que c’est',
      quote: 'Une conversation liée à ton plan — **rien ne change** sans ta confirmation.',
      paragraphs: [
        'C’est une conversation sur ton dossier, reliée à ce qui est déjà sur la plateforme : ton **plan**, tes **documents**, tes tâches et les **services** qui existent sur **HIMMIH TRIP**.',
        'Rien n’est modifié, envoyé ou réservé sans ta confirmation. Quand la réponse a besoin d’une personne, **Panfilo.ai** demande des **propositions** à des spécialistes vérifiés. Le paiement se convient avec le spécialiste. **Panfilo.ai** ne demande ni paiement, ni mot de passe, ni code.',
      ],
    },
    {
      heading: 'Quels problèmes il traite',
      quote: 'Il sert quand le parcours s’arrête parce que la **prochaine étape** n’est pas claire.',
      paragraphs: ['Il sert quand le parcours s’arrête parce que la prochaine étape n’est pas claire.'],
      items: [
        'Tu ne sais pas par où commencer : tu décris la situation et tu obtiens un chemin, un **plan** et la liste de ce qui manque.',
        'Tes **documents** sont éparpillés, ou tu ne sais pas si un fichier convient : tu l’ajoutes et tu reçois une lecture — s’il est acceptable, quoi corriger et ce qui manque encore.',
        'L’entretien t’inquiète : tu t’entraînes à une simulation de visa, de frontière ou de protection, ou tu éclaircis tes questions avant le jour.',
        'Le dossier a besoin d’une personne et aucun service ne correspond : **Panfilo.ai** demande des **propositions**. Tu décides si tu acceptes.',
        'Tu cherches un emploi, un logement, des communautés, des événements ou un spécialiste à partir de ton propre dossier, dans **HIMMIH TRIP**.',
      ],
    },
    {
      heading: 'Comment l’utiliser',
      quote: 'Commence là où tu en es. Tu peux t’arrêter et reprendre — le plan reste dans le **Panneau de voyage**.',
      paragraphs: ['Commence là où tu en es. Tu peux t’arrêter et reprendre plus tard : le plan reste dans le **Panneau de voyage**.'],
      items: [
        'Décris la situation : origine, destination, études, travail, famille ou délais.',
        'Relis le **plan**, les tâches et la liste de **documents**.',
        'Ajoute les fichiers que tu as déjà et lis ce que **Panfilo.ai** en dit.',
        'Entraîne l’entretien, ou demande ce qui n’est pas encore clair.',
        'S’il faut une personne, demande aux spécialistes de répondre par une **proposition**.',
      ],
    },
    {
      heading: 'Comment l’usage est compté',
      quote: 'Le pourcentage à l’écran est la part de la **marge** de session et de semaine déjà utilisée.',
      paragraphs: [
        'Chaque réponse utilise une part de la **marge de la session** et de la **marge de la semaine** de ton plan. Le pourcentage à l’écran est la part de cette marge déjà utilisée.',
        'Une question courte utilise moins qu’une longue conversation, un document ou une longue préparation. La dépense suit la taille de ce que tu as demandé et de ce qui a été répondu.',
        'Avant la réponse, le nécessaire est réservé. À la fin, seul ce qui a été utilisé reste, et le reste revient à la session et à la semaine. Le pourcentage revient au montant réel.',
        'Une session dure quelques heures, puis recommence. La semaine recommence sur le cycle du plan. Quand la marge du plan est finie, les **crédits** supplémentaires sont utilisés. Les documents et les photos ont une marge hebdomadaire à part.',
      ],
    },
    {
      heading: 'Ce qu’il ne fait pas',
      quote: 'Il aide à te préparer — il **ne décide pas** de visas et ne parle pas pour une autorité.',
      paragraphs: [
        'Il n’accorde pas de visas, il ne parle pas au nom d’un consulat et ce n’est pas un conseil juridique. La lecture d’un document aide à te préparer. Ce n’est pas une décision d’une autorité.',
        'Il ne demande pas de payer dans la conversation, ni de mot de passe, ni de code. Une réservation ou une proposition n’avance qu’après ta confirmation.',
      ],
    },
  ], ['what', 'problems', 'how', 'usage', 'limits']),
  start: 'Ouvrir mon parcours',
  credits: 'Voir la marge et les crédits',
};

export default guide;
