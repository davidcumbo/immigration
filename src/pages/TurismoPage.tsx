import React from 'react';
import { useLanguage } from '../lib/LanguageContext';
import { TurismoStories } from '../components/TurismoStories';
import { TurismoJourneyList } from '../components/TurismoJourneyList';
import { MapPin, Globe, Camera, ArrowLeft, Plus } from 'lucide-react';
import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { TurismoJourney } from '../types/turismo';

export function TurismoPage() {
  const { t } = useLanguage();
  const [isPosting, setIsPosting] = React.useState(false);
  const [activeTab, setActiveTab] = React.useState<'journeys' | 'stories'>('journeys');
  const [hasActiveJourney, setHasActiveJourney] = React.useState(false);
  const [activeJourney, setActiveJourney] = React.useState<TurismoJourney | null>(null);

  return (
    <div className="min-h-screen bg-[#0a0a0b] pb-32">
      {/* Header - Styled like CommunityPage */}
      <div className="max-w-7xl mx-auto px-4 relative z-10">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 mb-12 py-8 border-b border-[#343536]">
          <div className="flex items-center gap-6">
            {hasActiveJourney ? (
              <button
                onClick={() => {
                  setActiveJourney(null);
                  setHasActiveJourney(false);
                }}
                className="w-16 h-16 bg-[#1d9bf0]/10 rounded-sm flex items-center justify-center border border-[#1d9bf0]/20 text-[#1d9bf0] cursor-pointer hover:bg-[#1d9bf0]/20 transition-all"
              >
                <ArrowLeft size={32} />
              </button>
            ) : (
              <div className="w-16 h-16 bg-[#1d9bf0]/10 rounded-sm flex items-center justify-center border border-[#1d9bf0]/20">
                <Globe size={32} className="text-[#1d9bf0]" />
              </div>
            )}
            <div>
              <h1 className="text-[15px] font-black uppercase tracking-widest text-white mb-2 italic">
                {t('turismo')}
              </h1>
              <p className="text-[#818384] text-[10px] font-black uppercase tracking-widest italic leading-relaxed">
                Turismo & Experiências Interativas
              </p>
            </div>
          </div>

          <div className="flex items-center gap-4 flex-wrap w-full md:w-auto">
            {/* Top level tabs */}
            {!hasActiveJourney && (
              <div className="flex gap-1.5 bg-[#1a1a1b] p-1.5 border border-[#343536] rounded-sm shrink-0 w-full md:w-[320px]">
                <button
                  onClick={() => setActiveTab('journeys')}
                  className={`flex-1 py-2 text-[10px] font-black uppercase tracking-widest italic rounded-sm transition-all flex items-center justify-center gap-1 ${
                    activeTab === 'journeys'
                      ? 'bg-[#1d9bf0] text-black shadow-md'
                      : 'text-[#818384] hover:text-white bg-transparent'
                  }`}
                >
                  Jornadas
                </button>
                <button
                  onClick={() => setActiveTab('stories')}
                  className={`flex-1 py-2 text-[10px] font-black uppercase tracking-widest italic rounded-sm transition-all flex items-center justify-center gap-1 ${
                    activeTab === 'stories'
                      ? 'bg-[#1d9bf0] text-black shadow-md'
                      : 'text-[#818384] hover:text-white bg-transparent'
                  }`}
                >
                  Histórias
                </button>
              </div>
            )}

            {/* Posting button for stories */}
            {activeTab === 'stories' && (
              <button 
                onClick={async () => {
                  setIsPosting(true);
                }}
                className="px-6 py-4 bg-milk text-slate-900 font-black uppercase tracking-widest text-[10px] rounded-sm hover:opacity-90 transition-all shadow-lg italic flex items-center gap-3"
              >
                <Plus size={18} /> Novo Post
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-4 md:px-8">
        <div className="pt-6 pb-12">
          {activeTab === 'stories' ? (
            <TurismoStories 
              isPostingExternal={isPosting} 
              onClosePosting={() => setIsPosting(false)} 
            />
          ) : (
            <TurismoJourneyList 
              onActiveJourneyChange={setHasActiveJourney} 
              activeJourney={activeJourney}
              setActiveJourney={setActiveJourney}
            />
          )}
        </div>
      </div>
    </div>
  );
}

