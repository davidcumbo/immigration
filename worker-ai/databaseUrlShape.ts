/** Redacted DSN shape. Never returns the host, user, password, or full URL. */

export type DatabaseHostKind =
  | "missing"
  | "supabase_pooler"
  | "supabase_direct"
  | "other"
  | "unparseable";

export type DatabasePoolMode =
  | "missing"
  | "unparseable"
  | "session"
  | "transaction"
  | "direct"
  | "pooler_port_omitted"
  | "unknown";

export interface DatabaseUrlShape {
  configured: boolean;
  /** Null when the URL does not write a port. An omitted port is not 5432. */
  port: string | null;
  explicit_port: boolean;
  sslmode: boolean;
  host_kind: DatabaseHostKind;
  mode: DatabasePoolMode;
}

export function databaseUrlShape(raw: string | undefined): DatabaseUrlShape {
  const value = (raw || "").trim();
  if (!value) {
    return {
      configured: false,
      port: null,
      explicit_port: false,
      sslmode: false,
      host_kind: "missing",
      mode: "missing",
    };
  }
  try {
    const normalized = value.replace(/^postgres(ql)?(\+[a-z0-9]+)?:\/\//i, "https://");
    const parsed = new URL(normalized);
    const host = parsed.hostname.toLowerCase();
    const host_kind: DatabaseHostKind = host.includes("pooler.supabase")
      ? "supabase_pooler"
      : host.includes("supabase.co")
        ? "supabase_direct"
        : host
          ? "other"
          : "missing";
    const explicit_port = parsed.port !== "";
    const port = explicit_port ? parsed.port : null;
    return {
      configured: true,
      port,
      explicit_port,
      sslmode: /[?&]sslmode=/i.test(value),
      host_kind,
      mode: poolMode(host_kind, port),
    };
  } catch {
    return {
      configured: true,
      port: null,
      explicit_port: false,
      sslmode: /[?&]sslmode=/i.test(value),
      host_kind: "unparseable",
      mode: "unparseable",
    };
  }
}

function poolMode(host_kind: DatabaseHostKind, port: string | null): DatabasePoolMode {
  if (host_kind === "supabase_pooler" && port === "5432") return "session";
  if (host_kind === "supabase_pooler" && port === "6543") return "transaction";
  if (host_kind === "supabase_pooler" && port === null) return "pooler_port_omitted";
  if (host_kind === "supabase_direct" && port === "6543") return "transaction";
  if (host_kind === "supabase_direct" && (port === "5432" || port === null)) return "direct";
  return "unknown";
}
