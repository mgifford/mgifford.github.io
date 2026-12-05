import assert from "node:assert/strict";
import test from "node:test";

import { isAvailabilityFailure } from "../scripts/lib/github-api.mjs";
import { summarizeSources } from "../scripts/collect-activity.mjs";

test("transient network and server failures count as availability failures", () => {
  for (const reason of ["network-error: fetch failed", "http-500", "http-503", "retry-exhausted"]) {
    assert.equal(isAvailabilityFailure(reason), true, `${reason} must be an availability failure`);
  }
  assert.equal(isAvailabilityFailure("http-304"), false);
  assert.equal(isAvailabilityFailure(null), false);
});

test("a failed source is not published as ok with zero records", () => {
  const rows = summarizeSources(
    [{ source: "releases", records: 0, requests: 1, reason: "http-500" }],
    { token: "test-token", offline: false, budget: null }
  );
  const releases = rows.find((row) => row.id === "releases");
  assert.equal(releases.status, "unavailable");
  assert.deepEqual(releases.reasons, ["http-500"]);

  const workflows = rows.find((row) => row.id === "workflows");
  assert.equal(workflows.status, "ok", "sources with no observations remain ok");
});

test("partial results are disclosed rather than treated as complete", () => {
  const rows = summarizeSources(
    [{ source: "commits", records: 4, requests: 1, reason: "network-error: reset" }],
    { token: "test-token", offline: false, budget: null }
  );
  const commits = rows.find((row) => row.id === "commits");
  assert.equal(commits.status, "partial");
  assert.deepEqual(commits.reasons, ["network-error: reset"]);
});

test("repository-level errors are represented in coverage", () => {
  const rows = summarizeSources(
    [{ source: "all", records: 0, requests: 0, reason: "error: invalid JSON" }],
    { token: "test-token", offline: false, budget: null }
  );
  const all = rows.find((row) => row.id === "all");
  assert.ok(all, "the all-source group must exist");
  assert.equal(all.status, "unavailable");
  assert.deepEqual(all.reasons, ["error: invalid JSON"]);
});
