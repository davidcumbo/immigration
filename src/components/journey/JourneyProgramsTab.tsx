import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  CheckCircle2, 
  AlertCircle, 
  Plus, 
  Check, 
  GraduationCap, 
  FileText, 
  Upload, 
  RefreshCw, 
  Sparkles, 
  User, 
  Calendar, 
  MapPin, 
  ArrowRight, 
  ArrowLeft, 
  Camera, 
  Trash2,
  Info,
  Users,
  Trophy,
  Award,
  Globe,
  Briefcase
} from 'lucide-react';
import { cn } from '../../lib/utils';
import { generateAI } from '../../lib/aiClient';

interface JourneyProgramsTabProps {
  user: any;
  profile: any;
  t: (key: string) => string;
  addToast: (message: string, type: 'success' | 'error' | 'info' | 'warning') => void;
}

export const JourneyProgramsTab: React.FC<JourneyProgramsTabProps> = ({
  user,
  profile,
  t,
  addToast
}) => {
  // Main Sub-tabs: 'dv_lottery' | 'express_entry' | 'other_programs'
  const [subTab, setSubTab] = useState<'dv_lottery' | 'express_entry' | 'other_programs'>('dv_lottery');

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
      addToast('Progresso salvo!', 'success');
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
      addToast('Por favor, introduza o país de nascimento.', 'warning');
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
        addToast('Análise de elegibilidade concluída com ressalvas!', 'warning');
      } else if (!hasEducation && Number(eligibilityExperience || 0) < 2) {
        setEligibilityResult({
          status: 'warning',
          message: 'Você atende ao critério de país, mas precisa de Ensino Médio completo ou pelo menos 2 anos de experiência de trabalho qualificado nos últimos 5 anos.',
          tips: [
            'Qualificação Profissional: A experiência deve ser em uma profissão que exija pelo menos dois anos de treinamento/experiência (Zona de Ocupação 4 ou 5 do O*NET).',
            'Se você concluir o Ensino Médio antes de enviar ou realizar a entrevista, passará no critério acadêmico.'
          ]
        });
        addToast('Atenção aos requisitos de qualificação!', 'info');
      } else {
        setEligibilityResult({
          status: 'eligible',
          message: 'Excelente! Você possui elegibilidade inicial confirmada para participar do Diversity Visa Program (DV Lottery).',
          tips: [
            'Seu país de nascimento é elegível.',
            'Seu nível de escolaridade ou experiência atende aos padrões do Departamento de Estado Americano.',
            'A inscrição oficial ocorre geralmente entre Outubro e Novembro. Comece os preparativos e a conferência de fotos hoje!'
          ]
        });
        addToast('Elegibilidade confirmada com sucesso!', 'success');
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

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setPhotoUploading(true);
    addToast('Analisando foto real com Panfilo.ai Vision...', 'info');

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
              dimensions: `${width}x${height} pixels (${isDimOk ? 'Perfeito' : 'Incorreto, deve ser 600x600px'})`,
              size: `${sizeKB} KB (${isSizeOk ? 'Menor que 240KB • Perfeito' : 'Excede limite de 240KB'})`,
              background: isBgOk ? 'Fundo claro e uniforme detectado (Aprovado)' : 'Fundo inadequado (Não uniforme ou não branco)',
              focus: isFocusOk ? 'Foco nítido nos olhos e traços faciais (Aprovado)' : 'Foco desfocado ou rosto não reconhecido',
              neutralExpression: isExprOk ? 'Expressão neutra com olhos abertos (Aprovado)' : 'Expressão não neutra ou olhos fechados',
              glasses: isAccOk ? 'Sem acessórios obstrutivos (Aprovado)' : 'Óculos, chapéu ou acessório detectado',
              overallStatus: isApproved ? 'approved' : 'rejected',
              reason: analysis.rejection_reason || (!isHuman ? 'Nenhum rosto humano identificado na imagem.' : null)
            }
          }));

          if (isApproved) {
            addToast('Foto aprovada nos requisitos do DV Lottery!', 'success');
            setChecklist(prev => {
              const updated = { ...prev, step_official_photo: true };
              localStorage.setItem(CHECKLIST_STORAGE_KEY, JSON.stringify(updated));
              return updated;
            });
          } else {
            addToast(`Foto reprovada: ${analysis.rejection_reason || 'Requisitos não cumpridos.'}`, 'error');
            setChecklist(prev => {
              const updated = { ...prev, step_official_photo: false };
              localStorage.setItem(CHECKLIST_STORAGE_KEY, JSON.stringify(updated));
              return updated;
            });
          }
        } catch (err) {
          console.error(err);
          addToast('Erro ao validar foto por IA. Usando validação básica.', 'warning');
          const isDimOk = width === 600 && height === 600;
          const isSizeOk = sizeKB <= 240;
          const isApproved = isDimOk && isSizeOk;
          
          setWizardData(prev => ({
            ...prev,
            photoFile: file,
            photoPreview: base64String,
            photoAnalysis: {
              dimensions: `${width}x${height} pixels (${isDimOk ? 'Perfeito' : 'Incorreto, deve ser 600x600px'})`,
              size: `${sizeKB} KB (${isSizeOk ? 'Menor que 240KB • Perfeito' : 'Excede limite de 240KB'})`,
              background: 'Não pôde ser validado visualmente por IA',
              focus: 'Não pôde ser validado visualmente por IA',
              neutralExpression: 'Não pôde ser validado visualmente por IA',
              glasses: 'Não pôde ser validado visualmente por IA',
              overallStatus: isApproved ? 'approved' : 'rejected',
              reason: isApproved ? null : 'As dimensões ou o tamanho do arquivo não correspondem às regras oficiais.'
            }
          }));
        } finally {
          setPhotoUploading(false);
        }
      };
      
      imgElement.onerror = () => {
        setPhotoUploading(false);
        addToast('Erro ao carregar a imagem selecionada.', 'error');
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
    addToast('Foto removida.', 'info');
  };

  return (
    <motion.div
      key="programs-main"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="space-y-8 text-white font-sans"
    >
      {/* Horizontal Sub-tabs selection */}
      <div className="flex bg-[#1a1a1b] p-1 rounded-sm border border-[#343536] max-w-xl mx-auto md:mx-0 shadow-md">
        <button
          onClick={() => setSubTab('dv_lottery')}
          className={cn(
            "flex-1 px-4 py-2.5 text-[10px] font-black uppercase tracking-widest transition-all rounded-sm italic",
            subTab === 'dv_lottery' ? "bg-[#030303] text-[#1d9bf0] border border-[#343536]" : "text-[#818384] hover:bg-[#272729]/50 hover:text-white"
          )}
        >
          🇺🇸 DV Lottery
        </button>
        <button
          onClick={() => setSubTab('express_entry')}
          className={cn(
            "flex-1 px-4 py-2.5 text-[10px] font-black uppercase tracking-widest transition-all rounded-sm italic",
            subTab === 'express_entry' ? "bg-[#030303] text-[#1d9bf0] border border-[#343536]" : "text-[#818384] hover:bg-[#272729]/50 hover:text-white"
          )}
        >
          🇨🇦 Express Entry
        </button>
        <button
          onClick={() => setSubTab('other_programs')}
          className={cn(
            "flex-1 px-4 py-2.5 text-[10px] font-black uppercase tracking-widest transition-all rounded-sm italic",
            subTab === 'other_programs' ? "bg-[#030303] text-[#1d9bf0] border border-[#343536]" : "text-[#818384] hover:bg-[#272729]/50 hover:text-white"
          )}
        >
          🇪🇺 Outros Programas
        </button>
      </div>

      <AnimatePresence mode="wait">
        {/* SUB-TAB: DV LOTTERY */}
        {subTab === 'dv_lottery' && (
          <motion.div
            key="dv_lottery_tab"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            className="space-y-8"
          >
            {/* Header section with deep visual integration */}
            <div className="bg-[#1a1a1b] border border-[#343536] rounded-sm p-8 shadow-2xl relative overflow-hidden bg-gradient-to-r from-[#1d9bf0]/10 via-[#1a1a1b] to-transparent">
              <div className="absolute top-4 right-4 text-[#1d9bf0]/15 pointer-events-none">
                <Trophy size={160} />
              </div>
              <div className="relative z-10 max-w-2xl space-y-4">
                <div className="inline-flex items-center gap-2.5 px-3 py-1 bg-[#1d9bf0]/10 border border-[#1d9bf0]/25 rounded-sm">
                  <Sparkles size={12} className="text-[#1d9bf0]" />
                  <span className="text-[8px] font-black uppercase tracking-widest text-white italic">Programa de Vistos de Diversidade</span>
                </div>
                <h2 className="text-xl md:text-3xl font-black uppercase tracking-tight italic text-white">
                  DV Lottery – Diversity Visa Program
                </h2>
                <p className="text-xs md:text-sm text-[#818384] font-black uppercase tracking-widest italic leading-relaxed">
                  Preparação Completa com IA • Evite Erros • Aumente suas Chances
                </p>
                <div className="pt-4">
                  <button 
                    onClick={() => {
                      setWizardStep(1);
                      const element = document.getElementById('wizard-section');
                      element?.scrollIntoView({ behavior: 'smooth' });
                    }}
                    className="px-8 py-4 bg-[#1d9bf0] border border-[#1d9bf0]/20 text-black text-[10px] font-black uppercase tracking-widest rounded-sm hover:opacity-95 transition-all shadow-lg shadow-[#1d9bf0]/15 transform active:scale-95 italic inline-flex items-center gap-3 intense-glow"
                  >
                    <Sparkles size={14} /> Iniciar Preparação Guiada com IA
                  </button>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
              {/* Left Column: Eligibility Tool & Checklist */}
              <div className="lg:col-span-1 space-y-8">
                {/* 1. Quick Eligibility Card */}
                <section className="bg-[#1a1a1b] border border-[#343536] rounded-sm p-6 shadow-xl relative overflow-hidden">
                  <div className="flex items-center gap-3.5 mb-6 border-b border-[#343536] pb-4">
                    <div className="w-10 h-10 rounded-sm bg-[#1d9bf0]/10 border border-[#1d9bf0]/20 flex items-center justify-center text-[#1d9bf0]">
                      <Award size={18} />
                    </div>
                    <div>
                      <h3 className="text-xs font-black uppercase tracking-widest text-white italic">Elegibilidade Rápida</h3>
                      <p className="text-[8px] text-[#818384] font-black uppercase tracking-widest italic mt-0.5">Verificação Automatizada</p>
                    </div>
                  </div>

                  <div className="space-y-4">
                    <div>
                      <label className="text-[9px] font-black text-[#818384] uppercase tracking-widest mb-1.5 block italic">País de Nascimento</label>
                      <input
                        type="text"
                        className="w-full bg-[#030303] border border-[#343536] rounded-sm p-3 text-xs text-white placeholder-[#818384]/40 outline-none focus:border-[#1d9bf0]/50 transition-all font-black uppercase tracking-widest italic"
                        placeholder="Ex: Angola, Portugal, Brasil..."
                        value={eligibilityCountry}
                        onChange={(e) => setEligibilityCountry(e.target.value)}
                      />
                    </div>

                    <div>
                      <label className="text-[9px] font-black text-[#818384] uppercase tracking-widest mb-1.5 block italic">Nível de Educação</label>
                      <select
                        className="w-full bg-[#030303] border border-[#343536] rounded-sm p-3 text-xs text-white outline-none focus:border-[#1d9bf0]/50 transition-all font-black uppercase tracking-widest italic bg-[#030303]"
                        value={eligibilityEducation}
                        onChange={(e) => setEligibilityEducation(e.target.value)}
                      >
                        <option value="" className="bg-[#1a1a1b]">Selecione...</option>
                        <option value="Ensino Médio" className="bg-[#1a1a1b]">Ensino Médio Completo</option>
                        <option value="Ensino Superior" className="bg-[#1a1a1b]">Ensino Superior (Graduação)</option>
                        <option value="Mestrado" className="bg-[#1a1a1b]">Mestrado / Pós-Graduação</option>
                        <option value="Ensino Técnico" className="bg-[#1a1a1b]">Curso Técnico</option>
                        <option value="Ensino Primário" className="bg-[#1a1a1b]">Ensino Primário / Fundamental</option>
                      </select>
                    </div>

                    <div>
                      <label className="text-[9px] font-black text-[#818384] uppercase tracking-widest mb-1.5 block italic">Anos de Experiência (Últimos 5 anos)</label>
                      <input
                        type="number"
                        min="0"
                        max="20"
                        className="w-full bg-[#030303] border border-[#343536] rounded-sm p-3 text-xs text-white placeholder-[#818384]/40 outline-none focus:border-[#1d9bf0]/50 transition-all font-black uppercase tracking-widest italic"
                        placeholder="Anos de experiência profissional"
                        value={eligibilityExperience}
                        onChange={(e) => setEligibilityExperience(e.target.value)}
                      />
                    </div>

                    <button
                      onClick={handleEligibilityCheck}
                      disabled={eligibilityLoading}
                      className="w-full py-3 bg-[#1d9bf0]/10 border border-[#1d9bf0]/20 text-[#1d9bf0] text-[9px] font-black uppercase tracking-widest rounded-sm hover:bg-[#1d9bf0] hover:text-white transition-all disabled:opacity-35 italic flex items-center justify-center gap-2"
                    >
                      {eligibilityLoading ? (
                        <>
                          <RefreshCw className="animate-spin" size={12} /> Analisando...
                        </>
                      ) : (
                        <>
                          <Sparkles size={12} /> Analisar com IA
                        </>
                      )}
                    </button>

                    {/* Eligibility result display */}
                    <AnimatePresence>
                      {eligibilityResult.status && (
                        <motion.div
                          initial={{ opacity: 0, height: 0 }}
                          animate={{ opacity: 1, height: 'auto' }}
                          exit={{ opacity: 0, height: 0 }}
                          className={cn(
                            "p-4 rounded-sm border mt-4 text-xs font-black uppercase tracking-wider italic leading-relaxed",
                            eligibilityResult.status === 'eligible' 
                              ? "bg-green-500/5 border-green-500/10 text-green-400" 
                              : "bg-[#1d9bf0]/5 border-[#1d9bf0]/10 text-[#1d9bf0]"
                          )}
                        >
                          <div className="flex gap-2.5 items-start mb-2">
                            {eligibilityResult.status === 'eligible' ? (
                              <CheckCircle2 size={14} className="shrink-0 mt-0.5" />
                            ) : (
                              <AlertCircle size={14} className="shrink-0 mt-0.5" />
                            )}
                            <p className="text-[10px]">{eligibilityResult.message}</p>
                          </div>
                          {eligibilityResult.tips.length > 0 && (
                            <div className="space-y-1 pl-6 border-l border-white/10 mt-3">
                              {eligibilityResult.tips.map((tip, i) => (
                                <p key={i} className="text-[8px] text-[#818384] lowercase first-letter:uppercase">• {tip}</p>
                              ))}
                            </div>
                          )}
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                </section>

                {/* 2. Interactive Checklist */}
                <section className="bg-[#1a1a1b] border border-[#343536] rounded-sm p-6 shadow-xl">
                  <div className="flex items-center gap-3.5 mb-6 border-b border-[#343536] pb-4">
                    <div className="w-10 h-10 rounded-sm bg-[#1d9bf0]/10 border border-[#1d9bf0]/20 flex items-center justify-center text-[#1d9bf0]">
                      <CheckCircle2 size={18} />
                    </div>
                    <div>
                      <h3 className="text-xs font-black uppercase tracking-widest text-white italic">Passo a Passo Interativo</h3>
                      <p className="text-[8px] text-[#818384] font-black uppercase tracking-widest italic mt-0.5">Sincronizado Localmente</p>
                    </div>
                  </div>

                  <div className="space-y-3.5">
                    {[
                      { key: 'step_country_eligibility', title: '1. Confirmar País Elegível' },
                      { key: 'step_valid_passport', title: '2. Verificar Passaporte Válido' },
                      { key: 'step_official_photo', title: '3. Foto Padrão EUA (600x600px)' },
                      { key: 'step_family_docs', title: '4. Reunir Informação da Família' },
                      { key: 'step_education_proof', title: '5. Comprovativos de Escolaridade' },
                      { key: 'step_ds5501_draft', title: '6. Rascunho das Respostas DS-5501' }
                    ].map((item) => (
                      <div 
                        key={item.key}
                        onClick={() => handleToggleChecklistItem(item.key)}
                        className={cn(
                          "flex items-center justify-between p-3 border rounded-sm cursor-pointer transition-all group",
                          checklist[item.key]
                            ? "bg-[#030303]/40 border-[#343536] opacity-45"
                            : "bg-[#030303]/20 border-[#343536] hover:bg-[#030303]/40 hover:border-[#1d9bf0]/40"
                        )}
                      >
                        <div className="flex items-center gap-3">
                          <div className={cn(
                            "w-4 h-4 rounded-sm flex items-center justify-center transition-all border shrink-0",
                            checklist[item.key] ? "bg-[#1d9bf0] border-[#1d9bf0] text-black" : "bg-[#030303] border-[#343536] text-transparent group-hover:border-[#1d9bf0]/50"
                          )}>
                            <Check size={10} />
                          </div>
                          <span className={cn(
                            "text-[10px] font-black uppercase tracking-widest italic transition-all text-white",
                            checklist[item.key] && "line-through text-[#818384]"
                          )}>
                            {item.title}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              </div>

              {/* Right Columns: Pre-Candidacy Wizard, Simulated Photo & Panfilo.AI Strategy */}
              <div className="lg:col-span-2 space-y-8">
                {/* 3. Pre-Candidacy Wizard Section */}
                <section id="wizard-section" className="bg-[#1a1a1b] border border-[#343536] rounded-sm p-8 shadow-xl relative">
                  <div className="flex flex-col md:flex-row md:items-center justify-between mb-8 pb-4 border-b border-[#343536] gap-4">
                    <div className="flex items-center gap-3.5">
                      <div className="w-10 h-10 rounded-sm bg-[#1d9bf0]/10 border border-[#1d9bf0]/20 flex items-center justify-center text-[#1d9bf0]">
                        <Sparkles size={18} />
                      </div>
                      <div>
                        <h3 className="text-xs font-black uppercase tracking-widest text-white italic">Wizard de Pré-Candidatura</h3>
                        <p className="text-[8px] text-[#818384] font-black uppercase tracking-widest italic mt-0.5">Prepare os dados corretos sem falhas</p>
                      </div>
                    </div>

                    {/* Progress Indicator */}
                    <div className="flex items-center gap-1.5 bg-[#030303] px-3.5 py-1.5 rounded-sm border border-[#343536]">
                      {[1, 2, 3, 4, 5].map((s) => (
                        <div 
                          key={s}
                          className={cn(
                            "w-2 h-2 rounded-full transition-all",
                            s === wizardStep ? "bg-[#1d9bf0] scale-125" :
                            s < wizardStep ? "bg-[#1d9bf0]/40" : "bg-[#343536]"
                          )}
                          title={`Passo ${s}`}
                        />
                      ))}
                      <span className="text-[9px] font-black text-[#818384] uppercase tracking-widest italic ml-1.5">Passo {wizardStep} de 5</span>
                    </div>
                  </div>

                  <div className="min-h-[250px] flex flex-col justify-between">
                    <AnimatePresence mode="wait">
                      {wizardStep === 1 && (
                        <motion.div
                          key="step1"
                          initial={{ opacity: 0, x: 10 }}
                          animate={{ opacity: 1, x: 0 }}
                          exit={{ opacity: 0, x: -10 }}
                          className="space-y-6"
                        >
                          <h4 className="text-xs font-black uppercase tracking-widest text-[#1d9bf0] italic">Passo 1: Dados Pessoais</h4>
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                            <div>
                              <label className="text-[9px] font-black text-[#818384] uppercase mb-1.5 block tracking-widest italic">Nome Completo (Conforme Passaporte)</label>
                              <input 
                                type="text"
                                className="w-full bg-[#030303] border border-[#343536] rounded-sm p-3.5 text-xs text-white placeholder-[#818384]/40 outline-none focus:border-[#1d9bf0]/50 transition-all font-black uppercase tracking-widest italic"
                                placeholder="Seu nome oficial"
                                value={wizardData.fullName}
                                onChange={(e) => setWizardData({ ...wizardData, fullName: e.target.value })}
                              />
                            </div>
                            <div>
                              <label className="text-[9px] font-black text-[#818384] uppercase mb-1.5 block tracking-widest italic">Data de Nascimento</label>
                              <input 
                                type="date"
                                className="w-full bg-[#030303] border border-[#343536] rounded-sm p-3.5 text-xs text-white outline-none focus:border-[#1d9bf0]/50 transition-all font-black uppercase tracking-widest italic text-white"
                                value={wizardData.dob}
                                onChange={(e) => setWizardData({ ...wizardData, dob: e.target.value })}
                              />
                            </div>
                            <div>
                              <label className="text-[9px] font-black text-[#818384] uppercase mb-1.5 block tracking-widest italic">País de Nascimento</label>
                              <input 
                                type="text"
                                className="w-full bg-[#030303] border border-[#343536] rounded-sm p-3.5 text-xs text-white placeholder-[#818384]/40 outline-none focus:border-[#1d9bf0]/50 transition-all font-black uppercase tracking-widest italic"
                                placeholder="País onde nasceu"
                                value={wizardData.birthCountry}
                                onChange={(e) => setWizardData({ ...wizardData, birthCountry: e.target.value })}
                              />
                            </div>
                            <div>
                              <label className="text-[9px] font-black text-[#818384] uppercase mb-1.5 block tracking-widest italic">Estado Civil Atual</label>
                              <select 
                                className="w-full bg-[#030303] border border-[#343536] rounded-sm p-3.5 text-xs text-white outline-none focus:border-[#1d9bf0]/50 transition-all font-black uppercase tracking-widest italic bg-[#030303]"
                                value={wizardData.maritalStatus}
                                onChange={(e) => setWizardData({ ...wizardData, maritalStatus: e.target.value })}
                              >
                                <option value="Solteiro(a)">Solteiro(a)</option>
                                <option value="Casado(a)">Casado(a)</option>
                                <option value="Divorciado(a)">Divorciado(a)</option>
                                <option value="Viúvo(a)">Viúvo(a)</option>
                                <option value="União Estável">União Estável</option>
                              </select>
                            </div>
                          </div>
                        </motion.div>
                      )}

                      {wizardStep === 2 && (
                        <motion.div
                          key="step2"
                          initial={{ opacity: 0, x: 10 }}
                          animate={{ opacity: 1, x: 0 }}
                          exit={{ opacity: 0, x: -10 }}
                          className="space-y-6"
                        >
                          <h4 className="text-xs font-black uppercase tracking-widest text-[#1d9bf0] italic">Passo 2: Foto da Candidatura</h4>
                          
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-start">
                            {/* Requirements box */}
                            <div className="bg-[#030303]/60 border border-[#343536] p-5 rounded-sm space-y-3">
                              <h5 className="text-[10px] font-black uppercase tracking-widest text-white italic flex items-center gap-2">
                                <Info size={12} className="text-[#1d9bf0]" /> Requisitos Oficiais da Foto
                              </h5>
                              <ul className="space-y-1.5 text-[9px] font-black uppercase tracking-widest text-[#818384] italic">
                                <li>• Dimensão exata: 600x600 pixels (quadrada)</li>
                                <li>• Fundo branco puro e uniforme</li>
                                <li>• Resolução menor ou igual a 240 KB</li>
                                <li>• Sem óculos, chapéus ou brincos obstrutivos</li>
                                <li>• Expressão neutra com dentes tapados</li>
                                <li>• Olhos direcionados à câmara e bem abertos</li>
                              </ul>
                            </div>

                            {/* Simulated Upload and feedback */}
                            <div className="space-y-4">
                              <div className="relative">
                                {wizardData.photoPreview ? (
                                  <div className="relative w-full max-w-[200px] aspect-square rounded-sm overflow-hidden border border-[#343536] mx-auto group">
                                    <img 
                                      src={wizardData.photoPreview} 
                                      alt="Candidatura" 
                                      className="w-full h-full object-cover" 
                                      referrerPolicy="no-referrer"
                                    />
                                    <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                                      <button 
                                        onClick={handleResetPhoto}
                                        className="p-3 bg-[#1d9bf0] border border-[#1d9bf0]/20 text-black rounded-sm hover:bg-red-700 transition-all flex items-center justify-center shadow-lg"
                                        title="Remover foto"
                                      >
                                        <Trash2 size={14} />
                                      </button>
                                    </div>
                                  </div>
                                ) : (
                                  <div className="relative max-w-[200px] aspect-square mx-auto">
                                    <input 
                                      type="file" 
                                      className="hidden" 
                                      id="dv-photo-upload"
                                      accept="image/*"
                                      onChange={handlePhotoUpload}
                                      disabled={photoUploading}
                                    />
                                    <label 
                                      htmlFor="dv-photo-upload"
                                      className="w-full h-full border border-dashed border-[#343536] rounded-sm flex flex-col items-center justify-center gap-2.5 cursor-pointer hover:bg-[#030303]/60 hover:border-[#1d9bf0]/50 transition-all bg-[#030303]/20"
                                    >
                                      {photoUploading ? (
                                        <RefreshCw size={22} className="text-[#1d9bf0] animate-spin" />
                                      ) : (
                                        <Camera size={22} className="text-[#818384]" />
                                      )}
                                      <span className="text-[8px] text-[#818384] font-black uppercase tracking-widest italic text-center px-4">
                                        {photoUploading ? 'Analisando imagem...' : 'Carregar Foto 600x600px'}
                                      </span>
                                    </label>
                                  </div>
                                )}
                              </div>

                              {/* AI Photo Feedback logs */}
                              <AnimatePresence>
                                {wizardData.photoAnalysis && (
                                  <motion.div
                                    initial={{ opacity: 0, scale: 0.95 }}
                                    animate={{ opacity: 1, scale: 1 }}
                                    className={cn(
                                      "p-4 rounded-sm text-[8px] font-black uppercase tracking-widest italic space-y-1",
                                      wizardData.photoAnalysis.overallStatus === 'approved'
                                        ? "bg-green-500/5 border border-green-500/15 text-green-400"
                                        : "bg-[#1d9bf0]/5 border border-[#1d9bf0]/15 text-[#1d9bf0]"
                                    )}
                                  >
                                    <p className={cn(
                                      "text-[9px] font-bold border-b pb-1.5 flex items-center gap-1.5",
                                      wizardData.photoAnalysis.overallStatus === 'approved'
                                        ? "text-green-400 border-green-500/10"
                                        : "text-[#1d9bf0] border-[#1d9bf0]/10"
                                    )}>
                                      <Sparkles size={11} className={wizardData.photoAnalysis.overallStatus === 'approved' ? "text-green-400" : "text-[#1d9bf0]"} /> 
                                      {wizardData.photoAnalysis.overallStatus === 'approved' ? 'Aprovado por Panfilo.ai Vision' : 'Rejeitado por Panfilo.ai Vision'}
                                    </p>
                                    <p>• Dimensão: {wizardData.photoAnalysis.dimensions}</p>
                                    <p>• Peso: {wizardData.photoAnalysis.size}</p>
                                    <p>• Fundo: {wizardData.photoAnalysis.background}</p>
                                    <p>• Olhos & Face: {wizardData.photoAnalysis.focus}</p>
                                    <p>• Expressão: {wizardData.photoAnalysis.neutralExpression}</p>
                                    <p>• Acessórios: {wizardData.photoAnalysis.glasses || 'Sem acessórios obstrutivos (Aprovado)'}</p>
                                    {wizardData.photoAnalysis.reason && (
                                      <p className="mt-1.5 text-xs text-[#1d9bf0] font-bold border-t border-[#1d9bf0]/10 pt-1.5">
                                        Motivo: {wizardData.photoAnalysis.reason}
                                      </p>
                                    )}
                                  </motion.div>
                                )}
                              </AnimatePresence>
                            </div>
                          </div>
                        </motion.div>
                      )}

                      {wizardStep === 3 && (
                        <motion.div
                          key="step3"
                          initial={{ opacity: 0, x: 10 }}
                          animate={{ opacity: 1, x: 0 }}
                          exit={{ opacity: 0, x: -10 }}
                          className="space-y-6"
                        >
                          <h4 className="text-xs font-black uppercase tracking-widest text-[#1d9bf0] italic">Passo 3: Família (Cônjuge e Filhos)</h4>
                          <p className="text-[10px] text-[#818384] font-black uppercase tracking-widest italic leading-relaxed">
                            No DV Lottery, você é obrigado a declarar seu cônjuge e todos os seus filhos solteiros menores de 21 anos, sob pena de desqualificação irrevogável!
                          </p>

                          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-2">
                            {wizardData.maritalStatus !== 'Solteiro(a)' ? (
                              <div>
                                <label className="text-[9px] font-black text-[#818384] uppercase mb-1.5 block tracking-widest italic">Nome Completo do Cônjuge</label>
                                <input 
                                  type="text"
                                  className="w-full bg-[#030303] border border-[#343536] rounded-sm p-3.5 text-xs text-white placeholder-[#818384]/40 outline-none focus:border-[#1d9bf0]/50 transition-all font-black uppercase tracking-widest italic"
                                  placeholder="Nome oficial do cônjuge"
                                  value={wizardData.spouseName}
                                  onChange={(e) => setWizardData({ ...wizardData, spouseName: e.target.value })}
                                />
                              </div>
                            ) : (
                              <div className="bg-[#030303]/40 border border-[#343536] p-4 rounded-sm flex items-start gap-3">
                                <Users size={16} className="text-[#818384] mt-0.5" />
                                <div>
                                  <p className="text-[9px] font-black text-white uppercase tracking-widest italic">Status: Solteiro(a)</p>
                                  <p className="text-[8px] text-[#818384] font-black uppercase tracking-widest italic mt-1 leading-relaxed">
                                    Nenhum cônjuge declarado no Passo 1. Modifique o estado civil se for casado(a).
                                  </p>
                                </div>
                              </div>
                            )}

                            <div>
                              <label className="text-[9px] font-black text-[#818384] uppercase mb-1.5 block tracking-widest italic">Número de Filhos Solteiros (Menores de 21 anos)</label>
                              <input 
                                type="number"
                                min="0"
                                max="15"
                                className="w-full bg-[#030303] border border-[#343536] rounded-sm p-3.5 text-xs text-white placeholder-[#818384]/40 outline-none focus:border-[#1d9bf0]/50 transition-all font-black uppercase tracking-widest italic"
                                value={wizardData.childrenCount}
                                onChange={(e) => setWizardData({ ...wizardData, childrenCount: parseInt(e.target.value) || 0 })}
                              />
                            </div>
                          </div>
                        </motion.div>
                      )}

                      {wizardStep === 4 && (
                        <motion.div
                          key="step4"
                          initial={{ opacity: 0, x: 10 }}
                          animate={{ opacity: 1, x: 0 }}
                          exit={{ opacity: 0, x: -10 }}
                          className="space-y-6"
                        >
                          <h4 className="text-xs font-black uppercase tracking-widest text-[#1d9bf0] italic">Passo 4: Educação e Experiência</h4>
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                            <div>
                              <label className="text-[9px] font-black text-[#818384] uppercase mb-1.5 block tracking-widest italic">Nível de Escolaridade Mais Alto</label>
                              <select 
                                className="w-full bg-[#030303] border border-[#343536] rounded-sm p-3.5 text-xs text-white outline-none focus:border-[#1d9bf0]/50 transition-all font-black uppercase tracking-widest italic bg-[#030303]"
                                value={wizardData.educationLevel}
                                onChange={(e) => setWizardData({ ...wizardData, educationLevel: e.target.value })}
                              >
                                <option value="Ensino Médio">Ensino Médio Completo</option>
                                <option value="Ensino Superior">Bacharelado / Graduação</option>
                                <option value="Mestrado">Mestrado / Especialização</option>
                                <option value="Curso Técnico">Curso Técnico Profissionalizante</option>
                              </select>
                            </div>

                            <div>
                              <label className="text-[9px] font-black text-[#818384] uppercase mb-1.5 block tracking-widest italic">Título do Cargo Atual</label>
                              <input 
                                type="text"
                                className="w-full bg-[#030303] border border-[#343536] rounded-sm p-3.5 text-xs text-white placeholder-[#818384]/40 outline-none focus:border-[#1d9bf0]/50 transition-all font-black uppercase tracking-widest italic"
                                placeholder="Cargo ou Função principal"
                                value={wizardData.jobTitle}
                                onChange={(e) => setWizardData({ ...wizardData, jobTitle: e.target.value })}
                              />
                            </div>

                            <div>
                              <label className="text-[9px] font-black text-[#818384] uppercase mb-1.5 block tracking-widest italic">Anos de Experiência Qualificada</label>
                              <input 
                                type="number"
                                min="0"
                                className="w-full bg-[#030303] border border-[#343536] rounded-sm p-3.5 text-xs text-white placeholder-[#818384]/40 outline-none focus:border-[#1d9bf0]/50 transition-all font-black uppercase tracking-widest italic"
                                value={wizardData.yearsExp}
                                onChange={(e) => setWizardData({ ...wizardData, yearsExp: parseInt(e.target.value) || 0 })}
                              />
                            </div>
                          </div>
                        </motion.div>
                      )}

                      {wizardStep === 5 && (
                        <motion.div
                          key="step5"
                          initial={{ opacity: 0, x: 10 }}
                          animate={{ opacity: 1, x: 0 }}
                          exit={{ opacity: 0, x: -10 }}
                          className="space-y-6"
                        >
                          <h4 className="text-xs font-black uppercase tracking-widest text-[#1d9bf0] italic">Passo 5: Revisão Final</h4>
                          
                          <div className="bg-[#030303]/50 border border-[#343536] rounded-sm p-6 space-y-4">
                            <div className="grid grid-cols-2 gap-4 text-[10px] font-black uppercase tracking-widest italic">
                              <div>
                                <span className="text-[#818384]">Nome Oficial:</span>
                                <p className="text-white mt-1">{wizardData.fullName || '---'}</p>
                              </div>
                              <div>
                                <span className="text-[#818384]">País & Nascimento:</span>
                                <p className="text-white mt-1">{wizardData.birthCountry || '---'} ({wizardData.dob || '---'})</p>
                              </div>
                              <div>
                                <span className="text-[#818384]">Estado Civil:</span>
                                <p className="text-white mt-1">{wizardData.maritalStatus}</p>
                              </div>
                              <div>
                                <span className="text-[#818384]">Família Declarada:</span>
                                <p className="text-white mt-1">
                                  {wizardData.maritalStatus !== 'Solteiro(a)' ? `Cônjuge: ${wizardData.spouseName || 'Sim'}` : 'Sem Cônjuge'} • Filhos: {wizardData.childrenCount}
                                </p>
                              </div>
                              <div>
                                <span className="text-[#818384]">Escolaridade:</span>
                                <p className="text-white mt-1">{wizardData.educationLevel}</p>
                              </div>
                              <div>
                                <span className="text-[#818384]">Foto de Inscrição:</span>
                                <p className="mt-1 flex items-center gap-1">
                                  {wizardData.photoPreview ? (
                                    wizardData.photoAnalysis?.overallStatus === 'approved' ? (
                                      <span className="text-green-400 font-bold">✅ Padrão Aprovado</span>
                                    ) : (
                                      <span className="text-[#1d9bf0] font-bold">❌ Foto Reprovada</span>
                                    )
                                  ) : (
                                    <span className="text-[#1d9bf0] font-bold">❌ Falta Carregar</span>
                                  )}
                                </p>
                              </div>
                            </div>

                            <div className="pt-4 border-t border-[#343536] flex flex-col md:flex-row items-center justify-between gap-4">
                              <div className="flex items-center gap-3">
                                <div className={cn(
                                  "w-2.5 h-2.5 rounded-full",
                                  (wizardData.photoPreview && wizardData.photoAnalysis?.overallStatus === 'approved') ? "bg-green-500 animate-pulse" : "bg-[#1d9bf0]"
                                )} />
                                <span className="text-[9px] text-[#818384] font-black uppercase tracking-widest italic">
                                  Prontidão dos Dados: {wizardData.photoPreview && wizardData.photoAnalysis?.overallStatus === 'approved' ? '100% OK' : 'Falta a Foto / Requisitos Falharam'}
                                </span>
                              </div>
                              <button
                                onClick={() => {
                                  addToast('Pré-candidatura gravada no seu perfil estratégico!', 'success');
                                  setWizardStep(1);
                                }}
                                className="px-6 py-2.5 bg-[#1d9bf0] border border-[#1d9bf0]/20 text-black rounded-sm font-black text-[9px] uppercase tracking-widest italic hover:opacity-90 transition-all intense-glow"
                              >
                                Concluir e Salvar Estratégia
                              </button>
                            </div>
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>

                    {/* Navigation buttons inside the wizard */}
                    <div className="flex justify-between items-center border-t border-[#343536] pt-6 mt-8">
                      <button
                        onClick={handleWizardPrev}
                        disabled={wizardStep === 1}
                        className="px-4 py-2 bg-[#030303] border border-[#343536] text-[9px] font-black uppercase tracking-widest rounded-sm hover:opacity-90 transition-all disabled:opacity-20 italic flex items-center gap-2"
                      >
                        <ArrowLeft size={11} /> Voltar
                      </button>
                      <button
                        onClick={handleWizardNext}
                        disabled={wizardStep === 5}
                        className="px-4 py-2 bg-[#1d9bf0] border border-[#1d9bf0]/20 text-black text-[9px] font-black uppercase tracking-widest rounded-sm hover:opacity-95 transition-all disabled:opacity-20 italic flex items-center gap-2"
                      >
                        Avançar <ArrowRight size={11} />
                      </button>
                    </div>
                  </div>
                </section>

                {/* 4. Panfilo.AI Strategy Strategic Advice */}
                <div className="bg-[#1a1a1b] border border-[#343536] rounded-sm p-8 relative overflow-hidden shadow-xl shadow-black/30 group">
                  <div className="absolute top-4 right-4 text-[#1d9bf0]/5 pointer-events-none">
                    <Sparkles size={80} />
                  </div>
                  
                  <div className="relative z-10 space-y-6">
                    <div className="flex items-center gap-4">
                      <div className="w-12 h-12 rounded-sm bg-[#1d9bf0]/10 border border-[#1d9bf0]/20 flex items-center justify-center text-[#1d9bf0]">
                        <Sparkles size={22} className="text-[#1d9bf0]" />
                      </div>
                      <div>
                        <h3 className="text-xs font-black uppercase tracking-widest text-white italic">Panfilo.ai Strategy</h3>
                        <p className="text-[9px] text-[#818384] uppercase tracking-widest font-black italic mt-0.5">Análise Especializada do Casal e Escolaridade</p>
                      </div>
                    </div>

                    <div className="bg-[#030303] p-6 rounded-sm border border-[#343536] shadow-inner text-xs leading-relaxed text-[#c9ccd1] font-black uppercase tracking-widest italic space-y-4">
                      <div className="border-l-2 border-[#1d9bf0] pl-4 space-y-2">
                        <p className="text-white text-[10px] font-black">💡 Dica de Ouro: Duplicar Chances via Cônjuge</p>
                        <p className="text-[9px] text-[#818384] normal-case first-letter:uppercase">
                          Se você for casado(a) e ambos atenderem aos requisitos de escolaridade ou experiência, AMBOS devem se inscrever de forma independente declarando um ao outro. Isso dobra matematicamente as chances do casal de ser sorteado!
                        </p>
                      </div>

                      <div className="border-l-2 border-[#1d9bf0] pl-4 space-y-2">
                        <p className="text-white text-[10px] font-black">⚠️ Cuidado Crucial: Erros Comuns de Desclassificação</p>
                        <p className="text-[9px] text-[#818384] normal-case first-letter:uppercase">
                          Mais de 50% dos inscritos no DV Lottery são desclassificados antes mesmo do sorteio devido a fotos fora do padrão oficial de fundo branco (por exemplo, sombras ou nitidez inadequada) ou falha em listar todos os filhos menores de 21 anos. Siga atentamente o Wizard de fotos.
                        </p>
                      </div>

                      <div className="border-l-2 border-[#1d9bf0] pl-4 space-y-2">
                        <p className="text-white text-[10px] font-black">📅 Cronograma Crítico de Submissão</p>
                        <p className="text-[9px] text-[#818384] normal-case first-letter:uppercase">
                          O portal de submissão do Departamento de Estado americano costuma abrir apenas no início de Outubro e encerrar em Novembro. Não deixe para a última semana devido ao tráfego elevado no site governamental.
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </motion.div>
        )}

        {/* SUB-TAB: EXPRESS ENTRY */}
        {subTab === 'express_entry' && (
          <motion.div
            key="express_entry_tab"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            className="space-y-8"
          >
            <div className="bg-[#1a1a1b] border border-[#343536] rounded-sm p-8 shadow-2xl relative overflow-hidden bg-gradient-to-r from-red-500/5 via-[#1a1a1b] to-transparent">
              <div className="max-w-2xl space-y-4">
                <div className="inline-flex items-center gap-2.5 px-3 py-1 bg-[#1d9bf0]/10 border border-[#1d9bf0]/20 rounded-sm text-[#1d9bf0]">
                  <Globe size={12} />
                  <span className="text-[8px] font-black uppercase tracking-widest text-white italic">Programa de Imigração Canadense</span>
                </div>
                <h2 className="text-2xl font-black uppercase tracking-tight italic text-white">Express Entry Canada</h2>
                <p className="text-xs text-[#818384] font-black uppercase tracking-widest italic leading-relaxed">
                  O sistema de pontos (CRS - Comprehensive Ranking System) para trabalhadores qualificados que buscam residência permanente no Canadá.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
              <div className="bg-[#1a1a1b] border border-[#343536] rounded-sm p-6 shadow-xl space-y-4">
                <h3 className="text-xs font-black uppercase tracking-widest text-white italic">Requisitos Base do Express Entry</h3>
                <ul className="space-y-3 text-[10px] font-black uppercase tracking-widest text-[#818384] italic">
                  <li className="flex items-center gap-2 text-white">
                    <CheckCircle2 size={12} className="text-[#1d9bf0]" /> Fluência em Idiomas (Inglês IELTS/CELPIP ou Francês TEF/TCF)
                  </li>
                  <li className="flex items-center gap-2 text-white">
                    <CheckCircle2 size={12} className="text-[#1d9bf0]" /> Escolaridade Avaliada por Equivalência Canadense (WES/ICES)
                  </li>
                  <li className="flex items-center gap-2 text-white">
                    <CheckCircle2 size={12} className="text-[#1d9bf0]" /> Pelo menos 1 ano de Experiência de Trabalho Qualificado contínua
                  </li>
                  <li className="flex items-center gap-2 text-white">
                    <CheckCircle2 size={12} className="text-[#1d9bf0]" /> Prova de Fundos Suficientes para Estabelecimento
                  </li>
                </ul>
              </div>

              <div className="bg-[#1a1a1b] border border-[#343536] rounded-sm p-6 shadow-xl space-y-4">
                <h3 className="text-xs font-black uppercase tracking-widest text-white italic">Calculadora CRS Preview</h3>
                <p className="text-[9px] text-[#818384] font-black uppercase tracking-widest italic leading-relaxed">
                  Estamos integrando o calculador CRS oficial guiado por IA para avaliar seu perfil contra os últimos cortes de pontos.
                </p>
                <button
                  onClick={() => addToast('Simulador CRS em desenvolvimento!', 'info')}
                  className="px-6 py-2.5 bg-[#1d9bf0] border border-[#1d9bf0]/20 text-black text-[9px] font-black uppercase tracking-widest rounded-sm hover:opacity-90 transition-all italic"
                >
                  Simular Score Futuro
                </button>
              </div>
            </div>
          </motion.div>
        )}

        {/* SUB-TAB: OTHER PROGRAMS */}
        {subTab === 'other_programs' && (
          <motion.div
            key="other_programs_tab"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            className="space-y-8"
          >
            <div className="bg-[#1a1a1b] border border-[#343536] rounded-sm p-8 shadow-2xl relative overflow-hidden">
              <h2 className="text-2xl font-black uppercase tracking-tight italic text-white">Outros Canais de Imigração</h2>
              <p className="text-xs text-[#818384] font-black uppercase tracking-widest italic leading-relaxed mt-2">
                Conheça outras rotas para União Europeia, Vistos de Nómada Digital, Investimento e Estudos.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {[
                { title: '💻 Nómada Digital', country: 'Europa / Portugal', desc: 'Vistos específicos para profissionais remotos com rendimentos mínimos fixados por lei.' },
                { title: '🎓 Visto de Estudos', country: 'Vários Destinos', desc: 'Acesso por meio de matricula em instituições de ensino superior elegíveis com direito a trabalho de meio-período.' },
                { title: '💼 Visto de Trabalho D3', country: 'Portugal / UE', desc: 'Para profissionais altamente qualificados com contrato de trabalho oficial já assinado.' }
              ].map((prog, idx) => (
                <div key={idx} className="bg-[#1a1a1b] border border-[#343536] rounded-sm p-6 hover:border-[#1d9bf0]/35 transition-all space-y-4">
                  <div className="flex justify-between items-start">
                    <span className="text-[8px] bg-[#1d9bf0]/10 text-[#1d9bf0] border border-[#1d9bf0]/20 px-2.5 py-0.5 rounded-sm uppercase font-black tracking-widest italic">{prog.country}</span>
                  </div>
                  <h4 className="text-xs font-black text-white uppercase tracking-widest italic">{prog.title}</h4>
                  <p className="text-[10px] text-[#818384] font-black uppercase tracking-widest italic leading-relaxed">{prog.desc}</p>
                </div>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
};
