import assert from "node:assert/strict";
import test from "node:test";

import { auditProject, parseSitemap, runAudit } from "../scripts/audit-discovery.mjs";

const NOW = new Date("2026-12-06T00:00:00Z");

function response(status, body = "", headers = {}) {
  return {
    status,
    ok: status >= 200 && status < 300,
    url: "https://mgifford.github.io/example/sitemap.xml",
    headers: new Headers(headers),
    text: async () => body
  };
}

function repo(overrides = {}) {
  return {
    name: "example",
    fullName: "mgifford/example",
    hasPages: true,
    homepage: "",
    ...overrides
  };
}

test("parses a valid in-scope urlset", () => {
  const xml = `<?xml version="1.0"?><urlset><url><loc>https://mgifford.github.io/example/</loc></url><url><loc>https://mgifford.github.io/example/a</loc></url></urlset>`;
  const result = parseSitemap(xml, "https://mgifford.github.io/example/");
  assert.equal(result.valid, true);
  assert.equal(result.urls.length, 2);
});

test("rejects nested indexes, out-of-scope URLs and malformed XML", () => {
  assert.equal(parseSitemap("<sitemapindex></sitemapindex>", "https://mgifford.github.io/example/").reason, "nested-sitemap-index");
  assert.equal(
    parseSitemap("<urlset><url><loc>https://example.com/</loc></url></urlset>", "https://mgifford.github.io/example/").valid,
    false
  );
  assert.equal(parseSitemap("not xml", "https://mgifford.github.io/example/").reason, "not-a-urlset");
});

test("verifies a sitemap and records a content hash", async () => {
  const result = await auditProject(repo(), {
    owner: "mgifford",
    fetchImpl: async () =>
      response(200, "<urlset><url><loc>https://mgifford.github.io/example/</loc></url></urlset>", { etag: '"v1"' }),
    now: NOW
  });
  assert.equal(result.status, "verified");
  assert.equal(result.urls, 1);
  assert.match(result.hash, /^[a-f0-9]{64}$/);
  assert.equal(result.verifiedAt, NOW.toISOString());
});

test("304 reuses prior state without changing verification time", async () => {
  const prior = {
    status: "verified",
    urls: 1,
    hash: "a".repeat(64),
    verifiedAt: "2026-12-01T00:00:00Z",
    etag: '"v1"',
    lastValid: { verifiedAt: "2026-12-01T00:00:00Z" }
  };
  const result = await auditProject(repo(), {
    owner: "mgifford",
    prior,
    fetchImpl: async () => response(304, "", { etag: '"v1"' }),
    now: NOW
  });
  assert.equal(result.status, "verified");
  assert.equal(result.verifiedAt, prior.verifiedAt);
  assert.equal(result.hash, prior.hash);
});

test("temporary failures retain last-known-valid data", async () => {
  const prior = {
    status: "verified",
    urls: 2,
    hash: "b".repeat(64),
    verifiedAt: "2026-12-01T00:00:00Z",
    lastValid: { sitemap: "https://mgifford.github.io/example/sitemap.xml", urls: 2, hash: "b".repeat(64), verifiedAt: "2026-12-01T00:00:00Z" }
  };
  const result = await auditProject(repo(), {
    owner: "mgifford",
    prior,
    fetchImpl: async () => {
      throw new Error("network down");
    },
    now: NOW
  });
  assert.equal(result.status, "unavailable");
  assert.equal(result.lastValid.urls, 2);
  assert.equal(result.verifiedAt, prior.verifiedAt);
});

test("missing and invalid sitemaps are distinct from unavailability", async () => {
  const missing = await auditProject(repo(), { owner: "mgifford", fetchImpl: async () => response(404), now: NOW });
  const invalid = await auditProject(repo(), {
    owner: "mgifford",
    fetchImpl: async () => response(200, "<sitemapindex/>", {}),
    now: NOW
  });
  assert.equal(missing.status, "missing");
  assert.equal(invalid.status, "invalid");
});

test("bounded runs rotate through projects and do not duplicate work", async () => {
  const data = {
    owner: "mgifford",
    repos: [repo({ fullName: "mgifford/a", name: "a" }), repo({ fullName: "mgifford/b", name: "b" }), repo({ fullName: "mgifford/c", name: "c" })]
  };
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    return response(200, "<urlset><url><loc>https://mgifford.github.io/a/</loc></url></urlset>");
  };
  const first = await runAudit(data, { projects: {}, cursor: 0 }, { fetchImpl, maxUrls: 2, now: NOW });
  assert.equal(calls.length, 2);
  assert.equal(first.cursor, 2);
  const second = await runAudit(data, first, { fetchImpl, maxUrls: 2, now: NOW });
  assert.equal(calls.length, 4);
  assert.ok(second.projects["mgifford/a"]);
  assert.ok(second.projects["mgifford/b"]);
});
