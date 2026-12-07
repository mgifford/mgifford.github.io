import assert from "node:assert/strict";
import test from "node:test";

import { classify, runWebsiteAudit } from "../scripts/audit-websites.mjs";

const data = {
  owner: "mgifford",
  repos: [{ fullName: "mgifford/example", name: "example", homepage: "https://mgifford.github.io/example/", hasPages: true }]
};

function response(status, url = "https://mgifford.github.io/example/") {
  return { status, url, body: null };
}

test("classifies 2xx as live and 404/410 as missing", () => {
  assert.equal(classify({ status: 200 }), "live");
  assert.equal(classify({ status: 404 }), "missing");
  assert.equal(classify({ status: 410 }), "missing");
  assert.equal(classify({ status: 503 }), "unavailable");
});

test("records live and missing website status", async () => {
  const live = await runWebsiteAudit(data, { fetchImpl: async () => response(200) });
  assert.equal(live.projects["mgifford/example"].status, "live");
  const missing = await runWebsiteAudit(data, { fetchImpl: async () => response(404) });
  assert.equal(missing.projects["mgifford/example"].status, "missing");
  assert.equal(missing.summary.missing, 1);
});

test("network failures stay unverified rather than being called dead", async () => {
  const result = await runWebsiteAudit(data, { fetchImpl: async () => { throw new Error("fetch failed"); } });
  assert.equal(result.projects["mgifford/example"].status, "unverified");
  assert.equal(result.summary.unverified, 1);
});
