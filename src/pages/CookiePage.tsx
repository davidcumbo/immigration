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
  const { language, t } = useLanguage();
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
              ? 'Cookies e tecnologias de armazenamento local são pequenos ficheiros guardados no seu navegador ao utilizar o HIMMIH. Permitem que a plataforma funcione em segurança e guarde o seu estado de login.'
              : isFr
                ? 'Les cookies sont de petits fichiers texte enregistrés sur votre appareil lors de votre navigation pour maintenir votre connexion sécurisée.'
                : 'Cookies and local storage are small files saved on your browser when visiting HIMMIH to enable secure authentication and app functionality.'}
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
            <li className="bg-surface-2 p-4 rounded-sm border border-border">
              <div className="flex items-center justify-between mb-1.5">
                <span className="font-semibold text-foreground text-xs">
                  {isPt ? '1. Estritamente Necessários' : '1. Strictly Necessary Cookies'}
                </span>
                <span className="px-2 py-0.5 rounded-sm text-xs font-semibold bg-accent text-accent-foreground">
                  {isPt ? 'Essencial' : 'Essential'}
                </span>
              </div>
              <p className="text-xs text-muted-foreground font-medium leading-relaxed">
                {isPt 
                  ? 'Essenciais para autenticação de conta, tokens de segurança da sessão e navegação nas páginas protegidas.'
                  : 'Essential for account authentication, security tokens, and routing within protected app areas.'}
              </p>
            </li>

            <li className="bg-surface-2 p-4 rounded-sm border border-border">
              <div className="flex items-center justify-between mb-1.5">
                <span className="font-semibold text-foreground text-xs">
                  {isPt ? '2. Preferências e Idioma' : '2. Preference & Language Cookies'}
                </span>
                <span className="px-2 py-0.5 rounded-sm text-xs font-semibold bg-surface text-gray-300 border border-border">
                  {isPt ? 'Funcional' : 'Functional'}
                </span>
              </div>
              <p className="text-xs text-muted-foreground font-medium leading-relaxed">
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
              ? 'Se tiver dúvidas sobre o uso de cookies no HIMMIH, envie-nos uma mensagem:'
              : isFr
                ? 'Pour toute question sur les cookies :'
                : 'For questions regarding cookie usage at HIMMIH, contact us:'}
          </p>
          <div className="flex items-center gap-3 bg-surface-2 p-3.5 rounded-sm border border-border">
            <Mail className="text-accent" size={18} />
            <span className="text-foreground text-xs font-semibold">privacy@immigration7.com</span>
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
    <div className="min-h-screen bg-background text-foreground py-8 px-4 sm:px-6 lg:px-8">
      <div className="max-w-5xl mx-auto space-y-8">
        
        {/* Navigation */}
        <div className="hidden md:flex items-center justify-between border-b border-border pb-6">
          <button
            onClick={() => navigate(-1)}
            className="flex items-center gap-3 group"
          >
            <span className="w-8 h-8 shrink-0 flex items-center justify-center rounded-sm hover:bg-foreground/5 transition-colors text-slate-400 group-hover:text-foreground">
              <ArrowLeft size={24} />
            </span>
            <span className="text-sm font-semibold text-muted-foreground group-hover:text-foreground transition-colors">{isPt ? 'Voltar' : isFr ? 'Retour' : 'Back'}</span>
          </button>

          <Link to="/" className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-sm bg-white p-1 flex items-center justify-center border border-border">
              <img src={logoImg} alt="HIMMIH" className="w-full h-full object-contain" />
            </div>
            <span className="text-base font-semibold text-foreground">HIMMIH</span>
          </Link>
        </div>

        {/* Hero Banner */}
        <div className="bg-surface border border-border rounded-sm p-6 sm:p-8 relative overflow-hidden">
          <div className="relative z-10 max-w-3xl space-y-3">
            <div className="inline-flex items-center gap-2 px-3 py-1 bg-accent/10 border border-accent/20 rounded-sm text-accent text-xs font-semibold">
              <Cookie size={13} />
              <span>{isPt ? t('cookiePolicy') : isFr ? 'Politique des Cookies' : 'Cookie Policy'}</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-semibold text-foreground">
              {isPt ? 'Uso de Cookies' : isFr ? 'Utilisation des Cookies' : 'Cookie Use'}
            </h1>
            <p className="text-sm sm:text-xs text-muted-foreground font-semibold leading-relaxed">
              {isPt 
                ? 'Como o HIMMIH utiliza cookies e armazenamento seguro para garantir a sua navegação. Atualizado em 23 de Julho de 2026.'
                : isFr 
                  ? 'Gestion et utilisation des cookies sur HIMMIH. Mis à jour le 23 juillet 2026.'
                  : 'How HIMMIH uses cookies and secure storage to ensure smooth navigation. Last updated July 23, 2026.'}
            </p>

            <div className="pt-2">
              <div className="relative max-w-md">
                <Search size={14} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-500" />
                <input 
                  type="text" 
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={isPt ? 'Pesquisar sobre cookies...' : isFr ? 'Rechercher...' : 'Search cookies...'}
                  className="w-full bg-background border border-border hover:border-gray-500 rounded-sm py-2 pl-9 pr-4 text-xs text-foreground placeholder:text-gray-500 focus:outline-none focus:ring-1 focus:ring-accent transition-all font-medium"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Grid Layout */}
        <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
          
          {/* Table of Contents */}
          <div className="lg:col-span-1 space-y-2 sticky top-6 self-start hidden lg:block">
            <h3 className="text-sm font-semibold text-accent mb-3 px-1">
              {isPt ? 'Índice de Secções' : isFr ? 'Sommaire' : 'Table of Contents'}
            </h3>
            <nav className="space-y-1">
              {sections.map((sec) => (
                <a
                  key={sec.id}
                  href={`#${sec.id}`}
                  onClick={() => setActiveSection(sec.id)}
                  className={`block px-3 py-2 rounded-sm text-sm font-semibold transition-all line-clamp-1 border ${
                    activeSection === sec.id 
                      ? 'bg-accent border-accent text-accent-foreground' 
                      : 'bg-surface border-border text-muted-foreground hover:text-foreground hover:bg-surface-2'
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
                className="bg-surface border border-border rounded-sm p-5 space-y-3 hover:border-accent/40 transition-all"
              >
                <h2 className="text-sm sm:text-base font-semibold text-foreground flex items-center gap-2">
                  <span className="w-1.5 h-1.5 rounded-none bg-accent" />
                  {sec.title}
                </h2>
                <div className="text-xs text-foreground leading-relaxed font-medium">
                  {sec.render()}
                </div>
              </motion.div>
            ))}

            {filteredSections.length === 0 && (
              <div className="bg-surface border border-border rounded-sm p-10 text-center text-gray-500 text-xs font-semibold">
                {isPt ? 'Nenhuma secção corresponde à sua pesquisa.' : 'No section matches your search query.'}
              </div>
            )}
          </div>

        </div>

      </div>
    </div>
  );
}
