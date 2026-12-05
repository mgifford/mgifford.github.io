import assert from "node:assert/strict";
import test from "node:test";

import { auditLinkProject, extractLinks, parseHead } from "../scripts/audit-links.mjs";

const NOW = new Date("2026-12-06T00:00:00Z");
const SITE = "https://mgifford.github.io/example/";

function response(status, body = "", headers = {}) {
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: new Headers(headers),
    body: { cancel: async () => {} },
    text: async () => body
  };
}

function repo(overrides = {}) {
  return { fullName: "mgifford/example", name: "example", homepage: SITE, hasPages: true, ...overrides };
}

test("parses canonical and robots directives", () => {
  const head = parseHead('<head><link rel="canonical" href="https://mgifford.github.io/example/"><meta name="robots" content="noindex, nofollow"></head>');
  assert.equal(head.canonical, "https://mgifford.github.io/example/");
  assert.match(head.robots, /noindex/);
});

test("extracts only unique same-origin HTTP links", () => {
  const links = extractLinks(
    '<a href="/a">A</a><a href="#fragment">F</a><a href="mailto:x@example.com">M</a><a href="https://elsewhere.test/">E</a><a href="/a">A2</a>',
    SITE
  );
  assert.deepEqual(links, ["https://mgifford.github.io/a"]);
});

test("records a redirect chain and a matching canonical", async () => {
  const pages = new Map([
    ["http://mgifford.github.io/example/", response(301, "", { location: "https://mgifford.github.io/example/" })],
    [SITE, response(200, '<head><link rel="canonical" href="https://mgifford.github.io/example/"></head><a href="/ok">ok</a>', { "content-type": "text/html" })],
    ["https://mgifford.github.io/ok", response(200, "ok", { "content-type": "text/html" })]
  ]);
  const record = await auditLinkProject(repo({ homepage: "http://mgifford.github.io/example/" }), {
    fetchImpl: async (url) => pages.get(url) || response(404),
    now: NOW
  });
  assert.equal(record.redirects.count, 1);
  assert.equal(record.canonical.status, "pass");
  assert.equal(record.overall, "pass");
  assert.equal(record.verifiedAt, NOW.toISOString());
});

test("a broken same-origin link fails the project", async () => {
  const pages = new Map([
    [SITE, response(200, '<head><link rel="canonical" href="https://mgifford.github.io/example/"></head><a href="/missing">missing</a>', { "content-type": "text/html" })],
    ["https://mgifford.github.io/missing", response(404)]
  ]);
  const record = await auditLinkProject(repo(), { fetchImpl: async (url) => pages.get(url) || response(404), now: NOW });
  assert.equal(record.links[0].status, "fail");
  assert.equal(record.overall, "fail");
});

test("canonical mismatches and cross-origin redirects are warnings", async () => {
  const pages = new Map([
    [SITE, response(301, "", { location: "https://www.example.test/" })],
    ["https://www.example.test/", response(200, '<head><link rel="canonical" href="https://mgifford.github.io/other/"></head>', { "content-type": "text/html" })]
  ]);
  const record = await auditLinkProject(repo(), { fetchImpl: async (url) => pages.get(url) || response(404), now: NOW });
  assert.equal(record.redirects.crossOrigin, true);
  assert.equal(record.canonical.reason, "cross-origin");
  assert.equal(record.overall, "warning");
});

test("a missing canonical is a warning and noindex is disclosed", async () => {
  const pages = new Map([
    [SITE, response(200, '<head><meta name="robots" content="noindex"></head>', { "content-type": "text/html" })]
  ]);
  const record = await auditLinkProject(repo(), { fetchImpl: async (url) => pages.get(url) || response(404), now: NOW });
  assert.equal(record.canonical.status, "warning");
  assert.equal(record.robots.noindex, true);
  assert.equal(record.overall, "warning");
});
