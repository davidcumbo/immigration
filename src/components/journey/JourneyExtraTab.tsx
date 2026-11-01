import React from 'react';
import { motion } from 'motion/react';
import { CheckCircle2, FileText, GraduationCap } from 'lucide-react';
import { AddRow, TopicRow } from './JourneyRows';
import '../ui/listRows.css';
import './journey.css';

interface JourneyExtraTabProps {
  /** Opens the action plan (the Relocação tab), where the member's tasks live. */
  onOpenActionPlan: () => void;
  courses: any[];
  handleAddCourse: () => void;
  notes: string;
  handleUpdateNotes: (content: string) => Promise<void>;
  /** The open screen (`?screen=`): null is the tool's list; 'courses' and 'notes' are its two screens. */
  screen: string | null;
  onOpenScreen: (screen: string) => void;
  t: (key: string) => string;
}

export const JourneyExtraTab: React.FC<JourneyExtraTabProps> = ({
  onOpenActionPlan,
  courses,
  handleAddCourse,
  notes,
  handleUpdateNotes,
  screen,
  onOpenScreen,
  t
}) => {
  return (
    <motion.div
      key="extra"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
    >
      {screen === null && (
        <div className="ui-list-page">
          <section>
            <h2 className="ui-list-heading">{t('journeyYourLists')}</h2>
            <nav className="ui-card" aria-label={t('journeyYourLists')}>
              {/* Tasks: the member's tasks are one list, the action plan of the Relocação tab (Panfilo.ai adds to
                  it too). This row says where it is and opens it, instead of drawing a second copy of it. */}
              <TopicRow icon={CheckCircle2} label={t('tasks')} note={t('journeyTasksLiveInPlan')} onOpen={onOpenActionPlan} />
              <TopicRow icon={GraduationCap} label={t('courses')} value={String(courses.length)} onOpen={() => onOpenScreen('courses')} />
              <TopicRow icon={FileText} label={t('notes')} onOpen={() => onOpenScreen('notes')} />
            </nav>
          </section>
        </div>
      )}

      {screen === 'courses' && (
        <div className="ui-card">
          {courses.map((course) => (
            <div key={course.id} className="ui-list-row">
              <span className="ui-list-main">
                <span className="ui-list-title">{course.name}</span>
                <span className="ui-list-desc">{course.institution}</span>
              </span>
              {course.status && <span className="ui-chip ui-chip--sm">{course.status}</span>}
            </div>
          ))}
          <AddRow label={t('add')} onAdd={handleAddCourse} />
        </div>
      )}

      {screen === 'notes' && (
        <>
          <div className="ui-card">
            <textarea
              className="ui-input min-h-[240px]"
              placeholder={t('personalNotesPlaceholder')}
              value={notes}
              onChange={(e) => handleUpdateNotes(e.target.value)}
            />
          </div>
          <div className="pt-2">
            <p className="ui-card-hint">{t('autoSaveConnected')}</p>
          </div>
        </>
      )}
    </motion.div>
  );
};
