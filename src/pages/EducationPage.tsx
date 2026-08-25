import React, { useEffect, useMemo, useState } from 'react';
import { ArrowRight, Award, Baby, Book, BookOpen, Building2, Calendar, Check, ExternalLink, GraduationCap, Heart, Languages, Mail, MapPin, Phone, Users, Wrench, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useSearchParams } from 'react-router-dom';
import { CardSkeleton } from '../components/ui/Skeleton';
import { PageHeader } from '../components/ui/PageHeader';
import { PageFilterBar, filterSelectClassName } from '../components/ui/PageFilters';
import { mockInstitutions } from '../data/mockEducationData';
import { useLanguage } from '../lib/LanguageContext';
import { safeContactHref, safeExternalHref } from '../lib/safeUrl';

export interface Institution { id:string; name:string; category:string; description:string; country:string; city:string; price_level:string; official_link:string; amenities:string[]; admission_requirements:string[]; application_dates:string; contact_email:string; phone:string; founded?:string; ranking?:string; curriculum?:string; languages?:string[] }

const icons: Record<string, React.ElementType> = { all:GraduationCap, infantil:Baby, primaria:Book, secundaria:BookOpen, tecnico:Wrench, superior:GraduationCap, linguas:Languages, especializada:Award, especial:Heart, adultos:Users };

export function EducationPage() {
  const [params, setParams] = useSearchParams();
  const [institutions, setInstitutions] = useState<Institution[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState(params.get('category') || 'all');
  const [country, setCountry] = useState('all');
  const [price, setPrice] = useState('all');
  const [selected, setSelected] = useState<Institution|null>(null);
  const { t } = useLanguage();
  const categories = [
    ['all',t('all')],['infantil',t('eduInfantil')],['primaria',t('eduPrimaria')],['secundaria',t('eduSecundaria')],['tecnico',t('eduTecnico')],['superior',t('eduSuperior')],['linguas',t('eduLinguas')],['especializada',t('eduEspecializada')],['especial',t('eduEspecial')],['adultos',t('eduAdultos')]
  ];
  useEffect(()=>{ setInstitutions(mockInstitutions); setLoading(false); },[]);
  useEffect(()=>setCategory(params.get('category') || 'all'),[params]);
  const countries = useMemo(()=>[...new Set(institutions.map(i=>i.country))].filter(Boolean).sort(),[institutions]);
  const results = useMemo(()=>institutions.filter(i=>{
    const q=search.trim().toLocaleLowerCase();
    return (!q||[i.name,i.city,i.country].some(v=>v.toLocaleLowerCase().includes(q)))&&(category==='all'||i.category===category)&&(country==='all'||i.country===country)&&(price==='all'||i.price_level===price);
  }),[institutions,search,category,country,price]);
  const active=!!search.trim()||category!=='all'||country!=='all'||price!=='all';
  const reset=()=>{setSearch('');setCategory('all');setCountry('all');setPrice('all');setParams({});};
  return <main className="min-h-screen bg-background pb-20 text-foreground">
    <div className="mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8">
      <PageHeader backTo="/" icon={<GraduationCap className="shrink-0 text-accent" size={28}/>} title={t('eduInstitutions')} subtitle={t('educationDesc')}/>
      <div className="mb-8 overflow-hidden rounded-lg border border-border bg-surface">
        <PageFilterBar label={t('filters')||'Filtrar por:'} searchValue={search} onSearchChange={setSearch} searchPlaceholder={t('searchInstitutions')||'Pesquisar instituição, cidade ou país...'}>
          <select aria-label="Categoria" value={category} onChange={e=>{setCategory(e.target.value);setParams(e.target.value==='all'?{}:{category:e.target.value});}} className={filterSelectClassName}>{categories.map(([id,label])=><option key={id} value={id}>{label}</option>)}</select>
          <select aria-label="País" value={country} onChange={e=>setCountry(e.target.value)} className={filterSelectClassName}><option value="all">{t('allCountries')||'Todos os países'}</option>{countries.map(c=><option key={c} value={c}>{c}</option>)}</select>
          <select aria-label="Custo" value={price} onChange={e=>setPrice(e.target.value)} className={filterSelectClassName}><option value="all">{t('anyCost')||'Qualquer custo'}</option><option value="€">{t('costEconomic')}</option><option value="€€">{t('costMedium')}</option><option value="€€€">{t('premiumCost')}</option></select>
        </PageFilterBar>
      </div>
      <div className="mb-5 flex min-h-9 flex-wrap items-center justify-between gap-3"><p className="text-sm text-muted-foreground" aria-live="polite"><b className="text-foreground">{results.length}</b> {results.length===1?'instituição encontrada':'instituições encontradas'}</p>{active&&<button onClick={reset} className="inline-flex items-center gap-2 rounded-md px-3 py-2 text-sm font-semibold text-muted-foreground hover:bg-surface hover:text-foreground"><X size={15}/>Limpar filtros</button>}</div>
      {loading?<div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">{Array.from({length:6}).map((_,i)=><CardSkeleton key={i}/>)}</div>:results.length===0?<Empty reset={reset} title={t('noInstitutionFound')} text={t('tryChangingFilters')}/>:<div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">{results.map((i,n)=><InstitutionCard key={i.id} institution={i} label={categories.find(c=>c[0]===i.category)?.[1]||''} index={n} details={t('viewDetails')} website={t('officialWebsite')} onOpen={()=>setSelected(i)}/>)}</div>}
    </div>
    <AnimatePresence>{selected&&<DetailModal institution={selected} onClose={()=>setSelected(null)}/>}</AnimatePresence>
  </main>;
}

function InstitutionCard({institution:i,label,index,details,website,onOpen}:{institution:Institution;label:string;index:number;details:string;website:string;onOpen:()=>void}){
  const Icon=icons[i.category]||GraduationCap;
  return <motion.article initial={{opacity:0,y:12}} animate={{opacity:1,y:0}} transition={{duration:.25,delay:Math.min(index,8)*.025}} className="group flex min-h-[340px] flex-col rounded-lg border border-border bg-surface p-5 transition-colors hover:border-accent/50 sm:p-6">
    <div className="mb-5 flex items-start justify-between gap-4"><span className="inline-flex min-w-0 items-center gap-2 rounded-md border border-accent/20 bg-accent/10 px-2.5 py-1.5 text-xs font-bold text-accent"><Icon size={14}/><span className="truncate">{label}</span></span><span className="shrink-0 rounded-md bg-surface-2 px-2.5 py-1.5 text-xs font-bold text-muted-foreground">{i.price_level}</span></div>
    <p className="mb-2 flex items-center gap-2 truncate text-xs font-semibold text-muted-foreground"><MapPin size={14} className="shrink-0 text-accent"/>{i.city}, {i.country}</p><h2 className="mb-3 line-clamp-2 text-lg font-bold leading-snug group-hover:text-accent">{i.name}</h2><p className="mb-6 line-clamp-3 text-sm leading-6 text-muted-foreground">{i.description}</p>
    <div className="mt-auto flex gap-3 border-t border-border pt-5"><button onClick={onOpen} className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-md bg-accent px-4 text-sm font-bold text-black hover:bg-[#1a8cd8]">{details}<ArrowRight size={16}/></button><a href={safeExternalHref(i.official_link)} target="_blank" rel="noopener noreferrer" aria-label={`${website}: ${i.name}`} title={website} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md border border-border bg-surface-2 hover:border-accent/40 hover:text-accent"><ExternalLink size={17}/></a></div>
  </motion.article>;
}

function Empty({reset,title,text}:{reset:()=>void;title:string;text:string}){return <div className="rounded-lg border border-dashed border-border bg-surface px-6 py-20 text-center"><div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-full bg-surface-2 text-muted-foreground"><GraduationCap size={28}/></div><h2 className="mb-2 text-lg font-bold">{title}</h2><p className="mb-6 text-sm text-muted-foreground">{text}</p><button onClick={reset} className="rounded-md bg-accent px-5 py-2.5 text-sm font-bold text-black hover:bg-[#1a8cd8]">Limpar filtros</button></div>}

function DetailModal({institution:i,onClose}:{institution:Institution;onClose:()=>void}){
  const {t}=useLanguage(); const Icon=icons[i.category]||GraduationCap;
  useEffect(()=>{const old=document.body.style.overflow;document.body.style.overflow='hidden';const key=(e:KeyboardEvent)=>e.key==='Escape'&&onClose();document.addEventListener('keydown',key);return()=>{document.body.style.overflow=old;document.removeEventListener('keydown',key)}},[onClose]);
  return <div className="fixed inset-0 z-[100] flex items-end justify-center sm:items-center sm:p-5" onClick={e=>e.stopPropagation()}><motion.button aria-label="Fechar" initial={{opacity:0}} animate={{opacity:1}} exit={{opacity:0}} onClick={onClose} className="absolute inset-0 h-full w-full cursor-default bg-black/80 backdrop-blur-sm"/><motion.section initial={{opacity:0,y:24}} animate={{opacity:1,y:0}} exit={{opacity:0,y:24}} role="dialog" aria-modal="true" aria-labelledby="institution-title" className="relative flex max-h-[94vh] w-full max-w-5xl flex-col overflow-hidden rounded-t-xl border border-border bg-surface shadow-2xl sm:max-h-[90vh] sm:rounded-xl">
    <header className="flex shrink-0 items-start justify-between gap-4 border-b border-border px-5 py-5 sm:px-7"><div className="flex min-w-0 gap-4"><div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-accent/20 bg-accent/10 text-accent"><Icon size={22}/></div><div className="min-w-0"><h2 id="institution-title" className="truncate text-lg font-bold sm:text-xl">{i.name}</h2><p className="mt-1.5 flex items-center gap-1.5 text-sm text-muted-foreground"><MapPin size={14} className="text-accent"/>{i.city}, {i.country}</p></div></div><button onClick={onClose} aria-label="Fechar" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-border text-muted-foreground hover:bg-surface-2 hover:text-foreground"><X size={19}/></button></header>
    <div className="custom-scrollbar flex-1 overflow-y-auto"><div className="grid lg:grid-cols-[minmax(0,1fr)_320px]"><div className="space-y-8 p-5 sm:p-7 lg:border-r lg:border-border">
      <section><Title icon={Building2} text={t('aboutInstitution')}/><p className="text-sm leading-6 text-muted-foreground">{i.description}</p><div className="mt-4 flex flex-wrap gap-2">{i.founded&&<Pill label={t('foundedIn')} value={i.founded}/>} {i.ranking&&<Pill label={t('rankingLabel')} value={i.ranking} accent/>} {i.curriculum&&<Pill label={t('curriculumLabel')} value={i.curriculum}/>}</div></section>
      <section><Title icon={Check} text={t('admissionRequirements')}/><div className="grid gap-2 sm:grid-cols-2">{i.admission_requirements?.map(r=><div key={r} className="flex items-start gap-3 rounded-md border border-border bg-surface-2 p-3.5"><Check size={15} className="mt-0.5 shrink-0 text-accent"/><span className="text-sm leading-5">{r}</span></div>)}</div></section>
      {!!i.languages?.length&&<section><Title icon={Languages} text={t('instructionLanguages')}/><div className="flex flex-wrap gap-2">{i.languages.map(x=><span key={x} className="rounded-md border border-accent/20 bg-accent/10 px-3 py-1.5 text-xs font-bold text-accent">{x}</span>)}</div></section>}
      {!!i.amenities?.length&&<section><Title icon={Wrench} text={t('campusResources')}/><div className="flex flex-wrap gap-2">{i.amenities.map(x=><span key={x} className="rounded-md border border-border bg-surface-2 px-3 py-1.5 text-xs font-semibold text-muted-foreground">{x}</span>)}</div></section>}
    </div><aside className="space-y-6 bg-surface-2/50 p-5 sm:p-7"><section><h3 className="mb-4 text-sm font-bold">{t('contactInfo')}</h3><div className="space-y-4"><Contact icon={Mail} label={t('emailLabel')} value={i.contact_email} href={`mailto:${i.contact_email}`}/><Contact icon={Phone} label={t('phone')} value={i.phone} href={`tel:${i.phone}`}/></div></section><div className="border-t border-border pt-6"><p className="mb-3 text-xs font-bold uppercase tracking-wider text-muted-foreground">{t('nextDates')}</p><div className="flex gap-3 rounded-md border border-border bg-surface p-4"><Calendar size={18} className="shrink-0 text-accent"/><span className="text-sm font-semibold">{i.application_dates}</span></div></div><a href={safeExternalHref(i.official_link)} target="_blank" rel="noopener noreferrer" className="flex h-11 w-full items-center justify-center gap-2 rounded-md bg-accent px-4 text-sm font-bold text-black hover:bg-[#1a8cd8]">{t('visitWebsite')}<ExternalLink size={16}/></a><p className="text-xs leading-5 text-muted-foreground">{t('needHelpApplication')}</p></aside></div></div>
  </motion.section></div>;
}
function Title({icon:Icon,text}:{icon:React.ElementType;text:string}){return <h3 className="mb-4 flex items-center gap-2 text-sm font-bold"><Icon size={17} className="text-accent"/>{text}</h3>}
function Pill({label,value,accent=false}:{label:string;value:string;accent?:boolean}){return <span className={`rounded-md border px-3 py-1.5 text-xs font-semibold ${accent?'border-accent/20 bg-accent/10 text-accent':'border-border bg-surface-2 text-muted-foreground'}`}><b className="text-foreground">{label}:</b> {value}</span>}
function Contact({icon:Icon,label,value,href}:{icon:React.ElementType;label:string;value:string;href:string}){return <a href={safeContactHref(href)} className="group flex min-w-0 gap-3"><span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-border bg-surface text-muted-foreground group-hover:text-accent"><Icon size={16}/></span><span className="min-w-0"><span className="block text-xs text-muted-foreground">{label}</span><span className="mt-0.5 block break-words text-sm font-semibold group-hover:text-accent">{value}</span></span></a>}
