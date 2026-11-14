#!/usr/bin/env node
/**
 * Live edge path: mint member JWT → POST /api/ai/turn (202 enqueue) → SSE case stream.
 * Prefer pages.dev (no zone managed challenge) over immitrip.com.
 *
 *   node scripts/panfilo-edge-e2e-live.mjs
 */
import { spawnSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";

const BASES = [
  "https://immi7.pages.dev",
  "https://immitrip.com",
];

function mintToken() {
  const r = spawnSync(process.execPath, ["scripts/load/mint-load-token.mjs"], {
    encoding: "utf8",
  });
  if (r.status !== 0 || !r.stdout?.trim()) {
    throw new Error(`mint failed: ${(r.stderr || r.stdout || "").slice(0, 400)}`);
  }
  return r.stdout.trim();
}

async function postTurn(base, token, body) {
  const res = await fetch(`${base}/api/ai/turn`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
      accept: "application/json",
    },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* */
  }
  return { status: res.status, json, text: text.slice(0, 300), base };
}

async function readSse(base, token, caseId, eventId, timeoutMs = 45000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  const events = [];
  try {
    const res = await fetch(`${base}/api/panfilo/case/stream?caseId=${encodeURIComponent(caseId)}`, {
      headers: {
        authorization: `Bearer ${token}`,
        accept: "text/event-stream",
      },
      signal: ctrl.signal,
    });
    if (!res.ok || !res.body) {
      return { status: res.status, events, error: `stream_http_${res.status}` };
    }
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = "";
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      const parts = buf.split("\n\n");
      buf = parts.pop() || "";
      for (const block of parts) {
        const dataLine = block
          .split("\n")
          .map((l) => l.trim())
          .find((l) => l.startsWith("data:"));
        if (!dataLine) continue;
        const raw = dataLine.slice(5).trim();
        try {
          const ev = JSON.parse(raw);
          events.push(ev);
          const type = ev?.type || ev?.event || "";
          const id = ev?.event_id || ev?.turn_event_id || "";
          if (
            (type === "agent_response" || type === "agent_error" || type === "final") &&
            (!eventId || !id || id === eventId)
          ) {
            clearTimeout(timer);
            try {
              reader.cancel();
            } catch {
              /* */
            }
            return { status: res.status, events, terminal: ev };
          }
        } catch {
          /* */
        }
      }
    }
    return { status: res.status, events };
  } catch (e) {
    return { status: 0, events, error: String(e?.name || e).slice(0, 120) };
  } finally {
    clearTimeout(timer);
  }
}

async function main() {
  const token = mintToken();
  const message = `Edge e2e ${new Date().toISOString()} — what documents do I need for a Schengen short stay? Cite official sources.`;
  let turn = null;
  for (const base of BASES) {
    turn = await postTurn(base, token, {
      message,
      language: "en",
      clientMessageId: crypto.randomUUID(),
    });
    if (turn.status === 202 || turn.status === 200 || (turn.status && turn.status < 500 && turn.status !== 403)) {
      break;
    }
  }
  if (!turn || ![200, 202].includes(turn.status)) {
    console.log(JSON.stringify({ ok: false, stage: "turn", turn }, null, 2));
    process.exit(1);
  }

  const queued = turn.json || {};
  const caseId = queued.caseId || queued.case_id;
  const eventId = queued.eventId || queued.event_id;
  const threadId = queued.threadId || queued.thread_id;
  if (turn.status === 202 && (!caseId || !threadId)) {
    console.log(JSON.stringify({ ok: false, stage: "queued_shape", turn }, null, 2));
    process.exit(1);
  }

  // Direct model path (200) still proves Social turn; 202 is the 100k enqueue path.
  if (turn.status === 200) {
    console.log(
      JSON.stringify(
        {
          ok: true,
          path: "direct_or_legacy",
          status: 200,
          base: turn.base,
          note: "Worker returned 200 — runtimeOwnsTurn may be false on this host path",
          keys: Object.keys(queued),
        },
        null,
        2,
      ),
    );
    process.exit(0);
  }

  await sleep(500);
  const stream = await readSse(turn.base, token, caseId, eventId);
  const types = stream.events.map((e) => e?.type || e?.event).filter(Boolean);
  const terminal = stream.terminal || stream.events.find((e) => e?.type === "agent_response" || e?.type === "agent_error");
  const ok = !!terminal && terminal.type !== "agent_error";
  console.log(
    JSON.stringify(
      {
        ok,
        path: "edge_enqueue_sse",
        base: turn.base,
        status: turn.status,
        caseId,
        eventId,
        threadId,
        stream_status: stream.status,
        stream_error: stream.error || null,
        event_types: types.slice(0, 20),
        terminal_type: terminal?.type || null,
        agent_error: terminal?.type === "agent_error" ? String(terminal?.error || terminal?.message || "").slice(0, 180) : null,
        text_prefix:
          typeof terminal?.text === "string"
            ? terminal.text.slice(0, 120)
            : typeof terminal?.message === "string"
              ? terminal.message.slice(0, 120)
              : null,
      },
      null,
      2,
    ),
  );
  process.exit(ok ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
