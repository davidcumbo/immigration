/**
 * CV types Panfilo.ai can create and suggest: content approaches (how the CV is written)
 * plus the offered visual styles on HIMMIH Talent. Framework-free so the Worker and tests
 * can import it without the app shell.
 */
import { OFFERED_STYLES, type Layout, type Region } from './styles';

export const CV_APPROACHES = [
  {
    id: 'chronological',
    name_en: 'Chronological',
    name_pt: 'Cronológico',
    summary_en: 'Experience newest-first; best when the career path matches the job.',
    summary_pt: 'Experiência da mais recente; ideal quando o percurso encaixa na vaga.',
    when_en: 'Stable career in the same field; most corporate and healthcare roles.',
    when_pt: 'Carreira estável na mesma área; maioria das vagas empresariais e de saúde.',
  },
  {
    id: 'functional',
    name_en: 'Functional (skills-first)',
    name_pt: 'Funcional (competências primeiro)',
    summary_en: 'Leads with skills and achievements; light on dates/employers.',
    summary_pt: 'Começa por competências e resultados; datas/empregadores em segundo plano.',
    when_en: 'Career change, gaps, first job abroad, or skills matter more than titles.',
    when_pt: 'Mudança de área, lacunas, primeiro emprego no estrangeiro, ou as competências pesam mais que os cargos.',
  },
  {
    id: 'combination',
    name_en: 'Combination',
    name_pt: 'Misto',
    summary_en: 'Skills summary on top, then a clear chronological experience list.',
    summary_pt: 'Resumo de competências no topo e depois a experiência em ordem cronológica.',
    when_en: 'Experienced candidates with strong skills and a relevant history.',
    when_pt: 'Candidatos experientes com boas competências e historial relevante.',
  },
  {
    id: 'academic',
    name_en: 'Academic / research',
    name_pt: 'Académico / investigação',
    summary_en: 'Education, publications, teaching and research first.',
    summary_pt: 'Formação, publicações, ensino e investigação em primeiro lugar.',
    when_en: 'University, research, teaching, PhD, scholarships.',
    when_pt: 'Universidade, investigação, ensino, doutoramento, bolsas.',
  },
  {
    id: 'executive',
    name_en: 'Executive brief',
    name_pt: 'Executivo',
    summary_en: 'Short leadership profile: impact, scope, board-ready tone.',
    summary_pt: 'Perfil de liderança curto: impacto, âmbito, tom para direção.',
    when_en: 'Director, manager, founder, C-level, senior leadership.',
    when_pt: 'Direção, gestão, fundador, cargos de topo, liderança sénior.',
  },
] as const;

export type CvApproachId = typeof CV_APPROACHES[number]['id'];

const STYLE_META: Record<string, { name_en: string; name_pt: string; desc_en: string; desc_pt: string; fit_en: string; fit_pt: string }> = {
  af_panfilo: {
    name_en: 'Panfilo', name_pt: 'Panfilo',
    desc_en: 'Kente-weave frame and tribal triangle band.',
    desc_pt: 'Moldura tecida kente e faixa de triângulos tribais.',
    fit_en: 'African markets; stands out with cultural craft — avoid for ultra-formal banks unless the member wants it.',
    fit_pt: 'Mercados africanos; destaca o artesanato cultural — evite em bancos ultra-formais salvo se o membro quiser.',
  },
  af_bekombe: {
    name_en: 'Bekombe', name_pt: 'Bekombe',
    desc_en: 'Tribal triangles in the margins; executive layout.',
    desc_pt: 'Triângulos tribais nas margens; layout executivo.',
    fit_en: 'Leadership and formal roles with an African visual identity.',
    fit_pt: 'Liderança e cargos formais com identidade visual africana.',
  },
  af_cumbo: {
    name_en: 'Cumbo', name_pt: 'Cumbo',
    desc_en: 'Mud-cloth dots, crosses and circles; modern layout.',
    desc_pt: 'Pano de lama com pontos, cruzes e círculos; layout moderno.',
    fit_en: 'Tech, product and creative roles with African roots.',
    fit_pt: 'Tecnologia, produto e criativos com raízes africanas.',
  },
  af_lenvo: {
    name_en: 'Lenvo', name_pt: 'Lenvo',
    desc_en: 'Angolan sona (lusona) sand drawings; minimal layout.',
    desc_pt: 'Desenhos sona (lusona) de Angola; layout minimalista.',
    fit_en: 'Angola/Cabinda and clean professional CVs (health, admin, education).',
    fit_pt: 'Angola/Cabinda e CV limpos (saúde, administração, educação).',
  },
  af_dambo: {
    name_en: 'Dambo', name_pt: 'Dambo',
    desc_en: 'Spirals and rings on a sober margin; minimal.',
    desc_pt: 'Espirais e anéis numa margem sóbria; minimalista.',
    fit_en: 'Quiet professional tone; NGOs, community, careful formal work.',
    fit_pt: 'Tom profissional discreto; ONG, comunidade, trabalho formal sóbrio.',
  },
  af_empunu: {
    name_en: 'Empunú', name_pt: 'Empunú',
    desc_en: 'Sun mandala around the photo; executive.',
    desc_pt: 'Sol-mandala à volta da foto; executivo.',
    fit_en: 'Public-facing leadership and hospitality with African identity.',
    fit_pt: 'Liderança de contacto com o público e hotelaria com identidade africana.',
  },
  af_baoba: {
    name_en: 'Baoba', name_pt: 'Baoba',
    desc_en: 'Baobabs and dunes in the sidebar.',
    desc_pt: 'Imbondeiros e dunas na coluna lateral.',
    fit_en: 'Environment, tourism, culture, African destination roles.',
    fit_pt: 'Ambiente, turismo, cultura, vagas ligadas a destinos africanos.',
  },
  af_kitoko: {
    name_en: 'Kitoko', name_pt: 'Kitoko',
    desc_en: 'Patchwork frame with African symbols.',
    desc_pt: 'Moldura de retalhos com símbolos africanos.',
    fit_en: 'Creative, culture and community roles.',
    fit_pt: 'Criativos, cultura e comunidade.',
  },
  af_nzau: {
    name_en: 'Nzau', name_pt: 'Nzau',
    desc_en: 'Elephants on a savanna wave; executive.',
    desc_pt: 'Elefantes em marcha e sóis; executivo.',
    fit_en: 'Senior roles wanting a strong African signature.',
    fit_pt: 'Cargos sénior com assinatura africana forte.',
  },
  af_bakama: {
    name_en: 'Bakama', name_pt: 'Bakama',
    desc_en: 'Mask, eye and sun band; modern.',
    desc_pt: 'Faixa de máscaras, olhos e sóis; moderno.',
    fit_en: 'Arts, media and cultural entrepreneurship.',
    fit_pt: 'Artes, média e empreendedorismo cultural.',
  },
  eu_classic: {
    name_en: 'European', name_pt: 'Europeu',
    desc_en: 'Left column titles — common EU CV pattern.',
    desc_pt: 'Títulos numa coluna à esquerda — padrão europeu.',
    fit_en: 'EU employers (Portugal, France, Spain, Germany, Benelux…).',
    fit_pt: 'Empregadores na UE (Portugal, França, Espanha, Alemanha, Benelux…).',
  },
  eu_swiss: {
    name_en: 'Swiss', name_pt: 'Suíço',
    desc_en: 'Precise date column and grid.',
    desc_pt: 'Coluna de datas e grelha precisa.',
    fit_en: 'Switzerland, finance, engineering, formal EU corporate.',
    fit_pt: 'Suíça, finanças, engenharia, corporativo europeu formal.',
  },
  ca_classic: {
    name_en: 'Canada Classic', name_pt: 'Canadá Clássico',
    desc_en: 'Strong top rule and clean sections.',
    desc_pt: 'Linha forte no topo e secções limpas.',
    fit_en: 'Canadian employers and immigration-to-Canada job tracks.',
    fit_pt: 'Empregadores canadianos e vias de emprego para o Canadá.',
  },
  us_modern: {
    name_en: 'US Modern', name_pt: 'EUA Moderno',
    desc_en: 'Coloured name and strong rule.',
    desc_pt: 'Nome a cor e linha forte.',
    fit_en: 'US and many Americas tech/business roles.',
    fit_pt: 'EUA e muitas vagas de negócios/tecnologia nas Américas.',
  },
  classic_sidebar: {
    name_en: 'Classic (HIMMIH)', name_pt: 'Clássico (HIMMIH)',
    desc_en: 'Default HIMMIH sidebar with contacts and skills.',
    desc_pt: 'Coluna lateral HIMMIH com contactos e competências.',
    fit_en: 'Safe default when the destination is mixed or unclear.',
    fit_pt: 'Predefinição segura quando o destino é misto ou pouco claro.',
  },
};

const AFRICA_CC = new Set([
  'AO', 'CD', 'CG', 'CM', 'CI', 'SN', 'ML', 'BF', 'NE', 'GN', 'GW', 'CV', 'ST', 'GQ', 'GA',
  'NG', 'GH', 'BJ', 'TG', 'LR', 'SL', 'GM', 'MR', 'KE', 'TZ', 'UG', 'RW', 'BI', 'ET', 'ER',
  'SO', 'DJ', 'SS', 'SD', 'EG', 'LY', 'TN', 'DZ', 'MA', 'EH', 'ZA', 'NA', 'BW', 'ZW', 'ZM',
  'MW', 'MZ', 'MG', 'MU', 'SC', 'LS', 'SZ',
]);
const EUROPE_CC = new Set([
  'PT', 'ES', 'FR', 'DE', 'IT', 'BE', 'NL', 'LU', 'AT', 'CH', 'IE', 'GB', 'UK', 'SE', 'NO',
  'DK', 'FI', 'PL', 'CZ', 'SK', 'HU', 'RO', 'BG', 'HR', 'SI', 'GR', 'CY', 'MT', 'EE', 'LV',
  'LT', 'IS', 'LI',
]);

export type JobHint = {
  title?: string | null;
  country_code?: string | null;
  city?: string | null;
  employment_type?: string | null;
  workplace?: string | null;
  skills?: string[] | null;
  description?: string | null;
  min_education?: string | null;
};

function textBlob(job: JobHint): string {
  return [
    job.title, job.description, job.min_education,
    ...(job.skills ?? []),
  ].filter(Boolean).join(' ').toLowerCase();
}

function pickApproach(job: JobHint | null): { id: CvApproachId; reason_en: string; reason_pt: string } {
  const blob = job ? textBlob(job) : '';
  if (/\b(phd|doutor|doctorat|professor|research|investig|universit|académ|academic|lectur)\b/.test(blob)) {
    return {
      id: 'academic',
      reason_en: 'The vacancy reads as academic or research-led.',
      reason_pt: 'A vaga lê-se como académica ou de investigação.',
    };
  }
  if (/\b(ceo|cto|cfo|director|diretor|directrice|manager|gerente|founder|fundador|head of|chief|vp\b|vice[- ]president)\b/.test(blob)) {
    return {
      id: 'executive',
      reason_en: 'Leadership seniority fits a short executive brief.',
      reason_pt: 'A senioridade de liderança encaixa num CV executivo curto.',
    };
  }
  if (/\b(career change|reconvers|primeira experi|first job|internship|estágio|sem experi|no experience|entry[- ]level)\b/.test(blob)) {
    return {
      id: 'functional',
      reason_en: 'Skills-first helps when titles or history are thin or shifting.',
      reason_pt: 'Competências primeiro ajuda quando o historial ou os cargos são curtos ou em mudança.',
    };
  }
  if (blob.length > 80) {
    return {
      id: 'combination',
      reason_en: 'A skills summary plus chronological experience usually reads best for this opening.',
      reason_pt: 'Um resumo de competências mais a experiência cronológica costuma ler-se melhor nesta vaga.',
    };
  }
  return {
    id: 'chronological',
    reason_en: 'A clear chronological career story matches most open roles.',
    reason_pt: 'Uma carreira cronológica clara encaixa na maioria das vagas.',
  };
}

function layoutPreference(job: JobHint | null): Layout | null {
  const blob = job ? textBlob(job) : '';
  if (/\b(ceo|cto|cfo|director|diretor|manager|gerente|founder|head of|chief)\b/.test(blob)) return 'executive';
  if (/\b(design|creative|criativ|product|produto|marketing|media|média|ux|ui)\b/.test(blob)) return 'modern';
  if (/\b(nurse|enferm|doctor|médic|admin|secretar|contab|account|clerk|recep)\b/.test(blob)) return 'minimal';
  return null;
}

function regionForCountry(code: string | null | undefined): Region | 'mixed' {
  const cc = (code ?? '').trim().toUpperCase();
  if (!cc) return 'mixed';
  if (cc === 'CA') return 'canada';
  if (cc === 'US' || cc === 'MX' || cc === 'BR' || cc === 'AR' || cc === 'CL' || cc === 'CO' || cc === 'PE') return 'america';
  if (AFRICA_CC.has(cc)) return 'africa';
  if (EUROPE_CC.has(cc)) return 'europe';
  return 'mixed';
}

function scoreStyle(id: string, region: Region | 'mixed', preferredLayout: Layout | null, country: string | null): number {
  const style = OFFERED_STYLES.find((row) => row.id === id);
  if (!style) return -100;
  let score = 0;
  if (region !== 'mixed' && style.region === region) score += 40;
  if (region === 'mixed' && style.region === 'himmih') score += 15;
  if (preferredLayout && style.layout === preferredLayout) score += 20;
  if (country === 'AO' && (id === 'af_lenvo' || id === 'af_panfilo')) score += 15;
  if (country === 'CH' && id === 'eu_swiss') score += 25;
  if ((country === 'CA') && id === 'ca_classic') score += 25;
  if ((country === 'US') && id === 'us_modern') score += 25;
  if ((country === 'PT' || country === 'FR' || country === 'ES' || country === 'DE') && id === 'eu_classic') score += 12;
  if (style.region === 'himmih') score += 2; // mild default bias when tied
  return score;
}

export function listCvTypesForModel() {
  const approaches = CV_APPROACHES.map((row) => ({
    id: row.id,
    name_en: row.name_en,
    name_pt: row.name_pt,
    summary_en: row.summary_en,
    summary_pt: row.summary_pt,
    when_en: row.when_en,
    when_pt: row.when_pt,
  }));
  const styles = OFFERED_STYLES.map((style) => {
    const meta = STYLE_META[style.id];
    return {
      id: style.id,
      region: style.region,
      layout: style.layout,
      default_accent: style.accent,
      framed: style.framed === true,
      name_en: meta?.name_en ?? style.id,
      name_pt: meta?.name_pt ?? style.id,
      description_en: meta?.desc_en ?? '',
      description_pt: meta?.desc_pt ?? '',
      fit_en: meta?.fit_en ?? '',
      fit_pt: meta?.fit_pt ?? '',
    };
  });
  return {
    approaches,
    styles,
    accents: ['blue', 'graphite', 'navy', 'teal', 'indigo', 'forest', 'earth'],
    note: 'Suggest one approach and one visual style (template_id + accent) to the member, explain why for the job or goal, then apply them with save_talent_profile after they agree. Only use style ids from this list. Content still comes from the member profile — never invent contacts.',
  };
}

export function suggestCvTypeForJob(job: JobHint | null) {
  const approach = pickApproach(job);
  const country = job?.country_code?.trim().toUpperCase() || null;
  const region = regionForCountry(country);
  const preferredLayout = layoutPreference(job);
  const ranked = OFFERED_STYLES
    .map((style) => ({
      id: style.id,
      accent: style.accent,
      score: scoreStyle(style.id, region, preferredLayout, country),
      meta: STYLE_META[style.id],
      layout: style.layout,
      region: style.region,
    }))
    .sort((a, b) => b.score - a.score);

  const top = ranked.slice(0, 3).map((row) => ({
    template_id: row.id,
    accent: row.accent,
    layout: row.layout,
    region: row.region,
    name_en: row.meta?.name_en ?? row.id,
    name_pt: row.meta?.name_pt ?? row.id,
    why_en: row.meta?.fit_en ?? '',
    why_pt: row.meta?.fit_pt ?? '',
    score: row.score,
  }));

  const primary = top[0]!;
  return {
    approach: {
      id: approach.id,
      reason_en: approach.reason_en,
      reason_pt: approach.reason_pt,
      ...CV_APPROACHES.find((row) => row.id === approach.id),
    },
    recommended: {
      template_id: primary.template_id,
      accent: primary.accent,
      name_en: primary.name_en,
      name_pt: primary.name_pt,
    },
    alternatives: top.slice(1),
    job: job ? {
      title: job.title ?? null,
      country_code: country,
      region_hint: region,
    } : null,
    note: 'Present the recommended approach and style to the member in their language, offer one alternative if useful, then set template_id and accent on save_talent_profile only after they agree. Structure headline/summary/skills according to the approach.',
  };
}
