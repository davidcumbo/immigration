import { useState, type ReactNode } from 'react';
import {
  AlignLeft, Briefcase, Check, ChevronRight, Clock, FileText, Landmark, ListChecks, Loader2, Package, Palette, Plus, X,
  type LucideIcon,
} from 'lucide-react';
import type { InteractiveMenuData } from './InteractiveMenu';
import { Modal } from './ui/Modal';
import { Switch } from './ui/Switch';
import { UiField, UiRow } from './ui/Surface';
import { cn } from '../lib/utils';
import { useLanguage } from '../lib/LanguageContext';
import { safeExternalHref } from '../lib/safeUrl';
import { slideTextColor } from '../lib/slideThemes';
import './ui/listRows.css';

type MenuService = InteractiveMenuData['services'][number];
type MenuPackage = InteractiveMenuData['packages'][number];

interface InteractiveMenuEditorProps {
  initialData: InteractiveMenuData;
  onSave: (data: InteractiveMenuData) => void;
  onClose: () => void;
  isSaving?: boolean;
}

/** The colours a specialist can give the flyer: data, not theme — they are the choice itself. */
const MENU_COLORS = [
  '#10b981', '#e11d48', '#2563eb', '#f59e0b', '#8b5cf6',
  '#f43f5e', '#06b6d4', '#f97316', '#6366f1', '#d946ef',
  '#84cc16', '#eab308', '#ef4444', '#0ea5e9', '#14b8a6',
  '#475569', '#78350f', '#a855f7', '#22c55e', '#312e81'
];

const CURRENCIES = [
  { value: 'USD', label: 'USD ($)' },
  { value: 'EUR', label: 'EUR (€)' },
  { value: 'AOA', label: 'AOA (Kz)' },
  { value: 'MZN', label: 'MZN (MT)' },
  { value: 'ZAR', label: 'ZAR (R)' },
  { value: 'XOF', label: 'XOF (FCFA)' },
  { value: 'XAF', label: 'XAF (FCFA)' },
  { value: 'BRL', label: 'BRL (R$)' }
];

const FIX_PACKAGES_DATA = [
  {
    name: 'Consultoria',
    description: 'consultoriaDesc',
    focus: 'intelligenceFocus',
    price: 250,
    type: 'basic' as const,
    benefits: [
      'profileAnalysis',
      'visaViabilityTest',
      'financialPlanning',
      'destinationSelection',
      'laborMarketAnalysis',
      'idealVisaIndication',
      'docsChecklist',
      'languageEvaluation',
      'educationResearch',
      'diplomaEquivalence',
      'fundsStrategy',
      'backgroundRiskAnalysis',
      'actionTimeline12Months',
      'culturalShockGuide',
      'travelTicketsTips',
      'partnersIndication',
      'healthVaccinesReport',
      'dependentVisaAnalysis',
      'taxExitPlan',
      'rejectionPreventionManual',
      'firstStepsWorkshop',
      'individualStrategicSession'
    ]
  },
  {
    name: 'Mentoria',
    description: 'mentoriaDesc',
    focus: 'adaptationFocus',
    price: 800,
    type: 'standard' as const,
    benefits: [
      'localCV',
      'linkedinOptimization',
      'recruiterApproachStrategy',
      'jobInterviewSimulation',
      'temporaryHousingPlan',
      'permanentRentalGuide',
      'bankAccountOpening',
      'telephonyInternetActivation',
      'localIDIssuance',
      'supermarketEconomyGuide',
      'publicTransportTraining',
      'schoolEnrollmentHelp',
      'networkingCommunity',
      'socialEtiquetteWorkshop',
      'climateClothingConsultancy',
      'freeLanguageCoursesMapping',
      'exclusiveJobGroups',
      'resilienceTraining',
      'leisureIntegrationRoute',
      'healthSystemGuide',
      'whatsappSupport90Days',
      'welcomeCall'
    ]
  },
  {
    name: 'Assessoria',
    description: 'assessoriaDesc',
    focus: 'operationFocus',
    price: 1500,
    type: 'premium' as const,
    benefits: [
      'officialFormsFilling',
      'secureDigitalFolder',
      'originalDocsReview',
      'swornTranslationsManagement',
      'hagueApostilleCoordination',
      'govPortalsAccounts',
      'biometricsScheduling',
      'consularInterviewScheduling',
      'sopWriting',
      'mandatoryTravelInsurance',
      'consularFeesManagement',
      'diplomaValidationProtocol',
      'officialProcessSubmission',
      'dailyStatusMonitoring',
      'rfeResponse',
      'consularInterviewMock',
      'physicalFolderAssembly',
      'officialMedicalExams',
      'dependentInclusion',
      'issuedVisaDataCheck',
      'immigrationResponseGuide',
      'finalDecisionSupport'
    ]
  }
];

/**
 * The screens the editor opens from its list, each one a sheet over it: one thing to edit, as rows. A
 * service and a package are named by their id so the sheet always edits the row it was opened from.
 */
type EditorScreen =
  | { kind: 'color' }
  | { kind: 'description' }
  | { kind: 'service'; id: string }
  | { kind: 'package'; id: string }
  | { kind: 'checklist' }
  | { kind: 'links' };

/** The editor's own stacking layers: above the page's bars, the sheet above the editor. */
const EDITOR_LAYER = 'z-[150]';
const SHEET_LAYER = 'z-[160]';

/** An id that is short on purpose: the saver (interactiveMenuSave.ts) tells a row made here from a stored one by its length. */
const newId = () => Math.random().toString(36).slice(2, 11);

/** One field of a card: its label on the left, the control on the right, the help in words under it. */
function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <UiField label={label}>
      <div className="min-w-0">
        {children}
        {hint && <p className="ui-row-desc px-1 pt-1">{hint}</p>}
      </div>
    </UiField>
  );
}

/** A row of the editor's list: an icon, the label, what it holds, and the chevron of the sheet it opens. */
function EditorLink({ icon: Icon, label, desc, truncate = false, value, onClick }: {
  icon: LucideIcon;
  label: string;
  desc?: string;
  /** The text may be long and free: one line, cut with an ellipsis, instead of wrapping. */
  truncate?: boolean;
  value?: ReactNode;
  onClick: () => void;
}) {
  return (
    <button type="button" className="ui-list-row" onClick={onClick}>
      <Icon className="ui-list-icon" aria-hidden />
      <span className="ui-list-main">
        <span className="ui-list-title">{label}</span>
        {desc && <span className={cn('ui-list-desc', truncate && 'truncate')}>{desc}</span>}
      </span>
      {value}
      <ChevronRight className="ui-list-chevron" aria-hidden="true" />
    </button>
  );
}

/**
 * A list of short texts: each one a row with its remove control, then a row to type the next one into.
 * Enter adds it, as it always did here; the round control beside the field is the same thing for a keyboard
 * that has no Enter.
 */
function ListEditor({ items, onChange, placeholder, numbered = false }: {
  items: string[];
  onChange: (items: string[]) => void;
  placeholder: string;
  numbered?: boolean;
}) {
  const { t } = useLanguage();
  const [draft, setDraft] = useState('');
  const add = () => {
    const value = draft.trim();
    if (!value) return;
    onChange([...items, value]);
    setDraft('');
  };
  return (
    <div className="ui-card">
      {items.map((item, index) => (
        <div key={index} className="ui-row">
          <p className="ui-row-title">{numbered ? `${index + 1}. ${item}` : item}</p>
          <button
            type="button"
            className="ui-control"
            aria-label={`${t('remove')}: ${item}`}
            onClick={() => onChange(items.filter((_, position) => position !== index))}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>
      ))}
      <div className="ui-row">
        <input
          className="ui-input"
          value={draft}
          placeholder={placeholder}
          aria-label={placeholder}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter') return;
            event.preventDefault();
            add();
          }}
        />
        <button type="button" className="ui-control ui-control--primary" aria-label={t('add')} onClick={add}>
          <Plus size={18} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

export function InteractiveMenuEditor({ initialData, onSave, onClose, isSaving }: InteractiveMenuEditorProps) {
  const { t } = useLanguage();
  const [data, setData] = useState<InteractiveMenuData>(() => {
    // Merge fixed packages with price data if already exists
    const existingPackages = initialData.packages || [];
    const mergedPackages = FIX_PACKAGES_DATA.map(fixed => {
      const existing = existingPackages.find(p => p.name === fixed.name);
      return {
        id: existing?.id || newId(),
        name: fixed.name,
        description: fixed.description,
        focus: fixed.focus,
        price: existing?.price ?? fixed.price,
        currency: existing?.currency || 'USD',
        benefits: fixed.benefits,
        type: fixed.type
      };
    });

    return {
      ...initialData,
      packages: mergedPackages,
      immigrationFeatures: initialData.immigrationFeatures || {
          showTimeline: true,
          requiredDocumentsHelper: true,
          embassyLinks: []
      }
    };
  });
  const [screen, setScreen] = useState<EditorScreen | null>(null);

  const patchService = (id: string, patch: Partial<MenuService>) => {
    setData(prev => ({
      ...prev,
      services: prev.services.map(s => s.id === id ? { ...s, ...patch } : s)
    }));
  };

  const addService = () => {
    const id = newId();
    setData(prev => ({
      ...prev,
      services: [...prev.services, {
        id,
        name: '',
        price: 0,
        currency: 'USD',
        description: '',
        includes: [],
        steps: [],
        time: '',
        urgencyLevel: 'standard',
        requirements: []
      }]
    }));
    setScreen({ kind: 'service', id });
  };

  const removeService = (id: string) => {
    setData(prev => ({ ...prev, services: prev.services.filter(s => s.id !== id) }));
    setScreen(null);
  };

  const patchPackage = (id: string, patch: Partial<MenuPackage>) => {
    setData(prev => ({
      ...prev,
      packages: prev.packages.map(p => p.id === id ? { ...p, ...patch } : p)
    }));
  };

  const setFeature = (patch: Partial<InteractiveMenuData['immigrationFeatures']>) => {
    setData(prev => ({ ...prev, immigrationFeatures: { ...prev.immigrationFeatures, ...patch } }));
  };

  const addEmbassyLink = () => {
    setFeature({ embassyLinks: [...data.immigrationFeatures.embassyLinks, { label: '', url: '' }] });
  };

  const changeEmbassyLink = (index: number, patch: Partial<{ label: string; url: string }>) => {
    setFeature({
      embassyLinks: data.immigrationFeatures.embassyLinks.map((link, position) => position === index ? { ...link, ...patch } : link),
    });
  };

  const removeEmbassyLink = (index: number) => {
    setFeature({ embassyLinks: data.immigrationFeatures.embassyLinks.filter((_, position) => position !== index) });
  };

  const closeSheet = () => setScreen(null);
  const editingService = screen?.kind === 'service' ? data.services.find(s => s.id === screen.id) : undefined;
  const editingPackage = screen?.kind === 'package' ? data.packages.find(p => p.id === screen.id) : undefined;
  const features = data.immigrationFeatures;

  return (
    <>
      <Modal
        title={t('menuConfigurator')}
        onClose={onClose}
        layer={EDITOR_LAYER}
        footer={(
          <>
            <button type="button" className="ui-pill ui-pill--keep-label" onClick={onClose}>{t('exitWithoutSaving')}</button>
            <button type="button" className="ui-pill ui-pill--primary ui-pill--keep-label" disabled={isSaving} onClick={() => onSave(data)}>
              {isSaving && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
              {t('publishServiceMenu')}
            </button>
          </>
        )}
      >
        <p className="ui-row-desc px-1">{t('menuStrategyDesc')}</p>

        <h2 className="ui-section-label">{t('flyerStyle')}</h2>
        <div className="ui-card">
          <EditorLink
            icon={Palette}
            label={t('profileColorPalette')}
            value={<span className="size-5 shrink-0 rounded-full border border-border" style={{ backgroundColor: data.color }} aria-hidden="true" />}
            onClick={() => setScreen({ kind: 'color' })}
          />
          <EditorLink
            icon={AlignLeft}
            label={t('mainDescription')}
            desc={data.description || t('mainDescriptionPlaceholder')}
            truncate
            onClick={() => setScreen({ kind: 'description' })}
          />
        </div>

        <h2 className="ui-section-label">{t('services')}</h2>
        <div className="ui-card">
          {data.services.map(service => (
            <EditorLink
              key={service.id}
              icon={Briefcase}
              label={service.name || t('customService')}
              desc={`${service.currency || 'USD'} ${service.price.toLocaleString()} · ${service.includes.length} ${t('included')} · ${service.steps.length} ${t('steps')} · ${service.requirements.length} ${t('requirements')}`}
              onClick={() => setScreen({ kind: 'service', id: service.id })}
            />
          ))}
          <button type="button" className="ui-list-row" onClick={addService}>
            <Plus className="ui-list-icon ui-list-icon--accent" aria-hidden />
            <span className="ui-list-main ui-list-title">{t('addNewServiceToFeed')}</span>
          </button>
        </div>
        <p className="ui-row-desc px-1">{t('priceConfigHelp')}</p>

        <h2 className="ui-section-label">{t('plans')}</h2>
        <div className="ui-card">
          {data.packages.map(pkg => (
            <EditorLink
              key={pkg.id}
              icon={Package}
              label={pkg.name}
              desc={`${pkg.currency || 'USD'} ${pkg.price.toLocaleString()} · ${pkg.type.toUpperCase()}`}
              onClick={() => setScreen({ kind: 'package', id: pkg.id })}
            />
          ))}
        </div>
        <p className="ui-row-desc px-1">{t('packageQualityHelp')}</p>

        <h2 className="ui-section-label">{t('migrationExtras')}</h2>
        <div className="ui-card">
          <div className="ui-list-row">
            <Clock className="ui-list-icon" aria-hidden />
            <span className="ui-list-main">
              <span className="ui-list-title">{t('processTimeline')}</span>
              <span className="ui-list-desc">{t('showTimelineHelp')}</span>
            </span>
            <Switch checked={features.showTimeline} label={t('processTimeline')} onChange={(next) => setFeature({ showTimeline: next })} />
          </div>
          <div className="ui-list-row">
            <FileText className="ui-list-icon" aria-hidden />
            <span className="ui-list-main">
              <span className="ui-list-title">{t('documentaryHelp')}</span>
              <span className="ui-list-desc">{t('showDocumentHelp')}</span>
            </span>
            <Switch checked={features.requiredDocumentsHelper} label={t('documentaryHelp')} onChange={(next) => setFeature({ requiredDocumentsHelper: next })} />
          </div>
          <EditorLink
            icon={ListChecks}
            label={t('generalChecklist')}
            value={<span className="ui-list-value ui-list-value--quiet">{data.checklist.length}</span>}
            onClick={() => setScreen({ kind: 'checklist' })}
          />
          <EditorLink
            icon={Landmark}
            label={t('officialPortalsEmbassies')}
            value={<span className="ui-list-value ui-list-value--quiet">{features.embassyLinks.length}</span>}
            onClick={() => setScreen({ kind: 'links' })}
          />
        </div>
      </Modal>

      {screen?.kind === 'color' && (
        <Modal title={t('profileColorPalette')} onClose={closeSheet} layer={SHEET_LAYER}>
          <div className="ui-card ui-card--padded">
            <div className="grid grid-cols-5 justify-items-center gap-3" role="group" aria-label={t('profileColorPalette')}>
              {MENU_COLORS.map(color => {
                const selected = data.color === color;
                return (
                  <button
                    key={color}
                    type="button"
                    aria-label={color}
                    aria-pressed={selected}
                    onClick={() => setData(prev => ({ ...prev, color }))}
                    className="grid size-11 place-items-center rounded-full border border-border"
                    style={{ backgroundColor: color, color: slideTextColor(color) }}
                  >
                    {selected && <Check size={20} aria-hidden="true" />}
                  </button>
                );
              })}
            </div>
          </div>
          <p className="ui-row-desc px-1">{t('helpPaleta')}</p>
        </Modal>
      )}

      {screen?.kind === 'description' && (
        <Modal title={t('mainDescription')} onClose={closeSheet} layer={SHEET_LAYER}>
          <div className="ui-card">
            <Field label={t('mainDescription')} hint={t('helpDescricaoGeral')}>
              <textarea
                rows={5}
                value={data.description}
                onChange={e => setData(prev => ({ ...prev, description: e.target.value }))}
                placeholder={t('mainDescriptionPlaceholder')}
              />
            </Field>
          </div>

          <h2 className="ui-section-label">{t('menuIdentity')}</h2>
          <div className="ui-card">
            <div className="ui-row">
              <div className="min-w-0">
                <p className="ui-row-title">{t('ourServiceMenu')}</p>
                <p className="ui-row-desc">{t('exclusiveTitle')}</p>
              </div>
            </div>
          </div>
          <p className="ui-row-desc px-1">{t('helpIdentidade')}</p>
        </Modal>
      )}

      {editingService && (
        <Modal title={t('services')} onClose={closeSheet} layer={SHEET_LAYER}>
          <div className="ui-card">
            <Field label={t('serviceName')}>
              <input
                value={editingService.name}
                onChange={e => patchService(editingService.id, { name: e.target.value })}
                placeholder={t('serviceNamePlaceholder')}
              />
            </Field>
            <Field label={t('description')} hint={t('helpServiceDescription')}>
              <textarea
                rows={3}
                value={editingService.description}
                onChange={e => patchService(editingService.id, { description: e.target.value })}
                placeholder={t('serviceDescriptionPlaceholder')}
              />
            </Field>
            <Field label={t('urgency')}>
              <select
                value={editingService.urgencyLevel}
                onChange={e => patchService(editingService.id, { urgencyLevel: e.target.value })}
              >
                <option value="standard">{t('standard')}</option>
                <option value="urgent">{t('urgent')}</option>
                <option value="emergency">{t('emergency')}</option>
              </select>
            </Field>
            <Field label={t('currency')}>
              <select
                value={editingService.currency || 'USD'}
                onChange={e => patchService(editingService.id, { currency: e.target.value })}
              >
                {CURRENCIES.map(c => <option key={c.value} value={c.value}>{c.value}</option>)}
              </select>
            </Field>
            <Field label={t('price')}>
              <input
                type="number"
                inputMode="numeric"
                value={editingService.price}
                onChange={e => patchService(editingService.id, { price: parseInt(e.target.value) || 0 })}
              />
            </Field>
            <Field label={t('deadline')} hint={`${t('helpTime')} ${t('deadlineExpectationDesc')}`}>
              <input
                value={editingService.time}
                onChange={e => patchService(editingService.id, { time: e.target.value })}
                placeholder={t('deadlineExample')}
              />
            </Field>
          </div>

          <h2 className="ui-section-label">{t('serviceIncludes')}</h2>
          <ListEditor
            items={editingService.includes}
            onChange={(includes) => patchService(editingService.id, { includes })}
            placeholder={t('initialConsultPlaceholder')}
          />
          <p className="ui-row-desc px-1">{t('helpIncludes')}</p>

          <h2 className="ui-section-label">{t('manageProcessSteps')}</h2>
          <ListEditor
            items={editingService.steps}
            onChange={(steps) => patchService(editingService.id, { steps })}
            placeholder={t('processStepPlaceholder')}
            numbered
          />
          <p className="ui-row-desc px-1">{t('helpSteps')}</p>

          <h2 className="ui-section-label">{t('requirements')}</h2>
          <ListEditor
            items={editingService.requirements}
            onChange={(requirements) => patchService(editingService.id, { requirements })}
            placeholder={t('requirementsPlaceholder')}
          />
          <p className="ui-row-desc px-1">{t('helpRequirements')}</p>

          <div className="pt-4">
            <button type="button" className="ui-pill ui-pill--danger ui-pill--keep-label" onClick={() => removeService(editingService.id)}>
              {t('delete')}
            </button>
          </div>
        </Modal>
      )}

      {editingPackage && (
        <Modal title={editingPackage.name} onClose={closeSheet} layer={SHEET_LAYER}>
          <div className="ui-card">
            <UiRow title={t('officialImmigrationPlan')} desc={`"${editingPackage.description}" · ${t('focus')}: ${editingPackage.focus}`}>
              <span className="ui-chip ui-chip--sm ui-chip--accent">{editingPackage.type.toUpperCase()}</span>
            </UiRow>
            <Field label={t('configureCurrency')}>
              <select
                value={editingPackage.currency || 'USD'}
                onChange={e => patchPackage(editingPackage.id, { currency: e.target.value })}
              >
                {CURRENCIES.map(c => <option key={c.value} value={c.value}>{c.value}</option>)}
              </select>
            </Field>
            <Field label={t('adjustPriceFees')}>
              <input
                type="number"
                inputMode="numeric"
                value={editingPackage.price}
                onChange={e => patchPackage(editingPackage.id, { price: parseInt(e.target.value) || 0 })}
              />
            </Field>
          </div>

          <h2 className="ui-section-label">{t('packageContent')} ({editingPackage.benefits.length} {t('itemsIncluded')})</h2>
          <ul className="ui-card">
            {editingPackage.benefits.map((benefit, index) => (
              <li key={index} className="ui-row">
                <p className="ui-row-title">{benefit}</p>
              </li>
            ))}
          </ul>
          <p className="ui-row-desc px-1">{t('packageQualityHelp')}</p>
        </Modal>
      )}

      {screen?.kind === 'checklist' && (
        <Modal title={t('generalChecklist')} onClose={closeSheet} layer={SHEET_LAYER}>
          <ListEditor
            items={data.checklist}
            onChange={(items) => setData(prev => ({ ...prev, checklist: items }))}
            placeholder={t('generalChecklistPlaceholder')}
          />
          <p className="ui-row-desc px-1">{t('helpChecklistGeral')}</p>
        </Modal>
      )}

      {screen?.kind === 'links' && (
        <Modal title={t('officialPortalsEmbassies')} onClose={closeSheet} layer={SHEET_LAYER}>
          {features.embassyLinks.map((link, index) => {
            const invalid = link.url.trim() !== '' && !safeExternalHref(link.url);
            return (
              <div key={index} className="ui-card">
                <Field label={t('name')}>
                  <input
                    value={link.label}
                    onChange={e => changeEmbassyLink(index, { label: e.target.value })}
                    placeholder={t('linkNamePlaceholder')}
                  />
                </Field>
                <Field label={t('link')}>
                  <input
                    value={link.url}
                    inputMode="url"
                    aria-invalid={invalid || undefined}
                    onChange={e => changeEmbassyLink(index, { url: e.target.value })}
                    placeholder="https://..."
                  />
                  {invalid && <p role="alert" className="px-1 pt-1 text-xs font-semibold text-error">{t('menuLinkInvalid')}</p>}
                </Field>
                <div className="ui-row ui-row--actions">
                  <button type="button" className="ui-pill ui-pill--keep-label justify-self-start" onClick={() => removeEmbassyLink(index)}>
                    {t('delete')}
                  </button>
                </div>
              </div>
            );
          })}
          <button type="button" className="ui-pill ui-pill--keep-label" onClick={addEmbassyLink}>
            <Plus size={16} aria-hidden="true" />{t('addLink')}
          </button>
          <p className="ui-row-desc px-1 pt-2">{t('helpLinksExternos')}</p>
        </Modal>
      )}
    </>
  );
}
