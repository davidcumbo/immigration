import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  decideApproval,
  ensureBusinessTenant,
  executeApprovedTool,
  listMyCases,
  listPendingApprovals,
  listPendingDocuments,
  type PanfiloApproval,
  type PanfiloCase,
  type PanfiloDocument,
} from "../../lib/panfiloCases";
import { panfiloPost } from "../api";
import { useBusiness } from "../BusinessContext";

interface CaseDeskSnapshot {
  available?: boolean;
  uploads?: number;
  forms?: number;
  email?: string;
  messaging?: string;
  cases?: number;
  openCases?: number;
  openTasks?: number;
  tasksWithOwner?: number;
  pendingDocuments?: number;
  pendingApprovals?: number;
  cycleTimeDays?: number | null;
  revenue?: null;
  invoicing?: string;
  deadlines?: Array<{ title: string; dueAt: string; overdue: boolean }>;
  documentIssues?: Array<{ documentType: string; status: string; issues: string[] }>;
  missingChecklist?: number;
  documentGapPercent?: number | null;
  notAVisaDecision?: boolean;
  signed?: boolean;
}

/**
 * Business Agent consultant desk — cases, pending docs, HITL approval queue.
 * Same agent as business.immitrip.com/panfilo chat; this page is the human gate for outbound actions.
 * Approve then execute: in-app request_document seeds a checklist item; external channels stay blocked.
 */
export function PanfiloCaseDesk() {
  const { organization } = useBusiness();
  const [cases, setCases] = useState<PanfiloCase[]>([]);
  const [approvals, setApprovals] = useState<PanfiloApproval[]>([]);
  const [pendingDocs, setPendingDocs] = useState<PanfiloDocument[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [desk, setDesk] = useState<CaseDeskSnapshot | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  async function refresh() {
    setError(null);
    if (organization?.id) {
      await ensureBusinessTenant(organization.id);
      try {
        const snapshot = await panfiloPost<CaseDeskSnapshot>("desk", { org_id: organization.id });
        setDesk(snapshot?.available ? snapshot : null);
      } catch {
        setDesk(null);
      }
    } else {
      setDesk(null);
    }
    const [c, a, d] = await Promise.all([
      listMyCases(),
      listPendingApprovals(),
      listPendingDocuments(),
    ]);
    setCases(c);
    setApprovals(a);
    setPendingDocs(d);
  }

  useEffect(() => {
    void refresh().catch((err: Error) => setError(err.message || "Failed to load desk"));
  }, [organization?.id]);

  async function onDecide(id: string, decision: "approved" | "rejected") {
    setBusyId(id);
    setError(null);
    try {
      await decideApproval(id, decision);
      if (decision === "approved") {
        const executed = await executeApprovedTool(id);
        if (!executed.executed && executed.reason === "external_channel_blocked") {
          setError("Approved, but external send is blocked until a messaging adapter ships.");
        }
      }
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Decision failed");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-8 text-white">
      <header>
        <h1 className="text-2xl font-black">Panfilo · Case desk</h1>
        <p className="mt-2 text-sm text-[#818384]">
          Review cases, pending documents and human approvals before any external communication.
          Chat with the same Business Agent at{" "}
          <Link to="/panfilo" className="font-semibold text-biz-accent-text no-underline hover:opacity-80">
            /panfilo
          </Link>
          .
        </p>
      </header>

      {desk ? (
        <section className="rounded-xl border border-[#34353A] bg-[#131315] p-4">
          <h2 className="font-bold">Inbox and productivity</h2>
          <p className="mt-2 text-sm text-[#d7dadc]">
            {desk.uploads ?? 0} uploads · {desk.forms ?? 0} forms waiting · {desk.openCases ?? 0} open cases · {desk.openTasks ?? 0} open tasks
            {desk.tasksWithOwner != null ? ` · ${desk.tasksWithOwner} with an owner` : ""}
            {desk.cycleTimeDays != null ? ` · ${desk.cycleTimeDays} days to close` : ""}
          </p>
          <p className="mt-2 text-sm text-[#818384]">
            Email and messaging apps are unavailable. Invoicing is unavailable. Revenue is not shown.
            {desk.documentGapPercent != null ? ` Document gap ${desk.documentGapPercent}%.` : ""}
            {" "}This is not a visa decision{desk.signed === false ? " and the report is not signed" : ""}.
          </p>
          {desk.deadlines && desk.deadlines.length > 0 ? (
            <ul className="mt-3 space-y-2">
              {desk.deadlines.map((item) => (
                <li key={`${item.title}-${item.dueAt}`} className="flex items-center justify-between gap-3 text-sm">
                  <span className="font-bold">{item.title}</span>
                  <span className={item.overdue ? "text-biz-danger" : "text-[#818384]"}>{item.dueAt}</span>
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      ) : null}

      {error ? (
        <p className="text-sm text-biz-danger" role="alert">
          {error}
        </p>
      ) : null}

      <section className="rounded-xl border border-[#34353A] bg-[#131315] p-4">
        <h2 className="font-bold">Pending approvals</h2>
        <ul className="mt-3 space-y-3">
          {approvals.map((row) => (
            <li key={row.id} className="border-b border-[#34353A] pb-3 last:border-0">
              <p className="text-sm font-bold">{row.tool_name}</p>
              <p className="text-sm text-[#d7dadc]">{row.summary}</p>
              <div className="mt-2 flex gap-2">
                <button
                  type="button"
                  disabled={busyId === row.id}
                  className="rounded-lg bg-[#1d9bf0] px-3 py-1.5 text-sm font-bold text-black hover:bg-[#1a8cd8] disabled:opacity-60"
                  onClick={() => void onDecide(row.id, "approved")}
                >
                  Approve
                </button>
                <button
                  type="button"
                  disabled={busyId === row.id}
                  className="rounded-lg border border-[#34353A] px-3 py-1.5 text-sm font-bold text-[#d7dadc] disabled:opacity-60"
                  onClick={() => void onDecide(row.id, "rejected")}
                >
                  Reject
                </button>
              </div>
            </li>
          ))}
          {approvals.length === 0 ? (
            <li className="text-sm text-[#818384]">No pending approvals.</li>
          ) : null}
        </ul>
      </section>

      <section className="rounded-xl border border-[#34353A] bg-[#131315] p-4">
        <h2 className="font-bold">Documents needing review</h2>
        <ul className="mt-3 space-y-2">
          {pendingDocs.map((doc) => (
            <li
              key={doc.id}
              className="flex items-center justify-between gap-3 border-b border-[#34353A] pb-2 text-sm last:border-0"
            >
              <span>
                {doc.document_type || "document"} · case {doc.case_id.slice(0, 8)}…
              </span>
              <span className="text-[#818384]">{doc.status}</span>
            </li>
          ))}
          {pendingDocs.length === 0 ? (
            <li className="text-sm text-[#818384]">No documents awaiting review.</li>
          ) : null}
        </ul>
      </section>

      <section className="rounded-xl border border-[#34353A] bg-[#131315] p-4">
        <h2 className="font-bold">Cases</h2>
        <ul className="mt-3 space-y-2">
          {cases.map((c) => (
            <li
              key={c.id}
              className="flex items-center justify-between gap-3 border-b border-[#34353A] pb-2 text-sm last:border-0"
            >
              <span className="font-bold">{c.title || c.case_type}</span>
              <span className="text-[#818384]">{c.status}</span>
            </li>
          ))}
          {cases.length === 0 ? (
            <li className="text-sm text-[#818384]">
              No cases visible. Join a Panfilo tenant as consultant, or open a personal case on Trip.
            </li>
          ) : null}
        </ul>
      </section>
    </div>
  );
}
