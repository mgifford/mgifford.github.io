import assert from "node:assert/strict";
import test from "node:test";

import { runProjectMetadataIngestion } from "../scripts/ingest-project-metadata.mjs";

const REPO = {
  id: 42,
  fullName: "mgifford/example",
  name: "example",
  defaultBranch: "main",
  hasPages: false
};

function declaration(overrides = {}) {
  return {
    schemaVersion: "0.1.0",
    id: "https://mgifford.github.io/projects.json#repo-42",
    name: "Example",
    description: "A sufficiently long project description for validation.",
    repository: { url: "https://github.com/mgifford/example", id: 42, fullName: "mgifford/example" },
    status: "active",
    metadata: { provenance: "project-declared", verifiedAt: "2026-12-05T00:00:00Z" },
    ...overrides
  };
}

function response(status, body = "", etag = null) {
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: new Headers(etag ? { etag } : {}),
    text: async () => (typeof body === "string" ? body : JSON.stringify(body))
  };
}

test("ingests a valid declaration with provenance", async () => {
  const data = { owner: "mgifford", repos: [REPO] };
  const result = await runProjectMetadataIngestion(data, {}, {
    maxProjects: 1,
    fetchImpl: async () => response(200, declaration(), '"v1"')
  });
  assert.equal(result.summary.valid, 1);
  assert.equal(result.projects[REPO.fullName].status, "valid");
  assert.equal(result.projects[REPO.fullName].data.metadata.provenance, "project-declared");
  assert.equal(result.cursor, 0);
});

test("rejects a declaration whose repository id does not match", async () => {
  const data = { owner: "mgifford", repos: [REPO] };
  const result = await runProjectMetadataIngestion(data, {}, {
    maxProjects: 1,
    fetchImpl: async () => response(200, declaration({ repository: { ...declaration().repository, id: 99 } }))
  });
  assert.equal(result.projects[REPO.fullName].status, "invalid");
  assert.match(result.projects[REPO.fullName].errors[0], /does not match/);
});

test("records a missing project.json without inventing metadata", async () => {
  const data = { owner: "mgifford", repos: [REPO] };
  const result = await runProjectMetadataIngestion(data, {}, {
    maxProjects: 1,
    fetchImpl: async () => response(404)
  });
  assert.equal(result.projects[REPO.fullName].status, "missing");
  assert.equal(result.projects[REPO.fullName].data, undefined);
});

test("304 reuses the previous valid declaration", async () => {
  const data = { owner: "mgifford", repos: [REPO] };
  const prior = {
    cursor: 0,
    projects: {
      [REPO.fullName]: {
        status: "valid",
        etag: '"v1"',
        hash: "abc",
        verifiedAt: "2026-12-05T00:00:00Z",
        data: declaration()
      }
    }
  };
  const result = await runProjectMetadataIngestion(data, prior, {
    maxProjects: 1,
    fetchImpl: async () => response(304)
  });
  assert.equal(result.projects[REPO.fullName].status, "valid");
  assert.equal(result.projects[REPO.fullName].hash, "abc");
});

test("rotates the selected project set", async () => {
  const data = {
    owner: "mgifford",
    repos: [REPO, { ...REPO, id: 43, fullName: "mgifford/second", name: "second" }]
  };
  const result = await runProjectMetadataIngestion(data, { cursor: 0 }, {
    maxProjects: 1,
    fetchImpl: async () => response(404)
  });
  assert.equal(Object.keys(result.projects).length, 1);
  assert.equal(result.cursor, 1);
});

test("adopted declarations are rechecked before new discovery", async () => {
  const second = { ...REPO, id: 43, fullName: "mgifford/second", name: "second" };
  const data = { owner: "mgifford", repos: [REPO, second] };
  const prior = {
    cursor: 0,
    projects: {
      [second.fullName]: {
        status: "valid",
        etag: '"v2"',
        hash: "def",
        verifiedAt: "2026-12-05T00:00:00Z",
        data: declaration({
          id: "https://mgifford.github.io/projects.json#repo-43",
          repository: { url: "https://github.com/mgifford/second", id: 43, fullName: "mgifford/second" }
        })
      }
    }
  };
  let requested = "";
  const result = await runProjectMetadataIngestion(data, prior, {
    maxProjects: 1,
    fetchImpl: async (url) => {
      requested = url;
      return response(304);
    }
  });
  assert.match(requested, /mgifford\/second\/main\/project\.json/);
  assert.equal(result.projects[second.fullName].status, "valid");
});
