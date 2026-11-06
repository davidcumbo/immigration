/**
 * What each feature of featureDates.ts is, in every language: the /platform page's "What's new" list
 * is drawn from it, newest first, each with its day. Say only what the feature does today.
 */

import { FEATURE_IDS, FEATURE_SINCE } from './featureDates';
import type { FeatureId } from './featureDates';
import { formatPageDate } from './ui';
import type { Lang, Milestone } from './types';

interface FeatureWords { title: string; text: string }

const FEATURES: Readonly<Record<FeatureId, Readonly<Record<Lang, FeatureWords>>>> = {
  documentValidation: {
    pt: { title: 'Documentos validados no chat', text: 'O Panfilo.ai vê sozinho o estado de cada documento carregado, explica como corrigir o que a análise recusou e envia um cartão "Validar" para o que ela aprovou. Validado, o documento fica verde no centro de documentos.' },
    en: { title: 'Documents validated in the chat', text: 'Panfilo.ai sees the state of every uploaded document on its own, explains how to fix what the review refused and sends a "Validate" card for what it approved. Once validated, the document turns green in the document centre.' },
    fr: { title: 'Documents validés dans la conversation', text: 'Panfilo.ai voit seul l\'état de chaque document envoyé, explique comment corriger ce que l\'analyse a refusé et envoie une carte « Valider » pour ce qu\'elle a approuvé. Validé, le document passe au vert dans le centre de documents.' },
    es: { title: 'Documentos validados en el chat', text: 'Panfilo.ai ve por sí solo el estado de cada documento subido, explica cómo corregir lo que el análisis rechazó y envía una tarjeta «Validar» para lo que aprobó. Una vez validado, el documento queda en verde en el centro de documentos.' },
    sw: { title: "Nyaraka zinazothibitishwa kwenye gumzo", text: "Panfilo.ai inaona yenyewe hali ya kila hati iliyopakiwa, inaeleza jinsi ya kurekebisha kile ambacho uchambuzi ulikataa na inatuma kadi ya \"Thibitisha\" kwa kile ilichoidhinisha. Ikishathibitishwa, hati inakuwa ya kijani katika kituo cha nyaraka." },
  },
  relocationPanel: {
    pt: { title: 'Painel de Viagem com o Panfilo.ai', text: 'Tarefas, marcos, orçamento e documentos do processo num só painel. O Panfilo.ai lê o plano real e propõe alterações num cartão que mostra cada campo que escreve; nada muda sem a confirmação do membro.' },
    en: { title: 'Travel Dashboard with Panfilo.ai', text: 'The tasks, milestones, budget and documents of the process in one dashboard. Panfilo.ai reads the real plan and proposes changes on a card that shows every field it writes; nothing changes without the member\'s confirmation.' },
    fr: { title: 'Tableau de voyage avec Panfilo.ai', text: 'Les tâches, étapes, budget et documents de la démarche dans un seul tableau. Panfilo.ai lit le vrai plan et propose des changements sur une carte qui montre chaque champ écrit ; rien ne change sans la confirmation du membre.' },
    es: { title: 'Panel de Viaje con Panfilo.ai', text: 'Las tareas, hitos, presupuesto y documentos del proceso en un solo panel. Panfilo.ai lee el plan real y propone cambios en una tarjeta que muestra cada campo que escribe; nada cambia sin la confirmación del miembro.' },
    sw: { title: "Dashibodi ya Safari pamoja na Panfilo.ai", text: "Kazi, hatua muhimu, bajeti na nyaraka za mchakato katika dashibodi moja. Panfilo.ai inasoma mpango halisi na kupendekeza mabadiliko kwenye kadi inayoonyesha kila sehemu inayoandika; hakuna kinachobadilika bila uthibitisho wa mwanachama." },
  },
  videoMentoring: {
    pt: { title: 'Sessões por vídeo na plataforma', text: 'Consultas e mentorias por videochamada dentro da HIMMIH TRIP, com a sala aberta só à hora marcada e só para as duas pessoas da marcação.' },
    en: { title: 'Video sessions on the platform', text: 'Consultations and mentoring by video call inside HIMMIH TRIP, with the room open only at the booked time and only to the two people in the booking.' },
    fr: { title: 'Séances vidéo sur la plateforme', text: 'Consultations et mentorat par appel vidéo dans HIMMIH TRIP, avec la salle ouverte seulement à l\'heure réservée et seulement aux deux personnes de la réservation.' },
    es: { title: 'Sesiones por vídeo en la plataforma', text: 'Consultas y mentorías por videollamada dentro de HIMMIH TRIP, con la sala abierta solo a la hora reservada y solo para las dos personas de la reserva.' },
    sw: { title: "Vipindi vya video kwenye jukwaa", text: "Mashauriano na ushauri kwa simu ya video ndani ya HIMMIH TRIP, chumba kikiwa wazi tu wakati uliowekwa na kwa watu wawili wa nafasi hiyo pekee." },
  },
  servicesBooking: {
    pt: { title: 'Serviços e marcações dos especialistas', text: 'Cada especialista publica os seus serviços, a duração, o preço e o horário. O membro marca num dos horários livres reais, e a marcação fica nas suas reservas.' },
    en: { title: 'Specialists\' services and bookings', text: 'Each specialist publishes their services, length, price and schedule. The member books one of the real free times, and the booking appears in their bookings.' },
    fr: { title: 'Services et réservations des spécialistes', text: 'Chaque spécialiste publie ses services, leur durée, leur prix et ses horaires. Le membre réserve un des vrais créneaux libres, et la réservation apparaît dans ses réservations.' },
    es: { title: 'Servicios y reservas de los especialistas', text: 'Cada especialista publica sus servicios, la duración, el precio y el horario. El miembro reserva uno de los horarios libres reales, y la reserva aparece en sus reservas.' },
    sw: { title: "Huduma na nafasi za wataalamu", text: "Kila mtaalamu anachapisha huduma zake, muda, bei na ratiba. Mwanachama anaweka nafasi katika mojawapo ya nyakati halisi zilizo wazi, na nafasi hiyo inaonekana katika nafasi alizoweka." },
  },
  buyForOrganizations: {
    pt: { title: 'HIMMIH Buy das organizações', text: 'As organizações vendem os seus produtos no HIMMIH Buy, com página de produto e carrinho, a partir da sua conta HIMMIH Business.' },
    en: { title: 'HIMMIH Buy for organizations', text: 'Organizations sell their products on HIMMIH Buy, with a product page and a cart, from their HIMMIH Business account.' },
    fr: { title: 'HIMMIH Buy des organisations', text: 'Les organisations vendent leurs produits sur HIMMIH Buy, avec une page produit et un panier, depuis leur compte HIMMIH Business.' },
    es: { title: 'HIMMIH Buy de las organizaciones', text: 'Las organizaciones venden sus productos en HIMMIH Buy, con página de producto y carrito, desde su cuenta HIMMIH Business.' },
    sw: { title: "HIMMIH Buy kwa mashirika", text: "Mashirika yanauza bidhaa zao kwenye HIMMIH Buy, yakiwa na ukurasa wa bidhaa na kikapu, kutoka kwenye akaunti yao ya HIMMIH Business." },
  },
  groupsByCountry: {
    pt: { title: 'Grupos ligados aos países', text: 'Cada grupo de comunidade fica ligado ao país de origem e ao país de destino, para cada pessoa encontrar quem faz o mesmo caminho.' },
    en: { title: 'Groups linked to countries', text: 'Every community group is linked to its country of origin and its destination country, so each person finds those on the same path.' },
    fr: { title: 'Groupes liés aux pays', text: 'Chaque groupe de communauté est lié à son pays d\'origine et à son pays de destination, pour que chacun trouve ceux qui font le même chemin.' },
    es: { title: 'Grupos vinculados a los países', text: 'Cada grupo de la comunidad queda vinculado al país de origen y al país de destino, para que cada persona encuentre a quienes hacen el mismo camino.' },
    sw: { title: "Vikundi vilivyounganishwa na nchi", text: "Kila kikundi cha jumuiya kimeunganishwa na nchi ya asili na nchi ya kwenda, ili kila mtu awapate wale walio katika njia hiyo hiyo." },
  },
  specialistSeal: {
    pt: { title: 'Selo de verificação dos especialistas', text: 'A equipa analisa a identificação, o registo profissional e o website que o especialista submete antes de lhe atribuir o selo.' },
    en: { title: 'Verification seal for specialists', text: 'The team reviews the identification, professional registration and website a specialist submits before granting the seal.' },
    fr: { title: 'Badge de vérification des spécialistes', text: 'L\'équipe examine l\'identification, l\'inscription professionnelle et le site web que le spécialiste soumet avant de lui attribuer le badge.' },
    es: { title: 'Sello de verificación de los especialistas', text: 'El equipo revisa la identificación, el registro profesional y el sitio web que el especialista envía antes de concederle el sello.' },
    sw: { title: "Muhuri wa uthibitishaji wa wataalamu", text: "Timu inakagua kitambulisho, usajili wa kitaaluma na tovuti ambavyo mtaalamu anawasilisha kabla ya kumpa muhuri." },
  },
  talentJobs: {
    pt: { title: 'Empregos HIMMIH Talent', text: 'Vagas publicadas por organizações na própria plataforma, com os requisitos de cada uma, e um perfil profissional para o candidato.' },
    en: { title: 'HIMMIH Talent jobs', text: 'Openings posted by organizations on the platform itself, with the requirements of each, and a professional profile for the candidate.' },
    fr: { title: 'Emplois HIMMIH Talent', text: 'Des offres publiées par des organisations sur la plateforme elle-même, avec les exigences de chacune, et un profil professionnel pour le candidat.' },
    es: { title: 'Empleos HIMMIH Talent', text: 'Vacantes publicadas por organizaciones en la propia plataforma, con los requisitos de cada una, y un perfil profesional para el candidato.' },
    sw: { title: "Nafasi za kazi za HIMMIH Talent", text: "Nafasi zilizochapishwa na mashirika kwenye jukwaa lenyewe, pamoja na mahitaji ya kila moja, na wasifu wa kitaaluma kwa mwombaji." },
  },
};

/** The "What's new" list, newest first: each feature with the day it reached members. */
export function featureNews(lang: Lang): Milestone[] {
  return [...FEATURE_IDS]
    .sort((a, b) => (FEATURE_SINCE[a] < FEATURE_SINCE[b] ? 1 : FEATURE_SINCE[a] > FEATURE_SINCE[b] ? -1 : 0))
    .map((id) => ({ year: formatPageDate(FEATURE_SINCE[id], lang), ...FEATURES[id][lang] }));
}
