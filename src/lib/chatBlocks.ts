/**
 * Structured chat blocks — frontend side of the runtime contract
 * (`apps/ai/app/chat_blocks.py`). Fase 2, item 5.
 *
 * The runtime returns blocks; this module types them and the renderer
 * (`src/components/chat/ChatBlockRenderer.tsx`) draws them. Unknown
 * `kind` values are ignored by the renderer (never crash the chat).
 */

export type ChatBlockKind = "text" | "file" | "table" | "image" | "map" | "card";

export interface ChatBlock {
  kind: ChatBlockKind;
  data: Record<string, unknown>;
}

export interface ChatBlockEnvelope {
  text: string;
  blocks: ChatBlock[];
  event?: string | null;
}

export interface FileBlockData {
  artifact_id: string;
  title: string;
  filename: string;
  mime_type: string;
  download_url: string;
  size_bytes?: number | null;
}

export interface TableBlockData {
  title?: string | null;
  columns: string[];
  rows: string[][];
  footnote?: string | null;
}

export interface CardBlockData {
  title: string;
  lines: string[];
  metric?: string | null;
  metric_label?: string | null;
  cta_label?: string | null;
  cta_url?: string | null;
  tone?: "info" | "success" | "warning";
}

export function isChatBlock(value: unknown): value is ChatBlock {
  if (!value || typeof value !== "object") return false;
  const v = value as { kind?: unknown; data?: unknown };
  return (
    typeof v.kind === "string" &&
    ["text", "file", "table", "image", "map", "card"].includes(v.kind) &&
    !!v.data &&
    typeof v.data === "object"
  );
}

export function asFileBlock(block: ChatBlock): FileBlockData | null {
  if (block.kind !== "file") return null;
  const d = block.data as Partial<FileBlockData>;
  if (!d.artifact_id || !d.download_url || !d.filename) return null;
  return d as FileBlockData;
}

export function asTableBlock(block: ChatBlock): TableBlockData | null {
  if (block.kind !== "table") return null;
  const d = block.data as Partial<TableBlockData>;
  if (!Array.isArray(d.columns) || !Array.isArray(d.rows)) return null;
  if (d.rows.some((row) => !Array.isArray(row) || row.length !== d.columns!.length)) {
    return null;
  }
  return d as TableBlockData;
}

export function asCardBlock(block: ChatBlock): CardBlockData | null {
  if (block.kind !== "card") return null;
  const d = block.data as Partial<CardBlockData>;
  if (!d.title || !Array.isArray(d.lines)) return null;
  return d as CardBlockData;
}

export function formatBytes(size?: number | null): string {
  if (!size && size !== 0) return "";
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}
