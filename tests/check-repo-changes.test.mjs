import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { checkRepoChanges, fingerprintRepos } from "../scripts/check-repo-changes.mjs";

const repos = [
  {
    id: 1,
    full_name: "mgifford/example",
    name: "example",
    updated_at: "2026-12-05T00:00:00Z",
    pushed_at: "2026-12-05T00:00:00Z",
    archived: false,
    visibility: "public",
    homepage: "",
    has_pages: true,
    default_branch: "main"
  }
];

function response(status, body, etag = null) {
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: new Headers(etag ? { etag } : {}),
    json: async () => body
  };
}

test("first run reports a change and writes state", async () => {
  const dir = await mkdtemp(join(tmpdir(), "atlas-repo-check-"));
  const statePath = join(dir, "state.json");
  try {
    const result = await checkRepoChanges({
      token: "test",
      statePath,
      fetchImpl: async () => response(200, repos, '"v1"')
    });
    assert.equal(result.changed, true);
    const state = JSON.parse(await readFile(statePath, "utf8"));
    assert.equal(state.etag, '"v1"');
    assert.equal(state.fingerprint, fingerprintRepos(repos));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("304 does not report a change", async () => {
  const dir = await mkdtemp(join(tmpdir(), "atlas-repo-check-"));
  const statePath = join(dir, "state.json");
  try {
    await writeFile(statePath, JSON.stringify({ etag: '"v1"', fingerprint: fingerprintRepos(repos) }));
    const result = await checkRepoChanges({
      token: "test",
      statePath,
      fetchImpl: async () => response(304, null, '"v1"')
    });
    assert.equal(result.changed, false);
    assert.equal(result.reason, "not-modified");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("same payload with a new ETag does not churn state", async () => {
  const dir = await mkdtemp(join(tmpdir(), "atlas-repo-check-"));
  const statePath = join(dir, "state.json");
  try {
    await writeFile(statePath, JSON.stringify({ etag: '"v1"', fingerprint: fingerprintRepos(repos) }));
    const before = await readFile(statePath, "utf8");
    const result = await checkRepoChanges({
      token: "test",
      statePath,
      fetchImpl: async () => response(200, repos, '"v2"')
    });
    assert.equal(result.changed, false);
    assert.equal(await readFile(statePath, "utf8"), before);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("a changed repository reports a change", async () => {
  const dir = await mkdtemp(join(tmpdir(), "atlas-repo-check-"));
  const statePath = join(dir, "state.json");
  try {
    await writeFile(statePath, JSON.stringify({ etag: '"v1"', fingerprint: fingerprintRepos(repos) }));
    const changed = [{ ...repos[0], updated_at: "2026-12-06T00:00:00Z" }];
    const result = await checkRepoChanges({
      token: "test",
      statePath,
      fetchImpl: async () => response(200, changed, '"v3"')
    });
    assert.equal(result.changed, true);
    assert.equal(result.reason, "metadata-changed");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("missing token fails closed", async () => {
  await assert.rejects(checkRepoChanges({ token: "" }), /required/);
});
