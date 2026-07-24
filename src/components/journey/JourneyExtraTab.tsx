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
      <section className="bg-[#1a1a1b] border border-[#343536] rounded-sm p-6 shadow-xl shadow-black/30">
        <div className="flex items-center justify-between mb-8">
          <h3 className="text-xs font-black flex items-center gap-3 uppercase tracking-widest text-white italic">
            <CheckCircle2 size={16} className="text-[#1d9bf0]" /> {t('tasks')}
            <button onClick={() => setActiveGuide('extra')} className="text-[#818384] hover:text-white transition-colors">
              <AlertCircle size={12} />
            </button>
          </h3>
          <button 
            onClick={handleAddTask}
            className="p-2 bg-[#030303] border border-[#343536] text-white rounded-sm hover:opacity-85 transition-all shadow-md"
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
                  ? "bg-[#030303]/30 border-[#343536] opacity-35" 
                  : "bg-[#030303]/20 border-[#343536] hover:bg-[#030303]/40 hover:border-[#1d9bf0]/40"
              )}
            >
              <div className="flex items-center gap-4">
                <div className={cn(
                  "w-5 h-5 rounded-sm flex items-center justify-center transition-all border",
                  task.is_completed ? "bg-[#1d9bf0] border-[#1d9bf0] text-black" : "bg-[#030303] border-[#343536] text-transparent group-hover:border-[#1d9bf0]/50"
                )}>
                  <Check size={12} className={task.is_completed ? "opacity-100" : "opacity-0"} />
                </div>
                <p className={cn("text-xs font-black uppercase tracking-widest text-white transition-all italic", task.is_completed && "line-through text-[#818384]")}>{task.title}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Courses */}
      <section className="bg-[#1a1a1b] border border-[#343536] rounded-sm p-6 shadow-xl shadow-black/30">
        <div className="flex items-center justify-between mb-8">
          <h3 className="text-xs font-black flex items-center gap-3 uppercase tracking-widest text-white italic">
            <GraduationCap size={16} className="text-[#1d9bf0]" /> {t('courses')}
            <button onClick={() => setActiveGuide('extra')} className="text-[#818384] hover:text-white transition-colors">
              <AlertCircle size={12} />
            </button>
          </h3>
          <button 
            onClick={handleAddCourse}
            className="p-2 bg-[#030303] border border-[#343536] text-white rounded-sm hover:opacity-85 transition-all shadow-md"
          >
            <Plus size={14} />
          </button>
        </div>
        <div className="space-y-4">
          {courses.map((course) => (
            <div key={course.id} className="p-4 bg-[#030303] rounded-sm border border-[#343536] hover:border-[#1d9bf0]/30 transition-all">
              <p className="text-xs font-black text-white mb-1.5 uppercase tracking-widest italic">{course.name}</p>
              <p className="text-[9px] text-[#818384] uppercase tracking-widest font-black flex items-center gap-2 italic">
                <University size={10} /> {course.institution}
              </p>
              <div className="mt-3 flex items-center justify-between">
                 <span className="px-2.5 py-1 bg-[#1a1a1b] text-white border border-[#343536] text-[8px] font-black uppercase tracking-widest rounded-sm italic">
                   {course.status}
                 </span>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Notes */}
      <section className="bg-[#1a1a1b] border border-[#343536] rounded-sm p-6 shadow-xl shadow-black/30">
        <h3 className="text-xs font-black flex items-center gap-3 uppercase tracking-widest text-white mb-8 italic">
          <FileText size={16} className="text-[#1d9bf0]" /> {t('notes')}
          <button onClick={() => setActiveGuide('extra')} className="text-[#818384] hover:text-white transition-colors">
            <AlertCircle size={12} />
          </button>
        </h3>
        <div className="bg-[#030303] border border-[#343536] rounded-sm p-1 shadow-inner focus-within:border-[#1d9bf0]/50 transition-all">
          <textarea 
            className="w-full bg-transparent p-4 text-xs leading-relaxed min-h-[240px] outline-none text-white resize-none pb-12 font-black uppercase tracking-widest italic"
            placeholder="Suas anotações pessoais estratégicas..."
            value={notes}
            onChange={(e) => handleUpdateNotes(e.target.value)}
          />
          <div className="p-2 flex justify-end">
             <span className="text-[9px] text-[#818384] font-black uppercase tracking-widest italic">Auto-save connected</span>
          </div>
        </div>
      </section>
    </motion.div>
  );
};
