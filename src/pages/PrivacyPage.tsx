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
  const { language } = useLanguage();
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
              ? 'No IMMIGRATION7, a privacidade e a segurança dos dados pessoais dos nossos utilizadores são pilares fundamentais. Esta política descreve como recolhemos, utilizamos, protegemos e gerimos as suas informações.'
              : isFr
                ? 'Chez IMMIGRATION7, la confidentialité de vos données est une priorité absolue. Nous appliquons les standards RGPD et réglementations internationales.'
                : 'At IMMIGRATION7, user privacy and data security are core values. This policy details how we collect, store, process, and protect your personal data.'}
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
          <ul className="list-disc pl-5 space-y-2 text-[#d7dadc]">
            <li>
              <strong className="text-white">{isPt ? 'Registo e Conta:' : isFr ? 'Compte :' : 'Account Data:'}</strong>{' '}
              {isPt ? 'Nome completo, e-mail, telefone, foto de perfil e credenciais salvas em segurança.' : 'Full name, email address, phone number, profile photo, and secure tokens.'}
            </li>
            <li>
              <strong className="text-white">{isPt ? 'Perfil de Migração:' : isFr ? 'Profil de migration :' : 'Migration Profile:'}</strong>{' '}
              {isPt ? 'País de origem, país de destino, profissão e preferências de aconselhamento.' : 'Country of origin, target destination, occupation, and guidance interests.'}
            </li>
            <li>
              <strong className="text-white">{isPt ? 'Interações da Comunidade:' : isFr ? 'Interactions :' : 'Community Content:'}</strong>{' '}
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
              ? 'O IMMIGRATION7 NUNCA vende os seus dados pessoais a empresas de publicidade. A partilha ocorre exclusivamente para cumprir agendamentos solicitados pelo utilizador ou cumprir requisições legais.'
              : isFr
                ? 'IMMIGRATION7 ne vend JAMAIS vos données personnelles. Le partage est strictement limité aux demandes de services.'
                : 'IMMIGRATION7 NEVER sells your personal information. Data sharing is limited to user-requested services and lawful compliance.'}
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
              <Shield size={13} />
              <span>{isPt ? 'Proteção de Dados' : isFr ? 'Protection des Données' : 'Data Protection'}</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-black text-white uppercase italic tracking-widest">
              {isPt ? 'Política de Privacidade' : isFr ? 'Politique de Confidentialité' : 'Privacy Policy'}
            </h1>
            <p className="text-[10px] sm:text-xs text-[#818384] font-black uppercase tracking-widest italic leading-relaxed">
              {isPt 
                ? 'Transparência total no tratamento das suas informações pessoais no IMMIGRATION7. Atualizado em 23 de Julho de 2026.'
                : isFr 
                  ? 'Protection et transparence dans la gestion de vos données. Mis à jour le 23 juillet 2026.'
                  : 'Total transparency regarding your personal data at IMMIGRATION7. Last updated July 23, 2026.'}
            </p>

            <div className="pt-2">
              <div className="relative max-w-md">
                <Search size={14} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-500" />
                <input 
                  type="text" 
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={isPt ? 'Pesquisar na privacidade...' : isFr ? 'Rechercher...' : 'Search privacy...'}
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
