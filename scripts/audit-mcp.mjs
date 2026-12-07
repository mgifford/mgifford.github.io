#!/usr/bin/env node
/**
 * Read-only MCP endpoint audit.
 *
 * For every server in .well-known/mcp-servers.json this fetches the declared
 * card, performs an MCP initialize handshake and tools/list, then compares the
 * live server identity and tool names with the card. It never calls a tool and
 * never sends credentials.
 */

import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";

const DIRECTORY = ".well-known/mcp-servers.json";
const OUTPUT = "data/generated/discovery/mcp.json";
const TIMEOUT_MS = 10_000;
const PROTOCOL_VERSION = "2024-11-05";

function isSafeEndpoint(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password) return false;
    if (["localhost", "127.0.0.1", "::1"].includes(url.hostname)) return false;
    if (/^(10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(url.hostname)) return false;
    return true;
  } catch {
    return false;
  }
}

/** Parses a JSON or SSE JSON-RPC response. */
export function parseRpcBody(text) {
  if (!text || !text.trim()) return null;
  const trimmed = text.trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    const dataLines = trimmed
      .split(/\r?\n/)
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trim())
      .filter((line) => line && line !== "[DONE]");
    for (const line of dataLines.reverse()) {
      try {
        return JSON.parse(line);
      } catch {
        // Keep looking for a complete JSON event.
      }
    }
    return null;
  }
}

async function fetchCard(url, fetchImpl) {
  const response = await fetchImpl(url, {
    headers: { Accept: "application/json", "User-Agent": "project-atlas-mcp-audit" },
    signal: AbortSignal.timeout(TIMEOUT_MS)
  });
  if (!response.ok) throw new Error(`card HTTP ${response.status}`);
  return response.json();
}

async function rpc(endpoint, payload, sessionId, fetchImpl) {
  const headers = {
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
    "User-Agent": "project-atlas-mcp-audit"
  };
  if (sessionId) headers["Mcp-Session-Id"] = sessionId;
  const response = await fetchImpl(endpoint, {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(TIMEOUT_MS)
  });
  const text = await response.text();
  const parsed = parseRpcBody(text);
  return { status: response.status, ok: response.ok, sessionId: response.headers.get("mcp-session-id") || sessionId || null, parsed };
}

function stamp(record, prior, now) {
  if (!prior || JSON.stringify({ ...prior, verifiedAt: null }) !== JSON.stringify({ ...record, verifiedAt: null })) {
    record.verifiedAt = now.toISOString();
  } else {
    record.verifiedAt = prior.verifiedAt;
  }
  return record;
}

/** Audits one advertised server. */
export async function auditServer(server, { fetchImpl = fetch, now = new Date(), prior = null } = {}) {
  const record = {
    name: server.name,
    cardUrl: server.card,
    endpoint: server.endpoint,
    status: "unable-to-verify",
    card: null,
    live: null,
    drift: [],
    verifiedAt: prior?.verifiedAt || null
  };
  if (!isSafeEndpoint(server.endpoint)) {
    record.reason = "endpoint is not a safe public HTTPS URL";
    return record;
  }

  try {
    if (server.card && isSafeEndpoint(server.card)) {
      try {
        const card = await fetchCard(server.card, fetchImpl);
        record.card = {
          name: card.serverInfo?.name || card.name || null,
          version: card.serverInfo?.version || null,
          tools: Array.isArray(card.tools) ? card.tools.map((tool) => tool.name).filter(Boolean).sort() : []
        };
      } catch (error) {
        record.card = { error: String(error.message || error).slice(0, 120) };
        record.drift.push("card unavailable");
      }
    }

    const initialized = await rpc(
      server.endpoint,
      {
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: PROTOCOL_VERSION,
          capabilities: {},
          clientInfo: { name: "project-atlas-mcp-audit", version: "0.1.0" }
        }
      },
      null,
      fetchImpl
    );
    if (!initialized.ok || initialized.parsed?.error) {
      record.reason = initialized.parsed?.error?.message || `initialize HTTP ${initialized.status}`;
      return stamp(record, prior, now);
    }
    const serverInfo = initialized.parsed?.result?.serverInfo || {};
    record.live = {
      name: serverInfo.name || null,
      version: serverInfo.version || null,
      protocolVersion: initialized.parsed?.result?.protocolVersion || null,
      capabilities: initialized.parsed?.result?.capabilities || {}
    };

    const listed = await rpc(
      server.endpoint,
      { jsonrpc: "2.0", id: 2, method: "tools/list", params: {} },
      initialized.sessionId,
      fetchImpl
    );
    if (!listed.ok || listed.parsed?.error) {
      record.reason = listed.parsed?.error?.message || `tools/list HTTP ${listed.status}`;
      return stamp(record, prior, now);
    }
    record.live.tools = (listed.parsed?.result?.tools || []).map((tool) => tool.name).filter(Boolean).sort();

    const card = record.card;
    if (card && !card.error) {
      if (card.name && record.live.name && card.name !== record.live.name) record.drift.push(`name: card ${card.name}, live ${record.live.name}`);
      if (card.version && record.live.version && card.version !== record.live.version) record.drift.push(`version: card ${card.version}, live ${record.live.version}`);
      const cardTools = new Set(card.tools || []);
      const liveTools = new Set(record.live.tools || []);
      for (const name of [...cardTools].filter((name) => !liveTools.has(name)).sort()) record.drift.push(`tool missing live: ${name}`);
      for (const name of [...liveTools].filter((name) => !cardTools.has(name)).sort()) record.drift.push(`tool not in card: ${name}`);
    }
    record.status = record.drift.length ? "warning" : "pass";
    return stamp(record, prior, now);
  } catch (error) {
    record.reason = String(error.message || error).slice(0, 160);
    return stamp(record, prior, now);
  }
}

export async function runMcpAudit(directory, prior = {}, { fetchImpl = fetch, now = new Date() } = {}) {
  const servers = Array.isArray(directory?.servers) ? directory.servers : [];
  const existing = prior.servers || {};
  const records = [];
  for (const server of servers) {
    records.push(await auditServer(server, { fetchImpl, now, prior: existing[server.name] || null }));
  }
  const byName = Object.fromEntries(records.map((record) => [record.name, record]));
  const values = Object.values(byName);
  return {
    schemaVersion: 1,
    summary: {
      checked: values.length,
      pass: values.filter((record) => record.status === "pass").length,
      warning: values.filter((record) => record.status === "warning").length,
      fail: values.filter((record) => record.status === "unable-to-verify").length,
      drifted: values.filter((record) => (record.drift || []).length > 0).length
    },
    servers: byName
  };
}

async function main() {
  const directory = JSON.parse(await readFile(DIRECTORY, "utf8"));
  const prior = existsSync(OUTPUT) ? JSON.parse(await readFile(OUTPUT, "utf8")) : {};
  const next = await runMcpAudit(directory, prior);
  await mkdir("data/generated/discovery", { recursive: true });
  const body = `${JSON.stringify(next, null, 2)}\n`;
  if (body !== `${JSON.stringify(prior, null, 2)}\n`) {
    await writeFile(OUTPUT, body, "utf8");
    console.log(`Updated ${OUTPUT}: ${next.summary.pass} pass, ${next.summary.warning} warning, ${next.summary.fail} unable.`);
  } else {
    console.log(`${OUTPUT} is unchanged.`);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error) => {
    console.error(error.message || error);
    process.exitCode = 1;
  });
}
