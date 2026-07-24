import React from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { motion } from 'motion/react';
import { 
  Globe, 
  Target, 
  Eye, 
  Shield, 
  Users, 
  Award, 
  Compass, 
  Heart,
  ArrowLeft,
  Briefcase,
  Home,
  GraduationCap,
  MessageSquare,
  Sparkles,
  CheckCircle2,
  Lock
} from 'lucide-react';
import { useLanguage } from '../lib/LanguageContext';
import logoImg from '../assets/images/regenerated_image_1778660882384.png';

export function AboutPage() {
  const navigate = useNavigate();
  const { language } = useLanguage();

  const isPt = language === 'pt';
  const isFr = language === 'fr';

  const values = [
    { 
      icon: Shield, 
      title: isPt ? 'Confiança & Segurança' : isFr ? 'Confiance & Sécurité' : 'Trust & Security', 
      desc: isPt 
        ? 'A integridade está no centro de tudo o que fazemos, garantindo processos transparentes e proteção rigorosa de dados.'
        : isFr 
          ? 'L\'intégrité est au cœur de notre action, garantissant des processus transparents et une protection stricte.'
          : 'Integrity is at the heart of everything we do, ensuring transparent processes and rigorous data protection.' 
    },
    { 
      icon: Globe, 
      title: isPt ? 'Mobilidade Global' : isFr ? 'Mobilité Globale' : 'Global Mobility', 
      desc: isPt 
        ? 'Conectamos pessoas a oportunidades em todo o mundo, eliminando barreiras geográficas e burocráticas.'
        : isFr 
          ? 'Nous connectons les personnes aux opportunités mondiales en éliminant les barrières géographiques.'
          : 'Connecting individuals to global opportunities, removing geographical and bureaucratic friction.' 
    },
    { 
      icon: Users, 
      title: isPt ? 'Comunidade Solidária' : isFr ? 'Communauté Solidaire' : 'Supportive Community', 
      desc: isPt 
        ? 'Fomentamos um ecossistema ativo de ajuda mútua entre imigrantes, residentes e profissionais qualificados.'
        : isFr 
          ? 'Un écosystème actif d\'entraide entre immigrants, résidents et professionnels qualifiés.'
          : 'Fostering an active ecosystem of mutual support between immigrants, residents, and verified experts.' 
    },
    { 
      icon: Award, 
      title: isPt ? 'Excelência & Rigor' : isFr ? 'Excellence & Rigueur' : 'Excellence & Rigor', 
      desc: isPt 
        ? 'Buscamos os mais altos padrões de qualidade em todos os serviços, parcerias e consultorias prestadas.'
        : isFr 
          ? 'Nous visons les plus hauts standards de qualité dans tous nos services et partenariats.'
          : 'We maintain the highest standards of quality across all services, verified partnerships, and advisory.' 
    }
  ];

  const milestones = [
    { 
      year: '2024', 
      title: isPt ? 'Fundação da IMMIGRATION7' : isFr ? 'Fondation d\'IMMIGRATION7' : 'IMMIGRATION7 Founded',
      event: isPt 
        ? 'Lançamento da visão por David Cumbo (D.C) para humanizar a mobilidade internacional e conectar migrantes.'
        : isFr 
          ? 'Lancement de la vision par David Cumbo (D.C) pour humaniser la mobilité internationale.'
          : 'Vision launched by David Cumbo (D.C) to humanize international mobility and empower migrants.' 
    },
    { 
      year: '2025', 
      title: isPt ? 'Expansão do Ecossistema 360°' : isFr ? 'Expansion de l\'Écosystème 360°' : '360° Ecosystem Expansion',
      event: isPt 
        ? 'Integração de serviços de alojamento, empregabilidade, comunidade em tempo real e assessoria jurídica.'
        : isFr 
          ? 'Intégration du logement, de l\'emploi, de la communauté en temps réel et des conseils juridiques.'
          : 'Integration of housing, job matching, real-time community groups, and certified legal advisory.' 
    },
    { 
      year: '2026', 
      title: isPt ? 'Referência em Mobilidade Global' : isFr ? 'Référence en Mobilité Globale' : 'Global Mobility Leader',
      event: isPt 
        ? 'Consolidação como a principal plataforma multifuncional de imigração e integração comunitária.'
        : isFr 
          ? 'Consolidation en tant que principale plateforme multifonctionnelle de migration et d\'intégration.'
          : 'Established as the leading all-in-one platform for international relocation and community integration.' 
    }
  ];

  const pillars = [
    {
      icon: Briefcase,
      title: isPt ? 'Carreira & Oportunidades' : isFr ? 'Carrière & Emploi' : 'Careers & Jobs',
      desc: isPt ? 'Anúncios de trabalho verificados e ligação direta a recrutadores internacionais.' : 'Verified job opportunities and direct connections to international recruiters.'
    },
    {
      icon: Home,
      title: isPt ? 'Alojamento & Arrendamento' : isFr ? 'Logement & Location' : 'Housing & Rentals',
      desc: isPt ? 'Ofertas de habitação seguras para uma transição sem sobressaltos.' : 'Secure housing listings for a smooth transition to your new destination.'
    },
    {
      icon: GraduationCap,
      title: isPt ? 'Educação & Bolsas' : isFr ? 'Éducation & Bourses' : 'Education & Scholarships',
      desc: isPt ? 'Acesso a instituições de ensino e oportunidades de bolsas de estudo no estrangeiro.' : 'Access to academic institutions and scholarship opportunities worldwide.'
    },
    {
      icon: MessageSquare,
      title: isPt ? 'Comunidade & Conexões' : isFr ? 'Communauté & Échanges' : 'Community & Social',
      desc: isPt ? 'Grupos de discussão por país, mensagens diretas e rede de apoio entre membros.' : 'Country-specific forums, direct messaging, and an active peer support network.'
    }
  ];

  return (
    <div className="min-h-screen bg-[#0a0a0b] text-[#d7dadc] selection:bg-[#1d9bf0]/30 py-8 px-4 sm:px-6 lg:px-8">
      <div className="max-w-6xl mx-auto space-y-10">
        
        {/* Navigation Bar */}
        <div className="flex items-center justify-between border-b border-[#343536] pb-6">
          <button 
            onClick={() => navigate(-1)}
            className="flex items-center gap-2 px-4 py-2.5 bg-[#272729] hover:bg-[#343536] border border-[#343536] rounded-sm text-white font-black text-[10px] uppercase tracking-widest italic transition-all cursor-pointer active:scale-95"
          >
            <ArrowLeft size={14} />
            <span>{isPt ? 'Voltar' : isFr ? 'Retour' : 'Back'}</span>
          </button>

          <Link to="/" className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-sm bg-white p-1 flex items-center justify-center border border-[#343536]">
              <img src={logoImg} alt="IMMIGRATION7" className="w-full h-full object-contain" />
            </div>
            <span className="text-base font-black tracking-widest text-white uppercase italic">IMMIGRATION7</span>
          </Link>
        </div>

        {/* Hero Section Banner */}
        <section className="relative rounded-sm overflow-hidden border border-[#343536] bg-[#1a1a1b] p-6 sm:p-12 shadow-xl">
          <div 
            className="absolute inset-0 z-0 opacity-15 grayscale pointer-events-none"
            style={{ 
              backgroundImage: 'url("https://images.unsplash.com/photo-1486406146926-c627a92ad1ab?auto=format&fit=crop&q=80&w=2000")',
              backgroundSize: 'cover',
              backgroundPosition: 'center',
            }}
          />
          <div className="absolute inset-0 bg-gradient-to-r from-[#1a1a1b] via-[#1a1a1b]/95 to-transparent z-0" />
          
          <div className="relative z-10 max-w-3xl space-y-5">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-sm bg-[#1d9bf0]/10 border border-[#1d9bf0]/20 text-[#1d9bf0] text-[9px] font-black uppercase tracking-widest italic">
              <Globe size={13} /> 
              <span>{isPt ? 'Sobre a IMMIGRATION7' : isFr ? 'À Propos d\'IMMIGRATION7' : 'About IMMIGRATION7'}</span>
            </div>
            
            <h1 className="text-2xl sm:text-4xl font-black tracking-tight text-white uppercase italic leading-tight">
              {isPt ? 'Transformando a ' : isFr ? 'Transformer la ' : 'Transforming '}
              <span className="text-[#1d9bf0]">{isPt ? 'Mobilidade Humana Global' : isFr ? 'Mobilité Mondiale' : 'Global Mobility'}</span>
            </h1>

            <p className="text-xs sm:text-sm text-[#818384] leading-relaxed font-bold uppercase tracking-wider italic">
              {isPt 
                ? 'A IMMIGRATION7 é o ecossistema tecnológico definitivo concebido para simplificar, orientar e unir pessoas durante todo o seu processo de transição internacional, desde os primeiros passos legais até à plena integração no novo destino.'
                : isFr 
                  ? 'IMMIGRATION7 est l\'écosystème technologique ultime conçu pour simplifier, guider et rassembler les personnes lors de leur transition internationale.'
                  : 'IMMIGRATION7 is the ultimate technological ecosystem built to simplify, guide, and connect individuals throughout their international relocation.'}
            </p>

            <div className="flex flex-wrap gap-3 pt-2">
              <div className="flex items-center gap-2 text-[10px] font-black uppercase tracking-widest text-white italic bg-[#272729] px-3.5 py-2 rounded-sm border border-[#343536]">
                <CheckCircle2 size={14} className="text-[#1d9bf0]" />
                <span>{isPt ? 'Plataforma Verificada' : 'Verified Platform'}</span>
              </div>
              <div className="flex items-center gap-2 text-[10px] font-black uppercase tracking-widest text-white italic bg-[#272729] px-3.5 py-2 rounded-sm border border-[#343536]">
                <Lock size={14} className="text-[#1d9bf0]" />
                <span>{isPt ? 'Segurança & Privacidade' : 'Security & Privacy'}</span>
              </div>
              <div className="flex items-center gap-2 text-[10px] font-black uppercase tracking-widest text-white italic bg-[#272729] px-3.5 py-2 rounded-sm border border-[#343536]">
                <Sparkles size={14} className="text-[#1d9bf0]" />
                <span>{isPt ? 'Rede Global' : 'Global Network'}</span>
              </div>
            </div>
          </div>
        </section>

        {/* Founder Section */}
        <section className="bg-[#1a1a1b] border border-[#343536] rounded-sm p-6 sm:p-10 shadow-lg">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-8 items-center">
            
            <div className="md:col-span-5 relative">
              <div className="aspect-[4/5] rounded-sm overflow-hidden border border-[#343536] shadow-xl relative bg-[#0a0a0b]">
                <img 
                  src="/regenerated_image_1777540600373.png" 
                  alt="David Cumbo (D.C)"
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-transparent to-transparent" />
                <div className="absolute bottom-4 left-4 right-4 p-3.5 bg-[#1a1a1b] border border-[#343536] rounded-sm">
                  <p className="text-[#1d9bf0] font-black uppercase tracking-widest text-[9px] italic mb-0.5">Founder & CEO</p>
                  <h3 className="text-lg font-black text-white uppercase italic">David Cumbo</h3>
                  <p className="text-[#818384] text-[10px] font-bold uppercase tracking-wider italic">
                    {isPt ? 'Conhecido globalmente como' : 'Known globally as'} <span className="font-black text-white">D.C</span>
                  </p>
                </div>
              </div>
            </div>

            <div className="md:col-span-7 space-y-4">
              <div className="inline-flex items-center gap-2 text-[10px] font-black uppercase tracking-widest text-[#1d9bf0] italic">
                <Heart size={14} />
                <span>{isPt ? 'Visão do Fundador' : isFr ? 'Vision du Fondateur' : 'Founder Vision'}</span>
              </div>

              <h2 className="text-xl sm:text-2xl font-black text-white tracking-widest uppercase italic">
                {isPt ? 'Humanizando a Burocracia Internacional' : isFr ? 'Humaniser la Bureaucratie' : 'Humanizing Relocation'}
              </h2>

              <div className="w-12 h-0.5 bg-[#1d9bf0]" />

              <blockquote className="text-xs sm:text-sm text-white italic bg-[#272729] p-4 rounded-sm border-l-2 border-[#1d9bf0] font-medium leading-relaxed">
                "{isPt 
                  ? 'A IMMIGRATION7 nasceu do propósito de garantir que nenhum imigrante enfrente os desafios da expatriação sem apoio, clareza e dignidade. Criamos uma bússola segura para conectar pessoas a novas oportunidades.'
                  : isFr 
                    ? 'IMMIGRATION7 est née avec pour objectif de veiller à ce qu\'aucun immigrant ne soit confronté seul aux défis de l\'expatriation. Nous avons créé une boussole sûre pour guider chacun.'
                    : 'IMMIGRATION7 was born to ensure no migrant faces international relocation without clarity, safety, and dignity. We created a trustworthy compass to guide every journey.'}"
              </blockquote>

              <p className="text-[11px] text-[#818384] font-bold uppercase tracking-wider italic leading-relaxed">
                {isPt
                  ? 'David Cumbo, carinhosamente apelidado por sua comunidade como D.C, idealizou a plataforma para transformar um processo tradicionalmente burocrático e fragmentado num ambiente digital seguro, ágil e centrado nas pessoas.'
                  : 'David Cumbo (D.C) envisioned the platform to transform a fragmented and bureaucratic procedure into a secure, streamlined, and community-driven digital space.'}
              </p>
            </div>

          </div>
        </section>

        {/* Mission, Vision, Solution */}
        <section className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="bg-[#1a1a1b] border border-[#343536] rounded-sm p-6 space-y-3 hover:border-white/20 transition-all">
            <div className="w-10 h-10 rounded-sm bg-[#1d9bf0]/10 border border-[#1d9bf0]/20 flex items-center justify-center text-[#1d9bf0]">
              <Target size={20} />
            </div>
            <h3 className="text-sm font-black text-white uppercase tracking-widest italic">
              {isPt ? 'Nossa Missão' : isFr ? 'Notre Mission' : 'Our Mission'}
            </h3>
            <p className="text-xs text-[#818384] leading-relaxed font-medium">
              {isPt
                ? 'Simplificar e proteger cada etapa da mobilidade internacional através de tecnologia transparente, ligação a especialistas credenciados e apoio comunitário contínuo.'
                : 'To simplify and safeguard every stage of international migration through transparent technology, verified specialists, and non-stop community support.'}
            </p>
          </div>

          <div className="bg-[#1a1a1b] border border-[#343536] rounded-sm p-6 space-y-3 hover:border-white/20 transition-all">
            <div className="w-10 h-10 rounded-sm bg-[#1d9bf0]/10 border border-[#1d9bf0]/20 flex items-center justify-center text-[#1d9bf0]">
              <Eye size={20} />
            </div>
            <h3 className="text-sm font-black text-white uppercase tracking-widest italic">
              {isPt ? 'Nossa Visão' : isFr ? 'Notre Vision' : 'Our Vision'}
            </h3>
            <p className="text-xs text-[#818384] leading-relaxed font-medium">
              {isPt
                ? 'Ser o ponto de partida indispensável e a comunidade global mais confiável para qualquer pessoa que planeie viver, trabalhar ou estudar no estrangeiro.'
                : 'To be the trusted global starting point and premier network for anyone planning to live, work, or study abroad.'}
            </p>
          </div>

          <div className="bg-[#1a1a1b] border border-[#343536] rounded-sm p-6 space-y-3 hover:border-white/20 transition-all">
            <div className="w-10 h-10 rounded-sm bg-[#1d9bf0]/10 border border-[#1d9bf0]/20 flex items-center justify-center text-[#1d9bf0]">
              <Compass size={20} />
            </div>
            <h3 className="text-sm font-black text-white uppercase tracking-widest italic">
              {isPt ? 'Solução Integrada' : isFr ? 'Solution Intégrée' : 'Integrated Solution'}
            </h3>
            <p className="text-xs text-[#818384] leading-relaxed font-medium">
              {isPt
                ? 'Oferecemos um ecossistema completo que unifica preparação de vistos, habitação, oportunidades de trabalho, rede social e agendamentos de assessoria.'
                : 'An all-in-one platform unifying visa preparation, housing, job opportunities, peer groups, and verified legal consultations.'}
            </p>
          </div>
        </section>

        {/* Ecosystem Pillars */}
        <section className="space-y-5">
          <div className="text-center space-y-1">
            <span className="text-[10px] font-black uppercase tracking-widest text-[#1d9bf0] italic">
              {isPt ? 'Ecossistema IMMIGRATION7' : 'IMMIGRATION7 Platform Ecosystem'}
            </span>
            <h2 className="text-xl sm:text-2xl font-black text-white tracking-widest uppercase italic">
              {isPt ? 'Serviços & Recursos Globais' : 'Global Services & Resources'}
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {pillars.map((item, idx) => (
              <div key={idx} className="bg-[#1a1a1b] border border-[#343536] rounded-sm p-5 space-y-2 hover:border-white/20 transition-all">
                <item.icon size={22} className="text-[#1d9bf0]" />
                <h4 className="text-xs font-black text-white uppercase tracking-wider italic">{item.title}</h4>
                <p className="text-[11px] text-[#818384] leading-relaxed font-medium">{item.desc}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Corporate Values */}
        <section className="bg-[#1a1a1b] border border-[#343536] rounded-sm p-6 sm:p-8 space-y-6">
          <div className="text-center space-y-1">
            <h2 className="text-lg sm:text-xl font-black text-white tracking-widest uppercase italic">
              {isPt ? 'Nossos Valores Fundamentais' : 'Core Organizational Values'}
            </h2>
            <div className="w-12 h-0.5 bg-[#1d9bf0] mx-auto" />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {values.map((v, i) => (
              <div key={i} className="bg-[#272729] p-4 rounded-sm border border-[#343536] space-y-2">
                <v.icon size={20} className="text-[#1d9bf0]" />
                <h4 className="text-xs font-black text-white uppercase tracking-wider italic">{v.title}</h4>
                <p className="text-[11px] text-[#818384] leading-relaxed font-medium">{v.desc}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Timeline Trajectory */}
        <section className="space-y-6">
          <div className="text-center space-y-1">
            <h2 className="text-lg sm:text-xl font-black text-white tracking-widest uppercase italic">
              {isPt ? 'Nossa Trajetória' : 'Our Milestone History'}
            </h2>
            <div className="w-12 h-0.5 bg-[#1d9bf0] mx-auto" />
          </div>

          <div className="max-w-3xl mx-auto space-y-4">
            {milestones.map((m, i) => (
              <div key={i} className="flex gap-4 items-center bg-[#1a1a1b] border border-[#343536] p-4 rounded-sm">
                <div className="px-3 py-1.5 bg-[#1d9bf0] text-black font-black text-[10px] uppercase tracking-widest rounded-sm shrink-0 italic">
                  {m.year}
                </div>
                <div className="space-y-0.5">
                  <h4 className="text-xs font-black text-white uppercase tracking-wider italic">{m.title}</h4>
                  <p className="text-[11px] text-[#818384] leading-relaxed font-medium">{m.event}</p>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Footer Navigation & Legal Links */}
        <section className="border-t border-[#343536] pt-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-[10px] font-black uppercase tracking-widest text-[#818384] italic">
          <div>
            © {new Date().getFullYear()} IMMIGRATION7, Inc. {isPt ? 'Criado por David Cumbo (D.C).' : 'Founded by David Cumbo (D.C).'}
          </div>

          <div className="flex flex-wrap items-center gap-4 text-white">
            <Link to="/terms" className="hover:text-[#1d9bf0] transition-colors">
              {isPt ? 'Termos de Serviço' : 'Terms of Service'}
            </Link>
            <Link to="/privacy" className="hover:text-[#1d9bf0] transition-colors">
              {isPt ? 'Política de Privacidade' : 'Privacy Policy'}
            </Link>
            <Link to="/cookies" className="hover:text-[#1d9bf0] transition-colors">
              {isPt ? 'Política de Cookies' : 'Cookie Policy'}
            </Link>
            <Link to="/accessibility" className="hover:text-[#1d9bf0] transition-colors">
              {isPt ? 'Acessibilidade' : 'Accessibility'}
            </Link>
          </div>
        </section>

      </div>
    </div>
  );
}
