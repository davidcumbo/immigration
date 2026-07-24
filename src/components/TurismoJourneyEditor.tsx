import React, { useState, useEffect } from 'react';
import { TurismoJourney, TurismoJourneyStep, TurismoJourneySubStep, parseStepDescription, serializeStepDescription } from '../types/turismo';
import { TurismoJourneyMap } from './TurismoJourneyMap';
import { Plus, X, Camera, Image as ImageIcon, Star, Loader2, AlertCircle, Trash2, Edit3, ArrowUp, ArrowDown, Save, Globe, Check, CheckCircle, Circle, ChevronDown, ChevronUp, ListPlus } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useLanguage } from '../lib/LanguageContext';
import { ImageCropperModal } from './ImageCropperModal';

interface TurismoJourneyEditorProps {
  initialJourney?: TurismoJourney | null;
  initialSteps?: TurismoJourneyStep[];
  onSave: (journey: Partial<TurismoJourney>, steps: TurismoJourneyStep[]) => Promise<void>;
  onCancel: () => void;
  isSaving: boolean;
}

export function TurismoJourneyEditor({
  initialJourney,
  initialSteps = [],
  onSave,
  onCancel,
  isSaving,
}: TurismoJourneyEditorProps) {
  const { t } = useLanguage();
  
  // Core Journey State
  const [title, setTitle] = useState(initialJourney?.title || '');
  const [description, setDescription] = useState(initialJourney?.description || '');
  const [objective, setObjective] = useState(initialJourney?.objective || '');
  const [mediaUrl, setMediaUrl] = useState(initialJourney?.media_url || '');
  const [status, setStatus] = useState<'draft' | 'published'>(initialJourney?.status || 'published');
  
  // Steps State
  const [steps, setSteps] = useState<TurismoJourneyStep[]>(
    initialSteps.map(s => ({
      ...s,
      connections: s.connections || []
    }))
  );

  // Active step modal state
  const [editingStep, setEditingStep] = useState<Partial<TurismoJourneyStep> | null>(null);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [isStepModalOpen, setIsStepModalOpen] = useState(false);

  // Step modal fields
  const [stepTitle, setStepTitle] = useState('');
  const [stepDesc, setStepDesc] = useState('');
  const [stepDate, setStepDate] = useState('');
  const [stepLocation, setStepLocation] = useState('');
  const [stepDifficulty, setStepDifficulty] = useState<number>(3);
  const [stepMedia, setStepMedia] = useState('');
  const [stepConnections, setStepConnections] = useState<string[]>([]);
  const [stepSubSteps, setStepSubSteps] = useState<TurismoJourneySubStep[]>([]);
  const [subStepTitle, setSubStepTitle] = useState('');
  const [subStepDate, setSubStepDate] = useState('');
  const [subStepLocation, setSubStepLocation] = useState('');
  const [subStepDesc, setSubStepDesc] = useState('');

  // Inline sub-step editor state for the stages list
  const [editorAddingSubStepStepId, setEditorAddingSubStepStepId] = useState<string | null>(null);
  const [editorSubTitle, setEditorSubTitle] = useState('');
  const [editorSubDate, setEditorSubDate] = useState('');
  const [editorSubLocation, setEditorSubLocation] = useState('');
  const [editorSubDesc, setEditorSubDesc] = useState('');

  // Media selector helper state
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [personalGallery, setPersonalGallery] = useState<string[]>([]);
  const [isUploading, setIsUploading] = useState(false);
  const [imageTab, setImageTab] = useState<'upload' | 'gallery'>('upload');

  // Pending crop state
  const [pendingCropFile, setPendingCropFile] = useState<File | null>(null);
  const [cropAspectRatio, setCropAspectRatio] = useState<number>(16/9);
  const [isMainJourneyImagePending, setIsMainJourneyImagePending] = useState<boolean>(true);

  useEffect(() => {
    getCurrentUserAndGallery();
  }, []);

  const getCurrentUserAndGallery = async () => {
    const { data: { user } } = await supabase.auth.getUser();
    if (user) {
      setCurrentUserId(user.id);
      
      // Fetch user's previous posts and steps to build their Personal Gallery
      const [postsRes, stepsRes] = await Promise.all([
        supabase
          .from('turismo_posts')
          .select('media_url')
          .eq('user_id', user.id),
        supabase
          .from('turismo_journey_steps')
          .select('media_url')
          .is('media_url', 'not.null')
      ]);

      const galleryUrls = new Set<string>();
      if (postsRes.data) {
        postsRes.data.forEach(item => {
          if (item.media_url) galleryUrls.add(item.media_url);
        });
      }
      if (stepsRes.data) {
        stepsRes.data.forEach(item => {
          if (item.media_url) galleryUrls.add(item.media_url);
        });
      }
      setPersonalGallery(Array.from(galleryUrls));
    }
  };

  // Upload file helper
  const handleFileUpload = async (file: File, isMainJourneyImage: boolean) => {
    const userId = currentUserId || 'anonymous';
    setIsUploading(true);
    try {
      const fileExt = file.name.split('.').pop();
      const fileName = `${Math.random()}.${fileExt}`;
      const filePath = `turismo/${userId}/${fileName}`;

      const { error: uploadError } = await supabase.storage
        .from('publicity-screens')
        .upload(filePath, file);

      if (uploadError) throw uploadError;

      const { data: { publicUrl } } = supabase.storage
        .from('publicity-screens')
        .getPublicUrl(filePath);

      if (isMainJourneyImage) {
        setMediaUrl(publicUrl);
      } else {
        setStepMedia(publicUrl);
        // Add to personal gallery so they can select it later
        setPersonalGallery(prev => Array.from(new Set([publicUrl, ...prev])));
      }
    } catch (err) {
      console.error('Error uploading image:', err);
      alert('Erro ao carregar imagem. Tente novamente.');
    } finally {
      setIsUploading(false);
    }
  };

  // Open Step Modal for New or Editing Step
  const handleOpenStepModal = (step: Partial<TurismoJourneyStep> | null = null, index: number | null = null) => {
    if (steps.length >= 30 && step === null) {
      return; // Already hit 30 steps
    }

    if (step) {
      setEditingStep(step);
      setEditingIndex(index);
      setStepTitle(step.title || '');
      const parsed = parseStepDescription(step.description);
      setStepDesc(parsed.text);
      setStepSubSteps(parsed.sub_steps);
      setStepDate(step.step_date || '');
      setStepLocation(step.location || '');
      setStepDifficulty(step.difficulty || 3);
      setStepMedia(step.media_url || '');
      setStepConnections(step.connections || []);
      setImageTab(step.media_url ? 'gallery' : 'upload');
    } else {
      setEditingStep(null);
      setEditingIndex(null);
      setStepTitle('');
      setStepDesc('');
      setStepSubSteps([]);
      setStepDate('');
      setStepLocation('');
      setStepDifficulty(3);
      setStepMedia('');
      setStepConnections([]);
      setImageTab('upload');
    }
    setSubStepTitle('');
    setSubStepDate('');
    setSubStepLocation('');
    setSubStepDesc('');
    setIsStepModalOpen(true);
  };

  const handleAddSubStep = () => {
    if (!subStepTitle.trim()) {
      alert('A sub-etapa precisa de um título.');
      return;
    }
    if (stepSubSteps.length >= 15) {
      alert('Você pode adicionar no máximo 15 sub-etapas por etapa.');
      return;
    }
    const newSubStep: TurismoJourneySubStep = {
      id: `sub-${Math.random()}`,
      title: subStepTitle,
      description: subStepDesc || undefined,
      step_date: subStepDate || undefined,
      location: subStepLocation || undefined,
      completed: false
    };
    setStepSubSteps(prev => [...prev, newSubStep]);
    setSubStepTitle('');
    setSubStepDate('');
    setSubStepLocation('');
    setSubStepDesc('');
  };

  const handleRemoveSubStep = (id: string) => {
    setStepSubSteps(prev => prev.filter(item => item.id !== id));
  };

  // Save Step Modal
  const handleSaveStepModal = () => {
    if (!stepTitle.trim()) {
      alert('A etapa precisa de um título.');
      return;
    }

    const stepPayload: TurismoJourneyStep = {
      id: editingStep?.id || `temp-${Math.random()}`,
      journey_id: initialJourney?.id || 'temp-journey',
      title: stepTitle,
      description: serializeStepDescription(stepDesc, stepSubSteps),
      step_date: stepDate,
      location: stepLocation,
      difficulty: stepDifficulty,
      media_url: stepMedia || undefined,
      position_x: editingStep?.position_x || 0,
      position_y: editingStep?.position_y || 0,
      connections: stepConnections,
    };

    if (editingIndex !== null) {
      // Edit existing
      setSteps(prev => prev.map((s, i) => (i === editingIndex ? stepPayload : s)));
    } else {
      // Add new
      setSteps(prev => [...prev, stepPayload]);
    }

    setIsStepModalOpen(false);
  };

  // Delete step
  const handleDeleteStep = (index: number, stepId: string) => {
    // 1. Remove step from steps array
    setSteps(prev => prev.filter((_, i) => i !== index));
    
    // 2. Remove any references to this step from other steps' connections
    setSteps(prev => prev.map(s => ({
      ...s,
      connections: s.connections ? s.connections.filter(id => id !== stepId) : []
    })));
  };

  // Add sub-step inline
  const handleAddSubStepInline = (stepId: string) => {
    if (!editorSubTitle.trim()) {
      alert('A sub-etapa precisa de um título.');
      return;
    }

    const newSub: TurismoJourneySubStep = {
      id: `sub-${Math.random()}`,
      title: editorSubTitle.trim(),
      description: editorSubDesc.trim() || undefined,
      step_date: editorSubDate.trim() || undefined,
      location: editorSubLocation.trim() || undefined,
      completed: false
    };

    setSteps(prev => prev.map(s => {
      if (s.id === stepId) {
        const parsed = parseStepDescription(s.description);
        const updatedSubSteps = [...parsed.sub_steps, newSub];
        return {
          ...s,
          description: serializeStepDescription(parsed.text, updatedSubSteps)
        };
      }
      return s;
    }));

    // Clear inputs
    setEditorSubTitle('');
    setEditorSubDate('');
    setEditorSubLocation('');
    setEditorSubDesc('');
    setEditorAddingSubStepStepId(null);
  };

  // Remove sub-step inline
  const handleRemoveSubStepInline = (stepId: string, subStepId: string) => {
    setSteps(prev => prev.map(s => {
      if (s.id === stepId) {
        const parsed = parseStepDescription(s.description);
        const updatedSubSteps = parsed.sub_steps.filter(sub => sub.id !== subStepId);
        return {
          ...s,
          description: serializeStepDescription(parsed.text, updatedSubSteps)
        };
      }
      return s;
    }));
  };

  // Step movement
  const moveStep = (index: number, direction: 'up' | 'down') => {
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= steps.length) return;
    
    const newSteps = [...steps];
    const temp = newSteps[index];
    newSteps[index] = newSteps[targetIndex];
    newSteps[targetIndex] = temp;
    setSteps(newSteps);
  };

  // Real-time canvas node dragged handler
  const handleUpdateStepPositionInEditor = (stepId: string, x: number, y: number) => {
    setSteps(prev => prev.map(s => s.id === stepId ? { ...s, position_x: x, position_y: y } : s));
  };

  // Submit Journey
  const handleSubmitJourney = async () => {
    if (!title.trim()) {
      alert('Informe o título da experiência.');
      return;
    }

    const journeyData: Partial<TurismoJourney> = {
      title,
      description,
      objective,
      media_url: mediaUrl,
      status,
    };

    await onSave(journeyData, steps);
  };

  const stepsLimitReached = steps.length >= 30;

  return (
    <div className="space-y-8 bg-black/40 p-1 md:p-6 rounded-sm border border-[#1a1a1b] text-left">
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 pb-6 border-b border-[#272729]">
        <div>
          <h2 className="text-xl font-black uppercase tracking-widest italic text-white flex items-center gap-2">
            <span className="text-[#1d9bf0]">🕸️</span> {initialJourney ? 'Editar Jornada Interativa' : 'Criar Nova Jornada Interativa'}
          </h2>
          <p className="text-xs text-[#818384] font-black uppercase tracking-widest italic mt-1">
            Transforme sua viagem ou conquista num mapa de teia conectada
          </p>
        </div>
        <div className="flex gap-3 shrink-0">
          <button
            onClick={onCancel}
            className="px-4 py-2.5 bg-[#1a1a1b] border border-[#343536] hover:bg-[#272729] rounded-sm text-[10px] font-black uppercase tracking-widest italic text-white transition-all active:scale-95"
          >
            Cancelar
          </button>
          <button
            onClick={handleSubmitJourney}
            disabled={isSaving}
            className="px-5 py-2.5 bg-[#1d9bf0] border border-[#1d9bf0]/20 text-black rounded-sm text-[10px] font-black uppercase tracking-widest italic hover:opacity-90 transition-all active:scale-95 disabled:opacity-30 flex items-center gap-1.5 shadow-lg shadow-md"
          >
            {isSaving ? (
              <Loader2 size={12} className="animate-spin text-white" />
            ) : (
              <Save size={12} />
            )}
            <span>{initialJourney ? 'Salvar Alterações' : 'Publicar Jornada'}</span>
          </button>
        </div>
      </div>

      <div className="space-y-6">
        {/* SECTION 1: Detalhes da Experiência */}
        <div className="bg-[#111112] border border-[#1a1a1b] rounded-sm p-5 space-y-4 shadow-xl">
          <h3 className="text-xs font-black uppercase tracking-widest text-[#1d9bf0] italic pb-2 border-b border-[#1a1a1b]">
            1. Detalhes da Experiência
          </h3>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Left Col: Setup Info Fields */}
            <div className="space-y-4">
              {/* Title */}
              <div className="space-y-1.5">
                <label className="text-[10px] font-black uppercase tracking-widest text-[#818384] italic">
                  Título da Experiência *
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={e => setTitle(e.target.value)}
                  placeholder="Ex: Como consegui emigrar para Portugal"
                  className="w-full bg-[#1a1a1b] border border-[#343536] rounded-sm p-3 text-xs text-white placeholder-zinc-600 outline-none focus:border-[#1d9bf0]/40 font-bold uppercase tracking-tight"
                />
              </div>

              {/* Objective */}
              <div className="space-y-1.5">
                <label className="text-[10px] font-black uppercase tracking-widest text-[#818384] italic">
                  Objetivo Final / Conquista *
                </label>
                <input
                  type="text"
                  value={objective}
                  onChange={e => setObjective(e.target.value)}
                  placeholder="Ex: Conseguir chegar e começar uma nova vida em Portugal"
                  className="w-full bg-[#1a1a1b] border border-[#343536] rounded-sm p-3 text-xs text-white placeholder-zinc-600 outline-none focus:border-[#1d9bf0]/40 font-bold uppercase tracking-tight"
                />
              </div>

              {/* Description */}
              <div className="space-y-1.5">
                <label className="text-[10px] font-black uppercase tracking-widest text-[#818384] italic">
                  Descrição Geral
                </label>
                <textarea
                  value={description}
                  onChange={e => setDescription(e.target.value)}
                  placeholder="Conte resumidamente como foi essa experiência no geral..."
                  rows={3}
                  className="w-full bg-[#1a1a1b] border border-[#343536] rounded-sm p-3 text-xs text-white placeholder-zinc-600 outline-none focus:border-[#1d9bf0]/40 font-medium italic resize-none"
                />
              </div>
            </div>

            {/* Right Col: Photo Upload and Publication Status */}
            <div className="flex flex-col justify-between space-y-4">
              {/* Main Photo Upload */}
              <div className="space-y-2 flex-1 flex flex-col">
                <label className="text-[10px] font-black uppercase tracking-widest text-[#818384] italic block">
                  Foto Principal / Banner
                </label>
                {mediaUrl ? (
                  <div className="w-full aspect-video rounded-sm overflow-hidden relative border border-[#343536] group flex-1 min-h-[160px]">
                    <img src={mediaUrl} alt="Main" className="w-full h-full object-cover" />
                    <button
                      onClick={() => setMediaUrl('')}
                      className="absolute top-2 right-2 p-1.5 bg-black/80 hover:bg-[#1d9bf0] rounded-sm text-black transition-colors"
                    >
                      <X size={12} />
                    </button>
                  </div>
                ) : (
                  <label className="w-full aspect-video rounded-sm border border-dashed border-[#343536] bg-[#1a1a1b] hover:bg-[#222224] hover:border-[#1d9bf0]/30 transition-all flex flex-col items-center justify-center cursor-pointer gap-2 flex-1 min-h-[160px]">
                    <Camera size={24} className="text-[#1d9bf0]/50" />
                    <span className="text-[9px] font-black uppercase tracking-widest italic text-[#818384]">
                      Selecionar Foto Principal
                    </span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={e => {
                        const file = e.target.files?.[0];
                        if (file) {
                          setPendingCropFile(file);
                          setCropAspectRatio(16/9);
                          setIsMainJourneyImagePending(true);
                        }
                      }}
                    />
                  </label>
                )}
              </div>

              {/* Status (Draft vs Published) */}
              <div className="flex items-center justify-between border-t border-[#1a1a1b] pt-4">
                <label className="text-[10px] font-black uppercase tracking-widest text-[#818384] italic">
                  Status da Publicação
                </label>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setStatus('draft')}
                    className={`px-3 py-1.5 text-[8px] font-black uppercase tracking-widest italic rounded-sm transition-all border ${
                      status === 'draft'
                        ? 'bg-[#1a1a1b] border-[#1d9bf0]/30 text-white shadow-md'
                        : 'bg-transparent border-[#272729] text-[#818384]'
                    }`}
                  >
                    Rascunho
                  </button>
                  <button
                    type="button"
                    onClick={() => setStatus('published')}
                    className={`px-3 py-1.5 text-[8px] font-black uppercase tracking-widest italic rounded-sm transition-all border ${
                      status === 'published'
                        ? 'bg-[#1d9bf0] border-[#1d9bf0]/20 text-black shadow-md'
                        : 'bg-transparent border-[#272729] text-[#818384]'
                    }`}
                  >
                    Público
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* SECTION 2 & MAP PREVIEW: Moved below */}
        <div className="space-y-6">
          {/* Stages builder */}
          <div className="space-y-6">
            {/* Steps List Card */}
            <div className="bg-[#111112] border border-[#1a1a1b] rounded-sm p-5 space-y-4 shadow-xl">
              <div className="flex justify-between items-center pb-2 border-b border-[#1a1a1b]">
                <div>
                  <h3 className="text-xs font-black uppercase tracking-widest text-[#1d9bf0] italic">
                    2. Etapas da Jornada
                  </h3>
                  <p className="text-[10px] font-black uppercase tracking-widest text-[#818384] italic mt-0.5">
                    Etapas: <span className="text-white">{steps.length}/30</span>
                  </p>
                </div>

              <button
                type="button"
                onClick={() => handleOpenStepModal(null, null)}
                disabled={stepsLimitReached}
                className="px-3.5 py-2 bg-[#1a1a1b] border border-[#343536] hover:bg-[#1d9bf0]/10 hover:border-[#1d9bf0]/30 hover:text-white rounded-sm text-[9px] font-black uppercase tracking-widest italic text-[#1d9bf0] transition-all disabled:opacity-35 flex items-center gap-1"
              >
                <Plus size={11} />
                Adicionar Etapa
              </button>
            </div>

            {stepsLimitReached && (
              <div className="p-3 bg-red-950/20 border border-red-900/40 rounded-sm text-[#1d9bf0] text-[9px] font-black uppercase tracking-widest italic flex items-center gap-2">
                <AlertCircle size={14} />
                <span>Limite máximo de 30 etapas atingido.</span>
              </div>
            )}

            {steps.length === 0 ? (
              <div className="py-12 text-center border border-dashed border-[#1a1a1b] rounded-sm text-[#818384]">
                <ImageIcon size={32} className="mx-auto text-zinc-700 mb-2" />
                <p className="text-[10px] font-black uppercase tracking-widest italic">
                  Nenhuma etapa adicionada à jornada.
                </p>
                <button
                  type="button"
                  onClick={() => handleOpenStepModal(null, null)}
                  className="mt-3 text-[9px] font-black uppercase tracking-widest italic text-[#1d9bf0] hover:underline"
                >
                  + Clique aqui para adicionar a primeira etapa
                </button>
              </div>
            ) : (
              <div className="space-y-3 max-h-[500px] overflow-y-auto custom-scrollbar">
                {steps.map((step, idx) => {
                  const parsed = parseStepDescription(step.description);
                  const isAddingSub = editorAddingSubStepStepId === step.id;
                  
                  return (
                    <div key={step.id} className="bg-[#1a1a1b] border border-[#272729] rounded-sm p-3.5 space-y-3 hover:border-zinc-850 transition-colors">
                      <div className="flex items-center justify-between gap-4">
                        <div className="flex items-center gap-3 overflow-hidden">
                          <span className="w-6 h-6 bg-[#272729] text-[9px] font-black text-white flex items-center justify-center rounded-full shrink-0">
                            {String(idx + 1).padStart(2, '0')}
                          </span>
                          {step.media_url && (
                            <div className="w-8 h-8 rounded-sm overflow-hidden shrink-0 border border-[#343536]">
                              <img src={step.media_url} alt="" className="w-full h-full object-cover" />
                            </div>
                          )}
                          <div className="truncate text-left">
                            <p className="text-[11px] font-black text-white uppercase tracking-tight truncate">
                              {step.title}
                            </p>
                            <p className="text-[8px] text-[#818384] font-black uppercase tracking-widest italic truncate">
                              {step.location || 'Sem local'} • {step.step_date || 'Sem data'} • Dificuldade: {step.difficulty}/5
                            </p>
                          </div>
                        </div>

                        {/* Actions */}
                        <div className="flex items-center gap-1 shrink-0">
                          {/* Reordering */}
                          <button
                            type="button"
                            onClick={() => moveStep(idx, 'up')}
                            disabled={idx === 0}
                            className="p-1 text-zinc-500 hover:text-white disabled:opacity-20 rounded-sm"
                            title="Mover para cima"
                          >
                            <ArrowUp size={12} />
                          </button>
                          <button
                            type="button"
                            onClick={() => moveStep(idx, 'down')}
                            disabled={idx === steps.length - 1}
                            className="p-1 text-zinc-500 hover:text-white disabled:opacity-20 rounded-sm"
                            title="Mover para baixo"
                          >
                            <ArrowDown size={12} />
                          </button>
                          
                          {/* Add Sub-step inline */}
                          <button
                            type="button"
                            onClick={() => {
                              if (isAddingSub) {
                                setEditorAddingSubStepStepId(null);
                              } else {
                                setEditorAddingSubStepStepId(step.id);
                                setEditorSubTitle('');
                                setEditorSubDate('');
                                setEditorSubLocation('');
                                setEditorSubDesc('');
                              }
                            }}
                            className={`p-1.5 px-2 bg-[#272729] border rounded-sm text-[9px] font-black uppercase tracking-widest italic flex items-center gap-1 transition-all ml-1 ${
                              isAddingSub
                                ? 'border-violet-500/50 text-violet-400 bg-violet-950/10'
                                : 'border-[#343536] text-[#818384] hover:border-[#1d9bf0]/40 hover:text-white'
                            }`}
                            title="Adicionar Sub-etapa"
                          >
                            <ListPlus size={11} className={isAddingSub ? 'text-violet-400' : 'text-[#1d9bf0]'} />
                            <span>+ Sub-etapa</span>
                          </button>

                          {/* Edit */}
                          <button
                            type="button"
                            onClick={() => handleOpenStepModal(step, idx)}
                            className="p-1.5 bg-[#272729] border border-[#343536] text-white hover:border-[#1d9bf0]/40 rounded-sm transition-all ml-1"
                            title="Editar Etapa"
                          >
                            <Edit3 size={11} />
                          </button>
                          {/* Delete */}
                          <button
                            type="button"
                            onClick={() => handleDeleteStep(idx, step.id)}
                            className="p-1.5 bg-[#1d9bf0]/10 border border-[#1d9bf0]/20 text-[#1d9bf0] hover:bg-[#1d9bf0] hover:text-white rounded-sm transition-all"
                            title="Excluir Etapa"
                          >
                            <Trash2 size={11} />
                          </button>
                        </div>
                      </div>

                      {/* Sub-steps nested directly below */}
                      {(parsed.sub_steps.length > 0 || isAddingSub) && (
                        <div className="ml-8 pl-4 border-l border-zinc-800 space-y-2 mt-2">
                          {parsed.sub_steps.map((sub, sIdx) => (
                            <div key={sub.id} className="flex items-center justify-between p-2.5 bg-[#111112] border border-[#272729]/60 rounded-sm">
                              <div className="text-left flex-1 min-w-0 pr-4">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="text-[8px] font-black uppercase tracking-widest italic bg-[#221011] text-[#1d9bf0] px-1 py-0.5 rounded-sm">
                                    Sub {idx + 1}.{sIdx + 1}
                                  </span>
                                  <span className="text-xs font-bold uppercase text-white truncate">{sub.title}</span>
                                </div>
                                {sub.description && <p className="text-[10px] text-zinc-400 italic mt-0.5">{sub.description}</p>}
                                <div className="flex gap-3 text-[8px] font-black uppercase tracking-widest text-[#818384] italic mt-1">
                                  {sub.step_date && <span>📅 {sub.step_date}</span>}
                                  {sub.location && <span className="text-white">📍 {sub.location}</span>}
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => handleRemoveSubStepInline(step.id, sub.id)}
                                className="p-1 text-zinc-500 hover:text-[#1d9bf0] transition-colors shrink-0"
                                title="Remover Sub-etapa"
                              >
                                <Trash2 size={11} />
                              </button>
                            </div>
                          ))}

                          {/* Inline Sub-step Add Form */}
                          {isAddingSub && (
                            <div className="bg-[#0c0c0d] p-3 border border-[#272729] rounded-sm space-y-2.5 text-left">
                              <span className="text-[8.5px] font-black uppercase tracking-widest text-[#1d9bf0] italic block">
                                ➕ Nova Sub-etapa para a Etapa {idx + 1}
                              </span>
                              
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                <div className="space-y-0.5">
                                  <label className="text-[8px] font-black uppercase tracking-widest text-zinc-400">Título *</label>
                                  <input
                                    type="text"
                                    placeholder="Ex: Reservar passagens internas"
                                    value={editorSubTitle}
                                    onChange={(e) => setEditorSubTitle(e.target.value)}
                                    className="w-full bg-[#111112] border border-[#272729] rounded-sm px-2.5 py-1 text-xs text-white focus:outline-none focus:border-[#1d9bf0]/40 uppercase font-bold"
                                  />
                                </div>
                                <div className="grid grid-cols-2 gap-1.5">
                                  <div className="space-y-0.5">
                                    <label className="text-[8px] font-black uppercase tracking-widest text-zinc-400">Data/Dia</label>
                                    <input
                                      type="text"
                                      placeholder="Ex: Dia 2"
                                      value={editorSubDate}
                                      onChange={(e) => setEditorSubDate(e.target.value)}
                                      className="w-full bg-[#111112] border border-[#272729] rounded-sm px-2 py-1 text-[10px] text-white focus:outline-none focus:border-[#1d9bf0]/40"
                                    />
                                  </div>
                                  <div className="space-y-0.5">
                                    <label className="text-[8px] font-black uppercase tracking-widest text-zinc-400">Local</label>
                                    <input
                                      type="text"
                                      placeholder="Ex: Luanda"
                                      value={editorSubLocation}
                                      onChange={(e) => setEditorSubLocation(e.target.value)}
                                      className="w-full bg-[#111112] border border-[#272729] rounded-sm px-2 py-1 text-[10px] text-white focus:outline-none focus:border-[#1d9bf0]/40"
                                    />
                                  </div>
                                </div>
                              </div>

                              <div className="space-y-0.5">
                                <label className="text-[8px] font-black uppercase tracking-widest text-zinc-400">Descrição adicional</label>
                                <input
                                  type="text"
                                  placeholder="Detalhes adicionais, links ou notas..."
                                  value={editorSubDesc}
                                  onChange={(e) => setEditorSubDesc(e.target.value)}
                                  className="w-full bg-[#111112] border border-[#272729] rounded-sm px-2.5 py-1 text-xs text-white focus:outline-none focus:border-[#1d9bf0]/40"
                                />
                              </div>

                              <div className="flex gap-2 justify-end pt-1">
                                <button
                                  type="button"
                                  onClick={() => setEditorAddingSubStepStepId(null)}
                                  className="px-2.5 py-1 text-[8px] font-black uppercase tracking-widest text-zinc-500 hover:text-white"
                                >
                                  Cancelar
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleAddSubStepInline(step.id)}
                                  className="px-3.5 py-1 bg-[#1d9bf0] hover:bg-red-700 text-black font-black text-[8.5px] uppercase tracking-widest italic rounded-sm transition-all"
                                >
                                  Salvar Sub-etapa
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Real-time Mindmap Preview */}
        <div className="space-y-2">
          <span className="text-[10px] font-black uppercase tracking-widest text-[#818384] italic">
            Pré-visualização do Mapa em Tempo Real
          </span>
          <div className="opacity-85 hover:opacity-100 transition-opacity border border-[#1a1a1b]">
            <TurismoJourneyMap
              journey={{
                id: 'preview',
                user_id: 'preview',
                title: title || 'Título de Exemplo',
                objective: objective || 'Seu Objetivo',
                status: 'published',
              }}
              steps={steps}
              isOwner={true}
              onUpdateStepPosition={handleUpdateStepPositionInEditor}
            />
          </div>
        </div>
      </div>
    </div>

      {/* STEP DETAILS MODAL */}
      {isStepModalOpen && (
        <div className="fixed inset-0 z-[110] bg-black/90 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#111112] border border-[#343536] w-full max-w-lg rounded-sm shadow-2xl overflow-hidden flex flex-col text-left">
            <div className="p-4 border-b border-[#343536] flex items-center justify-between bg-[#1a1a1b]">
              <h4 className="text-sm font-black uppercase tracking-widest italic text-white">
                {editingStep ? 'Editar Detalhes da Etapa' : 'Nova Etapa da Jornada'}
              </h4>
              <button
                onClick={() => setIsStepModalOpen(false)}
                className="p-1.5 text-zinc-500 hover:text-white rounded-sm"
              >
                <X size={14} />
              </button>
            </div>

            <div className="p-6 space-y-4 max-h-[70vh] overflow-y-auto custom-scrollbar bg-[#080809] text-white">
              {/* Step Title */}
              <div className="space-y-1.5">
                <label className="text-[10px] font-black uppercase tracking-widest text-[#818384] italic">
                  Título da Etapa *
                </label>
                <input
                  type="text"
                  value={stepTitle}
                  onChange={e => setStepTitle(e.target.value)}
                  placeholder="Ex: Reunir documentos / Comprar Passagem"
                  className="w-full bg-[#1a1a1b] border border-[#343536] rounded-sm p-3 text-xs text-white placeholder-zinc-700 outline-none focus:border-[#1d9bf0]/40 font-bold uppercase"
                />
              </div>

              {/* Step Description */}
              <div className="space-y-1.5">
                <label className="text-[10px] font-black uppercase tracking-widest text-[#818384] italic">
                  Descrição da Etapa
                </label>
                <textarea
                  value={stepDesc}
                  onChange={e => setStepDesc(e.target.value)}
                  placeholder="Descreva em detalhes o que aconteceu ou o que é preciso fazer nesta etapa..."
                  rows={3}
                  className="w-full bg-[#1a1a1b] border border-[#343536] rounded-sm p-3 text-xs text-white placeholder-zinc-700 outline-none focus:border-[#1d9bf0]/40 font-medium italic resize-none"
                />
              </div>

              {/* Date & Location Grid */}
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-[10px] font-black uppercase tracking-widest text-[#818384] italic">
                    Data da Etapa
                  </label>
                  <input
                    type="text"
                    value={stepDate}
                    onChange={e => setStepDate(e.target.value)}
                    placeholder="Ex: Março de 2025"
                    className="w-full bg-[#1a1a1b] border border-[#343536] rounded-sm p-3 text-xs text-white placeholder-zinc-700 outline-none focus:border-[#1d9bf0]/40 font-bold"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-[10px] font-black uppercase tracking-widest text-[#818384] italic">
                    Local / Cidade
                  </label>
                  <input
                    type="text"
                    value={stepLocation}
                    onChange={e => setStepLocation(e.target.value)}
                    placeholder="Ex: Luanda, Angola"
                    className="w-full bg-[#1a1a1b] border border-[#343536] rounded-sm p-3 text-xs text-white placeholder-zinc-700 outline-none focus:border-[#1d9bf0]/40 font-bold"
                  />
                </div>
              </div>

              {/* Difficulty Star Selector */}
              <div className="space-y-2">
                <label className="text-[10px] font-black uppercase tracking-widest text-[#818384] italic block">
                  Nível de Dificuldade
                </label>
                <div className="flex gap-2 items-center bg-[#1a1a1b] border border-[#272729] rounded-sm p-3">
                  <div className="flex gap-1.5">
                    {[1, 2, 3, 4, 5].map((level) => (
                      <button
                        type="button"
                        key={level}
                        onClick={() => setStepDifficulty(level)}
                        className="text-white hover:scale-110 active:scale-95 transition-transform"
                      >
                        <Star
                          size={18}
                          className={
                            level <= stepDifficulty
                              ? 'fill-[#1d9bf0] text-[#1d9bf0]'
                              : 'text-zinc-600'
                          }
                        />
                      </button>
                    ))}
                  </div>
                  <span className="text-[10px] font-black uppercase tracking-widest text-[#1d9bf0] italic ml-3">
                    {stepDifficulty === 1 && 'Muy fácil'}
                    {stepDifficulty === 2 && 'Fácil'}
                    {stepDifficulty === 3 && 'Médio'}
                    {stepDifficulty === 4 && 'Difícil'}
                    {stepDifficulty === 5 && 'Muito difícil'}
                  </span>
                </div>
              </div>

              {/* Photo Options - Upload vs Gallery Selection */}
              <div className="space-y-2">
                <div className="flex justify-between items-center">
                  <label className="text-[10px] font-black uppercase tracking-widest text-[#818384] italic block">
                    Foto da Etapa
                  </label>
                  
                  {/* Photo Option Tabs */}
                  <div className="flex gap-1 bg-[#1a1a1b] p-0.5 rounded-sm border border-[#272729]">
                    <button
                      type="button"
                      onClick={() => setImageTab('upload')}
                      className={`px-2 py-1 text-[8px] font-black uppercase tracking-widest italic rounded-sm transition-all ${
                        imageTab === 'upload' ? 'bg-[#1d9bf0] text-black' : 'text-[#818384]'
                      }`}
                    >
                      Upload
                    </button>
                    <button
                      type="button"
                      onClick={() => setImageTab('gallery')}
                      className={`px-2 py-1 text-[8px] font-black uppercase tracking-widest italic rounded-sm transition-all ${
                        imageTab === 'gallery' ? 'bg-[#1d9bf0] text-black' : 'text-[#818384]'
                      }`}
                    >
                      Galeria
                    </button>
                  </div>
                </div>

                {/* Selected step photo preview */}
                {stepMedia && (
                  <div className="w-full aspect-[2/1] rounded-sm overflow-hidden relative border border-[#343536]">
                    <img src={stepMedia} alt="Preview" className="w-full h-full object-cover" />
                    <button
                      onClick={() => setStepMedia('')}
                      className="absolute top-2 right-2 p-1.5 bg-black/80 hover:bg-[#1d9bf0] rounded-sm text-black transition-colors"
                    >
                      <X size={11} />
                    </button>
                  </div>
                )}

                {/* Tab: Upload new */}
                {!stepMedia && imageTab === 'upload' && (
                  <label className="w-full h-24 rounded-sm border border-dashed border-[#343536] bg-[#1a1a1b] hover:bg-[#222224] hover:border-[#1d9bf0]/20 transition-all flex flex-col items-center justify-center cursor-pointer gap-1 text-center">
                    {isUploading ? (
                      <Loader2 size={16} className="animate-spin text-[#1d9bf0]" />
                    ) : (
                      <Camera size={18} className="text-zinc-600" />
                    )}
                    <span className="text-[9px] font-black uppercase tracking-widest italic text-zinc-500">
                      {isUploading ? 'Enviando...' : 'Carregar Nova Foto'}
                    </span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={e => {
                        const file = e.target.files?.[0];
                        if (file) {
                          setPendingCropFile(file);
                          setCropAspectRatio(2/1);
                          setIsMainJourneyImagePending(false);
                        }
                      }}
                    />
                  </label>
                )}

                {/* Tab: Pick from personal gallery */}
                {!stepMedia && imageTab === 'gallery' && (
                  <div className="border border-[#272729] rounded-sm p-3 bg-[#111112] max-h-[140px] overflow-y-auto custom-scrollbar">
                    {personalGallery.length === 0 ? (
                      <p className="text-[9px] font-black uppercase tracking-widest italic text-center text-[#818384] py-4">
                        Nenhuma foto anterior disponível na galeria.
                      </p>
                    ) : (
                      <div className="grid grid-cols-4 gap-2">
                        {personalGallery.map((url, uidx) => (
                          <div
                            key={uidx}
                            onClick={() => setStepMedia(url)}
                            className="aspect-square bg-zinc-900 rounded-sm overflow-hidden border border-[#272729] hover:border-[#1d9bf0] transition-all cursor-pointer shadow-md"
                          >
                            <img src={url} alt="" className="w-full h-full object-cover" />
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Connections (Dependencies) */}
              <div className="space-y-2 pt-2 border-t border-[#1a1a1b]">
                <label className="text-[10px] font-black uppercase tracking-widest text-[#818384] italic block">
                  Conexões / Esta etapa depende de ou se relaciona com:
                </label>
                
                {steps.filter((_, idx) => idx !== editingIndex).length === 0 ? (
                  <p className="text-[9px] font-black uppercase tracking-widest italic text-zinc-600 bg-black/20 p-3 rounded-sm">
                    Adicione pelo menos mais uma etapa para criar conexões.
                  </p>
                ) : (
                  <div className="grid grid-cols-2 gap-2 border border-[#272729] bg-[#111112] p-3 rounded-sm max-h-[140px] overflow-y-auto custom-scrollbar">
                    {steps
                      .map((s, idx) => ({ s, idx }))
                      .filter(({ idx }) => idx !== editingIndex)
                      .map(({ s }) => {
                        const isConnected = stepConnections.includes(s.id);
                        return (
                          <label
                            key={s.id}
                            className={`p-2.5 rounded-sm border cursor-pointer flex items-center gap-2.5 transition-all text-left ${
                              isConnected
                                ? 'bg-[#221011] border-[#1d9bf0]/30 text-white'
                                : 'bg-[#1a1a1b] border-transparent text-zinc-400 hover:border-[#343536]'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={isConnected}
                              onChange={() => {
                                if (isConnected) {
                                  setStepConnections(prev => prev.filter(id => id !== s.id));
                                } else {
                                  setStepConnections(prev => [...prev, s.id]);
                                }
                              }}
                              className="hidden"
                            />
                            <div className={`w-3.5 h-3.5 rounded-sm border flex items-center justify-center shrink-0 ${
                              isConnected ? 'bg-[#1d9bf0] border-[#1d9bf0]' : 'border-zinc-700'
                            }`}>
                              {isConnected && <span className="text-[9px] text-white">✓</span>}
                            </div>
                            <span className="text-[10px] font-bold uppercase tracking-tight truncate">
                              {s.title}
                            </span>
                          </label>
                        );
                      })}
                  </div>
                )}
              </div>
            </div>

            <div className="p-4 border-t border-[#343536] flex justify-end gap-3 bg-[#1a1a1b]">
              <button
                type="button"
                onClick={() => setIsStepModalOpen(false)}
                className="px-3.5 py-2 bg-[#272729] border border-[#343536] text-white text-[10px] font-black uppercase tracking-widest italic rounded-sm transition-colors"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleSaveStepModal}
                className="px-4 py-2 bg-[#1d9bf0] border border-[#1d9bf0]/20 text-black text-[10px] font-black uppercase tracking-widest italic rounded-sm hover:opacity-90 transition-colors"
              >
                Salvar Etapa
              </button>
            </div>
          </div>
        </div>
      )}

      {/* IMAGE CROPPER MODAL */}
      {pendingCropFile && (
        <ImageCropperModal
          imageFile={pendingCropFile}
          aspectRatio={cropAspectRatio}
          targetWidth={cropAspectRatio === 16/9 ? 1200 : 1000}
          targetHeight={cropAspectRatio === 16/9 ? 675 : 500}
          onCrop={(croppedFile) => {
            handleFileUpload(croppedFile, isMainJourneyImagePending);
            setPendingCropFile(null);
          }}
          onCancel={() => {
            setPendingCropFile(null);
          }}
        />
      )}
    </div>
  );
}
