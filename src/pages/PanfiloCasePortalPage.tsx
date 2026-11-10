import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  ensurePersonalCase,
  listCaseDocuments,
  listChecklist,
  listMyCases,
  uploadCaseDocument,
  type PanfiloCase,
  type PanfiloChecklistItem,
  type PanfiloDocument,
} from "../lib/panfiloCases";
import type { PanfiloCaseType } from "../lib/panfiloChecklistTemplates";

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
  const [cases, setCases] = useState<PanfiloCase[]>([]);
  const [active, setActive] = useState<PanfiloCase | null>(null);
  const [checklist, setChecklist] = useState<PanfiloChecklistItem[]>([]);
  const [documents, setDocuments] = useState<PanfiloDocument[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);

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
      const [items, docs] = await Promise.all([
        listChecklist(current.id),
        listCaseDocuments(current.id),
      ]);
      setChecklist(items);
      setDocuments(docs);
    } else {
      setChecklist([]);
      setDocuments([]);
    }
  }

  useEffect(() => {
    void refresh().catch((err: Error) => setError(err.message || "Failed to load cases"));
  }, []);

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
      <h1 className="text-2xl font-black tracking-tight">Panfilo · My case</h1>
      <p className="mt-2 text-sm text-[#818384]">
        Status, documents checklist and deadlines. Panfilo is a copilot — it never predicts visa
        approval. External messages require human approval.
      </p>
      <div className="mt-3 flex flex-wrap gap-4 text-sm font-bold">
        <Link to="/my-journey" className="text-[#1d9bf0] hover:underline">
          My Journey
        </Link>
        <Link to="/process" className="text-[#1d9bf0] hover:underline">
          Emigration process
        </Link>
      </div>

      {error ? (
        <p className="mt-4 text-sm text-error" role="alert">
          {error}
        </p>
      ) : null}

      {!active ? (
        <div className="mt-8 space-y-4 rounded-xl border border-[#34353A] bg-[#131315] p-4">
          <h2 className="font-bold">Start a case</h2>
          <label className="block text-sm">
            <span className="text-[#818384]">Type</span>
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
            <span className="text-[#818384]">Destination country (ISO or name)</span>
            <input
              className="mt-1 w-full rounded-lg border border-[#34353A] bg-[#0A0A0B] px-3 py-2"
              value={destination}
              onChange={(e) => setDestination(e.target.value)}
              placeholder="PT"
            />
          </label>
          <label className="block text-sm">
            <span className="text-[#818384]">Nationality</span>
            <input
              className="mt-1 w-full rounded-lg border border-[#34353A] bg-[#0A0A0B] px-3 py-2"
              value={nationality}
              onChange={(e) => setNationality(e.target.value)}
            />
          </label>
          <label className="block text-sm">
            <span className="text-[#818384]">Visa category (optional)</span>
            <input
              className="mt-1 w-full rounded-lg border border-[#34353A] bg-[#0A0A0B] px-3 py-2"
              value={visaCategory}
              onChange={(e) => setVisaCategory(e.target.value)}
            />
          </label>
          <label className="block text-sm">
            <span className="text-[#818384]">Title</span>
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
            {busy ? "Starting…" : "Start emigration case"}
          </button>
        </div>
      ) : (
        <div className="mt-8 space-y-6">
          <section className="rounded-xl border border-[#34353A] bg-[#131315] p-4">
            <h2 className="font-bold">{active.title || "Case"}</h2>
            <dl className="mt-3 grid grid-cols-2 gap-2 text-sm text-[#d7dadc]">
              <div>
                <dt className="text-[#818384]">Status</dt>
                <dd>{active.status}</dd>
              </div>
              <div>
                <dt className="text-[#818384]">Type</dt>
                <dd>{active.case_type}</dd>
              </div>
              <div>
                <dt className="text-[#818384]">Destination</dt>
                <dd>{active.destination_country || "—"}</dd>
              </div>
              <div>
                <dt className="text-[#818384]">Visa category</dt>
                <dd>{active.visa_category || "—"}</dd>
              </div>
            </dl>
          </section>

          <section className="rounded-xl border border-[#34353A] bg-[#131315] p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-bold">Documents</h2>
              <label className="cursor-pointer rounded-lg bg-[#1d9bf0] px-3 py-1.5 text-sm font-bold text-black hover:bg-[#1a8cd8]">
                {uploading ? "Uploading…" : "Upload"}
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
                  <span className="shrink-0 text-[#818384]">{doc.status}</span>
                </li>
              ))}
              {documents.length === 0 ? (
                <li className="text-sm text-[#818384]">No documents uploaded yet.</li>
              ) : null}
            </ul>
          </section>

          <section className="rounded-xl border border-[#34353A] bg-[#131315] p-4">
            <h2 className="font-bold">Checklist</h2>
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
                        Due {new Date(item.due_at).toLocaleDateString()}
                      </span>
                    ) : null}
                  </span>
                  <span className="shrink-0 text-[#818384]">{item.status}</span>
                </li>
              ))}
              {checklist.length === 0 ? (
                <li className="text-sm text-[#818384]">No checklist items yet.</li>
              ) : null}
            </ul>
          </section>

          {upcomingDeadlines.length > 0 ? (
            <section className="rounded-xl border border-[#34353A] bg-[#131315] p-4">
              <h2 className="font-bold">Deadlines</h2>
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
