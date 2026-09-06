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
import { useQueryClient } from '@tanstack/react-query';
import { turismoJourneyDetailQueryOptions } from '../lib/turismoJourneyQuery';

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
  const queryClient = useQueryClient();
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
  const handleOpenJourney = (journey: TurismoJourney) => {
    navigate(`/turismo/jornada/${journey.id}`, {
      state: {
        journeyPreview: {
          id: journey.id,
          title: journey.title,
          description: journey.description,
          objective: journey.objective,
          image: journey.media_url,
          timestamp: journey.updated_at || journey.created_at,
          author: {
            id: journey.user_id,
            name: journey.user_name || t('user'),
            avatar: journey.user_avatar,
          },
        },
      },
    });
  };

  // Open Editor for Creation
  const handleCreateNew = () => {
    if (!currentUserId) {
      alert(t('loginToCreateJourney'));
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
      await queryClient.invalidateQueries({ queryKey: ['turismo', 'journey-detail', journeyId] });
      fetchJourneys();
      
      if (activeJourney && activeJourney.id === journeyId) {
        // Refresh active view if editing current
        const updatedJourney = { ...activeJourney, ...journeyData } as TurismoJourney;
        setActiveJourney(updatedJourney);
        handleOpenJourney(updatedJourney);
      }
    } catch (err) {
      console.error('Error saving journey:', err);
      alert(t('errSaveJourney'));
    } finally {
      setIsSaving(false);
    }
  };

  // Delete Journey
  const handleDeleteJourney = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!confirm(t('confirmDeleteJourney'))) return;

    try {
      const { error } = await supabase
        .from('turismo_journeys')
        .delete()
        .eq('id', id);

      if (error) throw error;

      setJourneys(prev => prev.filter(j => j.id !== id));
      queryClient.removeQueries({ queryKey: ['turismo', 'journey-detail', id] });
      if (activeJourney?.id === id) {
        setActiveJourney(null);
      }
    } catch (err) {
      console.error('Error deleting journey:', err);
      alert(t('errDeleteJourney'));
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
      alert(t('alertSubStepNeedsTitle'));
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
      alert(t('errSaveSubStepDb'));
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
    if (!confirm(t('confirmDeleteSubStep'))) return;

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
      <div className="flex gap-0.5 text-accent">
        {Array.from({ length: 5 }).map((_, i) => (
          <Star
            key={i}
            size={12}
            className={i < difficulty ? "fill-accent text-accent" : "text-surface-2"}
          />
        ))}
      </div>
    );
  };

  return (
    <div className="text-foreground min-h-screen">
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
            <div className="w-full bg-background border-2 border-surface rounded-sm overflow-hidden flex flex-col transition-all duration-300">
              {/* Top Map Header / HUD (List variant) */}
              <div className="w-full px-4 py-2 bg-[#0e0e10] border-b border-surface flex flex-wrap items-center justify-between gap-3 shrink-0 z-20">
                <div className="flex items-center gap-2">
                  <Globe size={13} className="text-accent animate-pulse" />
                  <span className="text-xs text-muted-foreground font-semibold ml-1">{t('createdByLabel')}</span>
                  <button 
                    onClick={() => navigate(`/profile/${activeJourney.user_id}`)}
                    className="flex items-center gap-1.5 hover:text-foreground transition-all cursor-pointer text-left bg-background hover:bg-surface border border-surface-2 px-2 py-0.5 rounded-sm"
                  >
                    <Avatar src={activeJourney.user_avatar} className="w-3.5 h-3.5 rounded-full" />
                    <span className="normal-case tracking-normal text-sm font-bold text-zinc-300">
                      {(() => {
                        const clean = (activeJourney.user_name || 'Usuario').replace(/\s+/g, '');
                        return clean.charAt(0).toUpperCase() + clean.slice(1).toLowerCase();
                      })()}
                    </span>
                  </button>
                </div>

                {/* Center: Mode Selector Tab */}
                <div className="flex gap-1 bg-surface p-0.5 rounded-sm border border-surface-2 my-0.5">
                  <button
                    onClick={() => setActiveTab('map')}
                    className="px-2.5 py-1 text-xs font-semibold rounded-sm transition-all flex items-center gap-1.5 text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    {t('mapTab')}
                  </button>
                  <button
                    onClick={() => setActiveTab('list')}
                    className="flex cursor-pointer items-center gap-1.5 rounded-sm bg-accent px-2.5 py-1 text-xs font-bold text-black transition-colors hover:bg-accent-hover"
                  >
                    <span>☰</span> {t('listTab')}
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
                    className="px-2.5 py-1 bg-surface border border-border hover:bg-surface-2 hover:border-accent/40 text-foreground rounded-sm text-xs font-semibold transition-all active:scale-95 flex items-center gap-1.5 cursor-pointer"
                  >
                    <Share2 size={11} className="text-accent" />
                    <span>{t('shareBtn')}</span>
                  </button>

                  {/* Owner Edit button */}
                  {currentUserId === activeJourney.user_id && (
                    <button
                      onClick={() => handleEditJourney(activeJourney)}
                      className="px-2.5 py-1 bg-surface border border-border hover:bg-surface-2 hover:border-accent/40 text-foreground rounded-sm text-xs font-semibold transition-all active:scale-95 flex items-center gap-1.5 cursor-pointer"
                    >
                      <Edit3 size={11} className="text-accent" />
                      <span>{t('editBtn')}</span>
                    </button>
                  )}

                  <div className="text-xs text-muted-foreground font-semibold flex items-center gap-1 border-l border-surface pl-3">
                    <span>{t('stepsLabel')}</span>
                    <span className="text-accent bg-accent/10 px-1.5 py-0.5 border border-accent/20 rounded-sm not-font-bold">
                      {activeSteps.length}
                    </span>
                  </div>
                </div>
              </div>

              {/* List Content */}
              <div className="p-4 md:p-6 bg-background max-h-[75vh] overflow-y-auto custom-scrollbar space-y-4">
              {activeSteps.length === 0 ? (
                <div className="text-center py-20 border border-dashed border-surface rounded-sm text-muted-foreground">
                  <p className="text-sm font-semibold">
                    {t('noStepRegisteredForJourney')}
                  </p>
                </div>
              ) : (
                <div className="relative pl-6 md:pl-10 space-y-8 before:absolute before:left-3 md:before:left-5 before:top-2 before:bottom-2 before:w-[2px] before:bg-gradient-to-b before:from-accent before:to-zinc-800">
                  {activeSteps.map((step, idx) => (
                    <div key={step.id} className="relative group text-left">
                      {/* Timeline Dot Marker */}
                      <div className="absolute -left-6 md:-left-10 top-0.5 w-6 h-6 rounded-full bg-background border-2 border-accent flex items-center justify-center text-xs font-semibold text-foreground z-10">
                        {idx + 1}
                      </div>

                      {/* Card Content */}
                      <div className="bg-background border border-surface hover:border-zinc-800 rounded-sm overflow-hidden p-5 space-y-4 transition-all">
                        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 border-b border-surface pb-3">
                          <div>
                            <span className="text-xs font-semibold text-accent">
                              Etapa {String(idx + 1).padStart(2, '0')}
                            </span>
                            <h4 className="text-sm font-semibold tracking-tight text-foreground leading-tight">
                              {step.title}
                            </h4>
                          </div>
                          
                          {/* Stars and Add Sub-step */}
                          <div className="flex items-center gap-2 flex-wrap">
                            <div className="flex items-center gap-2 bg-surface px-3 py-1 rounded-sm border border-surface-2">
                              <span className="text-xs font-semibold text-muted-foreground">{t('difficulty')}</span>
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
                                className="px-3 py-1 bg-violet-600/20 hover:bg-violet-600/35 border border-violet-500/40 hover:border-violet-500/60 text-violet-300 rounded-sm text-xs font-semibold transition-all flex items-center gap-1.5 cursor-pointer h-7"
                                title={t('addSubStepForThis')}
                              >
                                {addingSubStepToStepId === step.id ? 'Fechar' : '+ Sub-etapa'}
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Step details inside card */}
                        <div className="grid grid-cols-1 md:grid-cols-12 gap-5">
                          {step.media_url && (
                            <div className="md:col-span-4 aspect-video sm:aspect-[4/3] rounded-sm overflow-hidden border border-surface-2">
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
                            <div className="flex gap-4 text-sm font-semibold text-muted-foreground">
                              {step.step_date && (
                                <span className="flex items-center gap-1">Prazo / Data: {step.step_date}</span>
                              )}
                              {step.location && (
                                <span className="flex items-center gap-1 text-foreground">{t('locationColon')} {step.location}</span>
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
                                     <p className="text-xs text-zinc-300 leading-relaxed bg-background p-3.5 border border-surface rounded-sm">
                                       {parsed.text}
                                     </p>
                                   )}

                                   {(hasSubSteps || isOwner) && (
                                     <div className="space-y-3 pl-3 border-l-2 border-violet-500/20">
                                       <div className="flex justify-between items-center pb-1">
                                         <span className="text-xs font-semibold text-violet-400 block">
                                           {t('subStepsSubTimeline')}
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
                                                    : 'text-foreground'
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
                                                    <CheckCircle size={13} className="text-accent fill-emerald-500/10" />
                                                  ) : (
                                                    <Circle size={13} className="text-zinc-600 hover:text-violet-400" />
                                                  )}
                                                </button>

                                                <div className="flex-1 min-w-0 pr-6">
                                                  <div className="flex items-center gap-2 flex-wrap">
                                                    <span className={`text-xs font-semibold px-1.5 py-0.5 rounded-sm ${
                                                      isDone ? 'bg-[#0a1d13] text-accent' : 'bg-violet-950/30 text-violet-400'
                                                    }`}>
                                                      Sub {subNumStr}
                                                    </span>
                                                    <span className={`text-xs font-bold tracking-tight ${isDone ? 'text-zinc-500 line-through' : 'text-foreground'}`}>
                                                      {sub.title}
                                                    </span>
                                                  </div>

                                                  {sub.description && (
                                                    <p className="text-sm text-zinc-400 font-medium mt-1 leading-relaxed line-clamp-2">
                                                      {sub.description}
                                                    </p>
                                                  )}

                                                  <div className="flex gap-3 text-xs font-semibold text-zinc-500 pt-1.5">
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
                                                    className="absolute right-3 top-1/2 -translate-y-1/2 p-1.5 bg-[#171719] border border-surface-2 hover:border-accent/50 hover:bg-red-950/20 text-zinc-500 hover:text-accent rounded-sm opacity-0 group-hover/subitem:opacity-100 transition-all cursor-pointer"
                                                    title={t('deleteSubStep')}
                                                  >
                                                    <Trash2 size={11} />
                                                  </button>
                                                )}
                                              </div>
                                            );
                                          })}
                                        </div>
                                      ) : (
                                        <div className="text-left pl-1 text-muted-foreground text-xs font-semibold">
                                          {t('noSubStepAddedYet')}
                                        </div>
                                      )}

                                      {/* Add sub-step inline form */}
                                      {addingSubStepToStepId === step.id && (
                                        <div className="bg-[#0c0c0d] p-4 border border-surface-2 rounded-sm space-y-3 mt-3 animate-fade-in">
                                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                            <div className="space-y-1">
                                              <label className="text-xs font-semibold text-zinc-400">{t('subStepTitleRequired')}</label>
                                              <input
                                                type="text"
                                                placeholder={t('bookInternalTicketsPlaceholder')}
                                                value={newSubTitle}
                                                onChange={(e) => setNewSubTitle(e.target.value)}
                                                className="w-full bg-background border border-surface-2 rounded-sm px-2.5 py-1.5 text-xs text-foreground focus:outline-none focus:border-violet-500/50"
                                              />
                                            </div>
                                            <div className="grid grid-cols-2 gap-2">
                                              <div className="space-y-1">
                                                <label className="text-xs font-semibold text-zinc-400">{t('dateDaySpaced')}</label>
                                                <input
                                                  type="text"
                                                  placeholder={t('dayTwoPlaceholder')}
                                                  value={newSubDate}
                                                  onChange={(e) => setNewSubDate(e.target.value)}
                                                  className="w-full bg-background border border-surface-2 rounded-sm px-2.5 py-1.5 text-xs text-foreground focus:outline-none focus:border-violet-500/50"
                                                />
                                              </div>
                                              <div className="space-y-1">
                                                <label className="text-xs font-semibold text-zinc-400">{t('locationField')}</label>
                                                <input
                                                  type="text"
                                                  placeholder={t('luandaPlaceholder')}
                                                  value={newSubLocation}
                                                  onChange={(e) => setNewSubLocation(e.target.value)}
                                                  className="w-full bg-background border border-surface-2 rounded-sm px-2.5 py-1.5 text-xs text-foreground focus:outline-none focus:border-violet-500/50"
                                                />
                                              </div>
                                            </div>
                                          </div>

                                          <div className="space-y-1">
                                            <label className="text-xs font-semibold text-zinc-400">{t('additionalDescription')}</label>
                                            <textarea
                                              rows={2}
                                              placeholder={t('relevantDetailsPlaceholder')}
                                              value={newSubDesc}
                                              onChange={(e) => setNewSubDesc(e.target.value)}
                                              className="w-full bg-background border border-surface-2 rounded-sm px-2.5 py-1.5 text-xs text-foreground focus:outline-none focus:border-violet-500/50 resize-none"
                                            />
                                          </div>

                                          <button
                                            type="button"
                                            onClick={() => handleAddSubStepInList(step.id)}
                                            className="px-4 py-2 bg-violet-600 hover:bg-violet-700 text-foreground font-semibold text-xs rounded-sm transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                                          >
                                            <Check size={12} />
                                            <span>{t('saveSubStep')}</span>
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
                                <span className="text-xs font-semibold text-muted-foreground block">{t('nextConnections')}</span>
                                <div className="flex flex-wrap gap-2">
                                  {step.connections.map(targetId => {
                                    const target = activeSteps.find(s => s.id === targetId);
                                    if (!target) return null;
                                    return (
                                      <span
                                        key={targetId}
                                        className="text-xs font-semibold bg-accent/10 border border-accent/20 text-accent px-2 py-0.5 rounded-sm"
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
        <div className="space-y-4 sm:space-y-5">
          <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-surface px-3 py-2.5 text-left sm:px-4">
            <div className="min-w-0">
              <p className="line-clamp-2 text-xs font-medium leading-5 text-muted-foreground sm:line-clamp-1">
                {t('discoverShareAchievements')}
              </p>
            </div>
            
            {currentUserId && (
              <button
                type="button"
                onClick={handleCreateNew}
                aria-label={t('createExperienceBtn')}
                className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border border-accent bg-accent px-2.5 text-xs font-bold text-black transition-colors hover:bg-accent-hover active:scale-[0.98] sm:h-9 sm:px-3"
              >
                <Plus className="sm:hidden" size={14} strokeWidth={2.5} />
                <span className="hidden min-[360px]:inline">{t('createExperienceBtn')}</span>
              </button>
            )}
          </div>

          {isLoading ? (
            <div className="flex flex-col items-center justify-center py-24 gap-4">
              <Loader2 className="animate-spin text-accent" size={32} />
              <p className="text-sm text-muted-foreground font-semibold">
                {t('loadingInteractiveJourneys')}
              </p>
            </div>
          ) : journeys.length === 0 ? (
            <div className="mx-auto max-w-md rounded-lg border border-dashed border-border px-4 py-16 text-center sm:py-20">
              <div className="w-14 h-14 rounded-full bg-accent/10 border border-accent/20 flex items-center justify-center mx-auto mb-4 text-accent">
                <Compass size={24} />
              </div>
              <h4 className="text-sm font-semibold text-foreground mb-1">
                {t('noJourneyCreated')}
              </h4>
              <p className="text-sm text-muted-foreground font-semibold leading-relaxed px-6">
                {t('beFirstToPublishJourney')}
              </p>
              {currentUserId && (
                <button
                  type="button"
                  onClick={handleCreateNew}
                    className="mt-4 h-9 rounded-md bg-accent px-3 text-xs font-bold text-black transition-colors hover:bg-accent-hover sm:text-sm"
                >
                  {t('startInteractiveJourney')}
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 text-left min-[430px]:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
              {journeys.map((journey) => {
                const isDraft = journey.status === 'draft';
                return (
                  <div
                    key={journey.id}
                    onClick={() => handleOpenJourney(journey)}
                    onPointerEnter={() => queryClient.prefetchQuery(turismoJourneyDetailQueryOptions(journey.id, currentUserId))}
                    onTouchStart={() => queryClient.prefetchQuery(turismoJourneyDetailQueryOptions(journey.id, currentUserId))}
                    className="group flex min-h-0 cursor-pointer flex-col overflow-hidden rounded-lg border border-border bg-surface transition-colors hover:border-accent/50"
                  >
                    {/* Journey Image Thumbnail */}
                    {journey.media_url ? (
                      <div className="relative aspect-[4/3] w-full overflow-hidden bg-black sm:aspect-[16/11]">
                        <img
                          src={journey.media_url}
                          alt={journey.title}
                          className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                          referrerPolicy="no-referrer"
                        />
                        <div className="absolute inset-x-0 bottom-0 h-12 bg-black/20" />
                        
                        {/* Draft Badge */}
                        {isDraft && (
                          <span className="absolute left-2 top-2 rounded-md border border-border bg-black/80 px-2 py-0.5 text-[11px] font-bold text-white">
                            {t('draft')}
                          </span>
                        )}
                      </div>
                    ) : (
                      <div className="flex aspect-[4/3] w-full flex-col items-center justify-center gap-1.5 border-b border-border bg-surface-2 text-muted-foreground sm:aspect-[16/11]">
                        <Compass size={24} className="text-zinc-700" />
                        <span className="text-xs font-semibold">
                          {t('noMainPhoto')}
                        </span>
                      </div>
                    )}

                    {/* Journey Details */}
                    <div className="flex flex-1 flex-col justify-between p-3 sm:p-3.5">
                      <div className="space-y-1.5 text-left">
                        {/* Author info */}
                        <div className="mb-1 flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
                          <Avatar src={journey.user_avatar} className="h-4 w-4 rounded-full" />
                          <span className="max-w-[150px] truncate">{journey.user_name || t('userSingular')}</span>
                        </div>

                        <h3 className="line-clamp-2 text-sm font-bold leading-snug tracking-tight text-foreground transition-colors group-hover:text-accent sm:text-[15px]">
                          {journey.title}
                        </h3>
                        
                        {journey.objective && (
                          <p className="line-clamp-2 text-xs font-medium leading-5 text-muted-foreground">
                            {journey.objective}
                          </p>
                        )}
                      </div>

                      {/* Footer Actions */}
                      <div className="mt-3 flex shrink-0 items-center justify-between border-t border-border pt-2.5">
                        <span className="flex items-center gap-1 text-xs font-semibold text-accent group-hover:underline">
                          <span>{t('viewWeb')}</span>
                          <span>➔</span>
                        </span>

                        {/* Actions group */}
                        <div className="flex gap-1" onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            onClick={() => {
                              setShareJourney(journey);
                              setShareJourneySteps([]);
                              setShowJourneyShare(true);
                            }}
                            className="flex h-7 w-7 items-center justify-center rounded-md border border-border bg-surface-2 text-muted-foreground transition-colors hover:border-accent/40 hover:text-foreground"
                            title={t('shareBtn')}
                          >
                            <Share2 size={13} className="text-accent" />
                          </button>

                          {/* Owner buttons */}
                          {currentUserId === journey.user_id && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleEditJourney(journey)}
                                className="flex h-7 w-7 items-center justify-center rounded-md border border-border bg-surface-2 text-muted-foreground transition-colors hover:border-accent/40 hover:text-foreground"
                                title={t('editBtn')}
                              >
                                <Edit3 size={13} />
                              </button>
                              <button
                                type="button"
                                onClick={(e) => handleDeleteJourney(journey.id, e)}
                                className="flex h-7 w-7 items-center justify-center rounded-md border border-accent/30 bg-accent/10 text-accent transition-colors hover:bg-accent hover:text-black"
                                title={t('deleteTitle')}
                              >
                                <Trash2 size={13} />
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
            className="bg-background border border-surface-2 rounded-sm w-full max-w-md overflow-hidden relative animate-in fade-in zoom-in-95 duration-150 text-left"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header Accent Bar */}
            <div className="h-1 bg-violet-600 w-full" />

            <div className="p-6 space-y-5">
              {/* Top Row with ID badge and Close Button */}
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold bg-violet-950/40 text-violet-400 px-2 py-0.5 rounded-sm border border-violet-500/20">
                  Sub-etapa {selectedSubStepDetail.stepNumber}
                </span>
                <button
                  onClick={() => setSelectedSubStepDetail(null)}
                  className="p-1 text-zinc-500 hover:text-foreground bg-surface border border-surface-2 rounded-sm transition-colors cursor-pointer"
                  title={t('close')}
                >
                  <X size={14} />
                </button>
              </div>

              {/* Step Context / Parent Info */}
              <div className="space-y-1">
                <span className="text-xs font-semibold text-muted-foreground">
                  {t('belongsToStep')}
                </span>
                <p className="text-xs font-bold text-zinc-300 truncate">
                  {selectedSubStepDetail.stepTitle}
                </p>
              </div>

              {/* Title & Status */}
              <div className="space-y-2">
                <span className="text-xs font-semibold text-violet-400">
                  {t('subStepTitle')}
                </span>
                <h3 className="text-sm font-semibold text-foreground tracking-tight leading-snug">
                  {selectedSubStepDetail.sub.title}
                </h3>
                
                {/* Status Badge */}
                <div className="flex items-center gap-2 mt-1">
                  <span className="text-xs font-semibold text-zinc-500">{t('statusColon')}</span>
                  {selectedSubStepDetail.sub.completed ? (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold bg-emerald-950/20 text-accent border border-accent/20 px-1.5 py-0.5 rounded-sm">
                      <CheckCircle size={9} className="fill-emerald-500/10" /> {t('completedStatus')}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold bg-amber-950/20 text-amber-500 border border-amber-500/20 px-1.5 py-0.5 rounded-sm">
                      <Circle size={9} /> {t('pendingStatus')}
                    </span>
                  )}
                </div>
              </div>

              {/* Description */}
              <div className="space-y-1.5 bg-background p-4 border border-surface rounded-sm">
                <span className="text-xs font-semibold text-zinc-500 block">
                  {t('descriptionNotes')}
                </span>
                {selectedSubStepDetail.sub.description ? (
                  <p className="text-xs text-zinc-300 leading-relaxed whitespace-pre-wrap font-medium">
                    "{selectedSubStepDetail.sub.description}"
                  </p>
                ) : (
                  <p className="text-xs text-zinc-600">
                    {t('noExtraDescForSubStep')}
                  </p>
                )}
              </div>

              {/* Date & Location Grid */}
              <div className="grid grid-cols-2 gap-4 pt-1">
                <div className="space-y-1">
                  <span className="text-xs font-semibold text-zinc-500 block">
                    {t('deadlineDateEmoji')}
                  </span>
                  <p className="text-xs font-bold text-foreground">
                    {selectedSubStepDetail.sub.step_date || 'Sem Data'}
                  </p>
                </div>
                <div className="space-y-1">
                  <span className="text-xs font-semibold text-zinc-500 block">
                    {t('locationEmoji')}
                  </span>
                  <p className="text-xs font-bold text-foreground">
                    {selectedSubStepDetail.sub.location || 'Sem Localização'}
                  </p>
                </div>
              </div>

              {/* Action Button: Close */}
              <div className="pt-2">
                <button
                  onClick={() => setSelectedSubStepDetail(null)}
                  className="w-full py-2 bg-surface hover:bg-surface-2 border border-surface-2 text-foreground text-sm font-semibold rounded-sm transition-all cursor-pointer text-center"
                >
                  {t('closeDetailsBtn')}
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
