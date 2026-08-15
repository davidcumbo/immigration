import React, { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { motion } from 'motion/react';
import { 
  ArrowLeft, 
  Shield, 
  Search, 
  Mail, 
  CheckCircle2
} from 'lucide-react';
import { useLanguage } from '../lib/LanguageContext';
import logoImg from '../assets/images/regenerated_image_1778660882384.png';

export function PrivacyPage() {
  const navigate = useNavigate();
  const { language, t } = useLanguage();
  const [activeSection, setActiveSection] = useState<string>('compromisso');
  const [searchQuery, setSearchQuery] = useState('');

  const isPt = language === 'pt';
  const isFr = language === 'fr';

  const sections = [
    {
      id: 'compromisso',
      title: isPt ? '1. Compromisso de Privacidade' : isFr ? '1. Engagement de Confidentialité' : '1. Privacy Commitment',
      render: () => (
        <div className="space-y-3">
          <p>
            {isPt 
              ? 'No HIMMIH, a privacidade e a segurança dos dados pessoais dos nossos utilizadores são pilares fundamentais. Esta política descreve como recolhemos, utilizamos, protegemos e gerimos as suas informações.'
              : isFr
                ? 'Chez HIMMIH, la confidentialité de vos données est une priorité absolue. Nous appliquons les standards RGPD et réglementations internationales.'
                : 'At HIMMIH, user privacy and data security are core values. This policy details how we collect, store, process, and protect your personal data.'}
          </p>
          <p>
            {isPt
              ? 'Cumprimos rigorosamente as disposições do Regulamento Geral sobre a Proteção de Dados (RGPD/GDPR) e da Lei Geral de Proteção de Dados (LGPD).'
              : isFr
                ? 'Nous respectons le Règlement Général sur la Protection des Données (RGPD) et les lois applicables.'
                : 'We strictly comply with the General Data Protection Regulation (GDPR) and international privacy guidelines.'}
          </p>
        </div>
      )
    },
    {
      id: 'dados-recolhidos',
      title: isPt ? '2. Dados Pessoais Recolhidos' : isFr ? '2. Données Collectées' : '2. Information We Collect',
      render: () => (
        <div className="space-y-3">
          <p>
            {isPt
              ? 'Recolhemos apenas as informações estritamente necessárias para a prestação dos nossos serviços:'
              : isFr
                ? 'Nous collectons uniquement les données nécessaires :'
                : 'We collect information strictly necessary to provide and secure our platform services:'}
          </p>
          <ul className="list-disc pl-5 space-y-2 text-foreground">
            <li>
              <strong className="text-foreground">{isPt ? 'Registo e Conta:' : isFr ? 'Compte :' : 'Account Data:'}</strong>{' '}
              {isPt ? 'Nome completo, e-mail, telefone, foto de perfil e credenciais salvas em segurança.' : 'Full name, email address, phone number, profile photo, and secure tokens.'}
            </li>
            <li>
              <strong className="text-foreground">{isPt ? t('migrationProfile') : isFr ? 'Profil de migration :' : 'Migration Profile:'}</strong>{' '}
              {isPt ? 'País de origem, país de destino, profissão e preferências de aconselhamento.' : 'Country of origin, target destination, occupation, and guidance interests.'}
            </li>
            <li>
              <strong className="text-foreground">{isPt ? t('communityInteractions') : isFr ? 'Interactions :' : 'Community Content:'}</strong>{' '}
              {isPt ? 'Publicações em grupos, mensagens diretas e comentários no feed.' : 'Posts in community groups, direct messages, and feed comments.'}
            </li>
          </ul>
        </div>
      )
    },
    {
      id: 'utilizacao-dados',
      title: isPt ? '3. Finalidades do Tratamento' : isFr ? '3. Utilisation des Données' : '3. How We Use Your Data',
      render: () => (
        <div className="space-y-3">
          <p>
            {isPt
              ? 'Os seus dados são utilizados para personalizar a sua jornada de expatriação, permitir contacto seguro com especialistas credenciados e garantir a integridade da comunidade.'
              : isFr
                ? 'Vos données servent à personnaliser votre parcours et assurer la sécurité de la communauté.'
                : 'Your data is processed to personalize your emigration journey, facilitate specialist bookings, and maintain platform security.'}
          </p>
        </div>
      )
    },
    {
      id: 'partilha-dados',
      title: isPt ? '4. Partilha de Informações' : isFr ? '4. Partage de Données' : '4. Data Sharing & Disclosure',
      render: () => (
        <div className="space-y-3">
          <p>
            {isPt
              ? 'O HIMMIH NUNCA vende os seus dados pessoais a empresas de publicidade. A partilha ocorre exclusivamente para cumprir agendamentos solicitados pelo utilizador ou cumprir requisições legais.'
              : isFr
                ? 'HIMMIH ne vend JAMAIS vos données personnelles. Le partage est strictement limité aux demandes de services.'
                : 'HIMMIH NEVER sells your personal information. Data sharing is limited to user-requested services and lawful compliance.'}
          </p>
        </div>
      )
    },
    {
      id: 'direitos',
      title: isPt ? '5. Os Seus Direitos de Privacidade' : isFr ? '5. Vos Droits' : '5. Your Data Rights',
      render: () => (
        <div className="space-y-3">
          <p>
            {isPt
              ? 'Possui o direito de aceder, corrigir, exportar ou solicitar a eliminação definitiva da sua conta e dados armazenados através das Configurações do seu Perfil.'
              : isFr
                ? 'Vous disposez d\'un droit d\'accès, de rectification, de portabilité et de suppression de vos données.'
                : 'You have the right to access, rectify, export, or permanently delete your account data via Profile Settings.'}
          </p>
        </div>
      )
    },
    {
      id: 'contacto-dpo',
      title: isPt ? '6. Contacto de Privacidade (DPO)' : isFr ? '6. Contact Confidentialité' : '6. Privacy Contact',
      render: () => (
        <div className="space-y-3">
          <p>
            {isPt
              ? 'Para exercer os seus direitos de privacidade ou esclarecer dúvidas, contacte:'
              : isFr
                ? 'Pour toute question concernant vos données :'
                : 'To exercise your privacy rights or request information, contact:'}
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
              <Shield size={13} />
              <span>{isPt ? t('dataProtection') : isFr ? 'Protection des Données' : 'Data Protection'}</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-semibold text-foreground">
              {isPt ? 'Política de Privacidade' : isFr ? 'Politique de Confidentialité' : 'Privacy Policy'}
            </h1>
            <p className="text-sm sm:text-xs text-muted-foreground font-semibold leading-relaxed">
              {isPt 
                ? 'Transparência total no tratamento das suas informações pessoais no HIMMIH. Atualizado em 23 de Julho de 2026.'
                : isFr 
                  ? 'Protection et transparence dans la gestion de vos données. Mis à jour le 23 juillet 2026.'
                  : 'Total transparency regarding your personal data at HIMMIH. Last updated July 23, 2026.'}
            </p>

            <div className="pt-2">
              <div className="relative max-w-md">
                <Search size={14} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-500" />
                <input 
                  type="text" 
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={isPt ? 'Pesquisar na privacidade...' : isFr ? 'Rechercher...' : 'Search privacy...'}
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
