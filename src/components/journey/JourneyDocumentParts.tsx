import { CheckCircle2, ChevronRight, Edit2, Eye, FileText, Pin, PinOff, RefreshCw, Trash2, Upload } from 'lucide-react';
import { cn } from '../../lib/utils';
import { useLanguage } from '../../lib/LanguageContext';
import { ChecklistRow } from './JourneyRows';
import '../ui/listRows.css';
import './journey.css';

/** What the document screens read of a journey document (the page's own type has more). */
export interface JourneyDocumentData {
  id: string;
  title: string;
  description: string;
  level: number;
  image_url: string | null;
  status: string;
  is_completed: boolean;
  is_pinned?: boolean;
  ai_feedback: string | null;
  ai_suggestions: string[] | null;
}

/**
 * A document's status chip; a validated document's is green. `uploaded`: what this list calls a sent
 * file still waiting for its review.
 */
export function DocumentStatusChip({ status, uploaded }: { status: string; uploaded: string }) {
  const { t } = useLanguage();
  const label = status === 'validated' ? t('docStatusValidated')
    : status === 'approved' ? t('docStatusApproved')
    : status === 'rejected' ? t('docStatusRejected')
    : status === 'needs_correction' ? t('docStatusNeedsCorrection')
    : status === 'analyzing' ? t('docStatusAnalyzing')
    : status === 'uploaded' ? uploaded
    : t('docStatusPending');
  return <span className={cn('ui-chip ui-chip--sm', status === 'validated' ? 'ui-chip--validated' : 'ui-chip--accent')}>{label}</span>;
}

/** A document of a level's list: its mark, its name and note, its status, and the screen that opens it. */
export function DocumentListRow({ doc, done, uploadedLabel, onOpen }: { doc: JourneyDocumentData; done: boolean; uploadedLabel: string; onOpen: () => void }) {
  const Mark = done ? CheckCircle2 : FileText;
  return (
    <button type="button" className="ui-list-row" onClick={onOpen}>
      <Mark className={cn('ui-list-icon', done && (doc.status === 'validated' ? 'journey-validated' : 'ui-list-icon--accent'))} aria-hidden="true" />
      <span className="ui-list-main">
        <span className="ui-list-title">{doc.title}</span>
        {doc.description && <span className="ui-list-desc">{doc.description}</span>}
      </span>
      <DocumentStatusChip status={doc.status} uploaded={uploadedLabel} />
      <ChevronRight className="ui-list-chevron" aria-hidden="true" />
    </button>
  );
}

/** One document's own screen: what it is, what can be done with it, and what the assistant said of it. */
export function DocumentDetail({ doc, levelLabel, uploadedLabel, analyzing, completable, onView, onUpload, onAnalyze, onTogglePin, onToggleDone, onDelete }: {
  doc: JourneyDocumentData;
  levelLabel: string;
  uploadedLabel: string;
  analyzing: boolean;
  /** Level 2 documents are ticked off by the member; level 1 ones are approved by the analysis. */
  completable: boolean;
  onView: () => void;
  onUpload: (file: File) => void;
  onAnalyze: () => void;
  onTogglePin: () => void;
  onToggleDone: () => void;
  onDelete: () => void;
}) {
  const { t } = useLanguage();
  const hasFile = Boolean(doc.image_url);
  const suggestions = doc.ai_suggestions ?? [];
  return (
    <div className="ui-list-page">
      <section>
        <div className="ui-card">
          <div className="ui-list-row">
            <span className="ui-list-main ui-list-title">{t('status')}</span>
            <DocumentStatusChip status={doc.status} uploaded={uploadedLabel} />
          </div>
          <div className="ui-list-row">
            <span className="ui-list-main ui-list-title">{t('level')}</span>
            <span className="ui-list-value ui-list-value--quiet">{levelLabel}</span>
          </div>
          <div className="ui-list-row">
            <span className="ui-list-main ui-list-desc">{doc.description || t('noDescription')}</span>
          </div>
        </div>
      </section>

      <section>
        <h2 className="ui-list-heading">{t('actions')}</h2>
        <div className="ui-card">
          {hasFile && (
            <button type="button" className="ui-list-row" onClick={onView}>
              <Eye className="ui-list-icon" aria-hidden="true" />
              <span className="ui-list-main ui-list-title">{t('view')}</span>
              <ChevronRight className="ui-list-chevron" aria-hidden="true" />
            </button>
          )}
          <label className="ui-list-row cursor-pointer">
            {hasFile ? <Edit2 className="ui-list-icon" aria-hidden="true" /> : <Upload className="ui-list-icon" aria-hidden="true" />}
            <span className="ui-list-main ui-list-title">{hasFile ? t('editReupload') : t('upload')}</span>
            <input
              type="file"
              className="hidden"
              accept="image/*,application/pdf"
              onChange={(e) => {
                const picked = e.target.files?.[0];
                e.target.value = '';
                if (picked) onUpload(picked);
              }}
            />
          </label>
          {hasFile && (
            <button type="button" className="ui-list-row" onClick={onAnalyze} disabled={analyzing}>
              <RefreshCw className={cn('ui-list-icon', analyzing && 'animate-spin')} aria-hidden="true" />
              <span className="ui-list-main ui-list-title">{t('reanalyse')}</span>
            </button>
          )}
          {completable && <ChecklistRow done={doc.is_completed} title={t('completed')} onToggle={onToggleDone} />}
          <button type="button" className="ui-list-row" aria-pressed={Boolean(doc.is_pinned)} onClick={onTogglePin}>
            {doc.is_pinned ? <Pin className="ui-list-icon ui-list-icon--accent" aria-hidden="true" /> : <PinOff className="ui-list-icon" aria-hidden="true" />}
            <span className="ui-list-main ui-list-title">{doc.is_pinned ? t('jnyUnpin') : t('jnyPin')}</span>
          </button>
          <button type="button" className="ui-list-row" onClick={onDelete}>
            <Trash2 className="ui-list-icon" aria-hidden="true" />
            <span className="ui-list-main ui-list-title">{t('deleteTitle')}</span>
          </button>
        </div>
      </section>

      {(doc.ai_feedback || suggestions.length > 0) && (
        <section>
          <h2 className="ui-list-heading">{t('panfiloAnalysis')}</h2>
          <div className="ui-card">
            {doc.ai_feedback && (
              <div className="ui-list-row"><span className="ui-list-main ui-list-title">{doc.ai_feedback}</span></div>
            )}
            {suggestions.map((suggestion, idx) => (
              <div key={idx} className="ui-list-row"><span className="ui-list-main ui-list-desc">{suggestion}</span></div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
