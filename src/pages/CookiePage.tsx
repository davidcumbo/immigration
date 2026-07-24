import React, { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { motion } from 'motion/react';
import { 
  ArrowLeft, 
  Cookie, 
  Search, 
  Mail, 
  CheckCircle2
} from 'lucide-react';
import { useLanguage } from '../lib/LanguageContext';
import logoImg from '../assets/images/regenerated_image_1778660882384.png';

export function CookiePage() {
  const navigate = useNavigate();
  const { language } = useLanguage();
  const [activeSection, setActiveSection] = useState<string>('o-que-sao');
  const [searchQuery, setSearchQuery] = useState('');

  const isPt = language === 'pt';
  const isFr = language === 'fr';

  const sections = [
    {
      id: 'o-que-sao',
      title: isPt ? '1. O que são Cookies?' : isFr ? '1. Qu\'est-ce qu\'un Cookie ?' : '1. What Are Cookies?',
      render: () => (
        <div className="space-y-3">
          <p>
            {isPt 
              ? 'Cookies e tecnologias de armazenamento local são pequenos ficheiros guardados no seu navegador ao utilizar o IMMIGRATION7. Permitem que a plataforma funcione em segurança e guarde o seu estado de login.'
              : isFr
                ? 'Les cookies sont de petits fichiers texte enregistrés sur votre appareil lors de votre navigation pour maintenir votre connexion sécurisée.'
                : 'Cookies and local storage are small files saved on your browser when visiting IMMIGRATION7 to enable secure authentication and app functionality.'}
          </p>
        </div>
      )
    },
    {
      id: 'categorias',
      title: isPt ? '2. Categorias de Cookies Utilizadas' : isFr ? '2. Catégories de Cookies' : '2. Categories of Cookies Used',
      render: () => (
        <div className="space-y-3">
          <ul className="space-y-3">
            <li className="bg-[#272729] p-4 rounded-sm border border-[#343536]">
              <div className="flex items-center justify-between mb-1.5">
                <span className="font-black text-white text-xs uppercase tracking-wider italic">
                  {isPt ? '1. Estritamente Necessários' : '1. Strictly Necessary Cookies'}
                </span>
                <span className="px-2 py-0.5 rounded-sm text-[9px] font-black uppercase tracking-widest bg-[#1d9bf0] text-black italic">
                  {isPt ? 'Essencial' : 'Essential'}
                </span>
              </div>
              <p className="text-xs text-[#818384] font-medium leading-relaxed">
                {isPt 
                  ? 'Essenciais para autenticação de conta, tokens de segurança da sessão e navegação nas páginas protegidas.'
                  : 'Essential for account authentication, security tokens, and routing within protected app areas.'}
              </p>
            </li>

            <li className="bg-[#272729] p-4 rounded-sm border border-[#343536]">
              <div className="flex items-center justify-between mb-1.5">
                <span className="font-black text-white text-xs uppercase tracking-wider italic">
                  {isPt ? '2. Preferências e Idioma' : '2. Preference & Language Cookies'}
                </span>
                <span className="px-2 py-0.5 rounded-sm text-[9px] font-black uppercase tracking-widest bg-[#1a1a1b] text-gray-300 border border-[#343536] italic">
                  {isPt ? 'Funcional' : 'Functional'}
                </span>
              </div>
              <p className="text-xs text-[#818384] font-medium leading-relaxed">
                {isPt 
                  ? 'Guardam a sua escolha de idioma (Português, Inglês, Francês) e definições personalizadas do utilizador.'
                  : 'Saves your active language choice (PT, EN, FR) and custom layout preferences.'}
              </p>
            </li>
          </ul>
        </div>
      )
    },
    {
      id: 'gestao',
      title: isPt ? '3. Gestão e Desativação' : isFr ? '3. Gestion des Cookies' : '3. Managing Cookie Preferences',
      render: () => (
        <div className="space-y-3">
          <p>
            {isPt
              ? 'Pode gerir, limpar ou bloquear os cookies diretamente nas definições de Privacidade e Segurança do seu navegador de internet.'
              : isFr
                ? 'Vous pouvez gérer ou désactiver les cookies dans les paramètres de votre navigateur.'
                : 'You can manage, clear, or block cookies at any time through your browser\'s Privacy and Security settings.'}
          </p>
        </div>
      )
    },
    {
      id: 'contacto',
      title: isPt ? '4. Contacto sobre Cookies' : isFr ? '4. Contact Cookies' : '4. Cookie Questions',
      render: () => (
        <div className="space-y-3">
          <p>
            {isPt
              ? 'Se tiver dúvidas sobre o uso de cookies no IMMIGRATION7, envie-nos uma mensagem:'
              : isFr
                ? 'Pour toute question sur les cookies :'
                : 'For questions regarding cookie usage at IMMIGRATION7, contact us:'}
          </p>
          <div className="flex items-center gap-3 bg-[#272729] p-3.5 rounded-sm border border-[#343536]">
            <Mail className="text-[#1d9bf0]" size={18} />
            <span className="text-white text-xs font-black uppercase tracking-wider italic">privacy@immigration7.com</span>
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
        
        {/* Navigation */}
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
              <Cookie size={13} />
              <span>{isPt ? 'Política de Cookies' : isFr ? 'Politique des Cookies' : 'Cookie Policy'}</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-black text-white uppercase italic tracking-widest">
              {isPt ? 'Uso de Cookies' : isFr ? 'Utilisation des Cookies' : 'Cookie Use'}
            </h1>
            <p className="text-[10px] sm:text-xs text-[#818384] font-black uppercase tracking-widest italic leading-relaxed">
              {isPt 
                ? 'Como o IMMIGRATION7 utiliza cookies e armazenamento seguro para garantir a sua navegação. Atualizado em 23 de Julho de 2026.'
                : isFr 
                  ? 'Gestion et utilisation des cookies sur IMMIGRATION7. Mis à jour le 23 juillet 2026.'
                  : 'How IMMIGRATION7 uses cookies and secure storage to ensure smooth navigation. Last updated July 23, 2026.'}
            </p>

            <div className="pt-2">
              <div className="relative max-w-md">
                <Search size={14} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-500" />
                <input 
                  type="text" 
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={isPt ? 'Pesquisar sobre cookies...' : isFr ? 'Rechercher...' : 'Search cookies...'}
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

      </div>
    </div>
  );
}
