import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { TurismoJourney, TurismoJourneyStep, TurismoJourneySubStep, parseStepDescription } from '../types/turismo';
import { TurismoJourneyMap } from './TurismoJourneyMap';
import { TurismoJourneyEditor } from './TurismoJourneyEditor';
import { Plus, MapPin, Calendar, Star, Compass, Edit3, Trash2, ArrowLeft, ArrowRight, Loader2, Image as ImageIcon, Heart, Globe, User, BookOpen, Share2, CheckCircle, Circle, Check, X } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useLanguage } from '../lib/LanguageContext';
import { Avatar } from './Avatar';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { JourneyShareModal } from './JourneyShareModal';
import { useQueryClient } from '@tanstack/react-query';
import { turismoJourneyDetailQueryOptions } from '../lib/turismoJourneyQuery';
import { UiField } from './ui/Surface';
import { Skeleton } from './ui/Skeleton';
import { DirectoryFooter } from './ui/DirectoryFooter';
import { useDirectoryList } from '../hooks/useDirectoryList';
import { queryKeys } from '../lib/queryKeys';
import { fetchJourney, fetchJourneysByIds, fetchJourneysPage } from '../lib/journeysDirectory';
import { mediaSrc } from '../lib/platform';

interface TurismoJourneyListProps {
  onActiveJourneyChange?: (hasActive: boolean) => void;
  /** The editor draws its own bar, so the page must drop its header while it is open. */
  onEditingChange?: (editing: boolean) => void;
  activeJourney?: TurismoJourney | null;
  setActiveJourney?: (journey: TurismoJourney | null) => void;
}

export function TurismoJourneyList({ 
  onActiveJourneyChange,
  onEditingChange,
  activeJourney: propActiveJourney,
  setActiveJourney: propSetActiveJourney
}: TurismoJourneyListProps = {}) {
  const { t } = useLanguage();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  
  // The grid, a page at a time (hooks/useDirectoryList.ts) — it used to read every journey.
  const directory = useDirectoryList<TurismoJourney>({
    queryKey: queryKeys.turismo.journeys(currentUserId),
    search: '',
    searchType: 'turismo_journey',
    browse: fetchJourneysPage,
    hydrate: fetchJourneysByIds,
  });
  const journeys = directory.items;
  const isLoading = directory.isLoading;
  const refreshJourneys = () => queryClient.invalidateQueries({ queryKey: ['turismo', 'journeys'] });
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
  }, []);

  // A link straight to one journey (`?journey=`) opens it, whatever page the grid is on.
  const linkedJourneyId = searchParams.get('journey');
  useEffect(() => {
    if (!linkedJourneyId) return;
    let cancelled = false;
    void (async () => {
      try {
        const found = await fetchJourney(linkedJourneyId);
        if (!found || cancelled) return;
        const { data: stepsData } = await supabase
          .from('turismo_journey_steps')
          .select('*, turismo_journey_sub_steps(*)')
          .eq('journey_id', found.id)
          .order('created_at', { ascending: true })
          .order('created_at', { foreignTable: 'turismo_journey_sub_steps', ascending: true });
        if (cancelled) return;
        setActiveJourney(found);
        setActiveSteps(stepsData || []);
        setActiveTab('map');
        setIsDescriptionExpanded(false);
      } catch (err) {
        console.error('Error opening the linked journey:', err);
      }
    })();
    return () => { cancelled = true; };
    // setActiveJourney is a fresh closure each render; the link is what this follows.
  }, [linkedJourneyId]);

  useEffect(() => {
    onActiveJourneyChange?.(activeJourney !== null);
  }, [activeJourney, onActiveJourneyChange]);

  useEffect(() => {
    onEditingChange?.(isEditing);
  }, [isEditing, onEditingChange]);

  const getCurrentUser = async () => {
    const { data: { user } } = await supabase.auth.getUser();
    if (user) setCurrentUserId(user.id);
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
      void refreshJourneys();
      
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

      void refreshJourneys();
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
            <div className="ui-card w-full flex flex-col transition-all duration-300">
              {/* Top Map Header / HUD (List variant) */}
              <div className="w-full px-4 py-2 bg-[#0e0e10] border-b border-surface flex flex-wrap items-center justify-between gap-3 shrink-0 z-20">
                <div className="flex items-center gap-2">
                  <Globe size={13} className="text-accent animate-pulse" />
                  <span className="text-xs text-muted-foreground font-semibold ml-1">{t('createdByLabel')}</span>
                  <button 
                    onClick={() => navigate(`/profile/${activeJourney.user_id}`)}
                    className="ui-chip ui-chip--sm cursor-pointer"
                  >
                    <Avatar src={activeJourney.user_avatar} className="w-3.5 h-3.5 rounded-full" />
                    <span className="normal-case tracking-normal text-sm font-bold text-foreground">
                      {(() => {
                        const clean = (activeJourney.user_name || 'Usuario').replace(/\s+/g, '');
                        return clean.charAt(0).toUpperCase() + clean.slice(1).toLowerCase();
                      })()}
                    </span>
                  </button>
                </div>

                {/* Center: Mode Selector Tab */}
                <div className="ui-segmented my-0.5">
                  {/* Rendered inside the list branch, so the pressed state is known here. */}
                  <button type="button" aria-pressed={false} onClick={() => setActiveTab('map')}>
                    {t('mapTab')}
                  </button>
                  <button type="button" aria-pressed onClick={() => setActiveTab('list')}>
                    {t('listTab')}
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
                    className="ui-pill cursor-pointer"
                  >
                    <Share2 size={11} className="text-accent" />
                    <span>{t('shareBtn')}</span>
                  </button>

                  {/* Owner Edit button */}
                  {currentUserId === activeJourney.user_id && (
                    <button
                      onClick={() => handleEditJourney(activeJourney)}
                      className="ui-pill cursor-pointer"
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
                      <div className="p-4 space-y-4 transition-all">
                        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 border-b border-surface pb-3">
                          <div>
                            <span className="text-xs font-semibold text-accent">
                              Etapa {String(idx + 1).padStart(2, '0')}
                            </span>
                            <p className="ui-row-title">
                              {step.title}
                            </p>
                          </div>
                          
                          {/* Stars and Add Sub-step */}
                          <div className="flex items-center gap-2 flex-wrap">
                            <div className="flex items-center gap-2 px-3 py-1 border-surface-2">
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
                                className="ui-pill cursor-pointer"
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
                                src={mediaSrc(step.media_url)}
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
                                     <p className="p-4 ui-row-desc">
                                       {parsed.text}
                                     </p>
                                   )}

                                   {(hasSubSteps || isOwner) && (
                                     <div className="space-y-3 pl-3 border-l-2 border-accent/20">
                                       <div className="flex justify-between items-center pb-1">
                                         <span className="text-xs font-semibold text-accent block">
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
                                                    ? 'text-muted-foreground'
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
                                                  className="mt-0.5 shrink-0 text-accent hover:scale-105 transition-transform"
                                                >
                                                  {isDone ? (
                                                    <CheckCircle size={13} className="text-accent fill-emerald-500/10" />
                                                  ) : (
                                                    <Circle size={13} className="text-muted-foreground hover:text-accent" />
                                                  )}
                                                </button>

                                                <div className="flex-1 min-w-0 pr-6">
                                                  <div className="flex items-center gap-2 flex-wrap">
                                                    <span className={`text-xs font-semibold px-1.5 py-0.5 rounded-sm ${
                                                      isDone ? 'bg-[#0a1d13] text-accent' : 'bg-accent/10 text-accent'
                                                    }`}>
                                                      Sub {subNumStr}
                                                    </span>
                                                    <span className={`text-xs font-bold tracking-tight ${isDone ? 'text-muted-foreground line-through' : 'text-foreground'}`}>
                                                      {sub.title}
                                                    </span>
                                                  </div>

                                                  {sub.description && (
                                                    <p className="text-sm text-muted-foreground font-medium mt-1 leading-relaxed line-clamp-2">
                                                      {sub.description}
                                                    </p>
                                                  )}

                                                  <div className="flex gap-3 text-xs font-semibold text-muted-foreground pt-1.5">
                                                    {sub.step_date && <span>{sub.step_date}</span>}
                                                    {sub.location && <span className="text-muted-foreground">{sub.location}</span>}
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
                                                    className="absolute right-3 top-1/2 -translate-y-1/2 p-1.5 bg-[#171719] border border-surface-2 hover:border-accent/50 hover:bg-accent/10 text-muted-foreground hover:text-accent rounded-sm opacity-0 group-hover/subitem:opacity-100 transition-all cursor-pointer"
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
                                            <UiField label={t('subStepTitleRequired')}>
                                              <input
                                                type="text"
                                                placeholder={t('bookInternalTicketsPlaceholder')}
                                                value={newSubTitle}
                                                onChange={(e) => setNewSubTitle(e.target.value)}
                                                className="w-full rounded-[var(--ui-radius)] border border-border bg-surface-2 px-3.5 py-2.5 text-[15px] font-medium text-foreground outline-none"
                                              />
                                            </UiField>
                                            <div className="grid grid-cols-2 gap-2">
                                              <UiField label={t('dateDaySpaced')}>
                                                <input
                                                  type="text"
                                                  placeholder={t('dayTwoPlaceholder')}
                                                  value={newSubDate}
                                                  onChange={(e) => setNewSubDate(e.target.value)}
                                                  className="w-full rounded-[var(--ui-radius)] border border-border bg-surface-2 px-3.5 py-2.5 text-[15px] font-medium text-foreground outline-none"
                                                />
                                              </UiField>
                                              <UiField label={t('locationField')}>
                                                <input
                                                  type="text"
                                                  placeholder={t('luandaPlaceholder')}
                                                  value={newSubLocation}
                                                  onChange={(e) => setNewSubLocation(e.target.value)}
                                                  className="w-full rounded-[var(--ui-radius)] border border-border bg-surface-2 px-3.5 py-2.5 text-[15px] font-medium text-foreground outline-none"
                                                />
                                              </UiField>
                                            </div>
                                          </div>

                                          <UiField label={t('additionalDescription')}>
                                            <textarea
                                              rows={2}
                                              placeholder={t('relevantDetailsPlaceholder')}
                                              value={newSubDesc}
                                              onChange={(e) => setNewSubDesc(e.target.value)}
                                              className="w-full rounded-[var(--ui-radius)] border border-border bg-surface-2 px-3.5 py-2.5 text-[15px] font-medium text-foreground outline-none resize-none"
                                            />
                                          </UiField>

                                          <button
                                            type="button"
                                            onClick={() => handleAddSubStepInList(step.id)}
                                            className="ui-pill ui-pill--primary"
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
                                        {target.title}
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
          <div className="ui-card ui-card--flush ui-row">
            <p className="ui-row-desc">{t('discoverShareAchievements')}</p>
            {currentUserId && (
              <button
                type="button"
                onClick={handleCreateNew}
                aria-label={t('createExperienceBtn')}
                className="ui-pill ui-pill--primary shrink-0"
              >
                {t('createExperienceBtn')}
              </button>
            )}
          </div>

          {isLoading ? (
            <div aria-busy="true" aria-label={t('loadingInteractiveJourneys')} className="grid grid-cols-1 gap-3 min-[430px]:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
              {Array.from({ length: 8 }, (_, i) => (
                <div key={i} aria-hidden="true" className="ui-card ui-card--flush flex flex-col">
                  <Skeleton className="aspect-[4/3] w-full rounded-none sm:aspect-[16/11]" />
                  <div className="space-y-2 p-3 sm:p-3.5">
                    <div className="flex items-center gap-1.5"><Skeleton className="h-4 w-4 rounded-full" /><Skeleton className="h-3 w-24" /></div>
                    <Skeleton className="h-4 w-4/5" />
                    <Skeleton className="h-3 w-3/5" />
                  </div>
                </div>
              ))}
            </div>
          ) : journeys.length === 0 && !directory.isError ? (
            <div className="mx-auto max-w-md rounded-lg border border-dashed border-border px-4 py-16 text-center sm:py-20">
              <div className="w-14 h-14 rounded-full bg-accent/10 border border-accent/20 flex items-center justify-center mx-auto mb-4 text-accent">
                <Compass size={24} />
              </div>
              <p className="ui-row-title mb-1">
                {t('noJourneyCreated')}
              </p>
              <p className="text-sm text-muted-foreground font-semibold leading-relaxed px-6">
                {t('beFirstToPublishJourney')}
              </p>
              {currentUserId && (
                <button
                  type="button"
                  onClick={handleCreateNew}
                    className="ui-pill ui-pill--primary mt-4"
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
                    className="ui-card ui-card--flush group flex min-h-0 cursor-pointer flex-col transition-colors hover:border-accent/50"
                  >
                    {/* Journey Image Thumbnail */}
                    {journey.media_url ? (
                      <div className="relative aspect-[4/3] w-full overflow-hidden bg-black sm:aspect-[16/11]">
                        <img
                          src={mediaSrc(journey.media_url)}
                          alt={journey.title}
                          className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                          referrerPolicy="no-referrer"
                        />
                        <div className="absolute inset-x-0 bottom-0 h-12 bg-black/20" />
                        
                        {/* Draft Badge */}
                        {isDraft && (
                          <span className="ui-chip ui-chip--sm absolute left-2 top-2 border-white/20 bg-black/80 text-white">
                            {t('draft')}
                          </span>
                        )}
                      </div>
                    ) : (
                      <div className="flex aspect-[4/3] w-full flex-col items-center justify-center gap-1.5 border-b border-border bg-surface-2 text-muted-foreground sm:aspect-[16/11]">
                        <Compass size={24} className="text-muted-foreground" />
                        <span className="text-xs font-semibold">
                          {t('noMainPhoto')}
                        </span>
                      </div>
                    )}

                    {/* Journey Details */}
                    <div className="flex flex-1 flex-col justify-between p-3 sm:p-3.5">
                      <div className="space-y-1.5 text-left">
                        {/* Author info */}
                        <div className="ui-row-desc mb-1 flex items-center gap-1.5">
                          <Avatar src={journey.user_avatar} className="h-4 w-4 rounded-full" />
                          <span className="max-w-[150px] truncate">{journey.user_name || t('userSingular')}</span>
                        </div>

                        <p className="ui-row-title line-clamp-2 transition-colors group-hover:text-accent">
                          {journey.title}
                        </p>
                        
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
                          <ArrowRight size={13} />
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
                            className="ui-control"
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
                                className="ui-control"
                                title={t('editBtn')}
                              >
                                <Edit3 size={13} />
                              </button>
                              <button
                                type="button"
                                onClick={(e) => handleDeleteJourney(journey.id, e)}
                                className="ui-control ui-control--danger"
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
          <DirectoryFooter {...directory} />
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
            className="ui-card ui-card--flush ui-liquid-dialog w-full max-w-md relative animate-in fade-in zoom-in-95 duration-150 text-left"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header Accent Bar */}
            <div className="h-1 bg-accent w-full" />

            <div className="p-6 space-y-5">
              {/* Top Row with ID badge and Close Button */}
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold bg-accent/10 text-accent px-2 py-0.5 rounded-sm border border-accent/20">
                  Sub-etapa {selectedSubStepDetail.stepNumber}
                </span>
                <button
                  onClick={() => setSelectedSubStepDetail(null)}
                  className="ui-control cursor-pointer"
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
                <p className="text-xs font-bold text-foreground truncate">
                  {selectedSubStepDetail.stepTitle}
                </p>
              </div>

              {/* Title & Status */}
              <div className="space-y-2">
                <span className="text-xs font-semibold text-accent">
                  {t('subStepTitle')}
                </span>
                <p className="ui-row-title">
                  {selectedSubStepDetail.sub.title}
                </p>
                
                {/* Status Badge */}
                <div className="flex items-center gap-2 mt-1">
                  <span className="text-xs font-semibold text-muted-foreground">{t('statusColon')}</span>
                  {selectedSubStepDetail.sub.completed ? (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold bg-accent/10 text-accent border border-accent/20 px-1.5 py-0.5 rounded-sm">
                      <CheckCircle size={9} className="fill-emerald-500/10" /> {t('completedStatus')}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold bg-accent/10 text-accent border border-accent/20 px-1.5 py-0.5 rounded-sm">
                      <Circle size={9} /> {t('pendingStatus')}
                    </span>
                  )}
                </div>
              </div>

              {/* Description */}
              <div className="ui-card ui-card--flush ui-card--padded space-y-1.5">
                <span className="text-xs font-semibold text-muted-foreground block">
                  {t('descriptionNotes')}
                </span>
                {selectedSubStepDetail.sub.description ? (
                  <p className="text-xs text-foreground leading-relaxed whitespace-pre-wrap font-medium">
                    "{selectedSubStepDetail.sub.description}"
                  </p>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    {t('noExtraDescForSubStep')}
                  </p>
                )}
              </div>

              {/* Date & Location Grid */}
              <div className="grid grid-cols-2 gap-4 pt-1">
                <div className="space-y-1">
                  <span className="text-xs font-semibold text-muted-foreground block">
                    {t('deadlineDateEmoji')}
                  </span>
                  <p className="text-xs font-bold text-foreground">
                    {selectedSubStepDetail.sub.step_date || 'Sem Data'}
                  </p>
                </div>
                <div className="space-y-1">
                  <span className="text-xs font-semibold text-muted-foreground block">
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
                  className="ui-pill w-full cursor-pointer"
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
