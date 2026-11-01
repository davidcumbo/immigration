import { useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Briefcase, ExternalLink, ChevronRight, FileText, Zap, type LucideIcon } from 'lucide-react';
import { useAuth } from '../../lib/AuthContext';
import { useLanguage } from '../../lib/LanguageContext';
import { useToast } from '../../lib/ToastContext';
import { queryKeys } from '../../lib/queryKeys';
import { interactiveMenuQueryOptions } from '../../lib/interactiveMenuQuery';
import { saveInteractiveMenu } from '../../lib/interactiveMenuSave';
import type { InteractiveMenuData } from '../InteractiveMenu';
import { InteractiveMenuEditor } from '../InteractiveMenuEditor';
import type { HubBusinessProfile } from '../../pages/ProfessionalHub';
import { DashCard, DashGrid, DashPage } from '../../dashboard/DashKit';
import '../../dashboard/hub-panfilo.css';
import { Avatar } from '../Avatar';
import { VerifiedBadge } from '../VerifiedBadge';
import { VerificationCard } from './VerificationCard';

/**
 * My Page.
 *
 * Administration of the customer-facing page, kept strictly apart from the page
 * itself: this is the management surface, the person's profile is what visitors
 * see (one person, one profile — the owner, 2026-10-22), and "View public page"
 * is the one link between them.
 *
 * The identity is the person's: the name and photo come from the session profile,
 * never from the page row, which only mirrors them. The field editors are NOT
 * reimplemented here — /profile/edit owns the professional facts in its
 * "Especialista" group, so the one row deep-links there. The Interactive Menu,
 * which used to be a permanent promotional card on the dashboard, is one row in
 * this list and opens the same editor through the same shared save path.
 *
 * It is a dashboard page (src/dashboard): the identity, the verification and the page's rows are
 * kit cards. The menu editor is the platform's own dialog, opened from its row and drawn outside
 * the page, so it keeps the look it has everywhere else.
 */
export function MyPageSection({ business }: { business: HubBusinessProfile }) {
  const { t } = useLanguage();
  const { profile } = useAuth();
  const { addToast } = useToast();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [showMenuEditor, setShowMenuEditor] = useState(false);
  const [isSavingMenu, setIsSavingMenu] = useState(false);

  const { data: interactiveMenu } = useQuery(interactiveMenuQueryOptions(business.id));

  const handleSaveMenu = async (menuData: InteractiveMenuData) => {
    try {
      setIsSavingMenu(true);
      await saveInteractiveMenu(business.id, menuData);
      queryClient.invalidateQueries({ queryKey: queryKeys.business.interactiveMenu(business.id) });
      addToast(t('menuSaved') || 'Menu guardado.', 'success');
      setShowMenuEditor(false);
    } catch (err) {
      console.error('Error saving interactive menu:', err);
      addToast(t('errorSavingMenu') || 'Não foi possível guardar o menu.', 'error');
    } finally {
      setIsSavingMenu(false);
    }
  };

  const rows: { icon: LucideIcon; label: string; description: string; onClick: () => void; badge?: ReactNode }[] = [
    {
      icon: Briefcase,
      label: t('professionalData') || 'Dados profissionais',
      description: t('hubMyPageEditDesc') || 'Categorias, país, morada e contactos profissionais.',
      onClick: () => navigate('/profile/edit?section=specialist'),
    },
    {
      icon: FileText,
      label: t('interactiveMenuLabel') || 'Menu interativo',
      description: t('interactiveMenuPitch') || '',
      onClick: () => setShowMenuEditor(true),
      badge: interactiveMenu ? (
        <span className="dash-chip dash-chip--good"><Zap size={10} aria-hidden="true" />{t('hubActive') || 'Ativo'}</span>
      ) : undefined,
    },
  ];

  return (
    <>
      <DashPage className="hubd-panfilo">
        <DashGrid>
          {/* Identity, as the visitor sees it: the person's own. */}
          <DashCard
            span={12}
            index={0}
            title={t('hubNavMyPage') || 'A minha página'}
            description={t('hubMyPageDesc') || 'O que os clientes veem na sua página pública.'}
            action={(
              <button type="button" className="dash-btn dash-btn--ink" onClick={() => navigate('/profile')}>
                <ExternalLink size={12} aria-hidden="true" />
                {t('hubViewPublicPage') || 'Ver página pública'}
              </button>
            )}
          >
            <div className="hubd-identity">
              <Avatar src={profile?.avatar_url} className="dash-photo hubd-photo" />
              <div className="dash-row-main">
                <p className="dash-row-title hubd-name">
                  <span>{profile?.full_name || ''}</span>
                  {business.is_verified && <VerifiedBadge size={16} label={t('verified') || 'Verificado'} />}
                </p>
                {(business.categories?.length || business.address) && (
                  <p className="dash-row-desc">{business.categories?.join(' · ') || business.address}</p>
                )}
              </div>
            </div>
          </DashCard>

          {/* Verification: the same process HIMMIH Business uses for organizations. */}
          <VerificationCard business={business} />

          <DashCard span={12} index={2} title={t('hubPageDetails') || 'Dados da página'}>
            <ul className="dash-rows">
              {rows.map((row) => {
                const Icon = row.icon;
                return (
                  <li key={row.label}>
                    <button type="button" className="dash-row" onClick={row.onClick}>
                      <span className="hubd-ico hubd-ico--accent"><Icon size={16} aria-hidden="true" /></span>
                      <span className="dash-row-main">
                        <span className="dash-row-title hubd-wrap">{row.label}</span>
                        {row.description && <span className="dash-row-desc hubd-clamp">{row.description}</span>}
                      </span>
                      {row.badge}
                      <ChevronRight size={16} className="dash-muted-text shrink-0" aria-hidden="true" />
                    </button>
                  </li>
                );
              })}
            </ul>
          </DashCard>
        </DashGrid>
      </DashPage>

      {showMenuEditor && (
        <InteractiveMenuEditor
          initialData={
            interactiveMenu ?? {
              business_id: business.id,
              description: '',
              color: '#2563eb',
              checklist: [],
              immigrationFeatures: {
                showTimeline: true,
                requiredDocumentsHelper: true,
                embassyLinks: [],
              },
              services: [],
              packages: [],
            }
          }
          onSave={handleSaveMenu}
          onClose={() => setShowMenuEditor(false)}
          isSaving={isSavingMenu}
        />
      )}
    </>
  );
}

export default MyPageSection;
