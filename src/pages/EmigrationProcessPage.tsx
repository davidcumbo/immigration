import React from 'react';
import { MapPin, CheckCircle, ArrowRight, FileText, UserCheck, Plane, Home, Briefcase, ShieldCheck } from 'lucide-react';
import { motion } from 'motion/react';
import { useLanguage } from '../lib/LanguageContext';

export function EmigrationProcessPage() {
  const { t } = useLanguage();

  const STEPS = [
    { 
      id: 1, 
      title: t('eligibilityCheck'), 
      desc: t('eligibilityCheckDesc'),
      icon: UserCheck,
      status: 'completed'
    },
    { 
      id: 2, 
      title: t('documentation'), 
      desc: t('documentationDesc'),
      icon: FileText,
      status: 'current'
    },
    { 
      id: 3, 
      title: t('visaApplication'), 
      desc: t('visaApplicationDesc'),
      icon: ShieldCheck,
      status: 'upcoming'
    },
    { 
      id: 4, 
      title: t('preDeparture'), 
      desc: t('preDepartureDesc'),
      icon: Plane,
      status: 'upcoming'
    },
    { 
      id: 5, 
      title: t('arrivalSettlement'), 
      desc: t('arrivalSettlementDesc'),
      icon: Home,
      status: 'upcoming'
    },
  ];

  return (
    <div className="p-6 md:p-10 pb-20 bg-[#0a0a0b] min-h-screen text-white">
      {/* Header - Styled like CommunityPage */}
      <div className="max-w-7xl mx-auto mb-12">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 py-8 border-b border-[#343536]">
          <div className="flex items-center gap-6">
            <div className="w-16 h-16 bg-[#1d9bf0]/10 rounded-sm flex items-center justify-center border border-[#1d9bf0]/20">
              <Plane size={32} className="text-[#1d9bf0]" />
            </div>
            <div>
              <h1 className="text-[15px] font-black uppercase tracking-widest text-white mb-2 italic">
                {t('emigrationProcess')}
              </h1>
              <p className="text-[#818384] text-[10px] font-black uppercase tracking-widest italic leading-relaxed">
                {t('roadmapRelocation')}
              </p>
            </div>
          </div>
        </div>
      </div>

      <div className="max-w-4xl mx-auto">
        <div className="relative">
          {/* Vertical Line */}
          <div className="absolute left-8 top-0 bottom-0 w-0.5 bg-white/10 hidden md:block" />

          <div className="space-y-12">
            {STEPS.map((step, index) => (
              <motion.div
                key={step.id}
                initial={{ opacity: 0, x: -20 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: index * 0.1 }}
                className="relative flex flex-col md:flex-row gap-8"
              >
                {/* Step Marker */}
                <div className={cn(
                  "w-16 h-16 rounded-md flex items-center justify-center shrink-0 z-10",
                  step.status === 'completed' ? "bg-white text-black" : 
                  step.status === 'current' ? "bg-white/20 text-white" : "bg-white/5 text-muted-foreground"
                )}>
                  <step.icon size={28} />
                </div>

                {/* Content Card */}
                <div className={cn(
                  "flex-1 p-8 rounded-md border transition-all",
                  step.status === 'current' ? "bg-white/10 border-white/20" : "bg-white/5 border-white/10"
                )}>
                  <div className="flex items-center justify-between mb-4">
                    <div className="flex items-center gap-3">
                      <span className="text-[10px] uppercase tracking-widest font-bold text-white">{t('step')} {step.id}</span>
                      {step.status === 'completed' && <CheckCircle size={16} className="text-white" />}
                    </div>
                    {step.status === 'current' && (
                      <span className="px-3 py-1 bg-white/10 text-white rounded-md text-[10px] font-bold uppercase tracking-widest border border-white/20 animate-pulse">
                        {t('inProgress')}
                      </span>
                    )}
                  </div>
                  <h3 className="text-2xl font-bold mb-3">{step.title}</h3>
                  <p className="text-muted-foreground leading-relaxed mb-8">{step.desc}</p>
                  
                  <div className="flex flex-wrap gap-3">
                    <button className="px-6 py-2.5 bg-white/10 border border-white/10 rounded-md text-xs font-bold uppercase tracking-widest hover:bg-white/5 transition-colors">
                      {t('viewChecklist')}
                    </button>
                    <button className="px-6 py-2.5 bg-white/5 hover:bg-white/10 rounded-md text-xs font-bold uppercase tracking-widest transition-colors">
                      {t('findSpecialists')}
                    </button>
                  </div>
                </div>
              </motion.div>
            ))}
          </div>
        </div>

        <div className="mt-20 p-10 bg-white text-black rounded-md flex flex-col md:flex-row items-center justify-between gap-10">
          <div>
            <h2 className="text-3xl font-bold mb-2">{t('needPersonalizedRoadmap')}</h2>
            <p className="font-medium opacity-80">{t('aiRoadmapDesc')}</p>
          </div>
          <button className="px-10 py-5 bg-black text-white font-bold rounded-md hover:bg-black/90 transition-all flex items-center gap-3 group">
            {t('generateMyPlan')} <ArrowRight size={20} className="group-hover:translate-x-1 transition-transform" />
          </button>
        </div>
      </div>
    </div>
  );
}

function cn(...inputs: any[]) {
  return inputs.filter(Boolean).join(' ');
}
