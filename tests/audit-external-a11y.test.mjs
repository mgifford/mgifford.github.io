import assert from "node:assert/strict";
import test from "node:test";

import { eligibleProjects, refreshDelay, runExternalA11yAudit, statusFor, summarizeViolations } from "../scripts/audit-external-a11y.mjs";

test("scope includes only public Atlas-host HTTPS sites and deduplicates URLs", () => {
  const data = {
    owner: "mgifford",
    repos: [
      { fullName: "mgifford/a", name: "a", homepage: "https://mgifford.github.io/a/" },
      { fullName: "mgifford/b", name: "b", homepage: "http://mgifford.github.io/b/" },
      { fullName: "mgifford/c", name: "c", homepage: "https://example.test/" },
      { fullName: "mgifford/d", name: "d", hasPages: true },
      { fullName: "mgifford/e", name: "a", homepage: "https://mgifford.github.io/a/" }
    ]
  };
  const projects = eligibleProjects(data);
  assert.deepEqual(projects.map((item) => item.repo.fullName), ["mgifford/a", "mgifford/d"]);
});

test("summarizes axe results by impact and sorts serious first", () => {
  const summary = summarizeViolations([
    { id: "minor-rule", impact: "minor", nodes: [{}, {}] },
    { id: "serious-rule", impact: "serious", nodes: [{}] }
  ]);
  assert.equal(summary.total, 2);
  assert.equal(summary.serious, 1);
  assert.equal(summary.minor, 1);
  assert.equal(summary.violations[0].id, "serious-rule");
  assert.equal(summary.violations[1].nodes, 2);
});

test("serious or critical findings fail; moderate findings warn; clean passes", () => {
  assert.equal(statusFor({ critical: 1, serious: 0, total: 1 }), "fail");
  assert.equal(statusFor({ critical: 0, serious: 1, total: 1 }), "fail");
  assert.equal(statusFor({ critical: 0, serious: 0, total: 1 }), "warning");
  assert.equal(statusFor({ critical: 0, serious: 0, total: 0 }), "pass");
});

test("recognizes meta refresh redirects and ignores plain reloads", () => {
  const here = "https://mgifford.github.io/a/";
  assert.equal(refreshDelay("0; url=reports/", here), 0);
  assert.equal(refreshDelay("3;URL='https://mgifford.github.io/b/'", here), 3);
  assert.equal(refreshDelay("30", here), null);
  assert.equal(refreshDelay("0; url=./", here), null);
  assert.equal(refreshDelay("", here), null);
});

const auditData = {
  owner: "mgifford",
  repos: ["a", "b", "c"].map((name) => ({ fullName: `mgifford/${name}`, name, homepage: `https://mgifford.github.io/${name}/` }))
};

// A browser whose page never loads for `/b/`, and answers 404 everywhere else.
function stallingBrowser(events) {
  return async () => {
    events.push("launch");
    return {
      newContext: async () => ({
        newPage: async () => ({
          goto: (url) => (url.endsWith("/b/") ? new Promise(() => {}) : Promise.resolve({ status: () => 404, ok: () => false }))
        }),
        close: async () => {}
      }),
      close: async () => {}
    };
  };
}

test("a stalled site times out as unable-to-verify and later sites still run", async () => {
  const events = [];
  const report = await runExternalA11yAudit(auditData, {}, { launch: stallingBrowser(events), siteTimeoutMs: 20 });
  assert.equal(report.projects["mgifford/b"].status, "unable-to-verify");
  assert.match(report.projects["mgifford/b"].reason, /timed out/);
  assert.equal(report.projects["mgifford/c"].reason, "HTTP 404");
  assert.equal(events.length, 2, "the browser restarts after a stall");
});

test("progress is saved after every site, so an interrupted run resumes further on", async () => {
  const cursors = [];
  await runExternalA11yAudit(auditData, { cursor: 1 }, {
    maxProjects: 2,
    launch: stallingBrowser([]),
    siteTimeoutMs: 20,
    onProgress: async (report) => cursors.push([report.cursor, Object.keys(report.projects).length])
  });
  assert.deepEqual(cursors, [[2, 1], [0, 2]]);
});
