import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { TurismoJourney, TurismoJourneyStep, parseStepDescription, serializeStepDescription } from '../types/turismo';
import { ZoomIn, ZoomOut, Maximize, MapPin, Calendar, Star, Info, ChevronRight, ChevronLeft, X, Heart, Globe, CheckCircle, Circle, Check, Trash2, Share2, Edit3 } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { supabase } from '../lib/supabase';
import { Avatar } from './Avatar';

interface TurismoJourneyMapProps {
  journey: TurismoJourney;
  steps: TurismoJourneyStep[];
  isOwner: boolean;
  onUpdateStepPosition?: (stepId: string, x: number, y: number) => void;
  onSavePositions?: () => void;
  activeTab?: 'map' | 'list';
  setActiveTab?: (tab: 'map' | 'list') => void;
  onShare?: () => void;
  onEdit?: () => void;
}

export function TurismoJourneyMap({
  journey,
  steps,
  isOwner,
  onUpdateStepPosition,
  onSavePositions,
  activeTab = 'map',
  setActiveTab,
  onShare,
  onEdit,
}: TurismoJourneyMapProps) {
  const navigate = useNavigate();
  const [zoom, setZoom] = useState(1);
  const [panX, setPanX] = useState(0);
  const [panY, setPanY] = useState(0);
  const [showDescriptionModal, setShowDescriptionModal] = useState(false);
  const [selectedStep, setSelectedStep] = useState<TurismoJourneyStep | null>(null);
  const [showSubStepPrompt, setShowSubStepPrompt] = useState(false);
  const [selectedSubStepDetail, setSelectedSubStepDetail] = useState<{
    sub: any;
    stepNumber: string;
    stepTitle: string;
    subStepsList?: any[];
    currentSubIdx?: number;
    parentStep?: TurismoJourneyStep;
    nextStep?: TurismoJourneyStep | null;
  } | null>(null);
  const [completedSubSteps, setCompletedSubSteps] = useState<Record<string, boolean>>({});
  const [localSteps, setLocalSteps] = useState<TurismoJourneyStep[]>(steps);
  const canvasRef = useRef<HTMLDivElement>(null);
  const [dimensions, setDimensions] = useState({ width: 800, height: 600 });
  const [isJourneyStarted, setIsJourneyStarted] = useState(false);

  // Add new sub-step temporary states for modal
  const [newSubTitle, setNewSubTitle] = useState('');
  const [newSubDate, setNewSubDate] = useState('');
  const [newSubLocation, setNewSubLocation] = useState('');
  const [newSubDesc, setNewSubDesc] = useState('');

  // Clear sub-step form when modal selection changes
  useEffect(() => {
    setNewSubTitle('');
    setNewSubDate('');
    setNewSubLocation('');
    setNewSubDesc('');
  }, [selectedStep]);

  // Sync steps prop to local steps state
  useEffect(() => {
    setLocalSteps(steps);
  }, [steps]);

  // Synchronize completed sub-steps map when steps change
  useEffect(() => {
    const completedMap: Record<string, boolean> = {};
    steps.forEach(step => {
      const parsed = parseStepDescription(step.description);
      const subSteps = step.turismo_journey_sub_steps && step.turismo_journey_sub_steps.length > 0
        ? step.turismo_journey_sub_steps
        : parsed.sub_steps;
      subSteps.forEach(sub => {
        if (sub.completed) {
          completedMap[sub.id] = true;
        }
      });
    });
    setCompletedSubSteps(completedMap);
  }, [steps]);

  // Handle toggling sub-step directly from the map or side panel
  const handleToggleSubStep = async (stepId: string, subStepId: string) => {
    const targetStep = localSteps.find(s => s.id === stepId);
    if (!targetStep) return;

    const isDbSubStep = !subStepId.startsWith('sub-');

    if (isDbSubStep) {
      const isNowCompleted = !completedSubSteps[subStepId];

      // Update local checkbox map instantly
      setCompletedSubSteps(prev => ({
        ...prev,
        [subStepId]: isNowCompleted,
      }));

      // Update local step
      setLocalSteps(prev => prev.map(s => {
        if (s.id === stepId) {
          return {
            ...s,
            turismo_journey_sub_steps: s.turismo_journey_sub_steps?.map(sb => 
              sb.id === subStepId ? { ...sb, completed: isNowCompleted } : sb
            )
          };
        }
        return s;
      }));

      if (selectedStep && selectedStep.id === stepId) {
        setSelectedStep(prev => {
          if (!prev) return null;
          return {
            ...prev,
            turismo_journey_sub_steps: prev.turismo_journey_sub_steps?.map(sb => 
              sb.id === subStepId ? { ...sb, completed: isNowCompleted } : sb
            )
          };
        });
      }

      // Persist to Supabase database
      try {
        const { error } = await supabase
          .from('turismo_journey_sub_steps')
          .update({ completed: isNowCompleted })
          .eq('id', subStepId);
        if (error) throw error;
      } catch (err) {
        console.error('Error updating sub-step completion:', err);
      }
    } else {
      // Legacy JSON fallback
      const parsed = parseStepDescription(targetStep.description);
      const updatedSubSteps = parsed.sub_steps.map(sub => {
        if (sub.id === subStepId) {
          return { ...sub, completed: !sub.completed };
        }
        return sub;
      });

      const isNowCompleted = !completedSubSteps[subStepId];
      
      // Update local checkbox map instantly
      setCompletedSubSteps(prev => ({
        ...prev,
        [subStepId]: isNowCompleted,
      }));

      // Update local step description
      const newDescription = serializeStepDescription(parsed.text, updatedSubSteps);
      setLocalSteps(prev => prev.map(s => {
        if (s.id === stepId) {
          return { ...s, description: newDescription };
        }
        return s;
      }));

      if (selectedStep && selectedStep.id === stepId) {
        setSelectedStep(prev => prev ? { ...prev, description: newDescription } : null);
      }

      // Persist to Supabase database in background
      try {
        const { error } = await supabase
          .from('turismo_journey_steps')
          .update({ description: newDescription })
          .eq('id', stepId);
        if (error) throw error;
      } catch (err) {
        console.error('Error updating sub-step completion:', err);
      }
    }
  };

  // Add a new sub-step from within the step detail modal
  const handleAddNewSubStepInModal = async () => {
    if (!selectedStep) return;
    if (!newSubTitle.trim()) {
      alert('A sub-etapa precisa de um título.');
      return;
    }

    const subTitle = newSubTitle.trim();
    const subDesc = newSubDesc.trim() || null;
    const subDate = newSubDate.trim() || null;
    const subLoc = newSubLocation.trim() || null;

    // Clear input fields
    setNewSubTitle('');
    setNewSubDate('');
    setNewSubLocation('');
    setNewSubDesc('');

    // Save to supabase dedicated table
    try {
      const { data, error } = await supabase
        .from('turismo_journey_sub_steps')
        .insert({
          step_id: selectedStep.id,
          title: subTitle,
          description: subDesc,
          step_date: subDate,
          location: subLoc,
          completed: false
        })
        .select()
        .single();

      if (error) throw error;

      // Update local steps state
      setLocalSteps(prev => prev.map(s => {
        if (s.id === selectedStep.id) {
          const currentSubs = s.turismo_journey_sub_steps || [];
          return {
            ...s,
            turismo_journey_sub_steps: [...currentSubs, data]
          };
        }
        return s;
      }));

      // Update selectedStep state
      setSelectedStep(prev => {
        if (!prev) return null;
        const currentSubs = prev.turismo_journey_sub_steps || [];
        return {
          ...prev,
          turismo_journey_sub_steps: [...currentSubs, data]
        };
      });
    } catch (err) {
      console.error('Error adding new sub-step:', err);
      alert('Erro ao salvar sub-etapa no banco de dados.');
    }
  };

  // Delete a sub-step from within the step detail modal
  const handleDeleteSubStepInModal = async (subStepId: string) => {
    if (!selectedStep) return;
    if (!confirm('Deseja realmente excluir esta sub-etapa?')) return;

    const isDbSubStep = !subStepId.startsWith('sub-');

    if (isDbSubStep) {
      // Update local state for steps
      setLocalSteps(prev => prev.map(s => {
        if (s.id === selectedStep.id) {
          return {
            ...s,
            turismo_journey_sub_steps: s.turismo_journey_sub_steps?.filter(sb => sb.id !== subStepId)
          };
        }
        return s;
      }));

      // Update selectedStep state
      setSelectedStep(prev => {
        if (!prev) return null;
        return {
          ...prev,
          turismo_journey_sub_steps: prev.turismo_journey_sub_steps?.filter(sb => sb.id !== subStepId)
        };
      });

      // Persist to Supabase database
      try {
        const { error } = await supabase
          .from('turismo_journey_sub_steps')
          .delete()
          .eq('id', subStepId);
        if (error) throw error;
      } catch (err) {
        console.error('Error deleting sub-step:', err);
      }
    } else {
      // Legacy fallback
      const parsed = parseStepDescription(selectedStep.description);
      const updatedSubSteps = parsed.sub_steps.filter(sub => sub.id !== subStepId);
      const newDescription = serializeStepDescription(parsed.text, updatedSubSteps);

      // Update local state for steps
      setLocalSteps(prev => prev.map(s => {
        if (s.id === selectedStep.id) {
          return { ...s, description: newDescription };
        }
        return s;
      }));

      // Update selectedStep state
      setSelectedStep(prev => prev ? { ...prev, description: newDescription } : null);

      // Persist to Supabase database
      try {
        const { error } = await supabase
          .from('turismo_journey_steps')
          .update({ description: newDescription })
          .eq('id', selectedStep.id);
        if (error) throw error;
      } catch (err) {
        console.error('Error deleting sub-step:', err);
      }
    }
  };

  // Update canvas size on resize
  useEffect(() => {
    if (canvasRef.current) {
      setDimensions({
        width: canvasRef.current.clientWidth,
        height: canvasRef.current.clientHeight,
      });
    }

    const handleResize = () => {
      if (canvasRef.current) {
        setDimensions({
          width: canvasRef.current.clientWidth,
          height: canvasRef.current.clientHeight,
        });
      }
    };

    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Dynamic scale factor based on container width to keep the exact same timeline layout but perfectly scaled
  const timelineScale = React.useMemo(() => {
    if (dimensions.width <= 0) return 1.0;
    if (dimensions.width < 480) return 0.65; // Tiny mobile
    if (dimensions.width < 640) return 0.75; // Standard mobile
    if (dimensions.width < 768) return 0.82; // Large mobile / tablet portrait
    if (dimensions.width < 1024) return 0.90; // Tablet landscape
    return 1.0; // Desktop
  }, [dimensions.width]);

  // Card sizes & position offsets scaled dynamically
  const stepWidth = Math.round(165 * timelineScale);
  const subStepWidth = Math.round(165 * timelineScale);
  const stepXOffset = Math.round(225 * timelineScale);
  const subStepXOffset = Math.round(410 * timelineScale);
  const stepHeight = Math.round(150 * timelineScale);
  const subStepSpacing = Math.round(140 * timelineScale);
  const gapBetweenLevels = Math.round(120 * timelineScale);
  const centralNodeWidth = Math.round(480 * timelineScale);
  const objectiveY = Math.round(-220 * timelineScale);

  // Recenter map with smart auto-zoom to prevent clipping on small screen sizes
  const handleRecenter = () => {
    let calculatedZoom = 1;
    if (dimensions.width > 0) {
      // Since we already physical scale down the widths/coordinates via timelineScale, 
      // we only need a very gentle, comfortable auto-zoom if needed, but usually 1.0 is great!
      // Let's compute a target total layout width: total span of subStepXOffset + subStepWidth/2
      const totalSpan = subStepXOffset + (subStepWidth / 2) + 30; // 30px padding on each side
      const targetWidth = totalSpan * 2; // dual sided layout
      calculatedZoom = Math.max(0.25, Math.min(1.0, dimensions.width / targetWidth));
    }
    setZoom(calculatedZoom);
    setPanX(dimensions.width / 2);
    // Increased panY to 350-400 to give generous top breathing room and prevent the main card from touching the top limit
    setPanY(Math.max(340, Math.round(400 * timelineScale)));
  };

  // Center once dimensions and steps are ready
  useEffect(() => {
    if (dimensions.width > 0 && dimensions.height > 0) {
      handleRecenter();
    }
  }, [dimensions.width, dimensions.height, timelineScale]);

  // Align steps in a beautiful vertical timeline layout exactly like the user's requested layout diagram
  const initializedSteps = React.useMemo(() => {
    if (localSteps.length === 0) return [];
    
    // We will distribute steps vertically starting below the Objective card (which is centered at Y = objectiveY).
    // Let's start the first step level at Y = -60 * timelineScale.
    let currentY = -60 * timelineScale;
    
    return localSteps.map((step, idx) => {
      const parsed = parseStepDescription(step.description);
      const sub_steps = step.turismo_journey_sub_steps && step.turismo_journey_sub_steps.length > 0
        ? step.turismo_journey_sub_steps
        : parsed.sub_steps;
      const isEven = idx % 2 === 0;
      
      // Determine height of the block for this step to ensure no overlap.
      // Sub-steps are stacked vertically, spaced by subStepSpacing
      const subStepsHeight = sub_steps.length * subStepSpacing;
      const verticalBlockSize = Math.max(stepHeight, subStepsHeight);
      
      const stepY = currentY + (verticalBlockSize / 2);
      
      // Position cards on alternating sides: Left for even indices, Right for odd indices.
      const stepX = isEven ? -stepXOffset : stepXOffset;
      
      // Advance currentY for the next step level
      currentY += verticalBlockSize + gapBetweenLevels;
      
      return {
        ...step,
        position_x: stepX,
        position_y: Math.round(stepY),
      };
    });
  }, [localSteps, timelineScale, stepHeight, subStepSpacing, stepXOffset, gapBetweenLevels]);

  // Custom Pan Handler for mouse
  const handleCanvasMouseDown = (e: React.MouseEvent) => {
    if (!isOwner) return; // Prevent panning in public view
    if ((e.target as HTMLElement).closest('.node-card') || (e.target as HTMLElement).closest('.map-control-btn')) return;
    
    const startX = e.clientX;
    const startY = e.clientY;
    const initialPanX = panX;
    const initialPanY = panY;

    const handleMouseMove = (moveEvent: MouseEvent) => {
      setPanX(initialPanX + (moveEvent.clientX - startX));
      setPanY(initialPanY + (moveEvent.clientY - startY));
    };

    const handleMouseUp = () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
  };

  // Custom Touch Pan Handler for mobile
  const handleCanvasTouchStart = (e: React.TouchEvent) => {
    if (!isOwner) return; // Prevent panning in public view
    if ((e.target as HTMLElement).closest('.node-card') || (e.target as HTMLElement).closest('.map-control-btn')) return;

    const touch = e.touches[0];
    const startX = touch.clientX;
    const startY = touch.clientY;
    const initialPanX = panX;
    const initialPanY = panY;

    const handleTouchMove = (moveEvent: TouchEvent) => {
      if (moveEvent.touches.length === 1) {
        const moveTouch = moveEvent.touches[0];
        setPanX(initialPanX + (moveTouch.clientX - startX));
        setPanY(initialPanY + (moveTouch.clientY - startY));
      }
    };

    const handleTouchEnd = () => {
      window.removeEventListener('touchmove', handleTouchMove);
      window.removeEventListener('touchend', handleTouchEnd);
    };

    window.addEventListener('touchmove', handleTouchMove, { passive: true });
    window.addEventListener('touchend', handleTouchEnd);
  };

  // Custom Node Drag Handler
  const handleNodeMouseDown = (e: React.MouseEvent, stepId: string) => {
    if (!isOwner || !onUpdateStepPosition) return;
    e.stopPropagation();
    e.preventDefault();

    const startX = e.clientX;
    const startY = e.clientY;

    const currentStep = initializedSteps.find(s => s.id === stepId);
    if (!currentStep) return;

    const initialX = currentStep.position_x;
    const initialY = currentStep.position_y;

    const handleMouseMove = (moveEvent: MouseEvent) => {
      const dx = (moveEvent.clientX - startX) / zoom;
      const dy = (moveEvent.clientY - startY) / zoom;
      onUpdateStepPosition(stepId, Math.round(initialX + dx), Math.round(initialY + dy));
    };

    const handleMouseUp = () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
      if (onSavePositions) {
        onSavePositions();
      }
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
  };

  // Custom Node Touch Drag Handler for Mobile
  const handleNodeTouchStart = (e: React.TouchEvent, stepId: string) => {
    if (!isOwner || !onUpdateStepPosition) return;
    e.stopPropagation();

    const touch = e.touches[0];
    const startX = touch.clientX;
    const startY = touch.clientY;

    const currentStep = initializedSteps.find(s => s.id === stepId);
    if (!currentStep) return;

    const initialX = currentStep.position_x;
    const initialY = currentStep.position_y;

    const handleTouchMove = (moveEvent: TouchEvent) => {
      if (moveEvent.touches.length === 1) {
        const moveTouch = moveEvent.touches[0];
        const dx = (moveTouch.clientX - startX) / zoom;
        const dy = (moveTouch.clientY - startY) / zoom;
        onUpdateStepPosition(stepId, Math.round(initialX + dx), Math.round(initialY + dy));
      }
    };

    const handleTouchEnd = () => {
      window.removeEventListener('touchmove', handleTouchMove);
      window.removeEventListener('touchend', handleTouchEnd);
      if (onSavePositions) {
        onSavePositions();
      }
    };

    window.addEventListener('touchmove', handleTouchMove, { passive: true });
    window.addEventListener('touchend', handleTouchEnd);
  };

  // Zoom helpers
  const zoomIn = () => setZoom(z => Math.min(z + 0.15, 2));
  const zoomOut = () => setZoom(z => Math.max(z - 0.15, 0.25));



  // Difficulty Star Renderer
  const renderStars = (difficulty: number, scale = 1) => {
    return (
      <div className="flex gap-0.5 text-[#1d9bf0]">
        {Array.from({ length: 5 }).map((_, i) => (
          <Star
            key={i}
            size={Math.max(6, Math.round(10 * scale))}
            className={i < difficulty ? "fill-[#1d9bf0] text-[#1d9bf0]" : "text-[#343536]"}
          />
        ))}
      </div>
    );
  };

  const getDifficultyLabel = (difficulty: number) => {
    switch (difficulty) {
      case 1: return 'Muito fácil';
      case 2: return 'Fácil';
      case 3: return 'Médio';
      case 4: return 'Difícil';
      case 5: return 'Muito difícil';
      default: return 'Médio';
    }
  };

  // Compute the total height needed to show all stages dynamically without truncation
  const mapHeight = React.useMemo(() => {
    if (initializedSteps.length === 0) return 600;
    
    let maxY = 0;
    initializedSteps.forEach((step) => {
      const parsed = parseStepDescription(step.description);
      const sub_steps = step.turismo_journey_sub_steps && step.turismo_journey_sub_steps.length > 0
        ? step.turismo_journey_sub_steps
        : parsed.sub_steps;
      const stepY = step.position_y;
      maxY = Math.max(maxY, stepY + 120); // padding for card height
      
      sub_steps.forEach((sub, sIdx) => {
        const subY = stepY + (sIdx - (sub_steps.length - 1) / 2) * 110;
        maxY = Math.max(maxY, subY + 80); // padding for sub-step card height
      });
    });
    
    // With dynamic panY offset (Math.max(340, 400 * timelineScale)), calculate map height comfortably
    const dynamicPanY = Math.max(340, Math.round(400 * timelineScale));
    return Math.max(750, maxY + dynamicPanY + 120);
  }, [initializedSteps, timelineScale]);

  return (
    <div 
      className="w-full bg-[#070708] border-t-2 border-[#1c1c1e] rounded-t-sm overflow-hidden relative select-none flex flex-col transition-all duration-300"
      style={{ height: `${mapHeight}px` }}
    >
      {/* Dynamic SVG styles for connection line path flows */}
      <style>{`
        @keyframes flowDash {
          to {
            stroke-dashoffset: -20;
          }
        }
        .animated-flow-line, .animated-flow-path {
          animation: flowDash 1.2s linear infinite;
        }
      `}</style>

      {/* Top Map Header / HUD (Classic vintage style) */}
      <div className="w-full px-4 py-2 bg-[#0e0e10] border-b border-[#1c1c1e] flex flex-wrap items-center justify-between gap-3 shrink-0 z-20">
        <div className="flex items-center gap-2">
          <Globe size={13} className="text-[#1d9bf0] animate-pulse" />
          <span className="text-[9px] text-[#818384] font-black uppercase tracking-wider italic ml-1">Criado por:</span>
          <button 
            onClick={() => navigate(`/profile/${journey.user_id}`)}
            className="flex items-center gap-1.5 hover:text-white transition-all cursor-pointer text-left bg-[#131314] hover:bg-[#1a1a1b] border border-[#272729] px-2 py-0.5 rounded-sm"
          >
            <Avatar src={journey.user_avatar} className="w-3.5 h-3.5 rounded-full" />
            <span className="normal-case tracking-normal text-[10px] font-bold text-zinc-300">
              {(() => {
                const clean = (journey.user_name || 'Usuario').replace(/\s+/g, '');
                return `u/${clean.charAt(0).toUpperCase() + clean.slice(1).toLowerCase()}`;
              })()}
            </span>
          </button>
        </div>

        {/* Center: Mode Selector Tab */}
        {setActiveTab && (
          <div className="flex gap-1 bg-[#1a1a1b] p-0.5 rounded-sm border border-[#272729] my-0.5">
            <button
              onClick={() => setActiveTab('map')}
              className={`px-2.5 py-1 text-[9px] font-black uppercase tracking-widest italic rounded-sm transition-all flex items-center gap-1.5 cursor-pointer ${
                activeTab === 'map'
                  ? 'bg-[#1d9bf0] text-black shadow-lg'
                  : 'text-[#818384] hover:text-white'
              }`}
            >
              Mapa
            </button>
            <button
              onClick={() => setActiveTab('list')}
              className={`px-2.5 py-1 text-[9px] font-black uppercase tracking-widest italic rounded-sm transition-all flex items-center gap-1.5 cursor-pointer ${
                activeTab === 'list'
                  ? 'bg-[#1d9bf0] text-black shadow-lg'
                  : 'text-[#818384] hover:text-white'
              }`}
            >
              <span>☰</span> Lista
            </button>
          </div>
        )}
        
        {/* HUD Stats & Action Buttons */}
        <div className="flex items-center gap-3">
          {/* Share button */}
          {onShare && (
            <button
              onClick={onShare}
              className="px-2.5 py-1 bg-[#1a1a1b] border border-[#343536] hover:bg-[#272729] hover:border-[#1d9bf0]/40 text-white rounded-sm text-[9px] font-black uppercase tracking-widest italic transition-all active:scale-95 flex items-center gap-1.5 cursor-pointer"
            >
              <Share2 size={11} className="text-[#1d9bf0]" />
              <span>Partilhar</span>
            </button>
          )}

          {/* Owner Edit button */}
          {isOwner && onEdit && (
            <button
              onClick={onEdit}
              className="px-2.5 py-1 bg-[#1a1a1b] border border-[#343536] hover:bg-[#272729] hover:border-[#1d9bf0]/40 text-white rounded-sm text-[9px] font-black uppercase tracking-widest italic transition-all active:scale-95 flex items-center gap-1.5 cursor-pointer"
            >
              <Edit3 size={11} className="text-[#1d9bf0]" />
              <span>Editar</span>
            </button>
          )}

          <div className="text-[9px] text-[#818384] font-black uppercase tracking-wider italic flex items-center gap-1 border-l border-[#1c1c1e] pl-3">
            <span>Zoom:</span>
            <span className="text-white bg-[#171719] px-1.5 py-0.5 border border-[#272729] rounded-sm not-italic font-bold">
              {Math.round(zoom * 100)}%
            </span>
          </div>
          <div className="text-[9px] text-[#818384] font-black uppercase tracking-wider italic flex items-center gap-1">
            <span>Etapas:</span>
            <span className="text-[#1d9bf0] bg-[#221011] px-1.5 py-0.5 border border-[#1d9bf0]/20 rounded-sm not-italic font-bold">
              {initializedSteps.length}
            </span>
          </div>
        </div>
      </div>

      {/* Main Map Body wrapper with coordinate grid rulers */}
      <div className="flex-1 relative overflow-hidden flex">
        {/* Classic map edge ruler tick marks */}
        <div className="absolute top-2 left-4 right-4 pointer-events-none flex justify-between text-[7px] font-mono opacity-25 text-white z-10">
          <span>W 42° 10'</span>
          <span>W 42° 00'</span>
          <span>W 41° 50'</span>
          <span>W 41° 40'</span>
          <span>W 41° 30'</span>
        </div>
        <div className="absolute bottom-2 left-4 right-4 pointer-events-none flex justify-between text-[7px] font-mono opacity-25 text-white z-10">
          <span>E 12° 10'</span>
          <span>E 12° 20'</span>
          <span>E 12° 30'</span>
          <span>E 12° 40'</span>
          <span>E 12° 50'</span>
        </div>

        {/* Grid Pattern Background */}
        <div 
          className="absolute inset-0 pointer-events-none opacity-[0.03]" 
          style={{
            backgroundImage: 'radial-gradient(#ffffff 1px, transparent 1px)',
            backgroundSize: '24px 24px',
          }}
        />

        {/* Mindmap Canvas */}
        <div
          ref={canvasRef}
          className={`w-full h-full relative overflow-hidden ${isOwner ? 'cursor-grab active:cursor-grabbing' : 'cursor-default'}`}
          onMouseDown={handleCanvasMouseDown}
          onTouchStart={handleCanvasTouchStart}
        >
          <div
            className="absolute origin-center transition-transform duration-75"
            style={{
              transform: `translate(${panX}px, ${panY}px) scale(${zoom})`,
              left: 0,
              top: 0,
            }}
          >
            {/* SVG Connection Lines Overlay */}
            <svg className="absolute overflow-visible pointer-events-none z-0">
              <defs>
                {/* Arrow Marker for step-to-step connections */}
                <marker
                  id="arrow"
                  viewBox="0 0 10 10"
                  refX="18" // Offset from target point to not overlap card border
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1 L 10 5 L 0 9 z" fill="#1d9bf0" opacity="0.6" />
                </marker>
                
                {/* Glow filter */}
                <filter id="glow" x="-20%" y="-20%" width="140%" height="140%">
                  <feGaussianBlur stdDeviation="4" result="blur" />
                  <feComposite in="SourceGraphic" in2="blur" operator="over" />
                </filter>
              </defs>

              {isJourneyStarted && (
                <>
                  {/* Central Spine Line exactly like the vertical center layout in the image */}
                  {initializedSteps.length > 0 && (() => {
                    const lastStep = initializedSteps[initializedSteps.length - 1];
                    return (
                      <g key="central-timeline-spine">
                        {/* Glow spine background */}
                        <motion.line
                          initial={{ pathLength: 0, opacity: 0 }}
                          animate={{ pathLength: 1, opacity: 0.06 }}
                          transition={{ duration: 1, ease: "easeInOut" }}
                          x1={0}
                          y1={-165}
                          x2={0}
                          y2={lastStep.position_y}
                          stroke="#1d9bf0"
                          strokeWidth={3}
                        />
                        {/* Solid main spine line */}
                        <motion.line
                          initial={{ pathLength: 0, opacity: 0 }}
                          animate={{ pathLength: 1, opacity: 0.25 }}
                          transition={{ duration: 1, ease: "easeInOut" }}
                          x1={0}
                          y1={-165}
                          x2={0}
                          y2={lastStep.position_y}
                          stroke="#1d9bf0"
                          strokeWidth={1}
                        />
                        {/* Animated flowing line */}
                        <motion.line
                          initial={{ pathLength: 0, opacity: 0 }}
                          animate={{ pathLength: 1, opacity: 0.4 }}
                          transition={{ duration: 1.2, ease: "easeInOut" }}
                          x1={0}
                          y1={Math.round(-165 * timelineScale)}
                          x2={0}
                          y2={lastStep.position_y}
                          stroke="#1d9bf0"
                          strokeWidth={1}
                          strokeDasharray="4 4"
                          className="animated-flow-line"
                        />
                      </g>
                    );
                  })()}

                  {/* Connecting Horizontal Lines from Spine Circle (0, stepY) to Step Cards */}
                  {initializedSteps.map((step, idx) => {
                    const isEven = idx % 2 === 0;
                    const stepX = isEven ? -stepXOffset : stepXOffset;
                    const stepY = step.position_y;
                    const cardEdgeX = isEven ? stepX + (stepWidth / 2) : stepX - (stepWidth / 2); // connection edge of card

                    return (
                      <g key={`spine-to-card-${step.id}`}>
                        {/* Main horizontal connecting pipe */}
                        <motion.line
                          initial={{ pathLength: 0, opacity: 0 }}
                          animate={{ pathLength: 1, opacity: 0.3 }}
                          transition={{ delay: idx * 0.35, duration: 0.4, ease: "easeOut" }}
                          x1={0}
                          y1={stepY}
                          x2={cardEdgeX}
                          y2={stepY}
                          stroke="#1d9bf0"
                          strokeWidth={1}
                        />
                        {/* Highlight animated pulse */}
                        <motion.line
                          initial={{ pathLength: 0, opacity: 0 }}
                          animate={{ pathLength: 1, opacity: 0.4 }}
                          transition={{ delay: idx * 0.35, duration: 0.4, ease: "easeOut" }}
                          x1={0}
                          y1={stepY}
                          x2={cardEdgeX}
                          y2={stepY}
                          stroke="#1d9bf0"
                          strokeWidth={1}
                          strokeDasharray="3 3"
                          className="animated-flow-line"
                        />
                      </g>
                    );
                  })}

                  {/* Sub-step Connections (Beautiful S-Curves) */}
                  {initializedSteps.map((step, index) => {
                    const parsed = parseStepDescription(step.description);
                    const sub_steps = step.turismo_journey_sub_steps && step.turismo_journey_sub_steps.length > 0
                      ? step.turismo_journey_sub_steps
                      : parsed.sub_steps;
                    if (sub_steps.length === 0) return null;
                    const isEven = index % 2 === 0;

                    const stepY = step.position_y;
                    const stepX = isEven ? -stepXOffset : stepXOffset;
                    const subX = isEven ? -subStepXOffset : subStepXOffset;

                    // Left parent cards connect on the left edge to sub-step right edge
                    // Right parent cards connect on the right edge to sub-step left edge
                    const startX = isEven ? stepX - (stepWidth / 2) : stepX + (stepWidth / 2);
                    const endX = isEven ? subX + (subStepWidth / 2) : subX - (subStepWidth / 2);

                    return sub_steps.map((sub, sIdx) => {
                      const subY = stepY + (sIdx - (sub_steps.length - 1) / 2) * subStepSpacing;
                      
                      // S-curves using cubic Bezier: cp1 goes outward from parent, cp2 goes inward to sub-step
                      const cp1X = startX + (isEven ? -20 * timelineScale : 20 * timelineScale);
                      const cp2X = endX + (isEven ? 20 * timelineScale : -20 * timelineScale);

                      return (
                        <g key={`sub-branch-${step.id}-${sub.id}`}>
                          {/* Glow support */}
                          <motion.path
                            initial={{ pathLength: 0, opacity: 0 }}
                            animate={{ pathLength: 1, opacity: 0.06 }}
                            transition={{ delay: index * 0.35 + 0.15, duration: 0.4, ease: "easeOut" }}
                            d={`M ${startX} ${stepY} C ${cp1X} ${stepY}, ${cp2X} ${subY}, ${endX} ${subY}`}
                            fill="none"
                            stroke="#8b5cf6"
                            strokeWidth={2}
                          />
                          {/* Detailed S-Curve link */}
                          <motion.path
                            initial={{ pathLength: 0, opacity: 0 }}
                            animate={{ pathLength: 1, opacity: 0.35 }}
                            transition={{ delay: index * 0.35 + 0.15, duration: 0.4, ease: "easeOut" }}
                            d={`M ${startX} ${stepY} C ${cp1X} ${stepY}, ${cp2X} ${subY}, ${endX} ${subY}`}
                            fill="none"
                            stroke="#8b5cf6"
                            strokeWidth={1}
                            strokeDasharray="2 2"
                          />
                        </g>
                      );
                    });
                  })}
                </>
              )}
            </svg>

            {/* Central Node (The Objective - High-end Vlog Cover / Interactive Story Hub) */}
            <div
              id="central-vlog-cover-node"
              className="absolute -translate-x-1/2 -translate-y-1/2 z-20 pointer-events-auto cursor-pointer"
              style={{ left: 0, top: objectiveY }}
              onClick={(e) => {
                if (!isJourneyStarted) {
                  e.stopPropagation();
                  setIsJourneyStarted(true);
                } else {
                  setShowDescriptionModal(true);
                }
              }}
            >
              <div 
                id="central-vlog-cover-inner"
                className="bg-[#090a0d]/98 backdrop-blur-xl border border-zinc-800/80 hover:border-[#1d9bf0]/80 rounded-md overflow-hidden shadow-[0_20px_50px_rgba(0,0,0,0.9)] hover:shadow-[0_0_50px_rgba(29, 155, 240,0.3)] transition-all duration-500 flex flex-row relative group ring-1 ring-white/5"
                style={{ width: centralNodeWidth }}
              >
                {/* Vintage map corner brackets with polished colors */}
                <div className="absolute top-1.5 left-1.5 w-2.5 h-2.5 border-t-2 border-l-2 border-[#1d9bf0]/60 z-10" />
                <div className="absolute top-1.5 right-1.5 w-2.5 h-2.5 border-t-2 border-r-2 border-[#1d9bf0]/60 z-10" />
                <div className="absolute bottom-1.5 left-1.5 w-2.5 h-2.5 border-b-2 border-l-2 border-[#1d9bf0]/60 z-10" />
                <div className="absolute bottom-1.5 right-1.5 w-2.5 h-2.5 border-b-2 border-r-2 border-[#1d9bf0]/60 z-10" />

                {/* Left Side: Cover Image with Viewfinder/Recording HUD Elements */}
                {journey.media_url ? (
                  <div 
                    id="vlog-cover-image-container"
                    className="w-[42%] self-stretch relative bg-[#030303] overflow-hidden flex-shrink-0 border-r border-zinc-800/80 rounded-l-md"
                  >
                    <img
                      id="vlog-cover-image"
                      src={journey.media_url}
                      alt={journey.title}
                      className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-700 ease-out"
                      referrerPolicy="no-referrer"
                    />
                    <div className="absolute inset-0 bg-gradient-to-r from-transparent via-[#090a0d]/30 to-[#090a0d]/90" />
                    
                    {/* Blinking REC Overlay Badge */}
                    <div className="absolute top-3 left-3 bg-black/75 px-1.5 py-0.5 rounded-sm flex items-center gap-1 border border-[#1d9bf0]/20 backdrop-blur-sm z-10">
                      <span className="w-1.5 h-1.5 bg-[#1d9bf0] rounded-full animate-pulse" />
                      <span className="text-[7px] text-[#1d9bf0] font-extrabold tracking-widest uppercase">REC</span>
                    </div>

                    {/* Format Watermark */}
                    <div className="absolute bottom-3 left-3 bg-black/75 px-1 py-0.5 rounded-sm border border-zinc-700/50 backdrop-blur-sm z-10">
                      <span className="text-[6.5px] text-zinc-400 font-extrabold tracking-wider">4K UHD</span>
                    </div>
                  </div>
                ) : (
                  <div 
                    id="vlog-cover-placeholder-container"
                    className="w-[42%] self-stretch relative bg-[#131316] overflow-hidden flex items-center justify-center border-r border-zinc-800/80 flex-shrink-0 rounded-l-md"
                  >
                    <Globe className="text-[#1d9bf0]/40 animate-pulse" size={Math.max(24, Math.round(36 * timelineScale))} />
                    <div className="absolute inset-0 bg-gradient-to-r from-transparent to-[#090a0d]/80" />
                    
                    {/* Blinking REC Overlay Badge */}
                    <div className="absolute top-3 left-3 bg-black/75 px-1.5 py-0.5 rounded-sm flex items-center gap-1 border border-[#1d9bf0]/20 backdrop-blur-sm z-10">
                      <span className="w-1.5 h-1.5 bg-[#1d9bf0] rounded-full animate-pulse" />
                      <span className="text-[7px] text-[#1d9bf0] font-extrabold tracking-widest uppercase">REC</span>
                    </div>
                  </div>
                )}

                {/* Right Side: Card Content details */}
                <div id="vlog-cover-content" className="w-[58%] p-3.5 flex flex-col justify-between gap-2.5 text-left bg-gradient-to-br from-transparent to-[#0e1015]">
                  {/* Category / Sub-badge */}
                  <div className="flex items-center justify-between gap-1">
                    <span 
                      className="font-black uppercase tracking-widest text-[#1d9bf0] italic bg-[#260e0f] px-2 py-0.5 rounded-sm border border-[#1d9bf0]/30 shadow-[0_0_8px_rgba(29, 155, 240,0.2)] shrink-0"
                      style={{ fontSize: `${Math.max(6, Math.round(7.5 * timelineScale))}px` }}
                    >
                      Jornada Interativa
                    </span>
                    <span 
                      className="text-amber-500 font-black uppercase tracking-widest italic shrink-0"
                      style={{ fontSize: `${Math.max(6, Math.round(7 * timelineScale))}px` }}
                    >
                      ★ Principal
                    </span>
                  </div>

                  {/* Title & Objective/Subtitle */}
                  <div className="space-y-1">
                    <h2 
                      id="vlog-cover-title"
                      className="font-black text-white leading-tight uppercase tracking-wide group-hover:text-[#1d9bf0] transition-all duration-300"
                      style={{ fontSize: `${Math.max(10, Math.round(14 * timelineScale))}px` }}
                    >
                      {journey.title}
                    </h2>
                    {journey.objective && (
                      <p 
                        id="vlog-cover-subtitle"
                        className="text-zinc-300 font-medium italic leading-normal line-clamp-2 pl-1 border-l-2 border-zinc-700"
                        style={{ fontSize: `${Math.max(8.5, Math.round(9.5 * timelineScale))}px` }}
                      >
                        "{journey.objective}"
                      </p>
                    )}
                  </div>

                  {/* Author Byline */}
                  <div className="flex items-center gap-1.5 pt-1.5 border-t border-zinc-800/80 w-full">
                    <span className="text-zinc-500 font-bold" style={{ fontSize: `${Math.max(7.5, Math.round(8.5 * timelineScale))}px` }}>Por</span>
                    <div className="flex items-center gap-1.5 bg-[#121318] border border-zinc-800 px-2 py-0.5 rounded-sm">
                      <Avatar src={journey.user_avatar} className="w-3.5 h-3.5 rounded-full border border-zinc-700/50" />
                      <span 
                        className="font-bold text-zinc-200"
                        style={{ fontSize: `${Math.max(7.5, Math.round(8.5 * timelineScale))}px` }}
                      >
                        {(() => {
                          const clean = (journey.user_name || 'Usuario').replace(/\s+/g, '');
                          return `u/${clean.charAt(0).toUpperCase() + clean.slice(1).toLowerCase()}`;
                        })()}
                      </span>
                    </div>
                  </div>

                  {/* Dynamic Vlog Stats Grid */}
                  {(() => {
                    // Extract unique locations
                    const uniqueLocations = Array.from(new Set(
                      localSteps
                        .map(s => s.location?.trim())
                        .filter((loc): loc is string => !!loc)
                    ));
                    const locationCount = uniqueLocations.length || 1;

                    // Extract date range
                    const dates = localSteps
                      .map(s => s.step_date)
                      .filter((d): d is string => !!d);

                    let dateRangeText = "2023 — Presente";
                    if (dates.length > 0) {
                      const years = dates.map(d => {
                        const match = d.match(/\b(20\d\d|19\d\d)\b/);
                        return match ? parseInt(match[1]) : null;
                      }).filter((y): y is number => y !== null);
                      
                      if (years.length > 0) {
                        const minYear = Math.min(...years);
                        const maxYear = Math.max(...years);
                        if (minYear === maxYear) {
                          dateRangeText = `${minYear} — Presente`;
                        } else {
                          dateRangeText = `${minYear} — ${maxYear}`;
                        }
                      }
                    }

                    // Count total moments (steps + sub-steps)
                    let totalMoments = localSteps.length;
                    localSteps.forEach(s => {
                      const parsed = parseStepDescription(s.description);
                      const subSteps = s.turismo_journey_sub_steps && s.turismo_journey_sub_steps.length > 0
                        ? s.turismo_journey_sub_steps
                        : parsed.sub_steps;
                      totalMoments += subSteps.length;
                    });

                    // Count photos
                    const photoCount = localSteps.filter(s => !!s.media_url).length + (journey.media_url ? 1 : 0);

                    const statFontSize = `${Math.max(7.5, Math.round(9 * timelineScale))}px`;

                    return (
                      <div className="grid grid-cols-2 gap-x-2 gap-y-1 pt-1.5 border-t border-zinc-800/80 text-zinc-400 font-bold">
                        <div className="flex items-center gap-1">
                          <span style={{ fontSize: statFontSize }} className="text-[#1d9bf0]">📍</span>
                          <span style={{ fontSize: statFontSize }} className="text-zinc-200 truncate font-semibold">
                            {locationCount} {locationCount === 1 ? 'local' : 'locais'}
                          </span>
                        </div>
                        <div className="flex items-center gap-1">
                          <span style={{ fontSize: statFontSize }} className="text-[#1d9bf0]">📅</span>
                          <span style={{ fontSize: statFontSize }} className="text-zinc-200 truncate font-semibold">
                            {dateRangeText}
                          </span>
                        </div>
                        <div className="flex items-center gap-1">
                          <span style={{ fontSize: statFontSize }} className="text-[#1d9bf0]">📌</span>
                          <span style={{ fontSize: statFontSize }} className="text-zinc-200 truncate font-semibold">
                            {totalMoments} {totalMoments === 1 ? 'momento' : 'momentos'}
                          </span>
                        </div>
                        <div className="flex items-center gap-1">
                          <span style={{ fontSize: statFontSize }} className="text-[#1d9bf0]">📸</span>
                          <span style={{ fontSize: statFontSize }} className="text-zinc-200 truncate font-semibold">
                            {photoCount} {photoCount === 1 ? 'foto' : 'fotos'}
                          </span>
                        </div>
                      </div>
                    );
                  })()}

                  {/* Play Action Button with Elite Styling */}
                  <div className="mt-1 pt-0.5 flex gap-2 w-full">
                    <button 
                      id="view-vlog-description-btn"
                      onClick={(e) => {
                        e.stopPropagation();
                        setShowDescriptionModal(true);
                      }}
                      className="flex-1 py-2 bg-zinc-900 border border-zinc-800 hover:bg-zinc-800 hover:border-zinc-700 text-zinc-300 hover:text-white rounded-md text-center font-black uppercase tracking-widest italic transition-all duration-300 cursor-pointer flex items-center justify-center gap-1 shadow-lg"
                      style={{ fontSize: `${Math.max(7, Math.round(8 * timelineScale))}px` }}
                    >
                      <span>📖</span>
                      <span>Ver Descrição</span>
                    </button>

                    <button 
                      id="start-vlog-journey-btn"
                      onClick={(e) => {
                        e.stopPropagation();
                        setIsJourneyStarted(!isJourneyStarted);
                      }}
                      className={`flex-1 py-2 border rounded-md text-center font-black uppercase tracking-widest italic text-white transition-all duration-300 cursor-pointer flex items-center justify-center gap-1 shadow-lg ${
                        isJourneyStarted 
                          ? 'bg-zinc-900 border-zinc-800 hover:bg-zinc-800 hover:border-zinc-700 text-zinc-300' 
                          : 'bg-[#1d9bf0] border-red-600 hover:bg-[#1d9bf0] hover:border-[#1d9bf0] hover:scale-[1.02] shadow-red-600/20 shadow-md'
                      }`}
                      style={{ fontSize: `${Math.max(7, Math.round(8 * timelineScale))}px` }}
                    >
                      {isJourneyStarted ? (
                        <>
                          <span>✕</span>
                          <span>Ocultar Etapas</span>
                        </>
                      ) : (
                        <>
                          <span className="animate-pulse">▶</span>
                          <span>Começar</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* Step Nodes (The Stages - Classic & Professional cards) */}
            {isJourneyStarted && initializedSteps.map((step, index) => {
              const hasMedia = !!step.media_url;
              return (
                <motion.div
                  key={step.id}
                  initial={{ opacity: 0, scale: 0.75 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ 
                    duration: 0.5, 
                    delay: index * 0.35, 
                    ease: [0.16, 1, 0.3, 1] 
                  }}
                  className="absolute -translate-x-1/2 -translate-y-1/2 z-10 pointer-events-auto node-card"
                  style={{
                    left: step.position_x,
                    top: step.position_y,
                  }}
                >
                  <div
                    onMouseDown={(e) => handleNodeMouseDown(e, step.id)}
                    onTouchStart={(e) => handleNodeTouchStart(e, step.id)}
                    onClick={() => setSelectedStep(step)}
                    className="bg-[#0c0c0e]/95 backdrop-blur-md border border-[#18181b] hover:border-[#1d9bf0]/60 rounded-sm overflow-visible shadow-xl hover:shadow-[0_0_20px_rgba(29, 155, 240,0.12)] transition-all duration-200 hover:-translate-y-0.5 cursor-pointer group flex flex-col relative"
                    style={{ width: stepWidth }}
                  >
                    {/* Step Image Thumbnail */}
                    {hasMedia ? (
                      <div 
                        className="w-full relative bg-[#030303] overflow-hidden rounded-t-sm"
                        style={{ height: Math.round(80 * timelineScale) }}
                      >
                        <img
                          src={step.media_url}
                          alt=""
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                          referrerPolicy="no-referrer"
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-[#0c0c0e] via-[#0c0c0e]/40 to-transparent" />
                      </div>
                    ) : (
                      <div className="w-full h-1 bg-[#1d9bf0]/30 rounded-t-sm" />
                    )}

                    {/* Node Content */}
                    <div className="p-2.5 flex flex-col gap-1 text-left">
                      <span 
                        className="font-black uppercase tracking-widest text-[#1d9bf0] italic"
                        style={{ fontSize: `${Math.max(6, Math.round(7.5 * timelineScale))}px` }}
                      >
                        Etapa {String(index + 1).padStart(2, '0')}
                      </span>
                      <h3 
                        className="font-black text-white uppercase tracking-wider line-clamp-1 group-hover:text-[#1d9bf0] transition-colors leading-tight"
                        style={{ fontSize: `${Math.max(9, Math.round(11 * timelineScale))}px` }}
                      >
                        {step.title}
                      </h3>
                      
                      {/* Technical Meta info */}
                      {(step.step_date || step.location) && (
                        <div className="flex flex-col gap-1 mt-0.5 border-t border-[#1c1c1e] pt-1.5">
                          {step.step_date && (
                            <div className="flex items-center gap-1.5 text-zinc-400 font-bold">
                              <Calendar size={Math.max(6, Math.round(8 * timelineScale))} className="text-[#1d9bf0]/60 shrink-0" />
                              <span 
                                className="truncate uppercase"
                                style={{ fontSize: `${Math.max(6, Math.round(8 * timelineScale))}px` }}
                              >{step.step_date}</span>
                            </div>
                          )}
                          {step.location && (
                            <div className="flex items-center gap-1.5 text-zinc-300 font-bold">
                              <MapPin size={Math.max(6, Math.round(8 * timelineScale))} className="text-[#1d9bf0] shrink-0" />
                              <span 
                                className="truncate uppercase"
                                style={{ fontSize: `${Math.max(6, Math.round(8 * timelineScale))}px` }}
                              >{step.location}</span>
                            </div>
                          )}
                        </div>
                      )}

                      <div className="flex items-center justify-between mt-1 border-t border-[#1c1c1e] pt-1.5 shrink-0">
                        {renderStars(step.difficulty, timelineScale)}
                      </div>
                    </div>
                  </div>

                  {/* Drag Handle Indicator for Owner (Sleeker design) */}
                  {isOwner && (
                    <div className="absolute -top-1 -right-1 w-2.5 h-2.5 bg-[#1d9bf0] rounded-full opacity-0 group-hover:opacity-100 transition-opacity shadow-[0_0_8px_rgba(29, 155, 240,0.6)] z-30" />
                  )}
                </motion.div>
              );
            })}

            {/* Central Spine Node Badges (The Glowing Rings on the center timeline line) */}
            {isJourneyStarted && initializedSteps.map((step, index) => {
              const stepY = step.position_y;
              return (
                <motion.div
                  key={`spine-badge-${step.id}`}
                  initial={{ opacity: 0, scale: 0 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ 
                    duration: 0.4, 
                    delay: index * 0.35, 
                    ease: "backOut" 
                  }}
                  className="absolute -translate-x-1/2 -translate-y-1/2 z-30 pointer-events-none"
                  style={{ left: 0, top: stepY }}
                >
                  <div 
                    className="rounded-full bg-[#0a0a0d] border-2 border-[#1d9bf0] flex items-center justify-center font-black italic text-white shadow-[0_0_15px_rgba(29, 155, 240,0.45)] relative"
                    style={{
                      width: Math.round(36 * timelineScale),
                      height: Math.round(36 * timelineScale),
                      fontSize: `${Math.max(8, Math.round(10 * timelineScale))}px`
                    }}
                  >
                    {/* Ring highlight animation pulse */}
                    <div className="absolute inset-0 rounded-full border border-[#1d9bf0]/40 animate-ping opacity-60" />
                    <span>{String(index + 1).padStart(2, '0')}</span>
                  </div>
                </motion.div>
              );
            })}

            {/* Sub-step Nodes (The Stages - Interactive Mini Cards/Pills) */}
            {isJourneyStarted && initializedSteps.map((step, index) => {
              const parsed = parseStepDescription(step.description);
              const sub_steps = step.turismo_journey_sub_steps && step.turismo_journey_sub_steps.length > 0
                ? step.turismo_journey_sub_steps
                : parsed.sub_steps;
              const isEven = index % 2 === 0;
              return sub_steps.map((sub, sIdx) => {
                const subX = isEven ? -subStepXOffset : subStepXOffset;
                const subY = step.position_y + (sIdx - (sub_steps.length - 1) / 2) * subStepSpacing;
                const isDone = completedSubSteps[sub.id] ?? sub.completed;

                return (
                  <motion.div
                    key={sub.id}
                    initial={{ opacity: 0, scale: 0.75 }}
                    animate={{ opacity: 1, scale: 1 }}
                    transition={{ 
                      duration: 0.5, 
                      delay: index * 0.35 + 0.15 + (sIdx * 0.1), 
                      ease: [0.16, 1, 0.3, 1] 
                    }}
                    className="absolute -translate-x-1/2 -translate-y-1/2 z-10 pointer-events-auto node-card"
                    style={{
                      left: subX,
                      top: subY,
                    }}
                  >
                    <div
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedSubStepDetail({
                          sub,
                          stepNumber: `${index + 1}.${sIdx + 1}`,
                          stepTitle: step.title,
                          subStepsList: sub_steps,
                          currentSubIdx: sIdx,
                          parentStep: step,
                          nextStep: initializedSteps[index + 1] || null
                        });
                      }}
                      className={`bg-[#0c0c0e]/95 backdrop-blur-md border ${
                        isDone ? 'border-[#10b981]/30 hover:border-[#10b981]/60 hover:shadow-[0_0_20px_rgba(16,185,129,0.12)]' : 'border-[#18181b] hover:border-violet-500/60 hover:shadow-[0_0_20px_rgba(139,92,246,0.12)]'
                      } rounded-sm overflow-visible shadow-xl transition-all duration-200 hover:-translate-y-0.5 cursor-pointer group flex flex-col relative`}
                      style={{ width: subStepWidth }}
                    >
                      {/* Floating Premium Sub-Step Number Badge */}
                      <div 
                        className={`absolute rounded-sm bg-[#09090b] border ${
                          isDone ? 'border-[#10b981]/80 group-hover:bg-[#10b981]' : 'border-violet-500/80 group-hover:bg-[#8b5cf6]'
                        } flex items-center justify-center font-black italic text-white z-20 shadow-md transition-colors`}
                        style={{
                          top: -Math.round(11 * timelineScale),
                          left: -Math.round(11 * timelineScale),
                          width: Math.round(24 * timelineScale),
                          height: Math.round(24 * timelineScale),
                          fontSize: `${Math.max(8, Math.round(10 * timelineScale))}px`
                        }}
                      >
                        {index + 1}.{sIdx + 1}
                      </div>

                      {/* Top thin line representing stage border without image */}
                      <div className={`w-full h-1 ${isDone ? 'bg-[#10b981]/30' : 'bg-violet-500/30'} rounded-t-sm`} />

                      {/* Node Content */}
                      <div className="p-2.5 flex flex-col gap-1 text-left">
                        <span 
                          className={`font-black uppercase tracking-widest ${
                            isDone ? 'text-[#10b981]' : 'text-[#8b5cf6]'
                          } italic`}
                          style={{ fontSize: `${Math.max(6, Math.round(7.5 * timelineScale))}px` }}
                        >
                          Sub-etapa {index + 1}.{sIdx + 1}
                        </span>
                        <h3 
                          className={`font-black uppercase tracking-wider line-clamp-1 transition-colors leading-tight ${
                            isDone ? 'line-through text-zinc-500' : 'text-white group-hover:text-violet-400'
                          }`}
                          style={{ fontSize: `${Math.max(9, Math.round(11 * timelineScale))}px` }}
                        >
                          {sub.title}
                        </h3>
                        
                        {/* Technical Meta info */}
                        {(sub.step_date || sub.location) && (
                          <div className="flex flex-col gap-1 mt-0.5 border-t border-[#1c1c1e] pt-1.5 font-mono">
                            {sub.step_date && (
                              <div className="flex items-center gap-1.5 text-zinc-400 font-bold">
                                <Calendar size={Math.max(6, Math.round(8 * timelineScale))} className={isDone ? "text-[#10b981]/60 shrink-0" : "text-violet-500/60 shrink-0"} />
                                <span 
                                  className="truncate uppercase"
                                  style={{ fontSize: `${Math.max(6, Math.round(8 * timelineScale))}px` }}
                                >{sub.step_date}</span>
                              </div>
                            )}
                            {sub.location && (
                              <div className="flex items-center gap-1.5 text-zinc-300 font-bold">
                                <MapPin size={Math.max(6, Math.round(8 * timelineScale))} className={isDone ? "text-[#10b981]/80 shrink-0" : "text-violet-500 shrink-0"} />
                                <span 
                                  className="truncate uppercase"
                                  style={{ fontSize: `${Math.max(6, Math.round(8 * timelineScale))}px` }}
                                >{sub.location}</span>
                              </div>
                            )}
                          </div>
                        )}

                        {/* Interactive toggle status row */}
                        <div 
                          className="flex items-center justify-between mt-1 border-t border-[#1c1c1e] pt-1.5 shrink-0"
                          onClick={(e) => {
                            // Allow directly completing/toggling by clicking this checkbox row
                            e.stopPropagation();
                            handleToggleSubStep(step.id, sub.id);
                          }}
                        >
                          <span 
                            className={`font-bold ${isDone ? 'text-[#1d9bf0]' : 'text-zinc-500'}`}
                            style={{ fontSize: `${Math.max(6, Math.round(8 * timelineScale))}px` }}
                          >
                            {isDone ? 'CONCLUÍDO' : 'PENDENTE'}
                          </span>
                          <div className="shrink-0 transition-transform duration-200 group-hover:scale-110">
                            {isDone ? (
                              <CheckCircle size={Math.max(8, Math.round(11 * timelineScale))} className="text-[#1d9bf0] fill-emerald-400/10" />
                            ) : (
                              <Circle size={Math.max(8, Math.round(11 * timelineScale))} className="text-zinc-600 group-hover:text-violet-400" />
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                   </motion.div>
                );
              });
            })}
          </div>
        </div>

        {/* Real-time sync indicator removed */}
      </div>

      {/* Map Control Tools (Floating Bottom-Right) */}
      {isOwner && (
        <div className="absolute bottom-4 right-4 flex flex-col gap-2 z-30">
          <button
            onClick={zoomIn}
            className="w-9 h-9 bg-[#1a1a1b] border border-[#343536] hover:bg-[#272729] hover:border-[#1d9bf0]/40 text-white flex items-center justify-center rounded-sm transition-all active:scale-95 shadow-lg map-control-btn"
            title="Zoom In"
          >
            <ZoomIn size={14} />
          </button>
          <button
            onClick={zoomOut}
            className="w-9 h-9 bg-[#1a1a1b] border border-[#343536] hover:bg-[#272729] hover:border-[#1d9bf0]/40 text-white flex items-center justify-center rounded-sm transition-all active:scale-95 shadow-lg map-control-btn"
            title="Zoom Out"
          >
            <ZoomOut size={14} />
          </button>
          <button
            onClick={handleRecenter}
            className="w-9 h-9 bg-[#1a1a1b] border border-[#343536] hover:bg-[#272729] hover:border-[#1d9bf0]/40 text-[#1d9bf0] flex items-center justify-center rounded-sm transition-all active:scale-95 shadow-lg map-control-btn"
            title="Centralizar Objetivo"
          >
            <Maximize size={14} />
          </button>
        </div>
      )}

      {/* Description Modal portal */}
      {typeof document !== 'undefined' && showDescriptionModal && createPortal(
        <AnimatePresence>
          <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4" onClick={() => setShowDescriptionModal(false)}>
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              transition={{ duration: 0.2 }}
              onClick={(e) => e.stopPropagation()}
              className="bg-[#09090b] border border-[#1d9bf0] rounded-sm p-6 max-w-lg w-full relative shadow-[0_0_50px_rgba(29, 155, 240,0.15)] text-left"
            >
              {/* Vintage map frame styling */}
              <div className="absolute top-1 left-1 w-2 h-2 border-t border-l border-[#1d9bf0]/50" />
              <div className="absolute top-1 right-1 w-2 h-2 border-t border-r border-[#1d9bf0]/50" />
              <div className="absolute bottom-1 left-1 w-2 h-2 border-b border-l border-[#1d9bf0]/50" />
              <div className="absolute bottom-1 right-1 w-2 h-2 border-b border-r border-[#1d9bf0]/50" />

              <div className="flex justify-between items-start mb-4 border-b border-[#1c1c1e] pb-3">
                <div>
                  <span className="font-black uppercase tracking-widest text-[#1d9bf0] text-[9px] italic bg-[#221011] px-2.5 py-0.5 rounded-full border border-[#1d9bf0]/10">
                    Descrição da Jornada
                  </span>
                  <h3 className="text-sm font-black text-white uppercase tracking-wider mt-2.5">
                    {journey.title}
                  </h3>
                </div>
                <button
                  onClick={() => setShowDescriptionModal(false)}
                  className="p-1.5 hover:bg-zinc-800 text-zinc-400 hover:text-white rounded-sm transition-all"
                >
                  <X size={16} />
                </button>
              </div>
              
              <div className="text-xs text-zinc-300 font-medium leading-relaxed max-h-[50vh] overflow-y-auto pr-2 custom-scrollbar bg-[#030303] p-4 border border-[#141416] rounded-sm whitespace-pre-wrap italic">
                "{journey.description}"
              </div>

              <div className="flex justify-end gap-3 mt-5">
                <button
                  onClick={() => setShowDescriptionModal(false)}
                  className="px-4 py-2 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 hover:text-white text-[10px] font-black uppercase tracking-widest italic rounded-sm transition-all active:scale-95 shadow-md border border-transparent"
                >
                  Fechar
                </button>
                {!isJourneyStarted && (
                  <button
                    onClick={() => {
                      setIsJourneyStarted(true);
                      setShowDescriptionModal(false);
                    }}
                    className="px-4 py-2 bg-[#1d9bf0] hover:bg-[#ef4444] text-black text-[10px] font-black uppercase tracking-widest italic rounded-sm transition-all active:scale-95 shadow-md border border-transparent flex items-center gap-1.5"
                  >
                    <span>Começar Jornada</span>
                    <span>▶</span>
                  </button>
                )}
              </div>
            </motion.div>
          </div>
        </AnimatePresence>,
        document.body
      )}

      {/* Interactive step drawer/modal overlay (Rendered outside the map container via portal) */}
      {typeof document !== 'undefined' && createPortal(
        <AnimatePresence>
          {selectedStep && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
              onClick={() => setSelectedStep(null)}
            >
              <motion.div
                initial={{ scale: 0.92, y: 24, opacity: 0 }}
                animate={{ scale: 1, y: 0, opacity: 1 }}
                exit={{ scale: 0.92, y: 24, opacity: 0 }}
                transition={{ type: "spring", stiffness: 380, damping: 28, mass: 0.9 }}
                onClick={(e) => e.stopPropagation()}
                className="bg-[#111112] border border-[#343536] rounded-sm max-w-2xl w-full h-[85vh] max-h-[680px] min-h-[480px] overflow-hidden text-left shadow-2xl flex flex-col my-8"
              >
                {/* Header */}
                <div className="p-4 border-b border-[#343536] flex items-center justify-between bg-[#1a1a1b] shrink-0">
                  {(() => {
                    const stepIndex = initializedSteps.findIndex(s => s.id === selectedStep.id);
                    const stepNum = stepIndex !== -1 ? stepIndex + 1 : 1;
                    return (
                      <span className="text-[10px] font-black uppercase tracking-widest text-[#1d9bf0] italic">
                        ETAPA {String(stepNum).padStart(2, '0')} / {String(initializedSteps.length).padStart(2, '0')}
                      </span>
                    );
                  })()}
                  <button
                    onClick={() => {
                      setSelectedStep(null);
                      setShowSubStepPrompt(false);
                    }}
                    className="p-1.5 hover:bg-[#272729] text-[#818384] hover:text-white rounded-sm transition-colors"
                  >
                    <X size={14} />
                  </button>
                </div>

                {showSubStepPrompt ? (
                  /* Wizard-style Sub-step view choice */
                  <div className="flex-1 p-8 space-y-6 bg-[#0a0a0b] text-white flex flex-col justify-center items-center text-center overflow-y-auto custom-scrollbar">
                    <div className="w-16 h-16 rounded-full bg-[#221011] border border-[#1d9bf0]/20 flex items-center justify-center text-[#1d9bf0] animate-pulse shrink-0">
                      <Info size={28} />
                    </div>

                    <div className="space-y-2">
                      <span className="text-[9px] font-black uppercase tracking-widest text-[#1d9bf0] italic">
                        Sub-linha de Tempo Disponível
                      </span>
                      <h3 className="text-base md:text-lg font-black uppercase tracking-tight text-white leading-snug max-w-md">
                        Esta etapa possui {(() => {
                          const parsed = parseStepDescription(selectedStep.description);
                          const subSteps = selectedStep.turismo_journey_sub_steps && selectedStep.turismo_journey_sub_steps.length > 0
                            ? selectedStep.turismo_journey_sub_steps
                            : parsed.sub_steps;
                          return subSteps.length;
                        })()} sub-etapas detalhadas
                      </h3>
                      <p className="text-xs text-zinc-400 max-w-sm leading-relaxed">
                        Gostaria de ver o detalhamento passo-a-passo de cada sub-etapa ou prefere saltar direto para a próxima etapa?
                      </p>
                    </div>

                    <div className="flex flex-col sm:flex-row gap-3 w-full max-w-sm pt-2 shrink-0">
                      <button
                        onClick={() => {
                          const stepIndex = initializedSteps.findIndex(s => s.id === selectedStep.id);
                          const stepNum = stepIndex !== -1 ? stepIndex + 1 : 1;
                          const parsed = parseStepDescription(selectedStep.description);
                          const subSteps = selectedStep.turismo_journey_sub_steps && selectedStep.turismo_journey_sub_steps.length > 0
                            ? selectedStep.turismo_journey_sub_steps
                            : parsed.sub_steps;
                          
                          // Open first sub-step detail
                          setSelectedSubStepDetail({
                            sub: subSteps[0],
                            stepNumber: `${stepNum}.1`,
                            stepTitle: selectedStep.title,
                            subStepsList: subSteps,
                            currentSubIdx: 0,
                            parentStep: selectedStep,
                            nextStep: initializedSteps[stepIndex + 1] || null
                          });

                          setShowSubStepPrompt(false);
                          setSelectedStep(null);
                        }}
                        className="flex-1 py-3 bg-[#1d9bf0] hover:bg-[#ef4444] text-black text-[10px] font-black uppercase tracking-widest italic rounded-sm transition-all cursor-pointer shadow-md text-center"
                      >
                        Ver Sub-etapas
                      </button>

                      <button
                        onClick={() => {
                          const stepIndex = initializedSteps.findIndex(s => s.id === selectedStep.id);
                          const hasNext = stepIndex < initializedSteps.length - 1;
                          
                          if (hasNext) {
                            setSelectedStep(initializedSteps[stepIndex + 1]);
                          } else {
                            setSelectedStep(null);
                          }
                          setShowSubStepPrompt(false);
                        }}
                        className="flex-1 py-3 bg-[#1c1c1e] hover:bg-[#272729] border border-[#272729] text-zinc-300 hover:text-white text-[10px] font-black uppercase tracking-widest italic rounded-sm transition-all cursor-pointer text-center"
                      >
                        {(() => {
                          const stepIndex = initializedSteps.findIndex(s => s.id === selectedStep.id);
                          return stepIndex < initializedSteps.length - 1 ? 'Pular Etapa' : 'Pular e Concluir';
                        })()}
                      </button>
                    </div>

                    <button
                      onClick={() => setShowSubStepPrompt(false)}
                      className="text-[9px] font-bold uppercase tracking-wider text-zinc-500 hover:text-zinc-300 transition-colors mt-2 cursor-pointer shrink-0"
                    >
                      Voltar aos Detalhes da Etapa
                    </button>
                  </div>
                ) : (
                  <>
                    {/* Body container with locked height and inner overflow scroll */}
                    <motion.div
                      key={selectedStep.id}
                      initial={{ opacity: 0, y: 12 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ type: "spring", stiffness: 350, damping: 26, mass: 0.9 }}
                      className="flex-1 overflow-y-auto custom-scrollbar text-white bg-[#0a0a0b] flex flex-col"
                    >
                      {/* Step Media */}
                      {selectedStep.media_url && (
                        <div className="w-full aspect-[21/9] relative bg-[#030303] border-b border-[#343536] shrink-0 min-h-[180px]">
                          <img
                            src={selectedStep.media_url}
                            alt={selectedStep.title}
                            className="w-full h-full object-cover"
                            referrerPolicy="no-referrer"
                          />
                        </div>
                      )}

                      {/* Content details wrapper */}
                      <div className="p-6 space-y-5 flex-1">
                      <div>
                        <h3 className="text-lg md:text-xl font-black uppercase tracking-tight text-white mb-2 leading-snug">
                          {selectedStep.title}
                        </h3>
                        
                        {/* Meta Details Grid */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3 border-y border-[#1a1a1b] py-3 text-[10px] uppercase font-black tracking-wider text-[#818384] italic">
                          {selectedStep.step_date && (
                            <div className="flex items-center gap-2">
                              <Calendar size={12} className="text-[#1d9bf0]" />
                              <span>📅 {selectedStep.step_date}</span>
                            </div>
                          )}
                          {selectedStep.location && (
                            <div className="flex items-center gap-2">
                              <MapPin size={12} className="text-[#1d9bf0]" />
                              <span>📍 {selectedStep.location}</span>
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Difficulty Indicator */}
                      <div className="bg-[#1a1a1b] p-3 rounded-sm border border-[#272729] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                        <span className="text-[10px] font-black uppercase tracking-widest text-[#818384] italic">Dificuldade</span>
                        <div className="flex items-center gap-2">
                          {renderStars(selectedStep.difficulty)}
                          <span className="text-[9px] text-white font-black uppercase tracking-widest italic bg-[#272729] px-2 py-0.5 rounded-sm">
                            {getDifficultyLabel(selectedStep.difficulty)}
                          </span>
                        </div>
                      </div>

                      {/* Description & Sub-steps */}
                      {(() => {
                        const parsed = parseStepDescription(selectedStep.description);
                        const stepIndex = initializedSteps.findIndex(s => s.id === selectedStep.id);
                        const stepNum = stepIndex !== -1 ? stepIndex + 1 : 1;
                        
                        const totalSubSteps = parsed.sub_steps.length;
                        const completedCount = parsed.sub_steps.filter(sub => completedSubSteps[sub.id] ?? sub.completed).length;
                        const percent = totalSubSteps > 0 ? Math.round((completedCount / totalSubSteps) * 100) : 0;

                        return (
                          <>
                            {/* Main Description text */}
                            {parsed.text && (
                              <div className="space-y-1.5">
                                <span className="text-[10px] font-black uppercase tracking-widest text-[#818384] italic">Experiência / Relato</span>
                                <p className="text-xs text-zinc-300 leading-relaxed font-medium bg-[#111112] p-4 rounded-sm border border-[#1a1a1b] whitespace-pre-wrap italic">
                                  {parsed.text}
                                </p>
                              </div>
                            )}
                          </>
                        );
                      })()}

                      {/* Relations list */}
                      {selectedStep.connections && selectedStep.connections.length > 0 && (
                        <div className="space-y-2 pt-2 border-t border-[#1a1a1b]">
                          <span className="text-[10px] font-black uppercase tracking-widest text-[#818384] italic">Próximas etapas conectadas</span>
                          <div className="flex flex-wrap gap-2">
                            {selectedStep.connections.map(targetId => {
                              const target = initializedSteps.find(s => s.id === targetId);
                              if (!target) return null;
                              return (
                                <div
                                  key={targetId}
                                  onClick={() => setSelectedStep(target)}
                                  className="text-[9px] font-black uppercase tracking-widest italic bg-[#221011] border border-[#1d9bf0]/20 hover:border-[#1d9bf0]/60 text-white px-2.5 py-1.5 rounded-sm flex items-center gap-1.5 cursor-pointer transition-colors"
                                >
                                  <span>{target.title}</span>
                                  <ChevronRight size={10} className="text-[#1d9bf0]" />
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                    </motion.div>

                    {/* Footer Navigation Bar */}
                    {(() => {
                      const stepIndex = initializedSteps.findIndex(s => s.id === selectedStep.id);
                      const hasPrev = stepIndex > 0;
                      const hasNext = stepIndex < initializedSteps.length - 1;
                      
                      const parsed = parseStepDescription(selectedStep.description);
                      const subSteps = selectedStep.turismo_journey_sub_steps && selectedStep.turismo_journey_sub_steps.length > 0
                        ? selectedStep.turismo_journey_sub_steps
                        : parsed.sub_steps;
                      const hasSubSteps = subSteps && subSteps.length > 0;

                      return (
                        <div className="p-4 bg-[#1a1a1b] border-t border-[#343536] flex items-center justify-between gap-3 shrink-0">
                          {/* Left Side: Recuar button */}
                          {hasPrev ? (
                            <button
                              onClick={() => {
                                setSelectedStep(initializedSteps[stepIndex - 1]);
                                setShowSubStepPrompt(false);
                              }}
                              className="flex items-center gap-1.5 px-4 py-2 bg-[#1c1c1e] hover:bg-[#272729] border border-[#272729] text-zinc-300 hover:text-white text-[10px] font-black uppercase tracking-widest italic rounded-sm transition-all cursor-pointer"
                            >
                              <ChevronLeft size={12} />
                              <span>Recuar</span>
                            </button>
                          ) : (
                            <div />
                          )}

                          {/* Right Side: Avançar or Concluir button */}
                          {hasNext ? (
                            <button
                              onClick={() => {
                                if (hasSubSteps) {
                                  setShowSubStepPrompt(true);
                                } else {
                                  setSelectedStep(initializedSteps[stepIndex + 1]);
                                }
                              }}
                              className="flex items-center gap-1.5 px-5 py-2 bg-[#1d9bf0] hover:bg-[#ef4444] text-black text-[10px] font-black uppercase tracking-widest italic rounded-sm transition-all cursor-pointer shadow-md"
                            >
                              <span>Avançar para Etapa {stepIndex + 2}</span>
                              <ChevronRight size={12} />
                            </button>
                          ) : (
                            <button
                              onClick={() => {
                                if (hasSubSteps) {
                                  setShowSubStepPrompt(true);
                                } else {
                                  setSelectedStep(null);
                                }
                              }}
                              className="flex items-center gap-1.5 px-5 py-2 bg-[#1d9bf0] hover:bg-[#ef4444] text-black text-[10px] font-black uppercase tracking-widest italic rounded-sm transition-all cursor-pointer shadow-md"
                            >
                              <span>Concluir</span>
                              <Check size={12} />
                            </button>
                          )}
                        </div>
                      );
                    })()}
                  </>
                )}
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>,
        document.body
      )}

      {/* Sub-step Detail Modal Portal */}
      {typeof document !== 'undefined' && createPortal(
        <AnimatePresence>
          {selectedSubStepDetail && (
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="fixed inset-0 bg-black/85 backdrop-blur-sm z-[100] flex items-center justify-center p-4"
              onClick={() => setSelectedSubStepDetail(null)}
            >
              <motion.div 
                initial={{ scale: 0.92, y: 24, opacity: 0 }}
                animate={{ scale: 1, y: 0, opacity: 1 }}
                exit={{ scale: 0.92, y: 24, opacity: 0 }}
                transition={{ type: "spring", stiffness: 380, damping: 28, mass: 0.9 }}
                className="bg-[#111112] border border-[#272729] rounded-sm w-full max-w-md h-[75vh] max-h-[550px] min-h-[400px] overflow-hidden relative shadow-2xl text-left flex flex-col"
                onClick={(e) => e.stopPropagation()}
              >
                {/* Header Accent Bar */}
                <div className="h-1 bg-[#1d9bf0] w-full shrink-0" />

                {/* Scrollable Content Body */}
                <div className="flex-1 overflow-y-auto custom-scrollbar">
                  <motion.div
                    key={selectedSubStepDetail.stepNumber}
                    initial={{ opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ type: "spring", stiffness: 350, damping: 26, mass: 0.9 }}
                    className="p-6 space-y-5"
                  >
              {/* Top Row with ID badge and Close Button */}
              <div className="flex items-center justify-between">
                <span className="text-[9px] font-black uppercase tracking-widest italic bg-[#221011] text-[#1d9bf0] px-2 py-0.5 rounded-sm border border-[#1d9bf0]/20">
                  Sub-etapa {selectedSubStepDetail.stepNumber}
                </span>
                <button
                  onClick={() => setSelectedSubStepDetail(null)}
                  className="p-1 text-zinc-500 hover:text-white bg-[#1a1a1b] border border-[#272729] rounded-sm transition-colors cursor-pointer flex items-center justify-center"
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
                <span className="text-[8px] font-black uppercase tracking-widest text-[#1d9bf0] italic">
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
                    <span className="inline-flex items-center gap-1 text-[8px] font-black uppercase tracking-widest italic bg-[#221011] text-amber-500 border border-amber-500/20 px-1.5 py-0.5 rounded-sm">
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
                    Prazo / Data
                  </span>
                  <p className="text-xs font-bold text-white uppercase">
                    {selectedSubStepDetail.sub.step_date || 'Sem Data'}
                  </p>
                </div>
                <div className="space-y-1">
                  <span className="text-[8px] font-black uppercase tracking-widest text-zinc-500 italic block">
                    Localização
                  </span>
                  <p className="text-xs font-bold text-white uppercase">
                    {selectedSubStepDetail.sub.location || 'Sem Localização'}
                  </p>
                </div>
              </div>
            </motion.div>
          </div>

          {/* Action Button Navigation Footer */}
            <div className="p-4 bg-[#1a1a1b] border-t border-[#272729] flex items-center justify-between gap-3 shrink-0">
              {selectedSubStepDetail.subStepsList && typeof selectedSubStepDetail.currentSubIdx === 'number' ? (
                <>
                  {/* Recuar Button */}
                  <button
                    onClick={() => {
                      const list = selectedSubStepDetail.subStepsList!;
                      const idx = selectedSubStepDetail.currentSubIdx!;
                      const parent = selectedSubStepDetail.parentStep!;
                      const next = selectedSubStepDetail.nextStep;
                      
                      if (idx > 0) {
                        const prevIdx = idx - 1;
                        const parentIndex = initializedSteps.findIndex(s => s.id === parent.id);
                        const parentNum = parentIndex !== -1 ? parentIndex + 1 : 1;
                        setSelectedSubStepDetail({
                          sub: list[prevIdx],
                          stepNumber: `${parentNum}.${prevIdx + 1}`,
                          stepTitle: parent.title,
                          subStepsList: list,
                          currentSubIdx: prevIdx,
                          parentStep: parent,
                          nextStep: next
                        });
                      } else {
                        // Go back to parent step details modal
                        setSelectedSubStepDetail(null);
                        setSelectedStep(parent);
                      }
                    }}
                    className="flex-1 py-2 bg-[#1a1a1b] hover:bg-[#272729] border border-[#272729] text-white text-[10px] font-black uppercase tracking-widest italic rounded-sm transition-all cursor-pointer text-center flex items-center justify-center gap-1"
                  >
                    <ChevronLeft size={10} />
                    <span>{selectedSubStepDetail.currentSubIdx === 0 ? 'Voltar à Etapa' : 'Recuar'}</span>
                  </button>

                  {/* Avançar Button */}
                  <button
                    onClick={() => {
                      const list = selectedSubStepDetail.subStepsList!;
                      const idx = selectedSubStepDetail.currentSubIdx!;
                      const parent = selectedSubStepDetail.parentStep!;
                      const next = selectedSubStepDetail.nextStep;
                      
                      if (idx < list.length - 1) {
                        const nextIdx = idx + 1;
                        const parentIndex = initializedSteps.findIndex(s => s.id === parent.id);
                        const parentNum = parentIndex !== -1 ? parentIndex + 1 : 1;
                        setSelectedSubStepDetail({
                          sub: list[nextIdx],
                          stepNumber: `${parentNum}.${nextIdx + 1}`,
                          stepTitle: parent.title,
                          subStepsList: list,
                          currentSubIdx: nextIdx,
                          parentStep: parent,
                          nextStep: next
                        });
                      } else {
                        // Last sub-step finished, go to next step's detail modal
                        setSelectedSubStepDetail(null);
                        if (next) {
                          setSelectedStep(next);
                        }
                      }
                    }}
                    className="flex-1 py-2 bg-[#1d9bf0] hover:bg-[#ef4444] text-black text-[10px] font-black uppercase tracking-widest italic rounded-sm transition-all cursor-pointer text-center flex items-center justify-center gap-1 shadow-md"
                  >
                    <span>
                      {selectedSubStepDetail.currentSubIdx === selectedSubStepDetail.subStepsList.length - 1 
                        ? (selectedSubStepDetail.nextStep ? 'Próxima Etapa' : 'Concluir') 
                        : 'Avançar'}
                    </span>
                    <ChevronRight size={10} />
                  </button>
                </>
              ) : (
                // Fallback to single Close button if opened without list context
                <button
                  onClick={() => setSelectedSubStepDetail(null)}
                  className="w-full py-2 bg-[#1a1a1b] hover:bg-[#272729] border border-[#272729] text-white text-[10px] font-black uppercase tracking-widest italic rounded-sm transition-all cursor-pointer text-center"
                >
                  Fechar Detalhes
                </button>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  )}
    </div>
  );
}
