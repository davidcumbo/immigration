import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { MessageCircle, Share2, Bookmark, CheckCircle2, AlertCircle, Calendar, MapPin, Compass, ArrowRight } from 'lucide-react';
import { Avatar } from './Avatar';
import { motion, AnimatePresence } from 'motion/react';
import { cn } from '../lib/utils';
import { supabase } from '../lib/supabase';
import { useNavigate } from 'react-router-dom';
import { useLanguage } from '../lib/LanguageContext';
import { ShareMenu } from './ShareMenu';

interface TurismoJourneyFeedCardProps {
  journey: {
    id: string;
    type: string;
    author: {
      id: string;
      name: string;
      handle: string;
      avatar: string;
      isVerified?: boolean;
    };
    title: string;
    description?: string;
    objective?: string;
    image?: string;
    timestamp: string;
  };
  session: any;
  className?: string;
}

export function TurismoJourneyFeedCard({ journey, session, className }: TurismoJourneyFeedCardProps) {
  const navigate = useNavigate();
  const { t } = useLanguage();
  const [steps, setSteps] = useState<any[]>([]);
  const [isStamped, setIsStamped] = useState(false);
  const [stampsCount, setStampsCount] = useState(0);
  const [flyingHearts, setFlyingHearts] = useState<{ id: number; x: number; y: number; delay: number; scale: number }[]>([]);
  const [showShareMenu, setShowShareMenu] = useState(false);

  // Initialize random but stable stamp count for aesthetic consistency
  useEffect(() => {
    const hash = journey.id.split('').reduce((acc, char) => acc + char.charCodeAt(0), 0);
    setStampsCount((hash % 15) + 3);
  }, [journey.id]);

  useEffect(() => {
    const fetchSteps = async () => {
      try {
        const { data, error } = await supabase
          .from('turismo_journey_steps')
          .select('*')
          .eq('journey_id', journey.id)
          .order('created_at', { ascending: true });
        
        if (error) throw error;
        if (data) setSteps(data);
      } catch (err) {
        console.error('Error fetching steps for feed journey:', err);
      }
    };
    fetchSteps();
  }, [journey.id]);

  const handleStamp = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!isStamped) {
      // Add flying hearts animation
      const newHearts = Array.from({ length: 6 }).map((_, i) => ({
        id: Date.now() + i,
        x: Math.random() * 60 - 30,
        y: Math.random() * 40 - 20,
        delay: i * 0.1,
        scale: 0.5 + Math.random()
      }));
      setFlyingHearts(prev => [...prev, ...newHearts]);
      setTimeout(() => {
        setFlyingHearts(prev => prev.filter(h => !newHearts.find(nh => nh.id === h.id)));
      }, 1500);

      setIsStamped(true);
      setStampsCount(prev => prev + 1);
    } else {
      setIsStamped(false);
      setStampsCount(prev => Math.max(0, prev - 1));
    }
  };

  const formatTime = (timestamp: string) => {
    const date = new Date(timestamp);
    const now = new Date();
    const diffInSeconds = Math.floor((now.getTime() - date.getTime()) / 1000);

    if (diffInSeconds < 60) return t('justNow') || 'Agora mesmo';
    
    const diffInMinutes = Math.floor(diffInSeconds / 60);
    if (diffInMinutes < 60) return `${diffInMinutes}m atrás`;
    
    const diffInHours = Math.floor(diffInMinutes / 60);
    if (diffInHours < 24) return `${diffInHours}h atrás`;
    
    const diffInDays = Math.floor(diffInHours / 24);
    return `${diffInDays}d atrás`;
  };

  const handleCardClick = () => {
    navigate(`/turismo?journey=${journey.id}`);
  };

  return (
    <motion.div 
      layout
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className={cn("bg-surface border border-border rounded-sm overflow-hidden mb-4 shadow-none flex group hover:border-muted-foreground transition-colors relative", className)}
    >
      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col cursor-pointer" onClick={handleCardClick}>
        
        {/* Header Info (Reddit Style) */}
        <div className="p-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="relative">
              <div className="w-8 h-8 rounded-full overflow-hidden border border-border bg-surface-2">
                <Avatar 
                  src={journey.author.avatar} 
                  className="w-full h-full"
                  iconClassName="text-foreground"
                />
              </div>
              {journey.author.isVerified && (
                <div className="absolute -bottom-0.5 -right-0.5 bg-surface rounded-full p-0.5">
                  <CheckCircle2 className="w-3 h-3 text-accent fill-accent stroke-surface stroke-1" />
                </div>
              )}
            </div>
            <div className="flex flex-col">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="font-bold text-[13px] text-foreground hover:underline">
                  u/{(() => {
                    const clean = journey.author.name.replace(/\s+/g, '');
                    return clean.charAt(0).toUpperCase() + clean.slice(1).toLowerCase();
                  })()}
                </span>
                <span className="text-muted-foreground text-[13px]">•</span>
                <span className="text-[13px] text-muted-foreground">
                  {formatTime(journey.timestamp)}
                </span>
              </div>
            </div>
          </div>

          {/* Journey Badge */}
          <span className="px-2.5 py-1 bg-accent/10 border border-accent/25 text-accent text-[8px] font-semibold rounded-sm shadow-md">
            Jornada Interativa
          </span>
        </div>

        {/* Title */}
        <div className="px-3 pb-1">
          <h3 className="text-[18px] font-semibold text-foreground tracking-tight leading-tight hover:text-accent transition-colors">
            {journey.title}
          </h3>
        </div>

        {/* Media Thumbnail & Objective Overlay */}
        {journey.image ? (
          <div className="w-full bg-background flex items-center justify-center max-h-[350px] overflow-hidden border-y border-border/30 relative">
            <img 
              src={journey.image} 
              alt={journey.title} 
              className="w-full object-cover max-h-[350px] group-hover:scale-[1.01] transition-transform duration-500"
              referrerPolicy="no-referrer"
            />
            {journey.objective && (
              <div className="absolute inset-0 bg-gradient-to-t from-background/90 via-transparent to-transparent flex items-end p-4">
                <div className="bg-background/80 backdrop-blur-md border border-accent/40 p-2.5 rounded-sm max-w-[90%] md:max-w-[70%] shadow-[0_4px_20px_rgba(0,0,0,0.8)] text-left">
                  <span className="text-[8px] font-semibold text-accent block mb-0.5">
                    Objetivo Principal
                  </span>
                  <p className="text-[11px] font-bold text-zinc-100 leading-snug">
                    "{journey.objective}"
                  </p>
                </div>
              </div>
            )}
          </div>
        ) : (
          /* Fallback container when there is no image */
          journey.objective && (
            <div className="w-full bg-background border-y border-border/30 p-4 relative overflow-hidden flex items-center justify-center min-h-[100px]">
              <div className="absolute inset-0 opacity-[0.03] flex items-center justify-center pointer-events-none">
                <Compass className="w-32 h-32 text-foreground" />
              </div>
              <div className="bg-background/80 border border-accent/40 p-3 rounded-sm w-full max-w-xl text-center shadow-lg relative z-10">
                <span className="text-[8px] font-semibold text-accent block mb-1">
                  Objetivo Principal
                </span>
                <p className="text-[11px] font-bold text-zinc-100 leading-snug">
                  "{journey.objective}"
                </p>
              </div>
            </div>
          )
        )}

        {/* Footer Actions */}
        <div className="p-3 flex items-center justify-between border-t border-border/30 bg-[#161617]/50">
          <div className="flex items-center gap-4">
            <button 
              onClick={(e) => {
                e.stopPropagation();
                setShowShareMenu(true);
              }}
              className="flex items-center gap-1.5 p-1.5 hover:bg-surface-2 rounded-sm transition-colors text-xs font-bold text-muted-foreground hover:text-foreground"
            >
              <Share2 size={15} />
              <span className="hidden md:inline">{t('share') || 'Partilhar'}</span>
            </button>
          </div>

          <button 
            onClick={(e) => {
              e.stopPropagation();
              handleCardClick();
            }}
            className="px-4 py-2 bg-accent hover:bg-opacity-95 text-accent-foreground text-[10px] font-semibold rounded-sm transition-all flex items-center gap-1.5 shadow-md shadow-md active:scale-95"
          >
            <span>Interagir</span>
            <ArrowRight size={12} className="text-foreground group-hover:translate-x-0.5 transition-transform" />
          </button>
        </div>

      </div>

      {/* Share Menu Portal */}
      <AnimatePresence>
        {showShareMenu && createPortal(
          <ShareMenu 
            url={`${window.location.origin}/turismo?journey=${journey.id}`}
            title={journey.title}
            onClose={() => setShowShareMenu(false)}
          />,
          document.body
        )}
      </AnimatePresence>
    </motion.div>
  );
}
