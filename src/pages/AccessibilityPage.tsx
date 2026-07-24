import React, { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { motion } from 'motion/react';
import { 
  ArrowLeft, 
  Accessibility, 
  Search, 
  Mail, 
  Eye, 
  Keyboard, 
  Volume2, 
  CheckCircle2, 
  Sparkles
} from 'lucide-react';
import { useLanguage } from '../lib/LanguageContext';
import logoImg from '../assets/images/regenerated_image_1778660882384.png';

export function AccessibilityPage() {
  const navigate = useNavigate();
  const { language } = useLanguage();
  const [activeSection, setActiveSection] = useState<string>('compromisso');
  const [searchQuery, setSearchQuery] = useState('');

  const isPt = language === 'pt';
  const isFr = language === 'fr';

  const sections = [
    {
      id: 'compromisso',
      title: isPt ? '1. Compromisso de Acessibilidade' : isFr ? '1. Engagement d\'Accessibilité' : '1. Accessibility Commitment',
      render: () => (
        <div className="space-y-3">
          <p>
            {isPt 
              ? 'No IMMIGRATION7, acreditamos que a mobilidade internacional e o acesso a informação e oportunidades devem ser universais e sem barreiras. Estamos empenhados em garantir que a nossa plataforma digital seja acessível a todas as pessoas, independentemente das suas capacidades físicas, visuais, auditivas ou cognitivas.'
              : isFr
                ? 'Chez IMMIGRATION7, nous croyons que la mobilité internationale doit être accessible à tous. Nous nous engageons à offrir une plateforme numérique conforme aux normes d\'accessibilité universelles.'
                : 'At IMMIGRATION7, we believe international mobility and access to opportunities must be open to everyone without friction. We are dedicated to ensuring our digital platform is fully accessible to users of all physical, visual, auditory, or cognitive abilities.'}
          </p>
          <p>
            {isPt
              ? 'Trabalhamos continuamente para alinhar a experiência do utilizador com as Diretrizes de Acessibilidade para o Conteúdo da Web (WCAG 2.1, Nível AA).'
              : isFr
                ? 'Nous travaillons continuellement pour respecter les Directives d\'Accessibilité aux Contenus Web (WCAG 2.1, Niveau AA).'
                : 'We continuously align our user experience with the Web Content Accessibility Guidelines (WCAG 2.1 Level AA).'}
          </p>
        </div>
      )
    },
    {
      id: 'padroes-visuais',
      title: isPt ? '2. Contrastes e Design Adaptativo' : isFr ? '2. Contrastes et Design Adaptatif' : '2. Contrast & Visual Standards',
      render: () => (
        <div className="space-y-3">
          <p>
            {isPt
              ? 'Concebemos a nossa interface com um esquema de cores de alto contraste, garantindo leitura nítida e reduzindo o cansaço visual:'
              : isFr
                ? 'Notre interface est conçue avec un contraste élevé pour une lisibilité optimale :'
                : 'Our platform is crafted with a high-contrast palette to ensure crystal-clear legibility and minimize eye strain:'}
          </p>
          <ul className="space-y-2.5">
            <li className="bg-[#272729] p-3.5 rounded-sm border border-[#343536] flex items-start gap-3">
              <Eye className="text-[#1d9bf0] shrink-0 mt-0.5" size={18} />
              <div>
                <strong className="text-white text-xs uppercase font-black tracking-wider italic block mb-0.5">
                  {isPt ? 'Contraste WCAG AA Elevado' : 'High WCAG AA Contrast'}
                </strong>
                <span className="text-xs text-[#818384] font-medium leading-relaxed">
                  {isPt 
                    ? 'Textos claros sobre fundos escuros e letras escuras sobre botões em azul de destaque (#1d9bf0).'
                    : 'Crisp white text on slate-black canvases and dark lettering over blue accent controls.'}
                </span>
              </div>
            </li>
            <li className="bg-[#272729] p-3.5 rounded-sm border border-[#343536] flex items-start gap-3">
              <Sparkles className="text-[#1d9bf0] shrink-0 mt-0.5" size={18} />
              <div>
                <strong className="text-white text-xs uppercase font-black tracking-wider italic block mb-0.5">
                  {isPt ? 'Tipografia Escalonável' : 'Scalable Typography'}
                </strong>
                <span className="text-xs text-[#818384] font-medium leading-relaxed">
                  {isPt 
                    ? 'Suporte total para ampliação do texto no navegador até 200% sem perda de funcionalidade ou sobreposição.'
                    : 'Full support for browser text zoom up to 200% without layout disruption.'}
                </span>
              </div>
            </li>
          </ul>
        </div>
      )
    },
    {
      id: 'navegacao-teclado',
      title: isPt ? '3. Navegação por Teclado' : isFr ? '3. Navigation au Clavier' : '3. Keyboard Navigation',
      render: () => (
        <div className="space-y-3">
          <p>
            {isPt
              ? 'Todos os elementos interativos do IMMIGRATION7 (botões, campos de texto, menus e links) são totalmente operáveis por meio de teclado:'
              : isFr
                ? 'Tous les éléments interactifs sont entièrement utilisables au clavier :'
                : 'All interactive controls across IMMIGRATION7 can be accessed using standard keyboard inputs:'}
          </p>
          <div className="bg-[#272729] p-4 rounded-sm border border-[#343536] space-y-2">
            <div className="flex items-center gap-2 text-white text-xs font-black uppercase tracking-wider italic">
              <Keyboard size={16} className="text-[#1d9bf0]" />
              <span>{isPt ? 'Atalhos Principais' : 'Key Commands'}</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-[#818384] font-medium">
              <div><strong className="text-white">Tab:</strong> {isPt ? 'Avançar entre elementos' : 'Move to next interactive element'}</div>
              <div><strong className="text-white">Shift + Tab:</strong> {isPt ? 'Recuar elemento' : 'Move to previous element'}</div>
              <div><strong className="text-white">Enter / Espaço:</strong> {isPt ? 'Ativar botões e links' : 'Activate buttons and links'}</div>
              <div><strong className="text-white">Esc:</strong> {isPt ? 'Fechar modais e menus' : 'Close modals and dropdowns'}</div>
            </div>
          </div>
        </div>
      )
    },
    {
      id: 'leitores-ecra',
      title: isPt ? '4. Leitores de Ecrã e ARIA' : isFr ? '4. Lecteurs d\'Écran et ARIA' : '4. Screen Readers & ARIA',
      render: () => (
        <div className="space-y-3">
          <p>
            {isPt
              ? 'Estruturamos o código HTML utilizando tags semânticas e atributos ARIA para permitir uma experiência fluida com programas de leitura de ecrã (como NVDA, JAWS e VoiceOver).'
              : isFr
                ? 'Nous utilisons des balises sémantiques et attributs ARIA pour les lecteurs d\'écran (VoiceOver, NVDA, JAWS).'
                : 'We build with clean semantic HTML and ARIA landmarks to ensure a smooth experience with screen readers like NVDA, JAWS, and VoiceOver.'}
          </p>
          <ul className="list-disc pl-5 space-y-1.5 text-xs text-[#d7dadc] font-medium">
            <li>{isPt ? 'Textos alternativos em imagens e logótipos informativos.' : 'Descriptive alt text for key visual assets.'}</li>
            <li>{isPt ? 'Rótulos claros em formulários e seletores de opções.' : 'Explicit labels for input forms and select dropdowns.'}</li>
            <li>{isPt ? 'Anúncios de estado em tempo real para ações da comunidade.' : 'Live region status updates for real-time actions.'}</li>
          </ul>
        </div>
      )
    },
    {
      id: 'feedback-acessibilidade',
      title: isPt ? '5. Feedback e Suporte de Acessibilidade' : isFr ? '5. Contact Accessibilité' : '5. Feedback & Support',
      render: () => (
        <div className="space-y-3">
          <p>
            {isPt
              ? 'Se encontrar alguma barreira de acessibilidade ao navegar no IMMIGRATION7 ou pretender sugerir melhorias, a nossa equipa está à sua disposição:'
              : isFr
                ? 'Si vous rencontrez une difficulté d\'accès sur notre plateforme, contactez notre équipe :'
                : 'If you encounter any accessibility barriers on IMMIGRATION7 or wish to request assistance, please reach out directly:'}
          </p>
          <div className="flex items-center gap-3 bg-[#272729] p-3.5 rounded-sm border border-[#343536]">
            <Mail className="text-[#1d9bf0]" size={18} />
            <span className="text-white text-xs font-black uppercase tracking-wider italic">accessibility@immigration7.com</span>
          </div>
        </div>
      )
    }
  ];

  const filteredSections = sections.filter(sec => 
    searchQuery === '' || 
    sec.title.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div className="min-h-screen bg-[#0a0a0b] text-[#d7dadc] py-8 px-4 sm:px-6 lg:px-8">
      <div className="max-w-5xl mx-auto space-y-8">
        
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

        {/* Hero Banner */}
        <div className="bg-[#1a1a1b] border border-[#343536] rounded-sm p-6 sm:p-8 shadow-xl relative overflow-hidden">
          <div className="relative z-10 max-w-3xl space-y-3">
            <div className="inline-flex items-center gap-2 px-3 py-1 bg-[#1d9bf0]/10 border border-[#1d9bf0]/20 rounded-sm text-[#1d9bf0] text-[9px] font-black uppercase tracking-widest italic">
              <Accessibility size={13} />
              <span>{isPt ? 'Inclusão Digital' : isFr ? 'Inclusion Numérique' : 'Digital Inclusion'}</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-black text-white uppercase italic tracking-widest">
              {isPt ? 'Acessibilidade Universal' : isFr ? 'Accessibilité Universelle' : 'Universal Accessibility'}
            </h1>
            <p className="text-[10px] sm:text-xs text-[#818384] font-black uppercase tracking-widest italic leading-relaxed">
              {isPt 
                ? 'Compromisso com o acesso sem barreiras para todos os utilizadores no IMMIGRATION7. Atualizado em 23 de Julho de 2026.'
                : isFr 
                  ? 'Engagement pour un accès universel sans barrières. Mis à jour le 23 juillet 2026.'
                  : 'Commitment to barrier-free digital access for all members at IMMIGRATION7. Last updated July 23, 2026.'}
            </p>

            <div className="pt-2">
              <div className="relative max-w-md">
                <Search size={14} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-500" />
                <input 
                  type="text" 
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={isPt ? 'Pesquisar na acessibilidade...' : isFr ? 'Rechercher...' : 'Search accessibility...'}
                  className="w-full bg-[#0a0a0b] border border-[#343536] hover:border-gray-500 rounded-sm py-2 pl-9 pr-4 text-xs text-white placeholder:text-gray-500 focus:outline-none focus:ring-1 focus:ring-[#1d9bf0] transition-all font-medium"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Grid Layout */}
        <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
          
          {/* Table of Contents */}
          <div className="lg:col-span-1 space-y-2 sticky top-6 self-start hidden lg:block">
            <h3 className="text-[10px] font-black uppercase tracking-widest text-[#1d9bf0] italic mb-3 px-1">
              {isPt ? 'Índice de Secções' : isFr ? 'Sommaire' : 'Table of Contents'}
            </h3>
            <nav className="space-y-1">
              {sections.map((sec) => (
                <a
                  key={sec.id}
                  href={`#${sec.id}`}
                  onClick={() => setActiveSection(sec.id)}
                  className={`block px-3 py-2 rounded-sm text-[10px] font-black uppercase tracking-wider italic transition-all line-clamp-1 border ${
                    activeSection === sec.id 
                      ? 'bg-[#1d9bf0] border-[#1d9bf0] text-black' 
                      : 'bg-[#1a1a1b] border-[#343536] text-[#818384] hover:text-white hover:bg-[#272729]'
                  }`}
                >
                  {sec.title}
                </a>
              ))}
            </nav>
          </div>

          {/* Main Sections */}
          <div className="lg:col-span-3 space-y-4">
            {filteredSections.map((sec) => (
              <motion.div
                key={sec.id}
                id={sec.id}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                className="bg-[#1a1a1b] border border-[#343536] rounded-sm p-5 shadow-sm space-y-3 hover:border-white/20 transition-all"
              >
                <h2 className="text-sm sm:text-base font-black text-white uppercase italic tracking-widest flex items-center gap-2">
                  <span className="w-1.5 h-1.5 rounded-none bg-[#1d9bf0]" />
                  {sec.title}
                </h2>
                <div className="text-xs text-[#d7dadc] leading-relaxed font-medium">
                  {sec.render()}
                </div>
              </motion.div>
            ))}

            {filteredSections.length === 0 && (
              <div className="bg-[#1a1a1b] border border-[#343536] rounded-sm p-10 text-center text-gray-500 text-xs uppercase font-black tracking-widest italic">
                {isPt ? 'Nenhuma secção corresponde à sua pesquisa.' : 'No section matches your search query.'}
              </div>
            )}
          </div>

        </div>

        {/* Footer Navigation & Legal Links */}
        <section className="border-t border-[#343536] pt-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-[10px] font-black uppercase tracking-widest text-[#818384] italic">
          <div>
            © {new Date().getFullYear()} IMMIGRATION7, Inc. {isPt ? 'Criado por David Cumbo (D.C).' : 'Founded by David Cumbo (D.C).'}
          </div>

          <div className="flex flex-wrap items-center gap-4 text-white">
            <Link to="/about" className="hover:text-[#1d9bf0] transition-colors">
              {isPt ? 'Sobre' : 'About'}
            </Link>
            <Link to="/terms" className="hover:text-[#1d9bf0] transition-colors">
              {isPt ? 'Termos de Serviço' : 'Terms of Service'}
            </Link>
            <Link to="/privacy" className="hover:text-[#1d9bf0] transition-colors">
              {isPt ? 'Política de Privacidade' : 'Privacy Policy'}
            </Link>
            <Link to="/cookies" className="hover:text-[#1d9bf0] transition-colors">
              {isPt ? 'Política de Cookies' : 'Cookie Policy'}
            </Link>
          </div>
        </section>

      </div>
    </div>
  );
}
