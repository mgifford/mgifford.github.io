import assert from "node:assert/strict";
import test from "node:test";

import { auditServer, parseRpcBody, runMcpAudit } from "../scripts/audit-mcp.mjs";

const SERVER = {
  name: "Example",
  card: "https://mgifford.github.io/.well-known/mcp.json",
  endpoint: "https://mcp.example.test/mcp"
};
const NOW = new Date("2026-12-06T00:00:00Z");

function jsonResponse(value, status = 200, headers = {}) {
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: new Headers(headers),
    json: async () => value,
    text: async () => JSON.stringify(value)
  };
}

function sseResponse(value) {
  return {
    status: 200,
    ok: true,
    headers: new Headers({ "mcp-session-id": "session-1" }),
    json: async () => value,
    text: async () => `event: message\ndata: ${JSON.stringify(value)}\n\n`
  };
}

function card(tools = ["get_record", "search_records"]) {
  return {
    name: "example-mcp",
    serverInfo: { name: "example", version: "1.0.0" },
    tools: tools.map((name) => ({ name }))
  };
}

function mockFetch({ tools = card(), driftCard = null } = {}) {
  return async (url, options = {}) => {
    if (url === SERVER.card) return jsonResponse(driftCard || tools);
    const payload = JSON.parse(options.body);
    if (payload.method === "initialize") {
      return sseResponse({ jsonrpc: "2.0", id: 1, result: { protocolVersion: "2024-11-05", serverInfo: { name: "example", version: "1.0.0" }, capabilities: { tools: {} } } });
    }
    if (payload.method === "tools/list") {
      return jsonResponse({ jsonrpc: "2.0", id: 2, result: { tools: tools.tools } });
    }
    throw new Error(`unexpected ${payload.method}`);
  };
}

test("parses plain JSON and SSE JSON-RPC bodies", () => {
  assert.equal(parseRpcBody('{"jsonrpc":"2.0","id":1}').id, 1);
  assert.equal(parseRpcBody('event: message\ndata: {"jsonrpc":"2.0","id":2}\n').id, 2);
  assert.equal(parseRpcBody(""), null);
});

test("passes when card and live tools agree", async () => {
  const record = await auditServer(SERVER, { fetchImpl: mockFetch(), now: NOW });
  assert.equal(record.status, "pass");
  assert.deepEqual(record.live.tools, ["get_record", "search_records"]);
  assert.equal(record.verifiedAt, NOW.toISOString());
});

test("warns when the card advertises a tool the live server does not expose", async () => {
  const record = await auditServer(SERVER, {
    fetchImpl: mockFetch({ driftCard: card(["get_record", "search_records", "missing_tool"]) }),
    now: NOW
  });
  assert.equal(record.status, "warning");
  assert.ok(record.drift.some((item) => item.includes("missing_tool")));
});

test("records a failed initialize without trying tools", async () => {
  const record = await auditServer(SERVER, {
    fetchImpl: async (url) => {
      if (url === SERVER.card) return jsonResponse(card());
      return jsonResponse({ jsonrpc: "2.0", id: 1, error: { message: "not ready" } }, 503);
    },
    now: NOW
  });
  assert.equal(record.status, "unable-to-verify");
  assert.match(record.reason, /not ready|503/);
});

test("rejects unsafe endpoints before making a request", async () => {
  const record = await auditServer({ ...SERVER, endpoint: "http://127.0.0.1/mcp" }, { now: NOW });
  assert.equal(record.status, "unable-to-verify");
  assert.match(record.reason, /safe public/);
});

test("deduplicates servers by name and summarizes drift", async () => {
  const directory = { servers: [SERVER, { ...SERVER, name: "Example" }] };
  const audit = await runMcpAudit(directory, {}, { fetchImpl: mockFetch(), now: NOW });
  assert.equal(audit.summary.checked, 1);
  assert.equal(audit.summary.pass, 1);
});
