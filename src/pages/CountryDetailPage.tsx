import React from 'react';
import { Link, Navigate, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { BadgeCheck, Bookmark, Briefcase, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, ExternalLink, Home, Plus, Route, Share2, Users } from 'lucide-react';
import { useLanguage } from '../lib/LanguageContext';
import { useAuth } from '../lib/AuthContext';
import { applyHeadSeo } from '../lib/pageHead';
import { removeSeoStatic } from '../lib/bootSplash';
import { buildCountryHeadSeo } from '../lib/countryPage';
import { PageHeader } from '../components/ui/PageHeader';
import { hasAppHistory } from '../hooks/useGoBack';
import { countryByCode, geoLanguage } from '../lib/geo/countries';
import {
  CONTINENT_LABEL, capitalName, flagEmoji, countryBlocs, countryFacts, countryGuideText, countryRecommendations, currencyNames,
  fill, joinList, languageNames, officialPortals, subregionName,
} from '../lib/countryGuide';
import { COUNTRY_GUIDES, type CountryGuide } from '../data/countryGuides';
import { guideWord, loadGuideWords, type GuideWords } from '../lib/countryGuideWords';
import { countryCapitalCoverSrc } from '../lib/countryHeroCover';
import { mediaSrc, siteUrl } from '../lib/platform';
import { countryPagePath } from '../lib/countryPaths';
import { safeExternalHref } from '../lib/safeUrl';
import { shareSheet } from '../lib/shareSheet';
import { dismissSavePrompt, promptSaveToCollection } from '../lib/savePrompt';
import { ensureSaved, fetchSavedEntry, unsaveItems } from '../lib/savedCollections';
import { countryTravelPanfiloMessage, panfiloStartState } from '../lib/panfiloLaunch';
import { formatCount } from '../lib/formatCount';
import { queryKeys } from '../lib/queryKeys';
import { sensitiveQueryOptions } from '../lib/queryOptions';
import { fetchCountryVisitors } from '../lib/countryVisitorsClient';
import { CountryCommunity } from '../components/countries/CountryCommunity';
import { CountryVisitors } from '../components/countries/CountryVisitors';
import { CountryMap } from '../components/countries/CountryMap';
import { DestinosGlobe } from '../components/countries/DestinosGlobe';
import { CountryFlag } from '../components/ui/CountryFlag';
import { SHEET_FREE_OVERVIEW_VH } from '../lib/destinosGlobeCamera';
import {
  SHEET_MINI_VH,
  SHEET_PEEK_VH,
  settleDestinosSheet,
  sheetOffsetPx,
  type DestinosSheetSnap,
} from '../lib/destinosGlobeSheet';
import '../components/ui/listRows.css';
import './countryDetail.css';

const HERO_PULL_MAX = 200;
const HERO_PULL_OPEN = 72;

type GlobeSheetSnap = DestinosSheetSnap;

/**
 * A country's own page (the owner, 2026-10-29: "os detalhes dos países deve ser dentro duma página
 * própria e organizada"), at `/countries/:id` — the ISO code in either case (old links used `pt`).
 *
 * Organized as a reference page: the country's header with its four quick facts, an index of the
 * sections, then the sections. On a phone they follow one another in reading order (facts,
 * agreements, guide, recommendations, sources, HIMMIH); on a computer the guide and the
 * recommendations take the main column and the facts, agreements and sources the side column.
 */

/** The guide's values that have a translation key; the others are shown as written. */
const GUIDE_VALUE_KEYS: Readonly<Record<string, string>> = {
  'Médio': 'costMedium', 'Alto': 'costHigh', 'Muito Alto': 'costVeryHigh', 'Extremo': 'costExtreme', 'Baixo': 'costLow',
  'médio': 'costMedium', 'alto': 'costHigh', 'baixo': 'costLow',
  'Ensolarado': 'weatherSunny', 'Temperado': 'weatherTemperate', 'Frio/Temperado': 'weatherColdTemperate', 'Chuvoso': 'weatherRainy',
  'Frio/Alpino': 'weatherColdAlpine', 'Variável': 'weatherVariable', 'Diverso': 'weatherDiverse', 'Frio': 'weatherCold',
  'Tropical': 'weatherTropical', 'Desértico': 'weatherDesert',
  'média': 'moderate', 'difícil': 'difficult', 'muito difícil': 'veryDifficult', 'fácil': 'easy', 'fácil (com emprego)': 'easy',
  'Moderada': 'moderate', 'Muito difícil/Caro': 'housingExtremelyDifficult',
  'alta': 'healthHigh', 'excelente': 'healthExcellent', 'boa': 'healthGood', 'melhor do mundo': 'healthBestInWorld',
  'boa (NHS)': 'healthGood', 'alta (privada)': 'healthHigh', 'média (SUS)': 'healthAverageSUS', 'topo mundial': 'healthHigh',
  'Relaxado': 'lifestyleRelaxed', 'Vibrante, social': 'lifestyleVibrantSocial', 'Cultural, gastronómico': 'lifestyleCulturalGastronomic',
  'Organizado': 'lifestyleOrganized', 'La Dolce Vita': 'lifestyleDolceVita', 'Equilibrado, bicicletas': 'lifestyleBalancedBikes',
  'Natureza, luxo, ordem': 'lifestyleNatureLuxury', 'Amigável, pubs, natureza': 'lifestyleFriendlyPubs',
  'Cosmopolita, histórico': 'lifestyleCosmopolitanHistoric', 'Consumista, dinâmico': 'lifestyleDynamic',
  'Natureza, equilíbrio': 'lifestyleNatureBalance', 'Praia, outdoor, relaxado': 'lifestyleBeachOutdoor', 'Social, vibrante': 'lifestyleSocialVibrant',
  'Visto D7': 'vistoD7', 'Visto D2': 'vistoD2', 'Procura de Trabalho': 'procuraTrabalho', 'Nómada Digital': 'nomadaDigital',
  'Residência Não Lucrativa': 'residenciaNaoLucrativa', 'Trabalho': 'vistoTrabalho', 'Passeport Talent': 'passeportTalent',
  'Estudante': 'vistoEstudante', 'Blue Card': 'blueCard', 'Busca de Emprego': 'buscaEmprego', 'Chancenkarte': 'chancenkarte',
  'Trabalho Autónomo': 'trabalhoAutonomo', 'Investidor': 'investidor', 'Highly Skilled Migrant': 'highlySkilledMigrant', 'DAFT': 'daft',
  'Critical Skills': 'criticalSkills', 'Skilled Worker': 'skilledWorker', 'Health and Care': 'healthAndCare', 'H1-B': 'h1b', 'L1': 'l1',
  'EB-2 NIW': 'eb2niw', 'Green Card': 'greenCard', 'Express Entry': 'expressEntry', 'PNP': 'pnp', 'Estudo': 'vistoEstudo',
  'Skilled Independent': 'skilledIndependent', 'Employer Sponsored': 'employerSponsored', 'Working Holiday': 'workingHoliday',
  'Mercosul': 'mercosul', 'Golden Visa': 'goldenVisa', 'Work Visa': 'vistoTrabalho', 'Freelance': 'freelance',
  'Highly Skilled': 'highlySkilledMigrant', 'Student': 'vistoEstudante',
  'Burocracia lenta': 'slowBureaucracy', 'Salários baixos': 'lowSalaries', 'Custo de habitação': 'housingCost',
  'Desemprego jovem': 'youthUnemployment', 'Burocracia': 'bureaucracy', 'Calor extremo no verão': 'extremeSummerHeat',
  'Idioma difícil': 'difficultLanguage', 'Custo em Paris': 'costInParis', 'Greves frequentes': 'frequentStrikes',
  'Burocracia extrema': 'extremeBureaucracy', 'Idioma': 'language', 'Economia estagnada': 'stagnantEconomy',
  'Crise de habitação': 'housingCrisis', 'Custo de vida': 'costOfLiving', 'Clima cinzento': 'greyWeather',
  'Custo de vida extremo': 'extremeCostOfLiving', 'Integração social': 'socialIntegration', 'Regras rígidas': 'strictRules',
  'Transportes públicos': 'publicTransport', 'Processo de visto caro': 'expensiveVisaProcess', 'Clima': 'climate',
  'Custo de saúde': 'healthcareCost', 'Vistos complexos': 'complexVisas', 'Distâncias longas': 'longDistances',
  'Clima extremo': 'extremeClimate', 'Competição imigração': 'immigrationCompetition', 'Distância geográfica': 'geographicDistance',
  'Rigor imigratório': 'immigrationRigor', 'Insegurança': 'insecurity', 'Instabilidade económica': 'economicInstability',
  'Serviços públicos': 'publicServices', 'Leis locais rigorosas': 'strictLocalLaws', 'Idioma complexo': 'complexLanguage',
  'Cultura de trabalho exaustiva': 'exhaustingWorkCulture', 'Desastres naturais': 'naturalDisasters', 'Leis muito rígidas': 'veryStrictLaws',
  'Ritmo acelerado': 'fastPace', 'Calor extremo': 'extremeSummerHeat',
};

const COMMUNITY_TAB = 'comunidade';
const TURISMO_TAB = 'turismo';

type SectionId = 'essentials' | 'agreements' | 'guide' | 'recommendations' | 'sources' | 'himmih';
type CountryTab = 'overview' | 'turismo' | 'comunidade';

function FactRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="ui-list-row">
      <span className="ui-list-main">
        <span className="ui-list-desc">{label}</span>
        <span className="ui-list-title">{children}</span>
      </span>
    </div>
  );
}

function Section({ id, title, note, children }: { id: SectionId; title: string; note?: string; children: React.ReactNode }) {
  return (
    <section id={`country-${id}`} className={`country-section country-section--${id}`} aria-labelledby={`country-${id}-title`}>
      <h2 id={`country-${id}-title`} className="ui-list-heading">{title}</h2>
      {note && <p className="country-note">{note}</p>}
      {children}
    </section>
  );
}

function GuideCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="ui-card country-guide-card">
      <h3 className="country-guide-title">{title}</h3>
      {children}
    </div>
  );
}

export function CountryDetailPage() {
  const { id = '' } = useParams();
  // Tabs: overview, Turismo (Visitas visitors), Comunidade groups — in the address (`?tab=`)
  // so a link can open a tab and Back leaves it where it was.
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  // The page is public (search engines index it). Turismo visitors are public Visitas check-ins.
  // Comunidade groups remain members-only: without a session that tab asks for login.
  const { session } = useAuth();
  const viewerId = session?.user.id ?? null;
  const tabParam = searchParams.get('tab');
  const communityRequested = tabParam === COMMUNITY_TAB;
  const communityTab = Boolean(session) && communityRequested;
  const turismoTab = tabParam === TURISMO_TAB && !communityTab;
  const activeTab: CountryTab = communityTab ? 'comunidade' : turismoTab ? 'turismo' : 'overview';
  const code = id.toUpperCase();
  const { t, language: appLanguage } = useLanguage();
  const language = geoLanguage(appLanguage);
  const text = countryGuideText(language);
  const country = countryByCode(code);
  const facts = countryFacts(code);
  // Same cache key as the Turismo tab — hero Visitantes count and the list share one fetch.
  const visitorsQuery = useQuery({
    ...sensitiveQueryOptions(),
    queryKey: queryKeys.reference.countryVisitors(viewerId, code),
    queryFn: () => fetchCountryVisitors(code),
    enabled: Boolean(country && facts && code),
  });
  // The guides are written in Portuguese; another reader's dictionary is loaded only when a guide is shown.
  const hasGuide = Boolean(COUNTRY_GUIDES[code]);
  const [guideWords, setGuideWords] = React.useState<{ language: string; words: GuideWords } | null>(null);
  const [heroSaved, setHeroSaved] = React.useState(false);
  const [saveBusy, setSaveBusy] = React.useState(false);
  const [globeOpen, setGlobeOpen] = React.useState(false);
  const [sheetSnap, setSheetSnap] = React.useState<GlobeSheetSnap>('full');
  /** Finger delta while dragging the card (positive = down). 0 when idle. */
  const [sheetDragY, setSheetDragY] = React.useState(0);
  const [pullPx, setPullPx] = React.useState(0);
  /** Mount the globe under the profile as soon as a pull starts (so the map is visible, not black). */
  const [pullMapArmed, setPullMapArmed] = React.useState(false);
  /** Computer layout: pull stays on the country page — never a separate fullscreen interface. */
  const [desktopLayout, setDesktopLayout] = React.useState(false);
  const pullStartY = React.useRef<number | null>(null);
  const pullDragging = React.useRef(false);
  const pullLastPx = React.useRef(0);
  const pageCardRef = React.useRef<HTMLDivElement | null>(null);
  const stageRef = React.useRef<HTMLDivElement | null>(null);
  const sheetStartY = React.useRef<number | null>(null);
  const sheetDragging = React.useRef(false);
  const sheetStartSnap = React.useRef<GlobeSheetSnap>('full');
  const sheetBodyRef = React.useRef<HTMLDivElement | null>(null);
  const sheetRef = React.useRef<HTMLDivElement | null>(null);
  const sheetSnapRef = React.useRef<GlobeSheetSnap>('full');
  const desktopLayoutRef = React.useRef(false);
  /** Pin tap on the globe: keep the sheet open while the country route changes. */
  const keepGlobeOpenOnNavigate = React.useRef(false);
  sheetSnapRef.current = sheetSnap;
  desktopLayoutRef.current = desktopLayout;

  React.useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined;
    const mq = window.matchMedia('(min-width: 1024px)');
    const sync = () => setDesktopLayout(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  const savedCountryQuery = useQuery({
    ...sensitiveQueryOptions(),
    queryKey: ['saved-country', viewerId, code],
    queryFn: async () => {
      if (!viewerId) return null;
      return fetchSavedEntry(viewerId, { type: 'country', targetId: code });
    },
    enabled: Boolean(viewerId && country && facts && code),
  });

  React.useEffect(() => {
    if (!hasGuide || language === 'pt') return;
    let live = true;
    loadGuideWords(language).then((words) => { if (live) setGuideWords({ language, words }); }).catch(() => {});
    return () => { live = false; };
  }, [hasGuide, language]);

  React.useEffect(() => {
    setHeroSaved(Boolean(savedCountryQuery.data?.savedItemId));
  }, [savedCountryQuery.data?.savedItemId, code]);

  React.useEffect(() => {
    if (keepGlobeOpenOnNavigate.current) {
      keepGlobeOpenOnNavigate.current = false;
      // Stay on the globe with the sheet open; peek so the blue outline stays visible.
      setSheetSnap('peek');
      setSheetDragY(0);
      setPullPx(0);
      sheetStartY.current = null;
      sheetDragging.current = false;
      return;
    }
    setGlobeOpen(false);
    setSheetSnap('full');
    setSheetDragY(0);
    setPullPx(0);
    setPullMapArmed(false);
    pullStartY.current = null;
    pullDragging.current = false;
    pullLastPx.current = 0;
    sheetStartY.current = null;
    sheetDragging.current = false;
  }, [code]);

  // Pull down anywhere on the profile (at scroll top) reveals the globe under the whole card.
  // Non-passive so the browser does not steal the gesture as page scroll.
  React.useEffect(() => {
    if (globeOpen) return undefined;
    const el = pageCardRef.current;
    if (!el) return undefined;
    const scrollTop = () =>
      window.scrollY
      || document.documentElement.scrollTop
      || document.body.scrollTop
      || 0;
    const onStart = (event: TouchEvent) => {
      if (event.touches.length !== 1) return;
      // Only arm a pull when the page is already at the top (else let normal scroll win).
      if (scrollTop() > 2) {
        pullStartY.current = null;
        return;
      }
      pullStartY.current = event.touches[0].clientY;
      pullDragging.current = false;
      pullLastPx.current = 0;
    };
    const onMove = (event: TouchEvent) => {
      if (pullStartY.current == null || event.touches.length !== 1) return;
      if (scrollTop() > 2 && !pullDragging.current) {
        pullStartY.current = null;
        return;
      }
      const delta = event.touches[0].clientY - pullStartY.current;
      if (!pullDragging.current) {
        if (delta < 10) return;
        pullDragging.current = true;
        setPullMapArmed(true);
      }
      const next = Math.min(HERO_PULL_MAX, Math.max(0, delta));
      pullLastPx.current = next;
      setPullPx(next);
      if (event.cancelable) event.preventDefault();
    };
    const onEnd = () => {
      if (!pullDragging.current || pullStartY.current == null) {
        pullStartY.current = null;
        pullDragging.current = false;
        pullLastPx.current = 0;
        setPullPx(0);
        return;
      }
      if (pullLastPx.current >= HERO_PULL_OPEN) {
        // Settle lowered (peek) so the map stays visible — do not jump the card back to full/top.
        setSheetSnap('peek');
        setSheetDragY(0);
        setGlobeOpen(true);
        setPullPx(0);
        setPullMapArmed(false);
      } else {
        setPullPx(0);
      }
      pullStartY.current = null;
      pullDragging.current = false;
      pullLastPx.current = 0;
    };
    el.addEventListener('touchstart', onStart, { passive: true });
    el.addEventListener('touchmove', onMove, { passive: false });
    el.addEventListener('touchend', onEnd);
    el.addEventListener('touchcancel', onEnd);
    return () => {
      el.removeEventListener('touchstart', onStart);
      el.removeEventListener('touchmove', onMove);
      el.removeEventListener('touchend', onEnd);
      el.removeEventListener('touchcancel', onEnd);
    };
  }, [globeOpen, code]);

  // Non-passive listeners: the whole country card translates; browser must not steal the gesture as scroll.
  // Computer uses the same settle on pointer drag — still on the country page (no interface swap).
  // Must stay above early returns (hooks order).
  React.useEffect(() => {
    if (!globeOpen) return undefined;
    const el = sheetRef.current;
    if (!el) return undefined;
    let lastDragY = 0;
    const baseOffsetPx = (snap: GlobeSheetSnap) => sheetOffsetPx(snap, sheetViewportHeight());
    const beginDrag = (clientY: number, target: EventTarget | null) => {
      const body = sheetBodyRef.current;
      if (body && target instanceof Node && body.contains(target) && body.scrollTop > 0) {
        sheetStartY.current = null;
        return;
      }
      sheetStartY.current = clientY;
      sheetDragging.current = false;
      sheetStartSnap.current = sheetSnapRef.current;
      lastDragY = 0;
    };
    const moveDrag = (clientY: number, cancelableEvent?: Event) => {
      if (sheetStartY.current == null) return;
      const delta = clientY - sheetStartY.current;
      if (!sheetDragging.current && Math.abs(delta) < 8) return;
      sheetDragging.current = true;
      const start = baseOffsetPx(sheetStartSnap.current);
      lastDragY = Math.round(Math.max(-start, delta));
      setSheetDragY(lastDragY);
      if (cancelableEvent?.cancelable) cancelableEvent.preventDefault();
    };
    const endDrag = () => {
      if (!sheetDragging.current || sheetStartY.current == null) {
        sheetStartY.current = null;
        sheetDragging.current = false;
        setSheetDragY(0);
        return;
      }
      // Absolute settle: peek stays lowered; a second pull down lands mini; past mini closes.
      // Swipe up to full → same country page with cover at the top (never a second truncated page).
      const from = sheetStartSnap.current;
      const finalY = baseOffsetPx(from) + lastDragY;
      const next = settleDestinosSheet(finalY, sheetViewportHeight());
      if (next === 'close') {
        setGlobeOpen(false);
        setSheetSnap('peek');
        setPullPx(0);
        setPullMapArmed(false);
      } else if (next === 'full') {
        setGlobeOpen(false);
        setSheetSnap('full');
        setPullPx(0);
        setPullMapArmed(false);
      } else {
        setSheetSnap(next);
      }
      setSheetDragY(0);
      sheetStartY.current = null;
      sheetDragging.current = false;
    };
    const onTouchStart = (event: TouchEvent) => {
      if (event.touches.length !== 1) return;
      beginDrag(event.touches[0].clientY, event.target);
    };
    const onTouchMove = (event: TouchEvent) => {
      if (event.touches.length !== 1) return;
      moveDrag(event.touches[0].clientY, event);
    };
    const onPointerDown = (event: PointerEvent) => {
      if (event.pointerType === 'touch' || event.button !== 0) return;
      beginDrag(event.clientY, event.target);
    };
    const onPointerMove = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return;
      if (sheetStartY.current == null) return;
      moveDrag(event.clientY, event);
    };
    const onPointerUp = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return;
      endDrag();
    };
    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', endDrag);
    el.addEventListener('touchcancel', endDrag);
    el.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    return () => {
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', endDrag);
      el.removeEventListener('touchcancel', endDrag);
      el.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
    };
  }, [globeOpen, desktopLayout]);

  // On its own path the page owns the head (App's usePageTitle leaves /countries/<code> alone): the
  // same title, canonical, share card and Country data the server wrote into the static page, in the
  // reader's language. The static layer the server drew over the empty #root goes once this page is on
  // screen — or once it is known there is no such country.
  React.useEffect(() => {
    if (country && facts) applyHeadSeo(buildCountryHeadSeo(code, language));
    else applyHeadSeo(null);
    const frame = requestAnimationFrame(() => requestAnimationFrame(removeSeoStatic));
    return () => cancelAnimationFrame(frame);
  }, [code, language, country, facts]);

  if (!session && communityRequested) return <Navigate to="/auth" replace state={{ from: location }} />;

  if (!country || !facts) {
    return (
      <div className="ui-page min-h-screen bg-background text-foreground">
        <div className="relative z-10 mx-auto max-w-2xl px-1 pb-32 sm:px-4">
          <PageHeader backTo="/countries" title={t('destinationCountries')} />
          <div className="ui-list-page">
            <p className="px-1 text-base font-medium text-muted-foreground">{text.notFound}</p>
            <Link to="/countries" className="ui-list-link">{text.backToList}</Link>
          </div>
        </div>
      </div>
    );
  }

  const name = country.names[language];
  const guide: CountryGuide | undefined = COUNTRY_GUIDES[code];
  const blocs = countryBlocs(code);
  const portals = officialPortals(code);
  const recommendations = countryRecommendations({ code, country: name, facts, language, needsInsurance: guide?.healthSystem.needsInsurance });
  const capital = capitalName(facts, language);
  const region = subregionName(facts, language);
  const continentLabel = country.continent ? t(CONTINENT_LABEL[country.continent]) : null;
  const languages = joinList(languageNames(facts, language), language);
  const currencies = joinList(currencyNames(facts, language), language);
  const numberFormat = new Intl.NumberFormat(language === 'pt' ? 'pt-PT' : language);
  const words = guideWords && guideWords.language === language ? guideWords.words : null;
  const value = (raw: string) => (language === 'pt'
    ? (GUIDE_VALUE_KEYS[raw] ? t(GUIDE_VALUE_KEYS[raw]) || raw : raw)
    : words ? guideWord(words, raw) : (GUIDE_VALUE_KEYS[raw] ? t(GUIDE_VALUE_KEYS[raw]) || raw : raw));
  const list = (raw: string[]) => joinList(raw.map(value), language);
  // The databases keep country names in Portuguese (jobs, accommodation), so the searches use it.
  const storedName = country.names.pt;
  // Only a still that belongs to this country's capital (Commons photo, MapTiler
  // at capital coords, or a curated local). Never a hashed pick from another city.
  const heroCover = countryCapitalCoverSrc(code, capital ?? facts.capital);
  const lifestyleRaw = guide?.qualityOfLife.lifestyle?.trim() || '';
  const slogan = (lifestyleRaw ? value(lifestyleRaw) : [region, continentLabel].filter(Boolean).join(' · '))
    .trim()
    .toUpperCase();
  const mapLabel = fill(text.mapLabel, { country: name });
  const shareCountry = async () => {
    const url = siteUrl(countryPagePath(code));
    const result = await shareSheet({ title: name, url, text: name });
    if (result === 'unavailable') {
      try {
        await navigator.clipboard.writeText(url);
      } catch {
        /* Clipboard is optional. */
      }
    }
  };
  const toggleSaveCountry = async () => {
    if (!session?.user?.id) {
      navigate('/auth', { state: { from: location } });
      return;
    }
    if (saveBusy) return;
    const ref = { type: 'country' as const, targetId: code };
    setSaveBusy(true);
    try {
      if (heroSaved) {
        const entry = savedCountryQuery.data ?? await fetchSavedEntry(session.user.id, ref);
        if (entry?.savedItemId) await unsaveItems(session.user.id, [entry.savedItemId]);
        dismissSavePrompt(ref);
        setHeroSaved(false);
        await savedCountryQuery.refetch();
      } else {
        await ensureSaved(session.user.id, ref);
        promptSaveToCollection(ref);
        setHeroSaved(true);
        await savedCountryQuery.refetch();
      }
    } catch {
      /* Save failures stay silent; the button keeps its prior state. */
    } finally {
      setSaveBusy(false);
    }
  };

  const closeGlobe = () => {
    setGlobeOpen(false);
    setSheetSnap('full');
    setSheetDragY(0);
    setPullPx(0);
    setPullMapArmed(false);
  };

  /** Desktop: same steps as the phone pull — page → peek → mini. */
  const slideCoverDown = () => {
    if (!globeOpen) {
      setSheetSnap('peek');
      setSheetDragY(0);
      setPullPx(0);
      setPullMapArmed(false);
      setGlobeOpen(true);
      return;
    }
    if (sheetSnap === 'peek') setSheetSnap('mini');
  };

  /** From the last pull (mini), up restores the cover all the way to the top. */
  const slideCoverUp = () => {
    if (!globeOpen) return;
    closeGlobe();
  };

  const backTo = session ? '/countries' : '/';
  const goBack = (event?: React.MouseEvent) => {
    if (globeOpen) {
      event?.preventDefault();
      closeGlobe();
      return;
    }
    if (hasAppHistory()) {
      event?.preventDefault();
      navigate(-1);
    }
  };

  const openCreateTrip = () => {
    const message = countryTravelPanfiloMessage(name, language);
    const start = panfiloStartState(message);
    if (!session) {
      navigate('/auth', { state: { from: { pathname: '/my-journey', state: start } } });
      return;
    }
    navigate('/my-journey', { state: start });
  };

  /** Desktop: offsets use the page stage height so pull stays inside the container. */
  const sheetViewportHeight = () => {
    if (desktopLayoutRef.current && stageRef.current?.clientHeight) {
      return stageRef.current.clientHeight;
    }
    return typeof window !== 'undefined' ? window.innerHeight : 800;
  };

  // Whole country card: translateY moves capa + facts together (phone: window; desktop: stage).
  const liveSheetTranslateY = (() => {
    if (!globeOpen || typeof window === 'undefined') return 0;
    const snap = sheetDragY !== 0 ? sheetStartSnap.current : sheetSnap;
    const vh = sheetViewportHeight();
    const base = sheetOffsetPx(snap, vh);
    if (sheetDragY === 0) return base;
    return Math.max(0, Math.min(vh * 1.08, base + sheetDragY));
  })();

  const index: Array<[SectionId, string]> = [
    ['essentials', text.navEssentials],
    ['agreements', text.navAgreements],
    ...(guide ? [['guide', text.navGuide] as [SectionId, string]] : []),
    ['recommendations', text.navRecommendations],
    ['sources', text.navSources],
    ['himmih', text.navHimmih],
  ];
  const goTo = (section: SectionId) => (event: React.MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault();
    document.getElementById(`country-${section}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const createTripDock = (
    <div className={`country-create-dock${globeOpen ? ' country-create-dock--globe' : ''}`}>
      <button type="button" className="country-create-trip" onClick={openCreateTrip}>
        <Plus size={18} aria-hidden />
        <span>{t('countryCreateTrip') || 'Criar uma nova viagem'}</span>
      </button>
    </div>
  );

  // Rail rides with the cover at peek; on the last pull (mini) the cover leaves and a free up control appears.
  const showCoverDown = !globeOpen || sheetSnap === 'peek';
  const showCoverUp = globeOpen && sheetSnap === 'peek';
  // Computer only: last pull hides the cover, so the up control floats over the free globe.
  const showMiniUpFab = desktopLayout && globeOpen && sheetSnap === 'mini';

  const coverRail = (
    <div className="country-cover-rail" aria-label={t('destinationCountries') || 'Destinos'}>
      {showCoverUp ? (
        <button
          type="button"
          className="country-cover-rail-btn"
          aria-label={t('back') || 'Voltar para cima'}
          onClick={slideCoverUp}
        >
          <ChevronUp size={22} aria-hidden />
        </button>
      ) : null}
      {showCoverDown ? (
        <button
          type="button"
          className="country-cover-rail-btn"
          aria-label={t('destinationCountries') || 'Ver mapa'}
          onClick={slideCoverDown}
        >
          <ChevronDown size={22} aria-hidden />
        </button>
      ) : null}
    </div>
  );

  const miniUpFab = showMiniUpFab ? (
    <button
      type="button"
      className="country-globe-up-fab"
      aria-label={t('back') || 'Voltar para cima'}
      onClick={slideCoverUp}
    >
      <ChevronUp size={24} aria-hidden />
    </button>
  ) : null;

  // Phone sheet uses in-sheet capa; computer keeps the page capa measures.
  const heroInSheet = globeOpen && !desktopLayout;

  const heroBlock = (
    <div className="country-hero-wrap">
      <header
        className={`country-hero${heroInSheet ? ' country-hero--in-sheet' : ''}`}
        aria-label={name}
      >
        {heroInSheet && sheetSnap !== 'full' ? <div className="country-hero-handle" aria-hidden /> : null}
        <div className="country-hero-photo">
          {heroCover ? (
            <img
              src={mediaSrc(heroCover)}
              alt=""
              className="country-hero-media"
              loading="eager"
              decoding="async"
              referrerPolicy="no-referrer"
            />
          ) : (
            <div className="country-hero-media-fallback" aria-hidden />
          )}
          <div className="country-hero-scrim" aria-hidden />
          <div className="country-hero-brand">
            <span className="country-hero-flag" aria-hidden="true">
              <CountryFlag code={code} emoji={flagEmoji(code)} size="avatar" />
            </span>
            <p className="country-hero-name !text-white">{name}</p>
            {slogan ? <p className="country-hero-slogan">{slogan}</p> : null}
          </div>
        </div>
        {/* Back + save/share sit on the capa; create-trip stays in the footer. */}
        <Link
          to={globeOpen ? countryPagePath(code) : backTo}
          replace={!globeOpen}
          className="country-hero-back"
          aria-label={t('back') || 'Voltar'}
          onClick={goBack}
        >
          <ChevronLeft size={22} aria-hidden />
        </Link>
        <div className="country-hero-actions">
          <button
            type="button"
            className="country-hero-action"
            aria-pressed={heroSaved}
            aria-label={t('save') || 'Guardar'}
            disabled={saveBusy}
            onClick={() => { void toggleSaveCountry(); }}
          >
            <Bookmark size={18} aria-hidden fill={heroSaved ? 'currentColor' : 'none'} />
          </button>
          <button
            type="button"
            className="country-hero-action"
            aria-label={t('share') || 'Partilhar'}
            onClick={() => { void shareCountry(); }}
          >
            <Share2 size={18} aria-hidden />
          </button>
        </div>
      </header>
      {coverRail}
    </div>
  );

  // One country profile under the capa — globe sheet and page are the same surface, never two pages.
  const countryBelowHero = (
    <>
      <dl className="country-quick">
        <div><dt>{text.capital}</dt><dd>{capital ?? '—'}</dd></div>
        <div><dt>{text.officialLanguages}</dt><dd>{languages || '—'}</dd></div>
        <div><dt>{text.currency}</dt><dd>{facts.currencies.map(([iso, symbol]) => (symbol ? `${iso} ${symbol}` : iso)).join(' · ') || '—'}</dd></div>
        <div>
          <dt>{text.visitors}</dt>
          <dd>
            <button
              type="button"
              className="country-quick-visitors"
              onClick={() => setSearchParams({ tab: TURISMO_TAB }, { replace: true })}
              aria-label={text.tabTurismo}
            >
              {formatCount(visitorsQuery.data?.total ?? 0, language)}
            </button>
          </dd>
        </div>
      </dl>

      <div className="ui-segmented ui-segmented--fill country-tabs" role="tablist" aria-label={text.tabsLabel}>
        <button
          type="button" role="tab" id="country-tab-overview" aria-controls="country-panel"
          aria-selected={activeTab === 'overview'} onClick={() => setSearchParams({}, { replace: true })}
        >
          {text.tabOverview}
        </button>
        <button
          type="button" role="tab" id="country-tab-turismo" aria-controls="country-panel"
          aria-selected={activeTab === 'turismo'}
          onClick={() => setSearchParams({ tab: TURISMO_TAB }, { replace: true })}
        >
          {text.tabTurismo}
        </button>
        <button
          type="button" role="tab" id="country-tab-community" aria-controls="country-panel"
          aria-selected={activeTab === 'comunidade'}
          onClick={() => (session ? setSearchParams({ tab: COMMUNITY_TAB }, { replace: true }) : navigate('/auth', { state: { from: location } }))}
        >
          {text.tabCommunity}
        </button>
      </div>

      <div
        id="country-panel"
        role="tabpanel"
        aria-labelledby={
          activeTab === 'comunidade'
            ? 'country-tab-community'
            : activeTab === 'turismo'
              ? 'country-tab-turismo'
              : 'country-tab-overview'
        }
      >
        {activeTab === 'comunidade' ? (
          <div className="country-community">
            <CountryCommunity code={code} countryName={name} text={text} />
          </div>
        ) : activeTab === 'turismo' ? (
          <div className="country-community">
            <CountryVisitors code={code} countryName={name} text={text} />
          </div>
        ) : (
        <>
          <nav className="country-index" aria-label={text.sectionsNav}>
            {index.map(([section, label]) => (
              <a key={section} href={`#country-${section}`} onClick={goTo(section)} className="country-index-link">{label}</a>
            ))}
          </nav>

          <div className="country-layout">
            <div className="country-main">
              <section className="country-section country-section--map" aria-label={mapLabel}>
                <CountryMap code={code} label={mapLabel} />
              </section>
              {guide && (
                <Section id="guide" title={text.practicalGuide} note={text.practicalGuideNote}>
                  <div className="country-guide-grid">
                    <GuideCard title={text.costOfLiving}>
                      <FactRow label={text.monthlySingle}>{value(guide.costOfLiving.monthlySingle)}</FactRow>
                      <FactRow label={text.monthlyFamily}>{value(guide.costOfLiving.monthlyFamily)}</FactRow>
                      <FactRow label={text.rentCenter}>{value(guide.costOfLiving.rentCenter)}</FactRow>
                      <FactRow label={text.rentOutside}>{value(guide.costOfLiving.rentOutside)}</FactRow>
                    </GuideCard>
                    <GuideCard title={text.visas}>
                      <FactRow label={text.visaTypes}>{list(guide.immigrationEase.visaTypes)}</FactRow>
                      <FactRow label={text.visaDifficulty}>{value(guide.immigrationEase.level)}</FactRow>
                      <FactRow label={text.processingTime}>{value(guide.immigrationEase.averageTime)}</FactRow>
                      <FactRow label={text.firstSteps}>{list(guide.immigrationEase.basicRequirements)}</FactRow>
                    </GuideCard>
                    <GuideCard title={text.work}>
                      <FactRow label={text.jobMarket}>{value(guide.jobMarket.ease)}</FactRow>
                      <FactRow label={text.inDemand}>{list(guide.jobMarket.topAreas)}</FactRow>
                      <FactRow label={text.salaryRange}>{value(guide.jobMarket.averageSalary)}</FactRow>
                      <FactRow label={text.workLanguage}>{value(guide.jobMarket.requiredLanguage)}</FactRow>
                    </GuideCard>
                    <GuideCard title={text.housing}>
                      <FactRow label={text.housingAccess}>{value(guide.housing.ease)}</FactRow>
                      <FactRow label={text.typicalRent}>{value(guide.housing.averagePrice)}</FactRow>
                      <FactRow label={text.housingHurdles}>{list(guide.housing.mainDifficulties)}</FactRow>
                    </GuideCard>
                    <GuideCard title={text.health}>
                      <FactRow label={text.healthQuality}>{value(guide.healthSystem.quality)}</FactRow>
                      <FactRow label={text.foreignerAccess}>{value(guide.healthSystem.foreignerAccess)}</FactRow>
                      <FactRow label={text.insurance}>{guide.healthSystem.needsInsurance ? text.insuranceNeeded : text.insuranceAdvised}</FactRow>
                    </GuideCard>
                    <GuideCard title={text.life}>
                      <FactRow label={text.lifestyle}>{value(guide.qualityOfLife.lifestyle)}</FactRow>
                      <FactRow label={text.climate}>{value(guide.qualityOfLife.climate)} · {value(guide.weather)}</FactRow>
                      <FactRow label={text.integration}>{value(guide.qualityOfLife.integration)}</FactRow>
                      <FactRow label={text.challenges}>{list(guide.realChallenges)}</FactRow>
                    </GuideCard>
                  </div>
                </Section>
              )}

              <Section id="recommendations" title={text.recommendations} note={text.recommendationsNote}>
                {/* Expandable (the owner, 2026-10-29): the titles read as a checklist; a tap opens the advice. */}
                <ol className="ui-card">
                  {recommendations.map((item, step) => (
                    <li key={item.id} className="country-step">
                      <details>
                        <summary className="ui-list-row country-step-summary">
                          <span className="country-step-number" aria-hidden="true">{step + 1}</span>
                          <span className="ui-list-main ui-list-title font-semibold">{item.title}</span>
                          <ChevronDown className="country-step-chevron" aria-hidden="true" />
                        </summary>
                        <p className="country-step-body">{item.body}</p>
                      </details>
                    </li>
                  ))}
                </ol>
              </Section>
            </div>

            <aside className="country-aside">
              <Section id="essentials" title={text.essentials}>
                <div className="ui-card">
                  <FactRow label={text.capital}>{capital ?? text.noCapital}</FactRow>
                  {languages && <FactRow label={text.officialLanguages}>{languages}</FactRow>}
                  {currencies && <FactRow label={text.currency}>{currencies}</FactRow>}
                  {facts.callingCode && <FactRow label={text.callingCode}>{facts.callingCode}</FactRow>}
                  {facts.tld && <FactRow label={text.internetDomain}>{facts.tld}</FactRow>}
                  {facts.area && <FactRow label={text.area}>{numberFormat.format(facts.area)} km²</FactRow>}
                  {region && <FactRow label={text.region}>{[region, continentLabel].filter(Boolean).join(' · ')}</FactRow>}
                  <FactRow label={text.landBorders}>
                    {facts.borders.length === 0 ? text.noLandBorders : facts.borders.map((neighbour, position) => (
                      <React.Fragment key={neighbour}>
                        {position > 0 && ', '}
                        <Link to={`/countries/${neighbour.toLowerCase()}`} className="font-semibold text-accent hover:text-accent-hover">
                          {countryByCode(neighbour)?.names[language] ?? neighbour}
                        </Link>
                      </React.Fragment>
                    ))}
                    {facts.landlocked && <span className="text-muted-foreground"> · {text.landlocked}</span>}
                  </FactRow>
                  <FactRow label={text.unMember}>{facts.unMember ? text.yes : text.no}</FactRow>
                </div>
              </Section>

              <Section id="agreements" title={text.agreements}>
                <div className="ui-card">
                  {blocs.length === 0 ? (
                    <div className="ui-list-row"><span className="ui-list-desc">{text.noAgreements}</span></div>
                  ) : blocs.map((bloc) => (
                    <div key={bloc} className="ui-list-row">
                      <span className="ui-list-main">
                        <span className="ui-list-title font-semibold">{text.blocs[bloc].name}</span>
                        <span className="ui-list-desc">{text.blocs[bloc].body}</span>
                      </span>
                    </div>
                  ))}
                </div>
              </Section>

              <Section id="sources" title={text.officialSources} note={fill(text.officialSourcesNote, { country: name })}>
                {portals.length > 0 && (
                  <div className="ui-card">
                    {portals.map((portal) => (
                      <a key={portal.url} href={safeExternalHref(portal.url)} target="_blank" rel="noopener noreferrer" className="ui-list-row">
                        <ExternalLink className="ui-list-icon ui-list-icon--accent" aria-hidden="true" />
                        <span className="ui-list-main">
                          <span className="ui-list-title">{portal.label}</span>
                          <span className="ui-list-desc">{portal.url.replace(/^https:\/\//, '').replace(/\/$/, '')}</span>
                        </span>
                      </a>
                    ))}
                  </div>
                )}
              </Section>

              <Section id="himmih" title={text.onHimmih}>
                <div className="ui-card">
                  {[
                    { to: `/countries/${code.toLowerCase()}?tab=${COMMUNITY_TAB}`, icon: Users, label: text.communities, desc: fill(text.communitiesDesc, { country: name }) },
                    { to: '/specialists', icon: BadgeCheck, label: text.specialists, desc: text.specialistsDesc },
                    { to: `/jobs?location=${encodeURIComponent(storedName)}`, icon: Briefcase, label: text.jobs, desc: text.jobsDesc },
                    { to: `/accommodations?q=${encodeURIComponent(storedName)}`, icon: Home, label: text.accommodation, desc: text.accommodationDesc },
                    { to: '/my-journey', icon: Route, label: text.myJourney, desc: text.myJourneyDesc },
                  ].map(({ to, icon: Icon, label, desc }) => (
                    <Link key={label} to={to} className="ui-list-row">
                      <Icon className="ui-list-icon" aria-hidden="true" />
                      <span className="ui-list-main">
                        <span className="ui-list-title">{label}</span>
                        <span className="ui-list-desc">{desc}</span>
                      </span>
                      <ChevronRight className="ui-list-chevron" aria-hidden="true" />
                    </Link>
                  ))}
                </div>
              </Section>
            </aside>
          </div>
        </>
        )}
      </div>

      <p className="country-sources">{text.sources}</p>
    </>
  );

  const sheetDraggingLive = sheetDragY !== 0;
  const vh = sheetViewportHeight();
  const settledSnap = (globeOpen && sheetDragY !== 0)
    ? settleDestinosSheet(liveSheetTranslateY, vh)
    : sheetSnap;
  const modeSnap = settledSnap === 'close' ? 'mini' : settledSnap;
  const sheetModeClass = modeSnap === 'full'
    ? ' country-globe-sheet--full'
    : modeSnap === 'mini'
      ? ' country-globe-sheet--mini'
      : ' country-globe-sheet--peek';
  const desktopGlobeOpen = globeOpen && desktopLayout;
  const desktopMiniFree = desktopGlobeOpen && modeSnap === 'mini';
  // Desktop last pull: free overview (no sheet pad) so the globe sits centred, never under a card.
  const globeSheetCoverVh = desktopMiniFree
    ? SHEET_FREE_OVERVIEW_VH
    : modeSnap === 'full'
      ? 0
      : modeSnap === 'mini'
        ? SHEET_MINI_VH
        : SHEET_PEEK_VH;

  // Phone only: fullscreen Destinos stage. Computer keeps the country page layout.
  if (globeOpen && !desktopLayout) {
    return (
      <div className="country-globe-stage" data-always-dark>
        <DestinosGlobe
          activeCode={code}
          language={language}
          sheetCoverVh={globeSheetCoverVh}
          onSelectCountry={(next) => {
            if (next.toUpperCase() === code.toUpperCase()) return;
            keepGlobeOpenOnNavigate.current = true;
            navigate(countryPagePath(next));
          }}
        />
        <div
          ref={sheetRef}
          className={`country-globe-sheet${sheetModeClass}${sheetDraggingLive ? ' country-globe-sheet--dragging' : ''}`}
          style={{ transform: `translate3d(0, ${liveSheetTranslateY}px, 0)` }}
        >
          <div className="country-globe-sheet-card" key={code}>
            {heroBlock}
            <div className="country-globe-sheet-body" ref={sheetBodyRef}>
              {countryBelowHero}
            </div>
          </div>
        </div>
        {createTripDock}
      </div>
    );
  }

  // Top corners curve down as the whole profile is pulled (0 → ~28px with the pull).
  const pullCornerRadius = pullPx > 0
    ? Math.round(Math.min(28, 6 + (pullPx / HERO_PULL_MAX) * 22))
    : 0;

  const showUnderGlobe = desktopGlobeOpen || pullMapArmed || pullPx > 0;
  const pageCardStyle: React.CSSProperties | undefined = desktopMiniFree
    ? {
        // Last pull on computer: cover leaves completely — globe stays free in the centre.
        transform: 'translate3d(0, 110%, 0)',
        visibility: 'hidden',
        pointerEvents: 'none',
      }
    : desktopGlobeOpen
      ? { transform: `translate3d(0, ${liveSheetTranslateY}px, 0)` }
      : pullPx > 0
        ? {
            transform: `translate3d(0, ${pullPx}px, 0)`,
            borderRadius: `${pullCornerRadius}px ${pullCornerRadius}px 0 0`,
            ['--country-pull-radius' as string]: `${pullCornerRadius}px`,
          }
        : undefined;

  return (
    <div
      className={[
        'country-page-shell min-h-screen bg-background text-foreground',
        pullPx > 0 ? ' country-page-shell--pulling' : '',
        desktopGlobeOpen ? ' country-page-shell--globe' : '',
        desktopMiniFree ? ' country-page-shell--globe-free' : '',
      ].join('')}
    >
      {/*
        Desktop: globe + pull stay inside this stage (same max-width as the country page).
        Phone pull still uses a fixed underlay via .country-pull-globe when not desktop.
      */}
      <div className="country-page-stage" ref={stageRef}>
        {showUnderGlobe ? (
          <div
            className={`country-pull-globe${desktopGlobeOpen || desktopLayout ? ' country-pull-globe--live' : ''}`}
            aria-hidden={desktopGlobeOpen ? undefined : true}
          >
            <DestinosGlobe
              activeCode={code}
              language={language}
              sheetCoverVh={desktopGlobeOpen ? globeSheetCoverVh : SHEET_PEEK_VH}
              onSelectCountry={desktopGlobeOpen ? ((next) => {
                if (next.toUpperCase() === code.toUpperCase()) return;
                keepGlobeOpenOnNavigate.current = true;
                navigate(countryPagePath(next));
              }) : undefined}
            />
          </div>
        ) : null}
        {desktopMiniFree ? miniUpFab : null}
        <div
          ref={(node) => {
            pageCardRef.current = node;
            if (desktopLayout) sheetRef.current = node;
          }}
          className={[
            'country-page-card',
            desktopGlobeOpen ? ` country-page-card--globe${sheetModeClass}` : '',
            desktopGlobeOpen && sheetDraggingLive ? ' country-globe-sheet--dragging' : '',
          ].join('')}
          style={pageCardStyle}
        >
          <div
            className="country-page relative z-10 mx-auto px-1 pb-36 sm:px-4"
            ref={desktopGlobeOpen ? sheetBodyRef : undefined}
          >
            {heroBlock}
            {countryBelowHero}
          </div>
          {!desktopMiniFree ? createTripDock : null}
        </div>
      </div>
    </div>
  );
}
