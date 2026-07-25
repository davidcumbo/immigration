import React, { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { motion } from 'motion/react';
import { 
  ArrowLeft, 
  Scale, 
  Search, 
  Mail, 
  AlertCircle
} from 'lucide-react';
import { useLanguage } from '../lib/LanguageContext';
import logoImg from '../assets/images/regenerated_image_1778660882384.png';

export function TermsPage() {
  const navigate = useNavigate();
  const { language } = useLanguage();
  const [activeSection, setActiveSection] = useState<string>('aceitacao');
  const [searchQuery, setSearchQuery] = useState('');

  const isPt = language === 'pt';
  const isFr = language === 'fr';

  const sections = [
    {
      id: 'aceitacao',
      title: isPt ? '1. Aceitação dos Termos' : isFr ? '1. Acceptation des conditions' : '1. Acceptance of Terms',
      render: () => (
        <div className="space-y-3">
          <p>
            {isPt 
              ? 'Ao aceder, navegar ou utilizar a plataforma IMMIGRATION7 (incluindo a nossa aplicação web, serviços móveis e APIs conexas), confirma que leu, compreendeu e concorda em ficar vinculado a estes Termos de Serviço.'
              : isFr
                ? 'En accédant, naviguant ou utilisant la plateforme IMMIGRATION7, vous confirmez avoir lu, compris et accepté d\'être lié par ces Conditions d\'utilisation.'
                : 'By accessing, browsing, or using the IMMIGRATION7 platform, you acknowledge that you have read, understood, and agree to be bound by these Terms of Service.'}
          </p>
          <p>
            {isPt 
              ? 'Se não concordar com qualquer parte destes termos, não deverá utilizar a nossa plataforma. O IMMIGRATION7 reserva-se o direito de atualizar estes termos periodicamente.'
              : isFr
                ? 'Si vous n\'acceptez pas ces conditions, vous ne devez pas utiliser notre plateforme. Nous nous réservons le droit de les modifier.'
                : 'If you do not agree to these terms, you must not use our platform. IMMIGRATION7 reserves the right to update these terms periodically.'}
          </p>
        </div>
      )
    },
    {
      id: 'elegibilidade',
      title: isPt ? '2. Elegibilidade e Registo de Conta' : isFr ? '2. Éligibilité et Inscription' : '2. Eligibility & Registration',
      render: () => (
        <div className="space-y-3">
          <p>
            {isPt
              ? 'Para criar uma conta e utilizar as funcionalidades do IMMIGRATION7, deve ter pelo menos 18 anos de idade ou dispor de autorização legal aplicável.'
              : isFr
                ? 'Pour utiliser IMMIGRATION7, vous devez avoir au moins 18 ans ou disposer d\'une autorisation légale.'
                : 'To create an account and access IMMIGRATION7 features, you must be at least 18 years old or possess valid legal consent.'}
          </p>
          <ul className="list-disc pl-5 space-y-2 text-foreground">
            <li>
              <strong className="text-foreground">{isPt ? 'Veracidade das Informações:' : isFr ? 'Exactitude :' : 'Information Accuracy:'}</strong>{' '}
              {isPt 
                ? 'Fornecer dados verdadeiros, exatos e atualizados no momento do registo.'
                : isFr
                  ? 'Fournir des informations exactes et à jour lors de l\'inscription.'
                  : 'Provide accurate, complete, and current information during registration.'}
            </li>
            <li>
              <strong className="text-foreground">{isPt ? 'Segurança da Conta:' : isFr ? 'Sécurité du compte :' : 'Account Security:'}</strong>{' '}
              {isPt
                ? 'Manter a confidencialidade das credenciais de acesso sob a sua inteira responsabilidade.'
                : isFr
                  ? 'Maintenir la confidentialité de vos identifiants.'
                  : 'Maintain the confidentiality of your credentials under your sole responsibility.'}
            </li>
          </ul>
        </div>
      )
    },
    {
      id: 'servicos-especialistas',
      title: isPt ? '3. Natureza dos Serviços e Especialistas' : isFr ? '3. Nature des Services et Spécialistes' : '3. Nature of Services & Specialists',
      render: () => (
        <div className="space-y-3">
          <p>
            {isPt
              ? 'O IMMIGRATION7 opera como um diretório global e plataforma comunitária de ligação entre migrantes e especialistas independentes (advogados, consultores, alojamentos e empregadores).'
              : isFr
                ? 'IMMIGRATION7 est un répertoire mondial connectant les membres avec des spécialistes indépendants.'
                : 'IMMIGRATION7 acts as a global directory and community platform connecting migrants with independent specialists.'}
          </p>
          <div className="bg-surface-2 p-3.5 rounded-sm border border-border flex items-start gap-3">
            <AlertCircle size={18} className="text-accent shrink-0 mt-0.5" />
            <p className="text-xs text-foreground">
              {isPt 
                ? 'A prestação direta de aconselhamento jurídico é da exclusiva responsabilidade dos profissionais independentes devidamente credenciados.'
                : 'Direct legal counsel is the sole responsibility of individual certified independent professionals.'}
            </p>
          </div>
        </div>
      )
    },
    {
      id: 'conduta-utilizador',
      title: isPt ? '4. Conduta do Utilizador e Conteúdos' : isFr ? '4. Conduite de l\'Utilisateur' : '4. User Conduct & Content',
      render: () => (
        <div className="space-y-3">
          <p>
            {isPt
              ? 'Ao participar na comunidade (mensagens, fóruns e grupos), concorda em não publicar conteúdos difamatórios, fraudulentos, discriminatórios ou nocivos.'
              : isFr
                ? 'En participant à la communauté, vous vous engagez à ne pas publier de contenu diffamatoire ou frauduleux.'
                : 'When contributing to the community, you agree not to post defamatory, unlawful, or discriminatory content.'}
          </p>
        </div>
      )
    },
    {
      id: 'pagamentos',
      title: isPt ? '5. Agendamentos e Reembolsos' : isFr ? '5. Paiements et Remboursements' : '5. Bookings & Payments',
      render: () => (
        <div className="space-y-3">
          <p>
            {isPt
              ? 'Os pagamentos efetuados para reserva de consultas com especialistas cumprem as políticas de cancelamento exibidas no momento do agendamento.'
              : isFr
                ? 'Les paiements effectués respectent les conditions d\'annulation affichées lors de la réservation.'
                : 'Payments made for specialist consultation bookings adhere to the cancellation terms shown during booking.'}
          </p>
        </div>
      )
    },
    {
      id: 'contacto-legal',
      title: isPt ? '6. Contacto Jurídico' : isFr ? '6. Contact Juridique' : '6. Legal Contact',
      render: () => (
        <div className="space-y-3">
          <p>
            {isPt
              ? 'Para qualquer questão legal referente a estes Termos de Serviço:'
              : isFr
                ? 'Pour toute question juridique concernant ces conditions :'
                : 'For any legal questions regarding these Terms:'}
          </p>
          <div className="flex items-center gap-3 bg-surface-2 p-3.5 rounded-sm border border-border">
            <Mail className="text-accent" size={18} />
            <span className="text-foreground text-xs font-semibold">legal@immigration7.com</span>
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
        <div className="flex items-center justify-between border-b border-border pb-6">
          <button 
            onClick={() => navigate(-1)}
            className="flex items-center gap-2 px-4 py-2.5 bg-surface-2 hover:bg-border border border-border rounded-sm text-foreground font-semibold text-[10px] transition-all cursor-pointer active:scale-95"
          >
            <ArrowLeft size={14} />
            <span>{isPt ? 'Voltar' : isFr ? 'Retour' : 'Back'}</span>
          </button>

          <Link to="/" className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-sm bg-white p-1 flex items-center justify-center border border-border">
              <img src={logoImg} alt="IMMIGRATION7" className="w-full h-full object-contain" />
            </div>
            <span className="text-base font-semibold text-foreground">IMMIGRATION7</span>
          </Link>
        </div>

        {/* Hero Banner */}
        <div className="bg-surface border border-border rounded-sm p-6 sm:p-8 shadow-xl relative overflow-hidden">
          <div className="relative z-10 max-w-3xl space-y-3">
            <div className="inline-flex items-center gap-2 px-3 py-1 bg-accent/10 border border-accent/20 rounded-sm text-accent text-[9px] font-semibold">
              <Scale size={13} />
              <span>{isPt ? 'Condições de Utilização' : isFr ? 'Conditions d\'Utilisation' : 'Terms & Conditions'}</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-semibold text-foreground">
              {isPt ? 'Termos de Serviço' : isFr ? 'Conditions d\'Utilisation' : 'Terms of Service'}
            </h1>
            <p className="text-[10px] sm:text-xs text-muted-foreground font-semibold leading-relaxed">
              {isPt 
                ? 'Direitos e deveres dos utilizadores ao aceder ao ecossistema IMMIGRATION7. Atualizado em 23 de Julho de 2026.'
                : isFr 
                  ? 'Droits et devoirs des utilisateurs sur la plateforme IMMIGRATION7. Mis à jour le 23 juillet 2026.'
                  : 'Rights and responsibilities for members using the IMMIGRATION7 platform. Last updated July 23, 2026.'}
            </p>

            <div className="pt-2">
              <div className="relative max-w-md">
                <Search size={14} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-500" />
                <input 
                  type="text" 
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={isPt ? 'Pesquisar nos termos...' : isFr ? 'Rechercher...' : 'Search terms...'}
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
            <h3 className="text-[10px] font-semibold text-accent mb-3 px-1">
              {isPt ? 'Índice de Secções' : isFr ? 'Sommaire' : 'Table of Contents'}
            </h3>
            <nav className="space-y-1">
              {sections.map((sec) => (
                <a
                  key={sec.id}
                  href={`#${sec.id}`}
                  onClick={() => setActiveSection(sec.id)}
                  className={`block px-3 py-2 rounded-sm text-[10px] font-semibold transition-all line-clamp-1 border ${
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
                className="bg-surface border border-border rounded-sm p-5 shadow-sm space-y-3 hover:border-white/20 transition-all"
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
