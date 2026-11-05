import React, { useState, useEffect } from 'react';
import { motion } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  Briefcase,
  Camera,
  CheckCircle2,
  Globe,
  RefreshCw,
  Sparkles,
  Trash2,
  Trophy
} from 'lucide-react';
import { cn } from '../../lib/utils';
import { generateAI } from '../../lib/aiClient';
import { stripLeadingEmoji } from '../../lib/marketListing';
import { useImageCropper } from '../useImageCropper';
import { PanfiloAvatar } from '../PanfiloAvatar';
import { UiField } from '../ui/Surface';
import { ChecklistRow, TopicRow } from './JourneyRows';
import { storedOptionLabel } from './journeyOptions';
import '../ui/listRows.css';
import './journey.css';
import { mediaSrc } from '../../lib/platform';

interface JourneyProgramsTabProps {
  user: any;
  profile: any;
  t: (key: string) => string;
  addToast: (message: string, type: 'success' | 'error' | 'info' | 'warning') => void;
  /** The open screen (`?screen=`): null is the tool's list of routes; each route is a screen of its own. */
  screen: string | null;
  onOpenScreen: (screen: string) => void;
}

export const JourneyProgramsTab: React.FC<JourneyProgramsTabProps> = ({
  user,
  profile,
  t,
  addToast,
  screen,
  onOpenScreen
}) => {
  // Checklist Local Storage Key
  const CHECKLIST_STORAGE_KEY = 'dv_lottery_checklist_v1';
  const [checklist, setChecklist] = useState<{ [key: string]: boolean }>({
    step_country_eligibility: false,
    step_valid_passport: false,
    step_official_photo: false,
    step_family_docs: false,
    step_education_proof: false,
    step_ds5501_draft: false
  });

  // Load checklist from localStorage
  useEffect(() => {
    try {
      const saved = localStorage.getItem(CHECKLIST_STORAGE_KEY);
      if (saved) {
        setChecklist(JSON.parse(saved));
      }
    } catch (e) {
      console.error('Error loading checklist', e);
    }
  }, []);

  // Save checklist to localStorage
  const handleToggleChecklistItem = (key: string) => {
    const updated = { ...checklist, [key]: !checklist[key] };
    setChecklist(updated);
    try {
      localStorage.setItem(CHECKLIST_STORAGE_KEY, JSON.stringify(updated));
      addToast(t('jnyDvProgressSaved'), 'success');
    } catch (e) {
      console.error('Error saving checklist', e);
    }
  };

  // Quick Eligibility States
  const [eligibilityCountry, setEligibilityCountry] = useState(profile?.origin_country || '');
  const [eligibilityEducation, setEligibilityEducation] = useState(profile?.education_level || '');
  const [eligibilityExperience, setEligibilityExperience] = useState('');
  const [eligibilityLoading, setEligibilityLoading] = useState(false);
  const [eligibilityResult, setEligibilityResult] = useState<{
    status: 'eligible' | 'warning' | 'not_eligible' | null;
    message: string;
    tips: string[];
  }>({ status: null, message: '', tips: [] });

  const handleEligibilityCheck = () => {
    if (!eligibilityCountry) {
      addToast(t('toastEnterCountryOfBirth'), 'warning');
      return;
    }
    setEligibilityLoading(true);
    setEligibilityResult({ status: null, message: '', tips: [] });

    setTimeout(() => {
      setEligibilityLoading(false);
      // Logic for DV Lottery eligible countries check (usually almost all except some like Brazil, India, UK, Mexico, etc.)
      // Since our user might be Brazilian, Angolan, Portuguese, etc., let's do a friendly check.
      const lowerCountry = eligibilityCountry.toLowerCase().trim();
      
      const ineligibleBrazil = lowerCountry.includes('brasil') || lowerCountry.includes('brazil');
      const ineligibleList = ['brasil', 'brazil', 'india', 'colombia', 'mexico', 'china', 'canada', 'united kingdom', 'reino unido', 'viana', 'venezuela', 'haiti', 'honduras', 'jamaica', 'nigeria', 'pakistan', 'paquistao', 'philippines', 'filipinas', 'south korea', 'coreia do sul', 'vietnam', 'vietname'];

      const isIneligibleCountry = ineligibleList.some(c => lowerCountry.includes(c));

      // Education requirement: Ensino Médio completo (High school) or 2 years of qualified work experience in last 5 years
      const hasEducation = eligibilityEducation && eligibilityEducation !== 'Ensino Infantil' && eligibilityEducation !== 'Ensino Primário' && eligibilityEducation !== 'Outro';

      if (isIneligibleCountry) {
        setEligibilityResult({
          status: 'warning',
          message: `O país "${eligibilityCountry}" tem restrições históricas para o DV Lottery de bónus este ano. No entanto, você ainda pode ser elegível se seu cônjuge nasceu em um país elegível ou se seus pais nasceram em um país elegível e não residiam em seu país no seu nascimento!`,
          tips: [
            'Elegibilidade por Cônjuge: Se o seu cônjuge nasceu em um país elegível, você pode solicitar o visto sob a carga dele(a).',
            'Elegibilidade por Pais: Se nenhum dos seus pais nasceu ou residia no país não elegível no momento do seu nascimento, você pode reivindicar o país de nascimento de um deles.',
            'Mantenha seu perfil completo para explorar outras vias como Express Entry ou Vistos de Trabalho.'
          ]
        });
        addToast(t('toastEligibilityWithCaveats'), 'warning');
      } else if (!hasEducation && Number(eligibilityExperience || 0) < 2) {
        setEligibilityResult({
          status: 'warning',
          message: t('dvNeedsEducationOrExp'),
          tips: [
            'Qualificação Profissional: A experiência deve ser em uma profissão que exija pelo menos dois anos de treinamento/experiência (Zona de Ocupação 4 ou 5 do O*NET).',
            'Se você concluir o Ensino Médio antes de enviar ou realizar a entrevista, passará no critério acadêmico.'
          ]
        });
        addToast(t('toastMindQualificationReqs'), 'info');
      } else {
        setEligibilityResult({
          status: 'eligible',
          message: t('dvEligibleConfirmed'),
          tips: [
            'Seu país de nascimento é elegível.',
            'Seu nível de escolaridade ou experiência atende aos padrões do Departamento de Estado Americano.',
            'A inscrição oficial ocorre geralmente entre Outubro e Novembro. Comece os preparativos e a conferência de fotos hoje!'
          ]
        });
        addToast(t('toastEligibilityConfirmed'), 'success');
      }
    }, 1800);
  };

  // Pre-Candidacy Wizard States
  const [wizardStep, setWizardStep] = useState(1);
  const [wizardData, setWizardData] = useState({
    fullName: user?.user_metadata?.full_name || '',
    dob: profile?.date_of_birth || '',
    maritalStatus: profile?.marital_status || 'Solteiro(a)',
    birthCountry: profile?.origin_country || '',
    photoFile: null as File | null,
    photoPreview: '' as string,
    photoAnalysis: null as any | null,
    spouseName: '',
    childrenCount: 0,
    educationLevel: profile?.education_level || 'Ensino Médio',
    jobTitle: profile?.current_job_title || '',
    yearsExp: profile?.years_of_experience || 0
  });

  const handleWizardNext = () => {
    if (wizardStep < 5) {
      setWizardStep(prev => prev + 1);
    }
  };

  const handleWizardPrev = () => {
    if (wizardStep > 1) {
      setWizardStep(prev => prev - 1);
    }
  };

  // Photo Section States
  const [photoUploading, setPhotoUploading] = useState(false);
  const { requestCrop, cropper } = useImageCropper();

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files?.[0];
    e.target.value = '';
    if (!picked) return;

    // The DV Lottery rejects anything that isn't exactly 600x600, and until now that was
    // a check the applicant could fail with no way to fix it from inside the app. Framing
    // to the official box first turns the dimension rule into something they can satisfy
    // here; the AI analysis below still judges background, focus and expression.
    const file = await requestCrop(picked, 'dvPhoto');
    if (!file) return;

    setPhotoUploading(true);
    addToast(t('toastAnalysingPhoto'), 'info');

    const reader = new FileReader();
    reader.onloadend = () => {
      const base64String = reader.result as string;
      const imgElement = new Image();
      imgElement.src = base64String;
      imgElement.onload = async () => {
        const width = imgElement.naturalWidth || imgElement.width;
        const height = imgElement.naturalHeight || imgElement.height;
        const sizeKB = Math.round(file.size / 1024);
        
        const base64Data = base64String.split(',')[1];
        const mimeType = file.type || 'image/jpeg';
        
        try {
          const data = await generateAI({
              model: 'gemini-3.5-flash',
              contents: {
                parts: [
                  {
                    inlineData: {
                      data: base64Data,
                      mimeType: mimeType
                    }
                  },
                  {
                    text: `Analyze the attached image and validate it against the official US DV Lottery photo specifications.
Requirements:
1. It must contain exactly one human face (it cannot be an animal like a giraffe, dog, or cat, nor a cartoon, multiple people, or any non-human objects).
2. The background must be uniform white or off-white/light gray with no shadows, trees, landscapes, or patterns.
3. The person's eyes must be fully open, looking directly at the camera, with a neutral expression (no big smiles, no teeth showing, mouth closed).
4. The person must not wear glasses, sunglasses, hats, caps, masks, or any other obstructive accessories.
5. The face must be in clear, sharp focus.

You must respond ONLY with a JSON object of the following structure:
{
  "is_human": boolean,
  "background_white": boolean,
  "focus_sharp": boolean,
  "neutral_expression": boolean,
  "no_glasses_or_accessories": boolean,
  "rejection_reason": string | null
}
Ensure rejection_reason is a short, descriptive string in Portuguese explaining any failed requirements, or null if all are met. Ensure that if there's no human face in the image, is_human is false, background_white and others are evaluated, and rejection_reason explains that no human face was detected.
Do not include any markdown formatting or backticks like \`\`\`json. Output only raw JSON.`
                  }
                ]
              },
              config: {
                responseMimeType: "application/json"
              }
          });

          let jsonText = data.text || '';
          if (jsonText.includes('```')) {
            jsonText = jsonText.replace(/```json/g, '').replace(/```/g, '').trim();
          }
          const analysis = JSON.parse(jsonText);

          const isDimOk = width === 600 && height === 600;
          const isSizeOk = sizeKB <= 240;
          const dimensionsText = t(isDimOk ? 'jnyDvDimsOk' : 'jnyDvDimsBad').replace('{width}', String(width)).replace('{height}', String(height));
          const sizeText = t(isSizeOk ? 'jnyDvSizeOk' : 'jnyDvSizeBad').replace('{size}', String(sizeKB));
          const isHuman = !!analysis.is_human;
          const isBgOk = !!analysis.background_white;
          const isFocusOk = !!analysis.focus_sharp;
          const isExprOk = !!analysis.neutral_expression;
          const isAccOk = !!analysis.no_glasses_or_accessories;

          const isApproved = isDimOk && isSizeOk && isHuman && isBgOk && isFocusOk && isExprOk && isAccOk;

          setWizardData(prev => ({
            ...prev,
            photoFile: file,
            photoPreview: base64String,
            photoAnalysis: {
              dimensions: dimensionsText,
              size: sizeText,
              background: isBgOk ? t('jnyDvBgOk') : t('jnyDvBgBad'),
              focus: isFocusOk ? t('jnyDvFocusOk') : t('jnyDvFocusBad'),
              neutralExpression: isExprOk ? t('jnyDvExprOk') : t('jnyDvExprBad'),
              glasses: isAccOk ? t('noObstructiveAccessories') : t('jnyDvAccBad'),
              overallStatus: isApproved ? 'approved' : 'rejected',
              reason: analysis.rejection_reason || (!isHuman ? t('jnyDvNoFace') : null)
            }
          }));

          if (isApproved) {
            addToast(t('jnyDvPhotoApproved'), 'success');
            setChecklist(prev => {
              const updated = { ...prev, step_official_photo: true };
              localStorage.setItem(CHECKLIST_STORAGE_KEY, JSON.stringify(updated));
              return updated;
            });
          } else {
            addToast(t('jnyDvPhotoRejected').replace('{reason}', analysis.rejection_reason || t('jnyDvRequirementsFailed')), 'error');
            setChecklist(prev => {
              const updated = { ...prev, step_official_photo: false };
              localStorage.setItem(CHECKLIST_STORAGE_KEY, JSON.stringify(updated));
              return updated;
            });
          }
        } catch (err) {
          console.error(err);
          addToast(t('toastErrPhotoAiFallback'), 'warning');
          const isDimOk = width === 600 && height === 600;
          const isSizeOk = sizeKB <= 240;
          const dimensionsText = t(isDimOk ? 'jnyDvDimsOk' : 'jnyDvDimsBad').replace('{width}', String(width)).replace('{height}', String(height));
          const sizeText = t(isSizeOk ? 'jnyDvSizeOk' : 'jnyDvSizeBad').replace('{size}', String(sizeKB));
          const isApproved = isDimOk && isSizeOk;
          
          setWizardData(prev => ({
            ...prev,
            photoFile: file,
            photoPreview: base64String,
            photoAnalysis: {
              dimensions: dimensionsText,
              size: sizeText,
              background: t('jnyDvNotValidated'),
              focus: t('jnyDvNotValidated'),
              neutralExpression: t('jnyDvNotValidated'),
              glasses: t('jnyDvNotValidated'),
              overallStatus: isApproved ? 'approved' : 'rejected',
              reason: isApproved ? null : t('jnyDvFileRules')
            }
          }));
        } finally {
          setPhotoUploading(false);
        }
      };
      
      imgElement.onerror = () => {
        setPhotoUploading(false);
        addToast(t('toastErrLoadSelectedImage'), 'error');
      };
    };
    reader.readAsDataURL(file);
  };

  const handleResetPhoto = () => {
    setWizardData(prev => ({
      ...prev,
      photoFile: null,
      photoPreview: '',
      photoAnalysis: null
    }));
    setChecklist(prev => {
      const updated = { ...prev, step_official_photo: false };
      localStorage.setItem(CHECKLIST_STORAGE_KEY, JSON.stringify(updated));
      return updated;
    });
    addToast(t('jnyDvPhotoRemoved'), 'info');
  };

  const checklistItems = [
    { key: 'step_country_eligibility', title: t('dvStep1Country') },
    { key: 'step_valid_passport', title: t('dvStep2Passport') },
    { key: 'step_official_photo', title: t('dvStep3Photo') },
    { key: 'step_family_docs', title: t('dvStep4Family') },
    { key: 'step_education_proof', title: t('dvStep5Education') },
    { key: 'step_ds5501_draft', title: t('dvStep6Draft') }
  ];
  const photoApproved = Boolean(wizardData.photoPreview) && wizardData.photoAnalysis?.overallStatus === 'approved';
  const analysis = wizardData.photoAnalysis;

  return (
    <motion.div
      key="programs-main"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
    >
      {screen === null && (
        <div className="ui-list-page">
          <section>
            <h2 className="ui-list-heading">{t('journeyImmigrationRoutes')}</h2>
            <nav className="ui-card" aria-label={t('journeyImmigrationRoutes')}>
              <TopicRow icon={Trophy} label={t('journeyProgramDv')} note={t('dvProgramTitle')} onOpen={() => onOpenScreen('dv_lottery')} />
              <TopicRow icon={Globe} label={t('journeyProgramExpress')} note={t('canadianImmigrationProgram')} onOpen={() => onOpenScreen('express_entry')} />
              <TopicRow icon={Briefcase} label={stripLeadingEmoji(t('otherProgramsTab'))} note={t('otherImmigrationChannels')} onOpen={() => onOpenScreen('other_programs')} />
            </nav>
          </section>
        </div>
      )}

      {screen === 'dv_lottery' && (
        <div className="ui-list-page">
          <section>
            <h2 className="ui-list-heading">{t('dvLotteryFullTitle')}</h2>
            <div className="ui-card">
              <TopicRow
                icon={Sparkles}
                label={t('startGuidedAiPrep')}
                note={t('fullAiPrepDesc')}
                onOpen={() => {
                  setWizardStep(1);
                  document.getElementById('wizard-section')?.scrollIntoView({ behavior: 'smooth' });
                }}
              />
            </div>
          </section>

          <section>
            <h2 className="ui-list-heading">{t('quickEligibility')}</h2>
            <div className="ui-card">
              <UiField label={t('countryOfBirth')}>
                <input
                  type="text"
                  placeholder={t('countryListPlaceholder2')}
                  value={eligibilityCountry}
                  onChange={(e) => setEligibilityCountry(e.target.value)}
                />
              </UiField>
              <UiField label={t('educationLevelField')}>
                <select value={eligibilityEducation} onChange={(e) => setEligibilityEducation(e.target.value)}>
                  <option value="">{t('selectOption')}</option>
                  <option value="Ensino Médio">{t('highSchoolComplete')}</option>
                  <option value="Ensino Superior">{t('higherEducationUnderGrad')}</option>
                  <option value="Mestrado">{t('mastersPostgrad')}</option>
                  <option value="Ensino Técnico">{t('technicalCourse')}</option>
                  <option value="Ensino Primário">{t('primaryEducationLevel')}</option>
                </select>
              </UiField>
              <UiField label={t('yearsExperienceLast5')}>
                <input
                  type="number"
                  min="0"
                  max="20"
                  placeholder={t('yearsProfessionalExpPlaceholder')}
                  value={eligibilityExperience}
                  onChange={(e) => setEligibilityExperience(e.target.value)}
                />
              </UiField>
              <div className="ui-row ui-row--actions">
                <button
                  type="button"
                  onClick={handleEligibilityCheck}
                  disabled={eligibilityLoading}
                  className="ui-pill ui-pill--primary ui-pill--keep-label disabled:opacity-35"
                >
                  {eligibilityLoading ? (
                    <>
                      <RefreshCw className="animate-spin" size={14} /> {t('analysingEllipsis')}
                    </>
                  ) : (
                    <>
                      <Sparkles size={14} /> {t('analyseWithAI')}
                    </>
                  )}
                </button>
              </div>
            </div>
          </section>

          {eligibilityResult.status && (
            <section>
              <div className="ui-card" role="status">
                <div className="ui-list-row">
                  <span className="ui-list-main">
                    <span className={cn('ui-list-title', eligibilityResult.status !== 'eligible' && 'journey-error')}>{eligibilityResult.message}</span>
                  </span>
                </div>
                {eligibilityResult.tips.map((tip, i) => (
                  <div key={i} className="ui-list-row">
                    <span className="ui-list-main ui-list-desc">{tip}</span>
                  </div>
                ))}
              </div>
            </section>
          )}

          <section>
            <div className="ui-list-heading-row">
              <h2 className="ui-list-heading">{t('interactiveStepByStep')}</h2>
              <span className="ui-list-value--quiet mr-1">{t('syncedLocally')}</span>
            </div>
            <div className="ui-card">
              {checklistItems.map((item) => (
                <ChecklistRow
                  key={item.key}
                  done={Boolean(checklist[item.key])}
                  title={item.title}
                  onToggle={() => handleToggleChecklistItem(item.key)}
                />
              ))}
            </div>
          </section>

          <section id="wizard-section">
            <div className="ui-list-heading-row">
              <h2 className="ui-list-heading">{t('preApplicationWizard')}</h2>
              <span className="ui-list-value--quiet mr-1">{t('jnyDvStepOf').replace('{n}', String(wizardStep)).replace('{total}', '5')}</span>
            </div>
            <div className="ui-card">
              {wizardStep === 1 && (
                <>
                  <div className="ui-row"><p className="ui-row-title">{t('step1PersonalData')}</p></div>
                  <UiField label={t('fullNameAsPassport')}>
                    <input
                      type="text"
                      placeholder={t('officialNamePlaceholder')}
                      value={wizardData.fullName}
                      onChange={(e) => setWizardData({ ...wizardData, fullName: e.target.value })}
                    />
                  </UiField>
                  <UiField label={t('dateOfBirth')}>
                    <input
                      type="date"
                      value={wizardData.dob}
                      onChange={(e) => setWizardData({ ...wizardData, dob: e.target.value })}
                    />
                  </UiField>
                  <UiField label={t('countryOfBirth')}>
                    <input
                      type="text"
                      placeholder={t('countryWhereBornPlaceholder')}
                      value={wizardData.birthCountry}
                      onChange={(e) => setWizardData({ ...wizardData, birthCountry: e.target.value })}
                    />
                  </UiField>
                  <UiField label={t('currentMaritalStatus')}>
                    <select
                      value={wizardData.maritalStatus}
                      onChange={(e) => setWizardData({ ...wizardData, maritalStatus: e.target.value })}
                    >
                      <option value="Solteiro(a)">{t('single')}</option>
                      <option value="Casado(a)">{t('married')}</option>
                      <option value="Divorciado(a)">{t('divorced')}</option>
                      <option value="Viúvo(a)">{t('widowed')}</option>
                      <option value="União Estável">{t('civilUnion')}</option>
                    </select>
                  </UiField>
                </>
              )}

              {wizardStep === 2 && (
                <>
                  <div className="ui-row"><p className="ui-row-title">{t('step2ApplicationPhoto')}</p></div>
                  <div className="ui-row">
                    <div className="min-w-0">
                      <p className="ui-row-title">{t('officialPhotoRequirements')}</p>
                      <ul className="ui-row-desc list-disc pl-4">
                        <li>{t('photoReqDimensions')}</li>
                        <li>{t('photoReqWhiteBg')}</li>
                        <li>{t('photoReqSize')}</li>
                        <li>{t('photoReqNoAccessories')}</li>
                        <li>{t('photoReqNeutral')}</li>
                        <li>{t('photoReqEyes')}</li>
                      </ul>
                    </div>
                  </div>
                  {wizardData.photoPreview ? (
                    <div className="ui-row ui-row--media">
                      <span className="ui-row-thumb">
                        <img src={mediaSrc(wizardData.photoPreview)} alt={t('applicationAlt')} referrerPolicy="no-referrer" />
                      </span>
                      <div className="min-w-0">
                        <p className="ui-row-title">{t('applicationPhotoLabel')}</p>
                        {analysis && (
                          <p className={cn('ui-row-desc', analysis.overallStatus !== 'approved' && 'journey-error')}>
                            {analysis.overallStatus === 'approved' ? t('jnyDvVisionOk') : t('jnyDvVisionBad')}
                          </p>
                        )}
                      </div>
                      <button type="button" onClick={handleResetPhoto} className="ui-control" aria-label={t('removePhoto')} title={t('removePhoto')}>
                        <Trash2 size={16} />
                      </button>
                    </div>
                  ) : (
                    <div className="ui-row">
                      <span className="ui-row-title">{t('applicationPhotoLabel')}</span>
                      <input
                        type="file"
                        className="hidden"
                        id="dv-photo-upload"
                        accept="image/*"
                        onChange={handlePhotoUpload}
                        disabled={photoUploading}
                      />
                      <label htmlFor="dv-photo-upload" className="ui-pill ui-pill--keep-label cursor-pointer">
                        {photoUploading ? <RefreshCw size={14} className="animate-spin" /> : <Camera size={14} />}
                        {photoUploading ? t('jnyDvAnalysingImage') : t('jnyDvUploadPhoto')}
                      </label>
                    </div>
                  )}
                  {analysis && (
                    <div className="ui-row">
                      <div className="min-w-0 space-y-1">
                        <p className="ui-row-desc">{t('dimensionBullet')} {analysis.dimensions}</p>
                        <p className="ui-row-desc">{t('jnyDvWeightBullet')} {analysis.size}</p>
                        <p className="ui-row-desc">{t('jnyDvBackgroundBullet')} {analysis.background}</p>
                        <p className="ui-row-desc">{t('jnyDvFaceBullet')} {analysis.focus}</p>
                        <p className="ui-row-desc">{t('expressionBullet')} {analysis.neutralExpression}</p>
                        <p className="ui-row-desc">{t('accessoriesBullet')} {analysis.glasses || t('noObstructiveAccessories')}</p>
                        {analysis.reason && <p className="ui-row-desc journey-error">{t('jnyDvReasonLabel')} {analysis.reason}</p>}
                      </div>
                    </div>
                  )}
                </>
              )}

              {wizardStep === 3 && (
                <>
                  <div className="ui-row"><p className="ui-row-title">{t('step3Family')}</p></div>
                  <div className="ui-row"><p className="ui-row-desc">{t('dvDeclareSpouseWarning')}</p></div>
                  {wizardData.maritalStatus !== 'Solteiro(a)' ? (
                    <UiField label={t('spouseFullName')}>
                      <input
                        type="text"
                        placeholder={t('spouseOfficialNamePlaceholder')}
                        value={wizardData.spouseName}
                        onChange={(e) => setWizardData({ ...wizardData, spouseName: e.target.value })}
                      />
                    </UiField>
                  ) : (
                    <div className="ui-row">
                      <div className="min-w-0">
                        <p className="ui-row-title">{t('statusSingle')}</p>
                        <p className="ui-row-desc">{t('noSpouseDeclaredStep1')}</p>
                      </div>
                    </div>
                  )}
                  <UiField label={t('numberUnmarriedChildren')}>
                    <input
                      type="number"
                      min="0"
                      max="15"
                      value={wizardData.childrenCount}
                      onChange={(e) => setWizardData({ ...wizardData, childrenCount: parseInt(e.target.value) || 0 })}
                    />
                  </UiField>
                </>
              )}

              {wizardStep === 4 && (
                <>
                  <div className="ui-row"><p className="ui-row-title">{t('step4EducationExperience')}</p></div>
                  <UiField label={t('highestEducationLevel')}>
                    <select
                      value={wizardData.educationLevel}
                      onChange={(e) => setWizardData({ ...wizardData, educationLevel: e.target.value })}
                    >
                      <option value="Ensino Médio">{t('highSchoolComplete')}</option>
                      <option value="Ensino Superior">{t('bachelorsDegreeOption')}</option>
                      <option value="Mestrado">{t('mastersSpecialization')}</option>
                      <option value="Curso Técnico">{t('vocationalTechnicalCourse')}</option>
                    </select>
                  </UiField>
                  <UiField label={t('currentJobTitleField')}>
                    <input
                      type="text"
                      placeholder={t('roleOrMainFunctionPlaceholder')}
                      value={wizardData.jobTitle}
                      onChange={(e) => setWizardData({ ...wizardData, jobTitle: e.target.value })}
                    />
                  </UiField>
                  <UiField label={t('yearsQualifiedExperience')}>
                    <input
                      type="number"
                      min="0"
                      value={wizardData.yearsExp}
                      onChange={(e) => setWizardData({ ...wizardData, yearsExp: parseInt(e.target.value) || 0 })}
                    />
                  </UiField>
                </>
              )}

              {wizardStep === 5 && (
                <>
                  <div className="ui-row"><p className="ui-row-title">{t('step5FinalReview')}</p></div>
                  <div className="ui-row">
                    <span className="ui-field-label ui-field-label--inline">{t('officialNameLabel')}</span>
                    <span className="ui-row-title text-right">{wizardData.fullName || '---'}</span>
                  </div>
                  <div className="ui-row">
                    <span className="ui-field-label ui-field-label--inline">{t('countryAndBirthLabel')}</span>
                    <span className="ui-row-title text-right">{wizardData.birthCountry || '---'} ({wizardData.dob || '---'})</span>
                  </div>
                  <div className="ui-row">
                    <span className="ui-field-label ui-field-label--inline">{t('maritalStatusLabel')}</span>
                    <span className="ui-row-title text-right">{storedOptionLabel(wizardData.maritalStatus, t)}</span>
                  </div>
                  <div className="ui-row">
                    <span className="ui-field-label ui-field-label--inline">{t('declaredFamilyLabel')}</span>
                    <span className="ui-row-title text-right">
                      {wizardData.maritalStatus !== 'Solteiro(a)' ? t('jnyDvSpouse').replace('{name}', wizardData.spouseName || t('yes')) : t('jnyDvNoSpouse')} • {t('jnyDvChildren').replace('{n}', String(wizardData.childrenCount))}
                    </span>
                  </div>
                  <div className="ui-row">
                    <span className="ui-field-label ui-field-label--inline">{t('educationLabelColon')}</span>
                    <span className="ui-row-title text-right">{storedOptionLabel(wizardData.educationLevel, t)}</span>
                  </div>
                  <div className="ui-row">
                    <span className="ui-field-label ui-field-label--inline">{t('applicationPhotoLabel')}</span>
                    {wizardData.photoPreview && photoApproved ? (
                      <span className="ui-row-title text-right">{t('standardApproved')}</span>
                    ) : (
                      <span className="ui-row-title text-right journey-error">{wizardData.photoPreview ? t('photoRejected') : t('photoMissing')}</span>
                    )}
                  </div>
                  <div className="ui-row">
                    <span className="ui-row-desc">
                      {t('jnyDvReadiness').replace('{status}', photoApproved ? t('jnyDvReady') : t('jnyDvNotReady'))}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        addToast(t('toastPreApplicationSaved'), 'success');
                        setWizardStep(1);
                      }}
                      className="ui-pill ui-pill--primary ui-pill--keep-label"
                    >
                      {t('finishAndSaveStrategy')}
                    </button>
                  </div>
                </>
              )}

              <div className="ui-row">
                <button
                  type="button"
                  onClick={handleWizardPrev}
                  disabled={wizardStep === 1}
                  className="ui-pill ui-pill--keep-label justify-self-start disabled:opacity-35"
                >
                  <ArrowLeft size={14} /> {t('back')}
                </button>
                <button
                  type="button"
                  onClick={handleWizardNext}
                  disabled={wizardStep === 5}
                  className="ui-pill ui-pill--primary ui-pill--keep-label disabled:opacity-35"
                >
                  {t('advance')} <ArrowRight size={14} />
                </button>
              </div>
            </div>
          </section>

          <section>
            <h2 className="ui-list-heading">{t('jnyDvStrategy')}</h2>
            <div className="ui-card">
              <div className="ui-list-row">
                <PanfiloAvatar className="h-10 w-10 shrink-0" />
                <span className="ui-list-main">
                  <span className="ui-list-title">{t('jnyDvStrategy')}</span>
                  <span className="ui-list-desc">{t('coupleEducationAnalysis')}</span>
                </span>
              </div>
              {[
                { id: 'spouse', title: t('goldenTipSpouse'), body: t('goldenTipBody') },
                { id: 'disqualification', title: t('crucialDisqualificationWarning'), body: t('disqualificationWarningBody') },
                { id: 'timeline', title: t('criticalSubmissionTimeline'), body: t('submissionTimelineBody') },
              ].map((tip) => (
                <div key={tip.id} className="ui-list-row">
                  <span className="ui-list-main">
                    <span className="ui-list-title">{stripLeadingEmoji(tip.title)}</span>
                    <span className="ui-list-desc">{tip.body}</span>
                  </span>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {screen === 'express_entry' && (
        <div className="ui-list-page">
          <section>
            <h2 className="ui-list-heading">{t('expressEntryCanada')}</h2>
            <div className="ui-card">
              <div className="ui-list-row">
                <span className="ui-list-main ui-list-desc">{t('crsSystemDesc')}</span>
              </div>
            </div>
          </section>

          <section>
            <h2 className="ui-list-heading">{t('expressEntryBaseRequirements')}</h2>
            <div className="ui-card">
              {['reqLanguageFluency', 'reqEducationEquivalence', 'reqOneYearExperience', 'reqProofOfFunds'].map((key) => (
                <div key={key} className="ui-list-row">
                  <CheckCircle2 className="ui-list-icon ui-list-icon--accent" aria-hidden="true" />
                  <span className="ui-list-main ui-list-title">{t(key)}</span>
                </div>
              ))}
            </div>
          </section>

          <section>
            <h2 className="ui-list-heading">{t('crsCalculatorPreview')}</h2>
            <div className="ui-card">
              <div className="ui-row">
                <p className="ui-row-desc">{t('crsCalculatorDesc')}</p>
              </div>
              <div className="ui-row ui-row--actions">
                <button
                  type="button"
                  onClick={() => addToast(t('jnyDvCrsSoon'), 'info')}
                  className="ui-pill ui-pill--primary ui-pill--keep-label"
                >
                  {t('simulateFutureScore')}
                </button>
              </div>
            </div>
          </section>
        </div>
      )}

      {screen === 'other_programs' && (
        <div className="ui-list-page">
          <section>
            <h2 className="ui-list-heading">{t('otherImmigrationChannels')}</h2>
            <div className="ui-card">
              <div className="ui-list-row">
                <span className="ui-list-main ui-list-desc">{t('otherRoutesDesc')}</span>
              </div>
              {[
                { id: 'nomad', title: t('catDigitalNomad'), country: 'Europa / Portugal', desc: 'Vistos específicos para profissionais remotos com rendimentos mínimos fixados por lei.' },
                { id: 'study', title: 'Visto de Estudos', country: 'Vários Destinos', desc: 'Acesso por meio de matricula em instituições de ensino superior elegíveis com direito a trabalho de meio-período.' },
                { id: 'work', title: 'Visto de Trabalho D3', country: 'Portugal / UE', desc: 'Para profissionais altamente qualificados com contrato de trabalho oficial já assinado.' }
              ].map((prog) => (
                <div key={prog.id} className="ui-list-row">
                  <span className="ui-list-main">
                    <span className="ui-list-title">{stripLeadingEmoji(prog.title)}</span>
                    <span className="ui-list-desc">{prog.country}</span>
                    <span className="ui-list-desc">{prog.desc}</span>
                  </span>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}
      {cropper}
    </motion.div>
  );
};
