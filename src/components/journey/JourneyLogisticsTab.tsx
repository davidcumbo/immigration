import React from 'react';
import { motion } from 'framer-motion';
import { Briefcase, AlertCircle, Plus, Check, MapPin, Shield } from 'lucide-react';
import { cn } from '../../lib/utils';

interface JourneyLogisticsTabProps {
  packingList: any[];
  handleAddPackingItem: () => void;
  handleTogglePackingItem: (item: any) => Promise<void>;
  arrivalChecklist: any[];
  handleAddArrivalStep: () => void;
  handleToggleArrivalStep: (step: any) => Promise<void>;
  emergencyContacts: any[];
  handleAddEmergencyContact: () => void;
  setActiveGuide: (guide: string | null) => void;
  t: (key: string) => string;
}

export const JourneyLogisticsTab: React.FC<JourneyLogisticsTabProps> = ({
  packingList,
  handleAddPackingItem,
  handleTogglePackingItem,
  arrivalChecklist,
  handleAddArrivalStep,
  handleToggleArrivalStep,
  emergencyContacts,
  handleAddEmergencyContact,
  setActiveGuide,
  t
}) => {
  return (
    <motion.div 
      key="logistics"
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -20 }}
      className="grid grid-cols-1 lg:grid-cols-2 gap-8"
    >
      {/* Packing List */}
      <section className="bg-[#1a1a1b] border border-[#343536] rounded-sm p-6 shadow-xl shadow-black/30">
        <div className="flex items-center justify-between mb-8">
          <h3 className="text-xs font-black flex items-center gap-3 uppercase tracking-widest text-white italic">
            <Briefcase size={16} className="text-[#1d9bf0]" /> {t('packingList')}
            <button onClick={() => setActiveGuide('logistics')} className="text-[#818384] hover:text-white transition-colors">
              <AlertCircle size={12} />
            </button>
          </h3>
          <button 
            onClick={handleAddPackingItem}
            className="p-2 bg-[#030303] border border-[#343536] text-white rounded-sm hover:opacity-85 transition-all shadow-md transform active:scale-95"
          >
            <Plus size={14} />
          </button>
        </div>
        <div className="space-y-3">
          {packingList.map((item) => (
            <div 
              key={item.id} 
              onClick={() => handleTogglePackingItem(item)}
              className={cn(
                "flex items-center justify-between p-4 rounded-sm border cursor-pointer transition-all group",
                item.is_packed 
                  ? "bg-[#030303]/30 border-[#343536] opacity-35" 
                  : "bg-[#030303]/20 border-[#343536] hover:bg-[#030303]/40 hover:border-[#1d9bf0]/40"
              )}
            >
              <div className="flex items-center gap-4">
                <div className={cn(
                  "w-5 h-5 rounded-sm flex items-center justify-center transition-all border",
                  item.is_packed ? "bg-[#1d9bf0] border-[#1d9bf0] text-black" : "bg-[#030303] border-[#343536] text-transparent group-hover:border-[#1d9bf0]/50"
                )}>
                  <Check size={12} className={item.is_packed ? "opacity-100" : "opacity-0"} />
                </div>
                <div>
                  <p className={cn("text-xs font-black uppercase tracking-widest text-white transition-all italic", item.is_packed && "line-through text-[#818384]")}>{item.item}</p>
                  <p className="text-[9px] text-[#818384] uppercase tracking-widest font-black mt-0.5 italic">{item.category}</p>
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Arrival Checklist */}
      <section className="bg-[#1a1a1b] border border-[#343536] rounded-sm p-6 shadow-xl shadow-black/30">
        <div className="flex items-center justify-between mb-8">
          <h3 className="text-xs font-black flex items-center gap-3 uppercase tracking-widest text-white italic">
            <MapPin size={16} className="text-[#1d9bf0]" /> {t('arrivalChecklist')}
            <button onClick={() => setActiveGuide('logistics')} className="text-[#818384] hover:text-white transition-colors">
              <AlertCircle size={12} />
            </button>
          </h3>
          <button 
            onClick={handleAddArrivalStep}
            className="p-2 bg-[#030303] border border-[#343536] text-white rounded-sm hover:opacity-85 transition-all shadow-md transform active:scale-95"
          >
            <Plus size={14} />
          </button>
        </div>
        <div className="space-y-3">
          {arrivalChecklist.map((step) => (
            <div 
              key={step.id} 
              onClick={() => handleToggleArrivalStep(step)}
              className={cn(
                "flex items-center justify-between p-4 rounded-sm border cursor-pointer transition-all group",
                step.is_completed 
                  ? "bg-[#030303]/30 border-[#343536] opacity-35" 
                  : "bg-[#030303]/20 border-[#343536] hover:bg-[#030303]/40 hover:border-[#1d9bf0]/40"
              )}
            >
              <div className="flex items-center gap-4">
                <div className={cn(
                  "w-5 h-5 rounded-sm flex items-center justify-center transition-all border",
                  step.is_completed ? "bg-[#1d9bf0] border-[#1d9bf0] text-black" : "bg-[#030303] border-[#343536] text-transparent group-hover:border-[#1d9bf0]/50"
                )}>
                  <Check size={12} className={step.is_completed ? "opacity-100" : "opacity-0"} />
                </div>
                <p className={cn("text-xs font-black uppercase tracking-widest text-white transition-all italic", step.is_completed && "line-through text-[#818384]")}>{step.step}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Emergency Contacts */}
      <section className="bg-[#1a1a1b] border border-[#343536] rounded-sm p-6 lg:col-span-2 shadow-xl shadow-black/30">
        <div className="flex items-center justify-between mb-8">
          <h3 className="text-xs font-black flex items-center gap-3 uppercase tracking-widest text-white italic">
            <Shield size={16} className="text-[#1d9bf0]" /> {t('emergencyContacts')}
            <button onClick={() => setActiveGuide('logistics')} className="text-[#818384] hover:text-white transition-colors">
              <AlertCircle size={12} />
            </button>
          </h3>
          <button 
            onClick={handleAddEmergencyContact}
            className="p-2 bg-[#030303] border border-[#343536] text-white rounded-sm hover:opacity-85 transition-all shadow-md transform active:scale-95"
          >
            <Plus size={14} />
          </button>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
          {emergencyContacts.map((contact) => (
            <div key={contact.id} className="bg-[#030303] border border-[#343536] rounded-sm p-5 shadow-inner hover:border-[#1d9bf0]/40 transition-all group">
              <p className="text-[9px] text-[#818384] uppercase tracking-widest font-black mb-2 border-b border-[#343536]/60 pb-2 group-hover:text-[#1d9bf0] transition-colors italic">{contact.type}</p>
              <p className="font-black text-xs text-white uppercase italic tracking-wider">{contact.name}</p>
              <p className="text-[#1d9bf0] font-mono text-sm mt-3 font-black tracking-widest italic">{contact.phone}</p>
            </div>
          ))}
        </div>
      </section>
    </motion.div>
  );
};
