import { useEffect, useState } from "react";
import { AlertCircle } from "lucide-react";
import { useLanguage } from "../../lib/LanguageContext";
import {
  listChecklist,
  listMyCases,
  listPendingApprovals,
  type PanfiloChecklistItem,
} from "../../lib/panfiloCases";
import { ValueRow } from "./JourneyRows";

/** A due date already stored on the case. Never invented. */
export function caseDueDay(dueAt: string | null | undefined): string | null {
  if (!dueAt || dueAt.length < 10) return null;
  return dueAt.slice(0, 10);
}

export function isOverdue(dueAt: string | null | undefined, today: string): boolean {
  const day = caseDueDay(dueAt);
  return !!day && day < today;
}

/**
 * Extra lines on the Travel Dashboard process card: the case status, a passed
 * deadline, and anything waiting for a person. The next action and the tools
 * already open documents, the list and Panfilo.
 */
export function JourneyCaseRows({ onAsk }: { onAsk: () => void }) {
  const { t } = useLanguage();
  const [status, setStatus] = useState<string | null>(null);
  const [checklist, setChecklist] = useState<PanfiloChecklistItem[]>([]);
  const [waiting, setWaiting] = useState(0);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let live = true;
    void listMyCases()
      .then(async (rows) => {
        const current = rows[0] ?? null;
        if (!live || !current) return;
        const [items, pending] = await Promise.all([
          listChecklist(current.id),
          listPendingApprovals(current.tenant_id),
        ]);
        if (!live) return;
        setStatus(current.status);
        setChecklist(items);
        setWaiting(pending.filter((row) => row.case_id === current.id).length);
      })
      .catch(() => {
        if (live) setStatus(null);
      })
      .finally(() => {
        if (live) setReady(true);
      });
    return () => {
      live = false;
    };
  }, []);

  if (!ready || !status) return null;

  const today = new Date().toISOString().slice(0, 10);
  const overdue = checklist.filter((item) => item.status !== "done" && item.status !== "waived" && isOverdue(item.due_at, today));

  return (
    <>
      <ValueRow label={t("casePortalStatus")} value={status} accent />
      {overdue.map((item) => (
        <button key={item.id} type="button" className="ui-list-row" onClick={onAsk}>
          <AlertCircle className="ui-list-icon journey-error" aria-hidden="true" />
          <span className="ui-list-main">
            <span className="ui-list-title journey-error">{t("casePortalOverdue")}</span>
            <span className="ui-list-desc">{item.label}</span>
          </span>
        </button>
      ))}
      {waiting > 0 ? <ValueRow label={t("casePortalWaiting")} value={String(waiting)} /> : null}
    </>
  );
}
