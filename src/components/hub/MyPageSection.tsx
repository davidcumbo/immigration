import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Building2, Smartphone, Layout, ExternalLink, ChevronRight, BadgeCheck, FileText, Zap,
} from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { useToast } from '../../lib/ToastContext';
import { queryKeys } from '../../lib/queryKeys';
import { interactiveMenuQueryOptions } from '../../lib/interactiveMenuQuery';
import { saveInteractiveMenu } from '../../lib/interactiveMenuSave';
import type { InteractiveMenuData } from '../InteractiveMenu';
import { InteractiveMenuEditor } from '../InteractiveMenuEditor';
import type { HubBusinessProfile } from '../../pages/ProfessionalHub';
import { SectionHeading, HubCard, HubButton, StatusBadge } from './HubPrimitives';
import { Avatar } from '../Avatar';

/**
 * My Page.
 *
 * Administration of the customer-facing page, kept strictly apart from the page
 * itself: this is the management surface, /specialists/:id is what visitors
 * see, and "View public page" is the one link between them.
 *
 * The field editors are NOT reimplemented here -- /specialist-settings already
 * owns them (with its auto-save), so each row deep-links into the right section
 * of it. The Interactive Menu, which used to be a permanent promotional card on
 * the dashboard, is now just one row in this list and opens the same editor
 * through the same shared save path.
 */
export function MyPageSection({ business }: { business: HubBusinessProfile }) {
  const { t } = useLanguage();
  const { addToast } = useToast();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [showMenuEditor, setShowMenuEditor] = useState(false);
  const [isSavingMenu, setIsSavingMenu] = useState(false);

  const { data: interactiveMenu } = useQuery(interactiveMenuQueryOptions(business.id));

  const displayName = business.name || business.business_name || '';
  const publicPage = `/specialists/${business.id}`;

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

  const rows: { icon: React.ComponentType<{ size?: number; className?: string }>; label: string; description: string; onClick: () => void; badge?: React.ReactNode }[] = [
    {
      icon: Building2,
      label: t('basicInfo') || 'Informações básicas',
      description: t('hubMyPageInfoDesc') || 'Localização, bio e apresentação.',
      onClick: () => navigate('/specialist-settings?section=info'),
    },
    {
      icon: Smartphone,
      label: t('contact') || 'Contacto',
      description: t('hubMyPageContactDesc') || 'Email, telefone e morada.',
      onClick: () => navigate('/specialist-settings?section=contact'),
    },
    {
      icon: Layout,
      label: t('visualIdentity') || 'Identidade visual',
      description: t('hubMyPageVisualDesc') || 'Fotografia de perfil e capa.',
      onClick: () => navigate('/specialist-settings?section=appearance'),
    },
    {
      icon: FileText,
      label: t('interactiveMenuLabel') || 'Menu interativo',
      description: t('interactiveMenuPitch') || '',
      onClick: () => setShowMenuEditor(true),
      badge: interactiveMenu ? (
        <StatusBadge tone="accent" label={t('hubActive') || 'Ativo'} icon={<Zap size={10} />} />
      ) : undefined,
    },
  ];

  return (
    <div className="space-y-6">
      <SectionHeading
        title={t('hubNavMyPage') || 'A minha página'}
        description={t('hubMyPageDesc') || 'O que os clientes veem na sua página pública.'}
        right={
          <HubButton variant="primary" onClick={() => navigate(publicPage)}>
            <ExternalLink size={12} />
            {t('hubViewPublicPage') || 'Ver página pública'}
          </HubButton>
        }
      />

      {/* Identity, as the visitor sees it. */}
      <HubCard className="p-3 sm:p-4">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-full overflow-hidden border border-border shrink-0">
            <Avatar src={business.logo_url || ''} className="w-full h-full" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-base font-semibold text-foreground truncate">{displayName}</p>
            <p className="text-xs font-bold text-muted-foreground truncate mt-0.5">
              {business.categories?.join(' · ') || business.address || ''}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 mt-3 pt-3 border-t border-border">
          <StatusBadge
            tone={business.is_verified ? 'accent' : 'neutral'}
            icon={business.is_verified ? <BadgeCheck size={11} /> : undefined}
            label={
              business.is_verified
                ? t('hubVerified') || 'Verificado'
                : t('hubPendingVerification') || 'Verificação pendente'
            }
          />
          <span className="text-xs font-bold text-muted-foreground">
            {t('hubVerificationManagedByTeam')
              || 'A verificação é atribuída pela equipa HIMMIH e não pode ser alterada aqui.'}
          </span>
        </div>
      </HubCard>

      <div>
        <h3 className="text-sm font-semibold text-foreground mb-2">
          {t('hubPageDetails') || 'Dados da página'}
        </h3>
        <HubCard>
          <ul className="divide-y divide-border">
            {rows.map((row) => {
              const Icon = row.icon;
              return (
                <li key={row.label}>
                  <button
                    type="button"
                    onClick={row.onClick}
                    className="w-full flex items-center gap-3 p-3 text-left transition-colors hover:bg-surface-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  >
                    <Icon size={16} className="text-accent shrink-0" />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-foreground truncate">
                          {row.label}
                        </span>
                        {row.badge}
                      </span>
                      {row.description && (
                        <span className="block text-xs font-bold text-muted-foreground truncate mt-0.5">
                          {row.description}
                        </span>
                      )}
                    </span>
                    <ChevronRight size={14} className="text-muted-foreground shrink-0" />
                  </button>
                </li>
              );
            })}
          </ul>
        </HubCard>
      </div>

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
    </div>
  );
}

export default MyPageSection;
