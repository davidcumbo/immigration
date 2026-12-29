/**
 * ChatBlockRenderer — Fase 2, item 5.
 *
 * Renders the structured blocks the runtime returns (`ChatBlock`):
 * file/artefact cards and tables are implemented; image/map/card render
 * minimally so the contract is visible end-to-end. Unknown or malformed
 * blocks render nothing — they must never crash the chat.
 *
 * Styling follows the repo's Tailwind setup; keep classes neutral so the
 * component works on both surfaces (Social and HIMMIH BUSINESS).
 */
import {
  asCardBlock,
  asFileBlock,
  asTableBlock,
  formatBytes,
  isChatBlock,
  type ChatBlock,
} from "../../lib/chatBlocks";
import { safeExternalHref } from "../../lib/safeUrl";
import { mediaSrc } from "../../lib/platform";

function FileCard({ block }: { block: ChatBlock }) {
  const file = asFileBlock(block);
  if (!file) return null;
  const isPdf = file.mime_type === "application/pdf";
  // Only an http(s) URL may leave the chat: anything else renders no link.
  const downloadHref = safeExternalHref(file.download_url);
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-slate-900">
      <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
        {isPdf ? "PDF" : "Documento"} · Panfilo
      </div>
      <div className="mt-1 font-medium">{file.title}</div>
      <div className="text-sm text-slate-500">
        {file.filename}
        {file.size_bytes ? ` · ${formatBytes(file.size_bytes)}` : ""}
      </div>
      {downloadHref ? (
        <a
          className="mt-3 inline-block rounded-lg bg-slate-900 px-3 py-1.5 text-sm font-medium text-white dark:bg-white dark:text-slate-900"
          href={safeExternalHref(file.download_url)}
          target="_blank"
          rel="noopener noreferrer"
          download={file.filename}
        >
          Descarregar
        </a>
      ) : null}
    </div>
  );
}

function StructuredTable({ block }: { block: ChatBlock }) {
  const table = asTableBlock(block);
  if (!table) return null;
  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm dark:border-slate-700 dark:bg-slate-900">
      {table.title ? (
        <div className="border-b border-slate-200 px-4 py-2 font-medium dark:border-slate-700">
          {table.title}
        </div>
      ) : null}
      <table className="w-full text-left text-sm">
        <thead>
          <tr className="text-slate-500">
            {table.columns.map((col) => (
              <th key={col} className="px-4 py-2 font-semibold">
                {col}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.map((row, i) => (
            <tr key={i} className="border-t border-slate-100 dark:border-slate-800">
              {row.map((cell, j) => (
                <td key={j} className="px-4 py-2">
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {table.footnote ? (
        <div className="border-t border-slate-200 px-4 py-2 text-xs text-slate-500 dark:border-slate-700">
          {table.footnote}
        </div>
      ) : null}
    </div>
  );
}

function SummaryCard({ block }: { block: ChatBlock }) {
  const card = asCardBlock(block);
  if (!card) return null;
  // Only an http(s) URL may leave the chat: anything else renders no link.
  const ctaHref = safeExternalHref(card.cta_url);
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-slate-900">
      <div className="font-medium">{card.title}</div>
      {card.metric ? (
        <div className="mt-1 text-2xl font-bold">
          {card.metric}
          {card.metric_label ? (
            <span className="ml-2 text-sm font-normal text-slate-500">{card.metric_label}</span>
          ) : null}
        </div>
      ) : null}
      <ul className="mt-2 space-y-1 text-sm text-slate-600 dark:text-slate-300">
        {card.lines.map((line, i) => (
          <li key={i}>{line}</li>
        ))}
      </ul>
      {card.cta_label && ctaHref ? (
        <a
          className="mt-3 inline-block text-sm font-medium underline"
          href={safeExternalHref(card.cta_url)}
          target="_blank"
          rel="noopener noreferrer"
        >
          {card.cta_label}
        </a>
      ) : null}
    </div>
  );
}

export function ChatBlockRenderer({ blocks }: { blocks: ChatBlock[] }) {
  return (
    <div className="space-y-3">
      {blocks.filter(isChatBlock).map((block, i) => {
        switch (block.kind) {
          case "file":
            return <FileCard key={i} block={block} />;
          case "table":
            return <StructuredTable key={i} block={block} />;
          case "card":
            return <SummaryCard key={i} block={block} />;
          case "image": {
            const url = typeof block.data.url === "string" ? block.data.url : "";
            if (!url) return null;
            return (
              <img
                key={i}
                src={mediaSrc(url)}
                alt={typeof block.data.alt === "string" ? block.data.alt : ""}
                className="max-w-full rounded-xl"
              />
            );
          }
          case "map": {
            const label = typeof block.data.label === "string" ? block.data.label : "Localização";
            return (
              <div
                key={i}
                className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm dark:border-slate-700 dark:bg-slate-900"
              >
                📍 {label}
              </div>
            );
          }
          default:
            return null;
        }
      })}
    </div>
  );
}
