import assert from "node:assert/strict";
import test from "node:test";

import { eligibleProjects, statusFor, summarizeViolations } from "../scripts/audit-external-a11y.mjs";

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
