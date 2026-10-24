import React from 'react';
import { motion } from 'motion/react';
import { CheckCircle2, AlertCircle, Plus, ArrowRight, GraduationCap, University, FileText } from 'lucide-react';

interface JourneyExtraTabProps {
  /** Opens the action plan (the Relocação tab), where the member's tasks live. */
  onOpenActionPlan: () => void;
  courses: any[];
  handleAddCourse: () => void;
  notes: string;
  handleUpdateNotes: (content: string) => Promise<void>;
  setActiveGuide: (guide: string | null) => void;
  t: (key: string) => string;
}

export const JourneyExtraTab: React.FC<JourneyExtraTabProps> = ({
  onOpenActionPlan,
  courses,
  handleAddCourse,
  notes,
  handleUpdateNotes,
  setActiveGuide,
  t
}) => {
  return (
    <motion.div 
      key="extra"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="grid grid-cols-1 lg:grid-cols-3 gap-8"
    >
      {/* Tasks: the member's tasks are one list, the action plan of the Relocação tab (Panfilo.ai adds to
          it too). This card says where it is and opens it, instead of drawing a second copy of it. */}
      <section className="bg-surface border border-border rounded-sm p-6">
        <h3 className="text-xs font-semibold flex items-center gap-3 text-foreground mb-4">
          <CheckCircle2 size={16} className="text-accent" /> {t('tasks')}
        </h3>
        <p className="text-xs leading-relaxed text-muted-foreground font-semibold">{t('journeyTasksLiveInPlan')}</p>
        <button
          type="button"
          onClick={onOpenActionPlan}
          className="ui-pill ui-pill--primary ui-pill--keep-label mt-4"
        >
          {t('journeyOpenActionPlan')} <ArrowRight size={14} aria-hidden="true" />
        </button>
      </section>

      {/* Courses */}
      <section className="bg-surface border border-border rounded-sm p-6">
        <div className="flex items-center justify-between mb-8">
          <h3 className="text-xs font-semibold flex items-center gap-3 text-foreground">
            <GraduationCap size={16} className="text-accent" /> {t('courses')}
            <button onClick={() => setActiveGuide('extra')} className="text-muted-foreground hover:text-foreground transition-colors">
              <AlertCircle size={12} />
            </button>
          </h3>
          <button 
            onClick={handleAddCourse}
            className="p-2 bg-background border border-border text-foreground rounded-sm hover:opacity-85 transition-all"
          >
            <Plus size={14} />
          </button>
        </div>
        <div className="space-y-4">
          {courses.map((course) => (
            <div key={course.id} className="p-4 bg-background rounded-sm border border-border hover:border-accent/30 transition-all">
              <p className="text-xs font-semibold text-foreground mb-1.5">{course.name}</p>
              <p className="text-xs text-muted-foreground font-semibold flex items-center gap-2">
                <University size={10} /> {course.institution}
              </p>
              <div className="mt-3 flex items-center justify-between">
                 <span className="px-2.5 py-1 bg-surface text-foreground border border-border text-xs font-semibold rounded-sm">
                   {course.status}
                 </span>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Notes */}
      <section className="bg-surface border border-border rounded-sm p-6">
        <h3 className="text-xs font-semibold flex items-center gap-3 text-foreground mb-8">
          <FileText size={16} className="text-accent" /> {t('notes')}
          <button onClick={() => setActiveGuide('extra')} className="text-muted-foreground hover:text-foreground transition-colors">
            <AlertCircle size={12} />
          </button>
        </h3>
        <div className="bg-background border border-border rounded-sm p-1 focus-within:border-accent/50 transition-all">
          <textarea 
            className="w-full bg-transparent p-4 text-xs leading-relaxed min-h-[240px] outline-none text-foreground resize-none pb-12 font-semibold"
            placeholder={t('personalNotesPlaceholder')}
            value={notes}
            onChange={(e) => handleUpdateNotes(e.target.value)}
          />
          <div className="p-2 flex justify-end">
             <span className="text-xs text-muted-foreground font-semibold">{t('autoSaveConnected')}</span>
          </div>
        </div>
      </section>
    </motion.div>
  );
};
