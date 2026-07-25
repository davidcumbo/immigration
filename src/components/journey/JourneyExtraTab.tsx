import React from 'react';
import { motion } from 'framer-motion';
import { CheckCircle2, AlertCircle, Plus, Check, GraduationCap, University, FileText } from 'lucide-react';
import { cn } from '../../lib/utils';

interface JourneyExtraTabProps {
  tasks: any[];
  handleToggleTask: (task: any) => Promise<void>;
  handleAddTask: () => void;
  courses: any[];
  handleAddCourse: () => void;
  notes: string;
  handleUpdateNotes: (content: string) => Promise<void>;
  setActiveGuide: (guide: string | null) => void;
  t: (key: string) => string;
}

export const JourneyExtraTab: React.FC<JourneyExtraTabProps> = ({
  tasks,
  handleToggleTask,
  handleAddTask,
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
      {/* Tasks */}
      <section className="bg-surface border border-border rounded-sm p-6 shadow-xl shadow-black/30">
        <div className="flex items-center justify-between mb-8">
          <h3 className="text-xs font-semibold flex items-center gap-3 text-foreground">
            <CheckCircle2 size={16} className="text-accent" /> {t('tasks')}
            <button onClick={() => setActiveGuide('extra')} className="text-muted-foreground hover:text-foreground transition-colors">
              <AlertCircle size={12} />
            </button>
          </h3>
          <button 
            onClick={handleAddTask}
            className="p-2 bg-background border border-border text-foreground rounded-sm hover:opacity-85 transition-all shadow-md"
          >
            <Plus size={14} />
          </button>
        </div>
        <div className="space-y-3">
          {tasks.map((task) => (
            <div 
              key={task.id} 
              onClick={() => handleToggleTask(task)}
              className={cn(
                "flex items-center justify-between p-4 border rounded-sm cursor-pointer transition-all group",
                task.is_completed 
                  ? "bg-background/30 border-border opacity-35" 
                  : "bg-background/20 border-border hover:bg-background/40 hover:border-accent/40"
              )}
            >
              <div className="flex items-center gap-4">
                <div className={cn(
                  "w-5 h-5 rounded-sm flex items-center justify-center transition-all border",
                  task.is_completed ? "bg-accent border-accent text-accent-foreground" : "bg-background border-border text-transparent group-hover:border-accent/50"
                )}>
                  <Check size={12} className={task.is_completed ? "opacity-100" : "opacity-0"} />
                </div>
                <p className={cn("text-xs font-semibold text-foreground transition-all", task.is_completed && "line-through text-muted-foreground")}>{task.title}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Courses */}
      <section className="bg-surface border border-border rounded-sm p-6 shadow-xl shadow-black/30">
        <div className="flex items-center justify-between mb-8">
          <h3 className="text-xs font-semibold flex items-center gap-3 text-foreground">
            <GraduationCap size={16} className="text-accent" /> {t('courses')}
            <button onClick={() => setActiveGuide('extra')} className="text-muted-foreground hover:text-foreground transition-colors">
              <AlertCircle size={12} />
            </button>
          </h3>
          <button 
            onClick={handleAddCourse}
            className="p-2 bg-background border border-border text-foreground rounded-sm hover:opacity-85 transition-all shadow-md"
          >
            <Plus size={14} />
          </button>
        </div>
        <div className="space-y-4">
          {courses.map((course) => (
            <div key={course.id} className="p-4 bg-background rounded-sm border border-border hover:border-accent/30 transition-all">
              <p className="text-xs font-semibold text-foreground mb-1.5">{course.name}</p>
              <p className="text-[9px] text-muted-foreground font-semibold flex items-center gap-2">
                <University size={10} /> {course.institution}
              </p>
              <div className="mt-3 flex items-center justify-between">
                 <span className="px-2.5 py-1 bg-surface text-foreground border border-border text-[8px] font-semibold rounded-sm">
                   {course.status}
                 </span>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Notes */}
      <section className="bg-surface border border-border rounded-sm p-6 shadow-xl shadow-black/30">
        <h3 className="text-xs font-semibold flex items-center gap-3 text-foreground mb-8">
          <FileText size={16} className="text-accent" /> {t('notes')}
          <button onClick={() => setActiveGuide('extra')} className="text-muted-foreground hover:text-foreground transition-colors">
            <AlertCircle size={12} />
          </button>
        </h3>
        <div className="bg-background border border-border rounded-sm p-1 shadow-inner focus-within:border-accent/50 transition-all">
          <textarea 
            className="w-full bg-transparent p-4 text-xs leading-relaxed min-h-[240px] outline-none text-foreground resize-none pb-12 font-semibold"
            placeholder="Suas anotações pessoais estratégicas..."
            value={notes}
            onChange={(e) => handleUpdateNotes(e.target.value)}
          />
          <div className="p-2 flex justify-end">
             <span className="text-[9px] text-muted-foreground font-semibold">Auto-save connected</span>
          </div>
        </div>
      </section>
    </motion.div>
  );
};
