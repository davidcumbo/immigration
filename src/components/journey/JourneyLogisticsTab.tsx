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
      <section className="bg-surface border border-border rounded-sm p-6 shadow-xl shadow-black/30">
        <div className="flex items-center justify-between mb-8">
          <h3 className="text-xs font-semibold flex items-center gap-3 text-foreground">
            <Briefcase size={16} className="text-accent" /> {t('packingList')}
            <button onClick={() => setActiveGuide('logistics')} className="text-muted-foreground hover:text-foreground transition-colors">
              <AlertCircle size={12} />
            </button>
          </h3>
          <button 
            onClick={handleAddPackingItem}
            className="p-2 bg-background border border-border text-foreground rounded-sm hover:opacity-85 transition-all shadow-md transform active:scale-95"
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
                  ? "bg-background/30 border-border opacity-35" 
                  : "bg-background/20 border-border hover:bg-background/40 hover:border-accent/40"
              )}
            >
              <div className="flex items-center gap-4">
                <div className={cn(
                  "w-5 h-5 rounded-sm flex items-center justify-center transition-all border",
                  item.is_packed ? "bg-accent border-accent text-accent-foreground" : "bg-background border-border text-transparent group-hover:border-accent/50"
                )}>
                  <Check size={12} className={item.is_packed ? "opacity-100" : "opacity-0"} />
                </div>
                <div>
                  <p className={cn("text-xs font-semibold text-foreground transition-all", item.is_packed && "line-through text-muted-foreground")}>{item.item}</p>
                  <p className="text-[9px] text-muted-foreground font-semibold mt-0.5">{item.category}</p>
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Arrival Checklist */}
      <section className="bg-surface border border-border rounded-sm p-6 shadow-xl shadow-black/30">
        <div className="flex items-center justify-between mb-8">
          <h3 className="text-xs font-semibold flex items-center gap-3 text-foreground">
            <MapPin size={16} className="text-accent" /> {t('arrivalChecklist')}
            <button onClick={() => setActiveGuide('logistics')} className="text-muted-foreground hover:text-foreground transition-colors">
              <AlertCircle size={12} />
            </button>
          </h3>
          <button 
            onClick={handleAddArrivalStep}
            className="p-2 bg-background border border-border text-foreground rounded-sm hover:opacity-85 transition-all shadow-md transform active:scale-95"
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
                  ? "bg-background/30 border-border opacity-35" 
                  : "bg-background/20 border-border hover:bg-background/40 hover:border-accent/40"
              )}
            >
              <div className="flex items-center gap-4">
                <div className={cn(
                  "w-5 h-5 rounded-sm flex items-center justify-center transition-all border",
                  step.is_completed ? "bg-accent border-accent text-accent-foreground" : "bg-background border-border text-transparent group-hover:border-accent/50"
                )}>
                  <Check size={12} className={step.is_completed ? "opacity-100" : "opacity-0"} />
                </div>
                <p className={cn("text-xs font-semibold text-foreground transition-all", step.is_completed && "line-through text-muted-foreground")}>{step.step}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Emergency Contacts */}
      <section className="bg-surface border border-border rounded-sm p-6 lg:col-span-2 shadow-xl shadow-black/30">
        <div className="flex items-center justify-between mb-8">
          <h3 className="text-xs font-semibold flex items-center gap-3 text-foreground">
            <Shield size={16} className="text-accent" /> {t('emergencyContacts')}
            <button onClick={() => setActiveGuide('logistics')} className="text-muted-foreground hover:text-foreground transition-colors">
              <AlertCircle size={12} />
            </button>
          </h3>
          <button 
            onClick={handleAddEmergencyContact}
            className="p-2 bg-background border border-border text-foreground rounded-sm hover:opacity-85 transition-all shadow-md transform active:scale-95"
          >
            <Plus size={14} />
          </button>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
          {emergencyContacts.map((contact) => (
            <div key={contact.id} className="bg-background border border-border rounded-sm p-5 shadow-inner hover:border-accent/40 transition-all group">
              <p className="text-[9px] text-muted-foreground font-semibold mb-2 border-b border-border/60 pb-2 group-hover:text-accent transition-colors">{contact.type}</p>
              <p className="font-semibold text-xs text-foreground">{contact.name}</p>
              <p className="text-accent font-mono text-sm mt-3 font-semibold">{contact.phone}</p>
            </div>
          ))}
        </div>
      </section>
    </motion.div>
  );
};
