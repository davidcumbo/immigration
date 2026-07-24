import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { TurismoJourney, TurismoJourneyStep, TurismoJourneySubStep, parseStepDescription } from '../types/turismo';
import { TurismoJourneyMap } from './TurismoJourneyMap';
import { TurismoJourneyEditor } from './TurismoJourneyEditor';
import { Plus, MapPin, Calendar, Star, Compass, Edit3, Trash2, ArrowLeft, Loader2, Image as ImageIcon, Heart, Globe, User, BookOpen, Share2, CheckCircle, Circle, Check, X } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useLanguage } from '../lib/LanguageContext';
import { Avatar } from './Avatar';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { JourneyShareModal } from './JourneyShareModal';

interface TurismoJourneyListProps {
  onActiveJourneyChange?: (hasActive: boolean) => void;
  activeJourney?: TurismoJourney | null;
  setActiveJourney?: (journey: TurismoJourney | null) => void;
}

export function TurismoJourneyList({ 
  onActiveJourneyChange,
  activeJourney: propActiveJourney,
  setActiveJourney: propSetActiveJourney
}: TurismoJourneyListProps = {}) {
  const { t } = useLanguage();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  
  // View states
  const [journeys, setJourneys] = useState<TurismoJourney[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [localActiveJourney, setLocalActiveJourney] = useState<TurismoJourney | null>(null);
  const activeJourney = propActiveJourney !== undefined ? propActiveJourney : localActiveJourney;
  const setActiveJourney = (journey: TurismoJourney | null) => {
    if (propSetActiveJourney) {
      propSetActiveJourney(journey);
    } else {
      setLocalActiveJourney(journey);
    }
  };
  const [activeSteps, setActiveSteps] = useState<TurismoJourneyStep[]>([]);
  const [activeTab, setActiveTab] = useState<'map' | 'list'>('map');
  const [isDescriptionExpanded, setIsDescriptionExpanded] = useState(false);
  
  // Editor states
  const [isEditing, setIsEditing] = useState(false);
  const [editingJourney, setEditingJourney] = useState<TurismoJourney | null>(null);
  const [editingSteps, setEditingSteps] = useState<TurismoJourneyStep[]>([]);
  const [isSaving, setIsSaving] = useState(false);

  // Share states
  const [showJourneyShare, setShowJourneyShare] = useState(false);
  const [shareJourney, setShareJourney] = useState<TurismoJourney | null>(null);
  const [shareJourneySteps, setShareJourneySteps] = useState<TurismoJourneyStep[]>([]);

  // Add new sub-step temporary states for list view
  const [addingSubStepToStepId, setAddingSubStepToStepId] = useState<string | null>(null);
  const [newSubTitle, setNewSubTitle] = useState('');
  const [newSubDate, setNewSubDate] = useState('');
  const [newSubLocation, setNewSubLocation] = useState('');
  const [newSubDesc, setNewSubDesc] = useState('');

  // Selected sub-step for detail modal
  const [selectedSubStepDetail, setSelectedSubStepDetail] = useState<{
    sub: TurismoJourneySubStep;
    stepNumber: string;
    stepTitle: string;
  } | null>(null);

  useEffect(() => {
    getCurrentUser();
    fetchJourneys();
  }, []);

  useEffect(() => {
    onActiveJourneyChange?.(activeJourney !== null);
  }, [activeJourney, onActiveJourneyChange]);

  const getCurrentUser = async () => {
    const { data: { user } } = await supabase.auth.getUser();
    if (user) setCurrentUserId(user.id);
  };

  const fetchJourneys = async () => {
    setIsLoading(true);
    try {
      // Query journeys and try to join profiles
      const { data, error } = await supabase
        .from('turismo_journeys')
        .select(`
          *,
          profiles:user_id (
            full_name,
            avatar_url
          )
        `)
        .order('created_at', { ascending: false });

      if (error) throw error;

      const formatted = (data || []).map((j: any) => ({
        id: j.id,
        user_id: j.user_id,
        title: j.title,
        description: j.description,
        objective: j.objective,
        media_url: j.media_url,
        status: j.status,
        created_at: j.created_at,
        updated_at: j.updated_at,
        user_name: j.profiles?.full_name,
        user_avatar: j.profiles?.avatar_url,
      }));

      setJourneys(formatted);

      const searchJourneyId = searchParams.get('journey');
      if (searchJourneyId) {
        const found = formatted.find(j => j.id === searchJourneyId);
        if (found) {
          const { data: stepsData } = await supabase
            .from('turismo_journey_steps')
            .select('*, turismo_journey_sub_steps(*)')
            .eq('journey_id', found.id)
            .order('created_at', { ascending: true })
            .order('created_at', { foreignTable: 'turismo_journey_sub_steps', ascending: true });
          
          setActiveJourney(found);
          setActiveSteps(stepsData || []);
          setActiveTab('map');
          setIsDescriptionExpanded(false);
        }
      }
    } catch (err) {
      console.error('Error fetching journeys:', err);
    } finally {
      setIsLoading(false);
    }
  };

  // Open single journey
  const handleOpenJourney = async (journey: TurismoJourney) => {
    setActiveJourney(journey);
    setActiveTab('map');
    setIsDescriptionExpanded(false);
    
    // Fetch steps for this journey
    try {
      const { data, error } = await supabase
        .from('turismo_journey_steps')
        .select('*, turismo_journey_sub_steps(*)')
        .eq('journey_id', journey.id)
        .order('created_at', { ascending: true }) // ordering by creation time, user can reorder in editor
        .order('created_at', { foreignTable: 'turismo_journey_sub_steps', ascending: true });

      if (error) throw error;
      setActiveSteps(data || []);
    } catch (err) {
      console.error('Error fetching journey steps:', err);
    }
  };

  // Open Editor for Creation
  const handleCreateNew = () => {
    if (!currentUserId) {
      alert('Faça login para criar uma jornada.');
      return;
    }
    setEditingJourney(null);
    setEditingSteps([]);
    setIsEditing(true);
  };

  // Open Editor for Editing
  const handleEditJourney = async (journey: TurismoJourney) => {
    setEditingJourney(journey);
    setIsSaving(true);
    try {
      const { data, error } = await supabase
        .from('turismo_journey_steps')
        .select('*')
        .eq('journey_id', journey.id)
        .order('created_at', { ascending: true });

      if (error) throw error;
      setEditingSteps(data || []);
      setIsEditing(true);
    } catch (err) {
      console.error('Error fetching steps for editing:', err);
    } finally {
      setIsSaving(false);
    }
  };

  // Save Journey (Create or Update)
  const handleSaveJourney = async (journeyData: Partial<TurismoJourney>, stepsData: TurismoJourneyStep[]) => {
    if (!currentUserId) return;
    setIsSaving(true);
    try {
      const isNew = !editingJourney;
      const journeyId = editingJourney?.id || crypto.randomUUID();

      // 1. Upsert Journey
      const { error: journeyError } = await supabase
        .from('turismo_journeys')
        .upsert({
          id: journeyId,
          user_id: currentUserId,
          title: journeyData.title,
          description: journeyData.description,
          objective: journeyData.objective,
          media_url: journeyData.media_url,
          status: journeyData.status,
          updated_at: new Date().toISOString()
        });

      if (journeyError) throw journeyError;

      // 2. Clear old steps and insert new ones
      const { error: deleteError } = await supabase
        .from('turismo_journey_steps')
        .delete()
        .eq('journey_id', journeyId);

      if (deleteError) throw deleteError;

      if (stepsData.length > 0) {
        // Pre-calculate real IDs for steps to correctly link sub-steps
        const preparedSteps = stepsData.map((s, idx) => {
          const stepId = s.id.startsWith('temp-') || s.id.startsWith('sub-') ? crypto.randomUUID() : s.id;
          return {
            ...s,
            realId: stepId,
            dbRow: {
              id: stepId,
              journey_id: journeyId,
              title: s.title,
              description: s.description,
              step_date: s.step_date,
              location: s.location,
              difficulty: s.difficulty,
              media_url: s.media_url,
              position_x: s.position_x,
              position_y: s.position_y,
              connections: s.connections || [],
              created_at: new Date(Date.now() + idx * 1000).toISOString() // space them out to preserve custom order
            }
          };
        });

        // Insert steps first
        const { error: insertError } = await supabase
          .from('turismo_journey_steps')
          .insert(preparedSteps.map(ps => ps.dbRow));

        if (insertError) throw insertError;

        // Collect all sub-steps and map them to their corresponding step's real database ID
        const subStepsToInsert: any[] = [];
        preparedSteps.forEach(ps => {
          const subSteps = ps.turismo_journey_sub_steps && ps.turismo_journey_sub_steps.length > 0
            ? ps.turismo_journey_sub_steps
            : parseStepDescription(ps.description).sub_steps;

          subSteps.forEach(sub => {
            subStepsToInsert.push({
              step_id: ps.realId,
              title: sub.title,
              description: sub.description || null,
              step_date: sub.step_date || null,
              location: sub.location || null,
              completed: !!sub.completed
            });
          });
        });

        if (subStepsToInsert.length > 0) {
          const { error: subInsertError } = await supabase
            .from('turismo_journey_sub_steps')
            .insert(subStepsToInsert);

          if (subInsertError) {
            console.error('Error inserting sub-steps:', subInsertError);
          }
        }
      }

      setIsEditing(false);
      setEditingJourney(null);
      setEditingSteps([]);
      fetchJourneys();
      
      if (activeJourney && activeJourney.id === journeyId) {
        // Refresh active view if editing current
        const updatedJourney = { ...activeJourney, ...journeyData } as TurismoJourney;
        setActiveJourney(updatedJourney);
        handleOpenJourney(updatedJourney);
      }
    } catch (err) {
      console.error('Error saving journey:', err);
      alert('Erro ao salvar jornada.');
    } finally {
      setIsSaving(false);
    }
  };

  // Delete Journey
  const handleDeleteJourney = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!confirm('Deseja realmente excluir esta jornada interativa? Esta ação é irreversível.')) return;

    try {
      const { error } = await supabase
        .from('turismo_journeys')
        .delete()
        .eq('id', id);

      if (error) throw error;

      setJourneys(prev => prev.filter(j => j.id !== id));
      if (activeJourney?.id === id) {
        setActiveJourney(null);
      }
    } catch (err) {
      console.error('Error deleting journey:', err);
      alert('Erro ao excluir jornada.');
    }
  };

  // Node position drag update callback (saves drag position in database dynamically)
  const handleUpdateStepPositionInDatabase = async (stepId: string, x: number, y: number) => {
    // 1. Update local state
    setActiveSteps(prev => prev.map(s => s.id === stepId ? { ...s, position_x: x, position_y: y } : s));

    // 2. Perform optimistic background update
    try {
      await supabase
        .from('turismo_journey_steps')
        .update({ position_x: x, position_y: y })
        .eq('id', stepId);
    } catch (err) {
      console.error('Error saving node position:', err);
    }
  };

  // Add a sub-step from within the list timeline view
  const handleAddSubStepInList = async (stepId: string) => {
    if (!newSubTitle.trim()) {
      alert('A sub-etapa precisa de um título.');
      return;
    }

    const step = activeSteps.find(s => s.id === stepId);
    if (!step) return;

    // Reset inputs
    const subTitle = newSubTitle.trim();
    const subDesc = newSubDesc.trim() || null;
    const subDate = newSubDate.trim() || null;
    const subLoc = newSubLocation.trim() || null;

    setNewSubTitle('');
    setNewSubDate('');
    setNewSubLocation('');
    setNewSubDesc('');
    setAddingSubStepToStepId(null);

    // Save to supabase dedicated table
    try {
      const { data, error } = await supabase
        .from('turismo_journey_sub_steps')
        .insert({
          step_id: stepId,
          title: subTitle,
          description: subDesc,
          step_date: subDate,
          location: subLoc,
          completed: false
        })
        .select()
        .single();

      if (error) throw error;

      // Update local state with the newly inserted row
      setActiveSteps(prev => prev.map(s => {
        if (s.id === stepId) {
          const currentSubs = s.turismo_journey_sub_steps || [];
          return {
            ...s,
            turismo_journey_sub_steps: [...currentSubs, data]
          };
        }
        return s;
      }));
    } catch (err) {
      console.error('Error adding sub-step in list:', err);
      alert('Erro ao salvar sub-etapa no banco de dados.');
    }
  };

  // Toggle sub-step completion from list view
  const handleToggleSubStepInList = async (stepId: string, subStepId: string) => {
    const step = activeSteps.find(s => s.id === stepId);
    if (!step) return;

    const isDbSubStep = !subStepId.startsWith('sub-');

    if (isDbSubStep) {
      const sub = step.turismo_journey_sub_steps?.find(sb => sb.id === subStepId);
      if (!sub) return;

      const newCompleted = !sub.completed;

      // Update local state
      setActiveSteps(prev => prev.map(s => {
        if (s.id === stepId) {
          return {
            ...s,
            turismo_journey_sub_steps: s.turismo_journey_sub_steps?.map(sb => 
              sb.id === subStepId ? { ...sb, completed: newCompleted } : sb
            )
          };
        }
        return s;
      }));

      try {
        const { error } = await supabase
          .from('turismo_journey_sub_steps')
          .update({ completed: newCompleted })
          .eq('id', subStepId);
        if (error) throw error;
      } catch (err) {
        console.error('Error toggling sub-step:', err);
      }
    } else {
      // Fallback to legacy description JSON logic if the sub-step is not yet in the DB table
      const parsed = parseStepDescription(step.description);
      const updatedSubSteps = parsed.sub_steps.map(sub => {
        if (sub.id === subStepId) {
          return { ...sub, completed: !sub.completed };
        }
        return sub;
      });

      const newDescription = JSON.stringify({ text: parsed.text, sub_steps: updatedSubSteps });

      // Update local state
      setActiveSteps(prev => prev.map(s => s.id === stepId ? { ...s, description: newDescription } : s));

      try {
        const { error } = await supabase
          .from('turismo_journey_steps')
          .update({ description: newDescription })
          .eq('id', stepId);
        if (error) throw error;
      } catch (err) {
        console.error('Error toggling sub-step in list:', err);
      }
    }
  };

  // Delete sub-step from list view
  const handleDeleteSubStepInList = async (stepId: string, subStepId: string) => {
    if (!confirm('Deseja realmente excluir esta sub-etapa?')) return;

    const step = activeSteps.find(s => s.id === stepId);
    if (!step) return;

    const isDbSubStep = !subStepId.startsWith('sub-');

    if (isDbSubStep) {
      // Update local state
      setActiveSteps(prev => prev.map(s => {
        if (s.id === stepId) {
          return {
            ...s,
            turismo_journey_sub_steps: s.turismo_journey_sub_steps?.filter(sb => sb.id !== subStepId)
          };
        }
        return s;
      }));

      try {
        const { error } = await supabase
          .from('turismo_journey_sub_steps')
          .delete()
          .eq('id', subStepId);
        if (error) throw error;
      } catch (err) {
        console.error('Error deleting sub-step in list:', err);
      }
    } else {
      // Fallback to legacy description JSON logic
      const parsed = parseStepDescription(step.description);
      const updatedSubSteps = parsed.sub_steps.filter(sub => sub.id !== subStepId);

      const newDescription = JSON.stringify({ text: parsed.text, sub_steps: updatedSubSteps });

      // Update local state
      setActiveSteps(prev => prev.map(s => s.id === stepId ? { ...s, description: newDescription } : s));

      try {
        const { error } = await supabase
          .from('turismo_journey_steps')
          .update({ description: newDescription })
          .eq('id', stepId);
        if (error) throw error;
      } catch (err) {
        console.error('Error deleting sub-step in list:', err);
      }
    }
  };

  // Difficulty Star Renderer
  const renderStars = (difficulty: number) => {
    return (
      <div className="flex gap-0.5 text-[#1d9bf0]">
        {Array.from({ length: 5 }).map((_, i) => (
          <Star
            key={i}
            size={12}
            className={i < difficulty ? "fill-[#1d9bf0] text-[#1d9bf0]" : "text-[#272729]"}
          />
        ))}
      </div>
    );
  };

  return (
    <div className="text-white min-h-screen">
      {/* 1. EDITOR VIEW */}
      {isEditing && (
        <TurismoJourneyEditor
          initialJourney={editingJourney}
          initialSteps={editingSteps}
          onSave={handleSaveJourney}
          onCancel={() => setIsEditing(false)}
          isSaving={isSaving}
        />
      )}

      {/* 2. MAIN ACTIVE JOURNEY DETAIL VIEW */}
      {!isEditing && activeJourney && (
        <div className="space-y-6 animate-fade-in text-left">
          {/* Description banner removed to keep the view clean */}

          {/* 2A. TAB: MINDMAP VIEW */}
          {activeTab === 'map' && (
            <div className="relative">
              <TurismoJourneyMap
                journey={activeJourney}
                steps={activeSteps}
                isOwner={currentUserId === activeJourney.user_id}
                onUpdateStepPosition={handleUpdateStepPositionInDatabase}
                activeTab={activeTab}
                setActiveTab={setActiveTab}
                onEdit={() => handleEditJourney(activeJourney)}
                onShare={() => {
                  setShareJourney(activeJourney);
                  setShareJourneySteps(activeSteps);
                  setShowJourneyShare(true);
                }}
              />
            </div>
          )}

          {/* 2B. TAB: LIST TIMELINE VIEW */}
          {activeTab === 'list' && (
            <div className="w-full bg-[#070708] border-2 border-[#1c1c1e] rounded-sm overflow-hidden flex flex-col transition-all duration-300">
              {/* Top Map Header / HUD (List variant) */}
              <div className="w-full px-4 py-2 bg-[#0e0e10] border-b border-[#1c1c1e] flex flex-wrap items-center justify-between gap-3 shrink-0 z-20">
                <div className="flex items-center gap-2">
                  <Globe size={13} className="text-[#1d9bf0] animate-pulse" />
                  <span className="text-[9px] text-[#818384] font-black uppercase tracking-wider italic ml-1">Criado por:</span>
                  <button 
                    onClick={() => navigate(`/profile/${activeJourney.user_id}`)}
                    className="flex items-center gap-1.5 hover:text-white transition-all cursor-pointer text-left bg-[#131314] hover:bg-[#1a1a1b] border border-[#272729] px-2 py-0.5 rounded-sm"
                  >
                    <Avatar src={activeJourney.user_avatar} className="w-3.5 h-3.5 rounded-full" />
                    <span className="normal-case tracking-normal text-[10px] font-bold text-zinc-300">
                      {(() => {
                        const clean = (activeJourney.user_name || 'Usuario').replace(/\s+/g, '');
                        return `u/${clean.charAt(0).toUpperCase() + clean.slice(1).toLowerCase()}`;
                      })()}
                    </span>
                  </button>
                </div>

                {/* Center: Mode Selector Tab */}
                <div className="flex gap-1 bg-[#1a1a1b] p-0.5 rounded-sm border border-[#272729] my-0.5">
                  <button
                    onClick={() => setActiveTab('map')}
                    className="px-2.5 py-1 text-[9px] font-black uppercase tracking-widest italic rounded-sm transition-all flex items-center gap-1.5 text-[#818384] hover:text-white cursor-pointer"
                  >
                    Mapa
                  </button>
                  <button
                    onClick={() => setActiveTab('list')}
                    className="px-2.5 py-1 text-[9px] font-black uppercase tracking-widest italic rounded-sm transition-all flex items-center gap-1.5 bg-[#1d9bf0] text-black shadow-lg cursor-pointer"
                  >
                    <span>☰</span> Lista
                  </button>
                </div>

                {/* HUD Stats & Actions */}
                <div className="flex items-center gap-3">
                  {/* Share button */}
                  <button
                    onClick={() => {
                      setShareJourney(activeJourney);
                      setShareJourneySteps(activeSteps);
                      setShowJourneyShare(true);
                    }}
                    className="px-2.5 py-1 bg-[#1a1a1b] border border-[#343536] hover:bg-[#272729] hover:border-[#1d9bf0]/40 text-white rounded-sm text-[9px] font-black uppercase tracking-widest italic transition-all active:scale-95 flex items-center gap-1.5 cursor-pointer"
                  >
                    <Share2 size={11} className="text-[#1d9bf0]" />
                    <span>Partilhar</span>
                  </button>

                  {/* Owner Edit button */}
                  {currentUserId === activeJourney.user_id && (
                    <button
                      onClick={() => handleEditJourney(activeJourney)}
                      className="px-2.5 py-1 bg-[#1a1a1b] border border-[#343536] hover:bg-[#272729] hover:border-[#1d9bf0]/40 text-white rounded-sm text-[9px] font-black uppercase tracking-widest italic transition-all active:scale-95 flex items-center gap-1.5 cursor-pointer"
                    >
                      <Edit3 size={11} className="text-[#1d9bf0]" />
                      <span>Editar</span>
                    </button>
                  )}

                  <div className="text-[9px] text-[#818384] font-black uppercase tracking-wider italic flex items-center gap-1 border-l border-[#1c1c1e] pl-3">
                    <span>Etapas:</span>
                    <span className="text-[#1d9bf0] bg-[#221011] px-1.5 py-0.5 border border-[#1d9bf0]/20 rounded-sm not-italic font-bold">
                      {activeSteps.length}
                    </span>
                  </div>
                </div>
              </div>

              {/* List Content */}
              <div className="p-4 md:p-6 bg-[#070708] max-h-[75vh] overflow-y-auto custom-scrollbar space-y-4">
              {activeSteps.length === 0 ? (
                <div className="text-center py-20 border border-dashed border-[#1a1a1b] rounded-sm text-[#818384]">
                  <p className="text-[10px] font-black uppercase tracking-widest italic">
                    Nenhuma etapa registrada para esta jornada.
                  </p>
                </div>
              ) : (
                <div className="relative pl-6 md:pl-10 space-y-8 before:absolute before:left-3 md:before:left-5 before:top-2 before:bottom-2 before:w-[2px] before:bg-gradient-to-b before:from-[#1d9bf0] before:to-zinc-800">
                  {activeSteps.map((step, idx) => (
                    <div key={step.id} className="relative group text-left">
                      {/* Timeline Dot Marker */}
                      <div className="absolute -left-6 md:-left-10 top-0.5 w-6 h-6 rounded-full bg-[#111112] border-2 border-[#1d9bf0] flex items-center justify-center text-[9px] font-black text-white shadow-md z-10">
                        {idx + 1}
                      </div>

                      {/* Card Content */}
                      <div className="bg-[#111112] border border-[#1a1a1b] hover:border-zinc-800 rounded-sm overflow-hidden p-5 space-y-4 shadow-xl transition-all">
                        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 border-b border-[#1a1a1b] pb-3">
                          <div>
                            <span className="text-[8px] font-black uppercase tracking-widest text-[#1d9bf0] italic">
                              Etapa {String(idx + 1).padStart(2, '0')}
                            </span>
                            <h4 className="text-sm font-black uppercase tracking-tight text-white leading-tight">
                              {step.title}
                            </h4>
                          </div>
                          
                          {/* Stars and Add Sub-step */}
                          <div className="flex items-center gap-2 flex-wrap">
                            <div className="flex items-center gap-2 bg-[#1a1a1b] px-3 py-1 rounded-sm border border-[#272729]">
                              <span className="text-[8px] font-black uppercase tracking-widest text-[#818384] italic">Dificuldade</span>
                              {renderStars(step.difficulty)}
                            </div>

                            {/* Add Sub-step button over the step card */}
                            {currentUserId === activeJourney.user_id && (
                              <button
                                onClick={() => {
                                  if (addingSubStepToStepId === step.id) {
                                    setAddingSubStepToStepId(null);
                                  } else {
                                    setAddingSubStepToStepId(step.id);
                                    setNewSubTitle('');
                                    setNewSubDate('');
                                    setNewSubLocation('');
                                    setNewSubDesc('');
                                  }
                                }}
                                className="px-3 py-1 bg-violet-600/20 hover:bg-violet-600/35 border border-violet-500/40 hover:border-violet-500/60 text-violet-300 rounded-sm text-[8px] font-black uppercase tracking-widest italic transition-all flex items-center gap-1.5 cursor-pointer h-7"
                                title="Adicionar Sub-etapa para esta etapa"
                              >
                                {addingSubStepToStepId === step.id ? 'Fechar' : '+ Sub-etapa'}
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Step details inside card */}
                        <div className="grid grid-cols-1 md:grid-cols-12 gap-5">
                          {step.media_url && (
                            <div className="md:col-span-4 aspect-video sm:aspect-[4/3] rounded-sm overflow-hidden border border-[#272729]">
                              <img
                                src={step.media_url}
                                alt={step.title}
                                className="w-full h-full object-cover"
                                referrerPolicy="no-referrer"
                              />
                            </div>
                          )}

                          <div className={`${step.media_url ? 'md:col-span-8' : 'md:col-span-12'} space-y-3`}>
                            {/* Meta info */}
                            <div className="flex gap-4 text-[10px] font-black uppercase tracking-widest italic text-[#818384]">
                              {step.step_date && (
                                <span className="flex items-center gap-1">Prazo / Data: {step.step_date}</span>
                              )}
                              {step.location && (
                                <span className="flex items-center gap-1 text-white">Localização: {step.location}</span>
                              )}
                            </div>

                             {(() => {
                               const parsed = parseStepDescription(step.description);
                               const subSteps = step.turismo_journey_sub_steps && step.turismo_journey_sub_steps.length > 0
                                 ? step.turismo_journey_sub_steps
                                 : parsed.sub_steps;
                               const hasSubSteps = subSteps && subSteps.length > 0;
                               const isOwner = currentUserId === activeJourney.user_id;
                               return (
                                 <div className="space-y-4">
                                   {parsed.text && (
                                     <p className="text-xs text-zinc-300 leading-relaxed italic bg-[#0a0a0b] p-3.5 border border-[#1c1c1e] rounded-sm">
                                       {parsed.text}
                                     </p>
                                   )}

                                   {(hasSubSteps || isOwner) && (
                                     <div className="space-y-3 pl-3 border-l-2 border-violet-500/20">
                                       <div className="flex justify-between items-center pb-1">
                                         <span className="text-[9px] font-black uppercase tracking-widest text-violet-400 italic block">
                                           Sub-etapas (Sub-linha de tempo)
                                         </span>
                                       </div>

                                       {hasSubSteps ? (
                                         <div className="grid grid-cols-1 gap-2">
                                           {subSteps.map((sub, sIdx) => {
                                             const isDone = sub.completed;
                                             const subNumStr = `${idx + 1}.${sIdx + 1}`;
                                             return (
                                              <div
                                                key={sub.id}
                                                onClick={() => setSelectedSubStepDetail({
                                                  sub,
                                                  stepNumber: subNumStr,
                                                  stepTitle: step.title
                                                })}
                                                className={`flex items-start gap-3 p-2.5 rounded-sm transition-all relative group/subitem cursor-pointer hover:bg-white/[0.02] ${
                                                  isDone
                                                    ? 'text-zinc-400'
                                                    : 'text-white'
                                                }`}
                                              >
                                                {/* Toggle Circle */}
                                                <button
                                                  type="button"
                                                  onClick={(e) => {
                                                    e.stopPropagation();
                                                    handleToggleSubStepInList(step.id, sub.id);
                                                  }}
                                                  className="mt-0.5 shrink-0 text-violet-400 hover:scale-105 transition-transform"
                                                >
                                                  {isDone ? (
                                                    <CheckCircle size={13} className="text-[#1d9bf0] fill-emerald-500/10" />
                                                  ) : (
                                                    <Circle size={13} className="text-zinc-600 hover:text-violet-400" />
                                                  )}
                                                </button>

                                                <div className="flex-1 min-w-0 pr-6">
                                                  <div className="flex items-center gap-2 flex-wrap">
                                                    <span className={`text-[8px] font-black uppercase tracking-widest italic px-1.5 py-0.5 rounded-sm ${
                                                      isDone ? 'bg-[#0a1d13] text-[#1d9bf0]' : 'bg-violet-950/30 text-violet-400'
                                                    }`}>
                                                      Sub {subNumStr}
                                                    </span>
                                                    <span className={`text-xs font-bold uppercase tracking-tight ${isDone ? 'text-zinc-500 line-through' : 'text-white'}`}>
                                                      {sub.title}
                                                    </span>
                                                  </div>

                                                  {sub.description && (
                                                    <p className="text-[10px] text-zinc-400 font-medium italic mt-1 leading-relaxed line-clamp-2">
                                                      {sub.description}
                                                    </p>
                                                  )}

                                                  <div className="flex gap-3 text-[8px] font-black uppercase tracking-widest text-zinc-500 italic pt-1.5">
                                                    {sub.step_date && <span>📅 {sub.step_date}</span>}
                                                    {sub.location && <span className="text-zinc-400">📍 {sub.location}</span>}
                                                  </div>
                                                </div>

                                                {/* Delete sub-step button */}
                                                {isOwner && (
                                                  <button
                                                    type="button"
                                                    onClick={(e) => {
                                                      e.stopPropagation();
                                                      handleDeleteSubStepInList(step.id, sub.id);
                                                    }}
                                                    className="absolute right-3 top-1/2 -translate-y-1/2 p-1.5 bg-[#171719] border border-[#272729] hover:border-[#1d9bf0]/50 hover:bg-red-950/20 text-zinc-500 hover:text-[#1d9bf0] rounded-sm opacity-0 group-hover/subitem:opacity-100 transition-all cursor-pointer"
                                                    title="Excluir Sub-etapa"
                                                  >
                                                    <Trash2 size={11} />
                                                  </button>
                                                )}
                                              </div>
                                            );
                                          })}
                                        </div>
                                      ) : (
                                        <div className="text-left pl-1 text-[#818384] text-[9px] uppercase font-black tracking-widest italic">
                                          Nenhuma sub-etapa adicionada ainda
                                        </div>
                                      )}

                                      {/* Add sub-step inline form */}
                                      {addingSubStepToStepId === step.id && (
                                        <div className="bg-[#0c0c0d] p-4 border border-[#272729] rounded-sm space-y-3 mt-3 animate-fade-in">
                                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                            <div className="space-y-1">
                                              <label className="text-[8px] font-black uppercase tracking-widest text-zinc-400">Título da Sub-etapa *</label>
                                              <input
                                                type="text"
                                                placeholder="Ex: Reservar passagens internas"
                                                value={newSubTitle}
                                                onChange={(e) => setNewSubTitle(e.target.value)}
                                                className="w-full bg-[#111112] border border-[#272729] rounded-sm px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-violet-500/50"
                                              />
                                            </div>
                                            <div className="grid grid-cols-2 gap-2">
                                              <div className="space-y-1">
                                                <label className="text-[8px] font-black uppercase tracking-widest text-zinc-400">Data / Dia</label>
                                                <input
                                                  type="text"
                                                  placeholder="Ex: Dia 2"
                                                  value={newSubDate}
                                                  onChange={(e) => setNewSubDate(e.target.value)}
                                                  className="w-full bg-[#111112] border border-[#272729] rounded-sm px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-violet-500/50"
                                                />
                                              </div>
                                              <div className="space-y-1">
                                                <label className="text-[8px] font-black uppercase tracking-widest text-zinc-400">Localização</label>
                                                <input
                                                  type="text"
                                                  placeholder="Ex: Luanda"
                                                  value={newSubLocation}
                                                  onChange={(e) => setNewSubLocation(e.target.value)}
                                                  className="w-full bg-[#111112] border border-[#272729] rounded-sm px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-violet-500/50"
                                                />
                                              </div>
                                            </div>
                                          </div>

                                          <div className="space-y-1">
                                            <label className="text-[8px] font-black uppercase tracking-widest text-zinc-400">Descrição adicional</label>
                                            <textarea
                                              rows={2}
                                              placeholder="Detalhes relevantes, links importantes ou notas adicionais..."
                                              value={newSubDesc}
                                              onChange={(e) => setNewSubDesc(e.target.value)}
                                              className="w-full bg-[#111112] border border-[#272729] rounded-sm px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-violet-500/50 resize-none"
                                            />
                                          </div>

                                          <button
                                            type="button"
                                            onClick={() => handleAddSubStepInList(step.id)}
                                            className="px-4 py-2 bg-violet-600 hover:bg-violet-700 text-white font-black text-[9px] uppercase tracking-widest italic rounded-sm transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                                          >
                                            <Check size={12} />
                                            <span>Salvar Sub-etapa</span>
                                          </button>
                                        </div>
                                      )}
                                    </div>
                                  )}
                                </div>
                              );
                            })()}

                            {/* Connections */}
                            {step.connections && step.connections.length > 0 && (
                              <div className="space-y-1.5 pt-2">
                                <span className="text-[8px] font-black uppercase tracking-widest text-[#818384] italic block">Próximas Conexões</span>
                                <div className="flex flex-wrap gap-2">
                                  {step.connections.map(targetId => {
                                    const target = activeSteps.find(s => s.id === targetId);
                                    if (!target) return null;
                                    return (
                                      <span
                                        key={targetId}
                                        className="text-[8px] font-black uppercase tracking-widest italic bg-[#221011] border border-[#1d9bf0]/20 text-[#1d9bf0] px-2 py-0.5 rounded-sm"
                                      >
                                        ➔ {target.title}
                                      </span>
                                    );
                                  })}
                                </div>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* 3. MAIN GRID VIEW (LIST OF ALL JOURNEYS) */}
      {!isEditing && !activeJourney && (
        <div className="space-y-6">
          <div className="flex justify-between items-center pb-4 border-b border-[#1a1a1b] text-left">
            <div>
              <p className="text-xs text-[#818384] font-black uppercase tracking-widest italic">
                Descubra e compartilhe conquistas através de teias visuais interativas
              </p>
            </div>
            
            {currentUserId && (
              <button
                onClick={handleCreateNew}
                className="px-4 py-2.5 bg-[#1d9bf0] hover:bg-opacity-95 text-black border border-[#1d9bf0]/20 rounded-sm text-[10px] font-black uppercase tracking-widest italic transition-all active:scale-95 flex items-center gap-1.5 shadow-lg shadow-md"
              >
                <Plus size={12} />
                <span>+ Criar Experiência</span>
              </button>
            )}
          </div>

          {isLoading ? (
            <div className="flex flex-col items-center justify-center py-24 gap-4">
              <Loader2 className="animate-spin text-[#1d9bf0]" size={32} />
              <p className="text-[10px] text-[#818384] font-black uppercase tracking-widest italic">
                Carregando Jornadas Interativas...
              </p>
            </div>
          ) : journeys.length === 0 ? (
            <div className="text-center py-32 border border-dashed border-[#1a1a1b] rounded-sm max-w-md mx-auto">
              <div className="w-14 h-14 rounded-full bg-[#1d9bf0]/10 border border-[#1d9bf0]/20 flex items-center justify-center mx-auto mb-4 text-[#1d9bf0]">
                <Compass size={24} />
              </div>
              <h4 className="text-sm font-black uppercase tracking-widest italic text-white mb-1">
                Nenhuma Jornada Criada
              </h4>
              <p className="text-[10px] text-[#818384] font-black uppercase tracking-widest italic leading-relaxed px-6">
                Seja o primeiro a publicar sua jornada ou planeamento de imigração e turismo!
              </p>
              {currentUserId && (
                <button
                  onClick={handleCreateNew}
                  className="mt-4 px-4 py-2 bg-[#1d9bf0] hover:bg-opacity-95 text-black text-[10px] font-black uppercase tracking-widest italic rounded-sm transition-all"
                >
                  Começar Jornada Interativa
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-6 text-left">
              {journeys.map((journey) => {
                const isDraft = journey.status === 'draft';
                return (
                  <div
                    key={journey.id}
                    onClick={() => handleOpenJourney(journey)}
                    className="group bg-[#111112] border border-[#1a1a1b] hover:border-[#1d9bf0]/40 rounded-sm overflow-hidden shadow-lg transition-all cursor-pointer flex flex-col h-[340px]"
                  >
                    {/* Journey Image Thumbnail */}
                    {journey.media_url ? (
                      <div className="w-full h-40 relative bg-zinc-950">
                        <img
                          src={journey.media_url}
                          alt={journey.title}
                          className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                          referrerPolicy="no-referrer"
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-black via-transparent to-transparent opacity-60" />
                        
                        {/* Draft Badge */}
                        {isDraft && (
                          <span className="absolute top-3 left-3 px-2 py-0.5 bg-amber-500/25 border border-amber-500/30 text-amber-500 text-[8px] font-black uppercase tracking-widest italic rounded-sm shadow-md">
                            Rascunho
                          </span>
                        )}
                      </div>
                    ) : (
                      <div className="w-full h-40 bg-zinc-900 border-b border-[#1a1a1b] flex flex-col items-center justify-center gap-1.5 text-[#818384]">
                        <Compass size={24} className="text-zinc-700" />
                        <span className="text-[8px] font-black uppercase tracking-widest italic">
                          Sem foto principal
                        </span>
                      </div>
                    )}

                    {/* Journey Details */}
                    <div className="p-4 flex flex-col justify-between flex-1">
                      <div className="space-y-1.5 text-left">
                        {/* Author info */}
                        <div className="flex items-center gap-2 text-[8px] font-black uppercase tracking-widest italic text-[#818384] mb-1">
                          <Avatar src={journey.user_avatar} className="w-3.5 h-3.5 rounded-full" />
                          <span className="truncate max-w-[120px]">{journey.user_name || 'Usuário'}</span>
                        </div>

                        <h3 className="text-sm font-black text-white uppercase tracking-tight line-clamp-2 leading-snug group-hover:text-[#1d9bf0] transition-colors">
                          {journey.title}
                        </h3>
                        
                        {journey.objective && (
                          <p className="text-[9px] text-[#818384] font-semibold italic line-clamp-2 leading-relaxed">
                            "🎯 {journey.objective}"
                          </p>
                        )}
                      </div>

                      {/* Footer Actions */}
                      <div className="flex items-center justify-between pt-3 border-t border-[#1a1a1b] mt-3 shrink-0">
                        <span className="text-[9px] font-black uppercase tracking-widest italic text-[#1d9bf0] flex items-center gap-1 group-hover:underline">
                          <span>Visualizar Teia</span>
                          <span>➔</span>
                        </span>

                        {/* Actions group */}
                        <div className="flex gap-1.5" onClick={(e) => e.stopPropagation()}>
                          <button
                            onClick={() => {
                              setShareJourney(journey);
                              setShareJourneySteps([]);
                              setShowJourneyShare(true);
                            }}
                            className="p-1 bg-[#1a1a1b] border border-[#272729] text-zinc-400 hover:text-white rounded-sm transition-colors"
                            title="Partilhar"
                          >
                            <Share2 size={11} className="text-[#1d9bf0]" />
                          </button>

                          {/* Owner buttons */}
                          {currentUserId === journey.user_id && (
                            <>
                              <button
                                onClick={() => handleEditJourney(journey)}
                                className="p-1 bg-[#1a1a1b] border border-[#272729] text-zinc-400 hover:text-white rounded-sm transition-colors"
                                title="Editar"
                              >
                                <Edit3 size={11} />
                              </button>
                              <button
                                onClick={(e) => handleDeleteJourney(journey.id, e)}
                                className="p-1 bg-[#1d9bf0]/15 border border-[#1d9bf0]/20 text-[#1d9bf0] hover:bg-[#1d9bf0] hover:text-white rounded-sm transition-colors"
                                title="Excluir"
                              >
                                <Trash2 size={11} />
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Premium Journey Share Modal Portal */}
      {showJourneyShare && shareJourney && createPortal(
        <JourneyShareModal 
          journey={shareJourney}
          steps={shareJourneySteps}
          onClose={() => {
            setShowJourneyShare(false);
            setShareJourney(null);
            setShareJourneySteps([]);
          }}
        />,
        document.body
      )}

      {/* Sub-step Detail Modal Portal */}
      {selectedSubStepDetail && createPortal(
        <div 
          className="fixed inset-0 bg-black/85 backdrop-blur-sm z-50 flex items-center justify-center p-4 animate-fade-in"
          onClick={() => setSelectedSubStepDetail(null)}
        >
          <div 
            className="bg-[#111112] border border-[#272729] rounded-sm w-full max-w-md overflow-hidden relative shadow-2xl animate-in fade-in zoom-in-95 duration-150 text-left"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header Accent Bar */}
            <div className="h-1 bg-violet-600 w-full" />

            <div className="p-6 space-y-5">
              {/* Top Row with ID badge and Close Button */}
              <div className="flex items-center justify-between">
                <span className="text-[9px] font-black uppercase tracking-widest italic bg-violet-950/40 text-violet-400 px-2 py-0.5 rounded-sm border border-violet-500/20">
                  Sub-etapa {selectedSubStepDetail.stepNumber}
                </span>
                <button
                  onClick={() => setSelectedSubStepDetail(null)}
                  className="p-1 text-zinc-500 hover:text-white bg-[#1a1a1b] border border-[#272729] rounded-sm transition-colors cursor-pointer"
                  title="Fechar"
                >
                  <X size={14} />
                </button>
              </div>

              {/* Step Context / Parent Info */}
              <div className="space-y-1">
                <span className="text-[8px] font-black uppercase tracking-widest text-[#818384] italic">
                  Pertence à Etapa
                </span>
                <p className="text-xs font-bold uppercase text-zinc-300 truncate">
                  {selectedSubStepDetail.stepTitle}
                </p>
              </div>

              {/* Title & Status */}
              <div className="space-y-2">
                <span className="text-[8px] font-black uppercase tracking-widest text-violet-400 italic">
                  Título da Sub-etapa
                </span>
                <h3 className="text-sm font-black text-white uppercase tracking-tight leading-snug">
                  {selectedSubStepDetail.sub.title}
                </h3>
                
                {/* Status Badge */}
                <div className="flex items-center gap-2 mt-1">
                  <span className="text-[8px] font-black uppercase tracking-widest text-zinc-500 italic">Status:</span>
                  {selectedSubStepDetail.sub.completed ? (
                    <span className="inline-flex items-center gap-1 text-[8px] font-black uppercase tracking-widest italic bg-emerald-950/20 text-[#1d9bf0] border border-[#1d9bf0]/20 px-1.5 py-0.5 rounded-sm">
                      <CheckCircle size={9} className="fill-emerald-500/10" /> Concluído
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-[8px] font-black uppercase tracking-widest italic bg-amber-950/20 text-amber-500 border border-amber-500/20 px-1.5 py-0.5 rounded-sm">
                      <Circle size={9} /> Pendente
                    </span>
                  )}
                </div>
              </div>

              {/* Description */}
              <div className="space-y-1.5 bg-[#0a0a0b] p-4 border border-[#1c1c1e] rounded-sm">
                <span className="text-[8px] font-black uppercase tracking-widest text-zinc-500 italic block">
                  Descrição / Notas
                </span>
                {selectedSubStepDetail.sub.description ? (
                  <p className="text-xs text-zinc-300 leading-relaxed italic whitespace-pre-wrap font-medium">
                    "{selectedSubStepDetail.sub.description}"
                  </p>
                ) : (
                  <p className="text-xs text-zinc-600 italic">
                    Nenhuma descrição adicional informada para esta sub-etapa.
                  </p>
                )}
              </div>

              {/* Date & Location Grid */}
              <div className="grid grid-cols-2 gap-4 pt-1">
                <div className="space-y-1">
                  <span className="text-[8px] font-black uppercase tracking-widest text-zinc-500 italic block">
                    📅 Prazo / Data
                  </span>
                  <p className="text-xs font-bold text-white uppercase">
                    {selectedSubStepDetail.sub.step_date || 'Sem Data'}
                  </p>
                </div>
                <div className="space-y-1">
                  <span className="text-[8px] font-black uppercase tracking-widest text-zinc-500 italic block">
                    📍 Localização
                  </span>
                  <p className="text-xs font-bold text-white uppercase">
                    {selectedSubStepDetail.sub.location || 'Sem Localização'}
                  </p>
                </div>
              </div>

              {/* Action Button: Close */}
              <div className="pt-2">
                <button
                  onClick={() => setSelectedSubStepDetail(null)}
                  className="w-full py-2 bg-[#1a1a1b] hover:bg-[#272729] border border-[#272729] text-white text-[10px] font-black uppercase tracking-widest italic rounded-sm transition-all cursor-pointer text-center"
                >
                  Fechar Detalhes
                </button>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
