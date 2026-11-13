import { useEffect, useRef, useState } from "react";
import { useLanguage } from "../lib/LanguageContext";
import { Link } from "react-router-dom";
import {
  ensurePersonalCase,
  listCaseDocuments,
  listChecklist,
  listMyCases,
  listPendingApprovals,
  openPanfiloCaseStream,
  sendPanfiloCaseMessage,
  uploadCaseDocument,
  type PanfiloApproval,
  type PanfiloCase,
  type PanfiloChecklistItem,
  type PanfiloDocument,
} from "../lib/panfiloCases";
import type { PanfiloCaseType } from "../lib/panfiloChecklistTemplates";

type ChatLine = { id: string; role: "you" | "panfilo" | "system"; text: string };

const CASE_TYPES: PanfiloCaseType[] = [
  "residence",
  "study",
  "work",
  "family",
  "tourism",
  "investment",
  "other",
];

/**
 * Trip Agent client portal — case status, checklist, documents, deadlines.
 * Works without generative AI (degraded mode).
 */
export function PanfiloCasePortalPage() {
  const { t } = useLanguage();
  const [cases, setCases] = useState<PanfiloCase[]>([]);
  const [active, setActive] = useState<PanfiloCase | null>(null);
  const [checklist, setChecklist] = useState<PanfiloChecklistItem[]>([]);
  const [documents, setDocuments] = useState<PanfiloDocument[]>([]);
  const [approvals, setApprovals] = useState<PanfiloApproval[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [chatInput, setChatInput] = useState("");
  const [chatBusy, setChatBusy] = useState(false);
  const [chatLines, setChatLines] = useState<ChatLine[]>([]);
  const streamAbort = useRef<AbortController | null>(null);
  const conversationId = active ? `case:${active.id}` : "";

  const [caseType, setCaseType] = useState<PanfiloCaseType>("residence");
  const [destination, setDestination] = useState("");
  const [nationality, setNationality] = useState("");
  const [visaCategory, setVisaCategory] = useState("");
  const [title, setTitle] = useState("Emigration case");

  async function refresh() {
    setError(null);
    const rows = await listMyCases();
    setCases(rows);
    const current = rows[0] || null;
    setActive(current);
    if (current) {
      const [items, docs, pending] = await Promise.all([
        listChecklist(current.id),
        listCaseDocuments(current.id),
        listPendingApprovals(current.tenant_id),
      ]);
      setChecklist(items);
      setDocuments(docs);
      setApprovals(pending.filter((row) => row.case_id === current.id));
    } else {
      setChecklist([]);
      setDocuments([]);
      setApprovals([]);
    }
  }

  useEffect(() => {
    void refresh().catch((err: Error) => setError(err.message || "Failed to load cases"));
  }, []);

  useEffect(() => {
    streamAbort.current?.abort();
    streamAbort.current = null;
    if (!active?.id) return;

    const controller = new AbortController();
    streamAbort.current = controller;
    void openPanfiloCaseStream(
      active.id,
      (type, data) => {
        const payload = (data && typeof data === "object" ? data : {}) as {
          text?: string;
          hint?: string;
          pending_approval_id?: string | null;
          requires_human_review?: boolean;
        };
        if (type === "agent_response") {
          setChatLines((prev) => [
            ...prev,
            {
              id: crypto.randomUUID(),
              role: "panfilo",
              text:
                payload.text ||
                (payload.requires_human_review
                  ? "Answer ready for human review. Checklist and documents stay available."
                  : "Update received."),
            },
          ]);
          return;
        }
        if (type === "approval_required") {
          setChatLines((prev) => [
            ...prev,
            {
              id: crypto.randomUUID(),
              role: "system",
              text:
                "A consultant must approve before any external message. Your case checklist is unchanged until then.",
            },
          ]);
          return;
        }
        if (type === "message_queued") {
          setChatLines((prev) => [
            ...prev,
            {
              id: crypto.randomUUID(),
              role: "system",
              text: "Message queued for Panfilo.",
            },
          ]);
        }
      },
      controller.signal,
    ).catch((err: Error) => {
      if (controller.signal.aborted) return;
      setChatLines((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          role: "system",
          text:
            err.message?.includes("404") || err.message?.includes("PANFILO")
              ? "Live assistant stream unavailable — checklist and documents still work."
              : `Stream unavailable: ${err.message}`,
        },
      ]);
    });

    return () => {
      controller.abort();
    };
  }, [active?.id]);

  async function sendChat() {
    if (!active || !chatInput.trim()) return;
    const text = chatInput.trim();
    const lineId = crypto.randomUUID();
    setChatInput("");
    setChatBusy(true);
    setError(null);
    setChatLines((prev) => [...prev, { id: lineId, role: "you", text }]);
    try {
      const result = await sendPanfiloCaseMessage({
        caseId: active.id,
        tenantId: active.tenant_id,
        message: text,
        conversationId,
        clientMessageId: lineId,
        jurisdiction: active.destination_country,
        visaCategory: active.visa_category,
      });
      if (result.degraded) {
        setChatLines((prev) => [
          ...prev,
          {
            id: crypto.randomUUID(),
            role: "system",
            text: result.hint || "Assistant path is degraded; case data remains available.",
          },
        ]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send message");
    } finally {
      setChatBusy(false);
    }
  }

  async function startCase() {
    setBusy(true);
    setError(null);
    try {
      await ensurePersonalCase({
        caseType,
        destinationCountry: destination || undefined,
        nationality: nationality || undefined,
        visaCategory: visaCategory || undefined,
        title: title || "Emigration case",
      });
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create case");
    } finally {
      setBusy(false);
    }
  }

  async function onUpload(fileList: FileList | null) {
    if (!active || !fileList?.[0]) return;
    setUploading(true);
    setError(null);
    try {
      await uploadCaseDocument({
        tenantId: active.tenant_id,
        caseId: active.id,
        file: fileList[0],
        documentType: "upload",
      });
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploading(false);
    }
  }

  const upcomingDeadlines = checklist.filter((item) => item.due_at);

  return (
    <div className="mx-auto max-w-3xl px-4 py-8 text-white">
      <h1 className="text-2xl font-black tracking-tight">{t("casePortalTitle")}</h1>
      <p className="mt-2 text-sm text-[#818384]">{t("casePortalLead")}</p>
      <div className="mt-3 flex flex-wrap gap-4 text-sm font-bold">
        <Link to="/my-journey" className="text-[#1d9bf0] hover:underline">
          {t("casePortalJourney")}
        </Link>
        <Link to="/process" className="text-[#1d9bf0] hover:underline">
          {t("casePortalProcessLink")}
        </Link>
      </div>

      {error ? (
        <p className="mt-4 text-sm text-error" role="alert">
          {error}
        </p>
      ) : null}

      {!active ? (
        <div className="mt-8 space-y-4 rounded-xl border border-[#34353A] bg-[#131315] p-4">
          <h2 className="font-bold">{t("casePortalStart")}</h2>
          <label className="block text-sm">
            <span className="text-[#818384]">{t("casePortalType")}</span>
            <select
              className="mt-1 w-full rounded-lg border border-[#34353A] bg-[#0A0A0B] px-3 py-2"
              value={caseType}
              onChange={(e) => setCaseType(e.target.value as PanfiloCaseType)}
            >
              {CASE_TYPES.map((type) => (
                <option key={type} value={type}>
                  {type}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-sm">
            <span className="text-[#818384]">{t("casePortalDestination")}</span>
            <input
              className="mt-1 w-full rounded-lg border border-[#34353A] bg-[#0A0A0B] px-3 py-2"
              value={destination}
              onChange={(e) => setDestination(e.target.value)}
              placeholder="PT"
            />
          </label>
          <label className="block text-sm">
            <span className="text-[#818384]">{t("casePortalNationality")}</span>
            <input
              className="mt-1 w-full rounded-lg border border-[#34353A] bg-[#0A0A0B] px-3 py-2"
              value={nationality}
              onChange={(e) => setNationality(e.target.value)}
            />
          </label>
          <label className="block text-sm">
            <span className="text-[#818384]">{t("casePortalVisa")}</span>
            <input
              className="mt-1 w-full rounded-lg border border-[#34353A] bg-[#0A0A0B] px-3 py-2"
              value={visaCategory}
              onChange={(e) => setVisaCategory(e.target.value)}
            />
          </label>
          <label className="block text-sm">
            <span className="text-[#818384]">{t("casePortalName")}</span>
            <input
              className="mt-1 w-full rounded-lg border border-[#34353A] bg-[#0A0A0B] px-3 py-2"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>
          <button
            type="button"
            disabled={busy}
            onClick={() => void startCase()}
            className="rounded-lg bg-[#1d9bf0] px-4 py-2 font-bold text-black hover:bg-[#1a8cd8] disabled:opacity-60"
          >
            {busy ? t("casePortalStarting") : t("casePortalStartButton")}
          </button>
        </div>
      ) : (
        <div className="mt-8 space-y-6">
          <section className="rounded-xl border border-[#34353A] bg-[#131315] p-4">
            <h2 className="font-bold">{active.title || "Case"}</h2>
            <dl className="mt-3 grid grid-cols-2 gap-2 text-sm text-[#d7dadc]">
              <div>
                <dt className="text-[#818384]">{t("casePortalStatus")}</dt>
                <dd>{active.status}</dd>
              </div>
              <div>
                <dt className="text-[#818384]">{t("casePortalType")}</dt>
                <dd>{active.case_type}</dd>
              </div>
              <div>
                <dt className="text-[#818384]">{t("casePortalDestination")}</dt>
                <dd>{active.destination_country || "—"}</dd>
              </div>
              <div>
                <dt className="text-[#818384]">{t("casePortalVisa")}</dt>
                <dd>{active.visa_category || "—"}</dd>
              </div>
            </dl>
          </section>

          <section className="rounded-xl border border-[#34353A] bg-[#131315] p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-bold">{t("casePortalDocuments")}</h2>
              <label className="cursor-pointer rounded-lg bg-[#1d9bf0] px-3 py-1.5 text-sm font-bold text-black hover:bg-[#1a8cd8]">
                {uploading ? t("casePortalUploading") : t("casePortalUpload")}
                <input
                  type="file"
                  className="hidden"
                  disabled={uploading}
                  onChange={(e) => void onUpload(e.target.files)}
                />
              </label>
            </div>
            <ul className="mt-3 space-y-2">
              {documents.map((doc) => (
                <li
                  key={doc.id}
                  className="flex items-start justify-between gap-3 border-b border-[#34353A] pb-2 text-sm last:border-0"
                >
                  <span>{doc.document_type || "document"} · {doc.sha256.slice(0, 10)}…</span>
                  <span className="shrink-0 text-[#818384]">
                    {doc.status === "needs_review" ? t("casePortalNeedsPerson") : doc.status}
                  </span>
                </li>
              ))}
              {documents.length === 0 ? (
                <li className="text-sm text-[#818384]">{t("casePortalNoDocuments")}</li>
              ) : null}
            </ul>
          </section>

          <section className="rounded-xl border border-[#34353A] bg-[#131315] p-4">
            <h2 className="font-bold">{t("casePortalAsk")}</h2>
            <p className="mt-1 text-xs text-[#818384]">{t("casePortalAskHint")}</p>
            <ul className="mt-3 max-h-56 space-y-2 overflow-y-auto text-sm">
              {chatLines.map((line) => (
                <li
                  key={line.id}
                  className={
                    line.role === "you"
                      ? "text-white"
                      : line.role === "system"
                        ? "text-[#818384]"
                        : "text-[#d7dadc]"
                  }
                >
                  <span className="font-bold text-[#818384]">
                    {line.role === "you" ? t("casePortalYou") : line.role === "system" ? t("casePortalSystem") : t("casePortalPanfilo")}
                    :{" "}
                  </span>
                  {line.text}
                </li>
              ))}
              {chatLines.length === 0 ? (
                <li className="text-[#818384]">{t("casePortalAskEmpty")}</li>
              ) : null}
            </ul>
            <div className="mt-3 flex gap-2">
              <input
                className="min-w-0 flex-1 rounded-lg border border-[#34353A] bg-[#0A0A0B] px-3 py-2 text-sm"
                value={chatInput}
                disabled={chatBusy}
                onChange={(e) => setChatInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void sendChat();
                  }
                }}
                placeholder={t("casePortalPlaceholder")}
              />
              <button
                type="button"
                disabled={chatBusy || !chatInput.trim()}
                onClick={() => void sendChat()}
                className="rounded-lg bg-[#1d9bf0] px-3 py-2 text-sm font-bold text-black hover:bg-[#1a8cd8] disabled:opacity-60"
              >
                {chatBusy ? "…" : t("casePortalSend")}
              </button>
            </div>
          </section>

          <section className="rounded-xl border border-[#34353A] bg-[#131315] p-4">
            <h2 className="font-bold">{t("casePortalWaiting")}</h2>
            <p className="mt-1 text-xs text-[#818384]">{t("casePortalWaitingHint")}</p>
            <ul className="mt-3 space-y-2">
              {approvals.map((row) => (
                <li key={row.id} className="border-b border-[#34353A] pb-2 text-sm last:border-0">
                  <span className="text-[#d7dadc]">{row.summary}</span>
                </li>
              ))}
              {approvals.length === 0 ? (
                <li className="text-sm text-[#818384]">{t("casePortalNothingWaiting")}</li>
              ) : null}
            </ul>
          </section>

          <section className="rounded-xl border border-[#34353A] bg-[#131315] p-4">
            <h2 className="font-bold">{t("casePortalChecklist")}</h2>
            <ul className="mt-3 space-y-2">
              {checklist.map((item) => (
                <li
                  key={item.id}
                  className="flex items-start justify-between gap-3 border-b border-[#34353A] pb-2 text-sm last:border-0"
                >
                  <span>
                    {item.label}
                    {item.due_at ? (
                      <span className="mt-1 block text-xs text-[#818384]">
                        {t("casePortalDue")} {new Date(item.due_at).toLocaleDateString()}
                      </span>
                    ) : null}
                  </span>
                  <span className="shrink-0 text-[#818384]">{item.status}</span>
                </li>
              ))}
              {checklist.length === 0 ? (
                <li className="text-sm text-[#818384]">{t("casePortalNoChecklist")}</li>
              ) : null}
            </ul>
          </section>

          {upcomingDeadlines.length > 0 ? (
            <section className="rounded-xl border border-[#34353A] bg-[#131315] p-4">
              <h2 className="font-bold">{t("casePortalDeadlines")}</h2>
              <ul className="mt-3 space-y-2 text-sm">
                {upcomingDeadlines.map((item) => (
                  <li key={item.id} className="flex justify-between gap-3">
                    <span>{item.label}</span>
                    <span className="text-[#818384]">
                      {item.due_at ? new Date(item.due_at).toLocaleDateString() : "—"}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {cases.length > 1 ? (
            <p className="text-xs text-[#818384]">{cases.length} cases visible under your tenants.</p>
          ) : null}
        </div>
      )}
    </div>
  );
}
