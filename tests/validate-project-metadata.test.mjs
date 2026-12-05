import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { validateProjectMetadata } from "../scripts/validate-project-metadata.mjs";

function base() {
  return {
    schemaVersion: "0.1.0",
    id: "https://mgifford.github.io/projects.json#repo-1",
    name: "Example project",
    description: "A valid example project description for tests.",
    repository: {
      url: "https://github.com/mgifford/example",
      id: 1,
      fullName: "mgifford/example",
      defaultBranch: "main"
    },
    status: "unknown",
    metadata: {
      provenance: "project-declared",
      verifiedAt: "2026-12-05T00:00:00Z"
    }
  };
}

test("the committed example matches the convention", async () => {
  const example = JSON.parse(await readFile("schema/examples/project.json", "utf8"));
  const result = validateProjectMetadata(example);
  assert.deepEqual(result.errors, []);
  assert.equal(result.valid, true);
});

test("rejects missing required fields and unknown top-level fields", () => {
  const missing = base();
  delete missing.id;
  assert.equal(validateProjectMetadata(missing).valid, false);

  const unknown = { ...base(), trustedCommand: "rm -rf /" };
  assert.match(validateProjectMetadata(unknown).errors.join("\n"), /Unknown top-level field/);
});

test("rejects insecure or malformed repository and website URLs", () => {
  const httpRepo = base();
  httpRepo.repository.url = "http://github.com/mgifford/example";
  assert.match(validateProjectMetadata(httpRepo).errors.join("\n"), /repository\.url must be an HTTPS URL/);

  const httpSite = { ...base(), website: { url: "http://example.test/" } };
  assert.equal(validateProjectMetadata(httpSite).valid, true, "HTTP websites are allowed but remain unverified");

  const badSite = { ...base(), website: { url: "javascript:alert(1)" } };
  assert.equal(validateProjectMetadata(badSite).valid, false);
});

test("enforces status, provenance and relationship vocabularies", () => {
  const badStatus = { ...base(), status: "shipped" };
  assert.match(validateProjectMetadata(badStatus).errors.join("\n"), /status must be one of/);

  const badProvenance = { ...base(), metadata: { ...base().metadata, provenance: "vibes" } };
  assert.match(validateProjectMetadata(badProvenance).errors.join("\n"), /metadata\.provenance/);

  const badRelation = {
    ...base(),
    relatedProjects: [
      {
        id: "https://mgifford.github.io/projects.json#repo-2",
        relation: "integratesWith",
        provenance: "project-declared"
      }
    ]
  };
  assert.match(validateProjectMetadata(badRelation).errors.join("\n"), /not in the vocabulary/);
});

test("enforces description and topic constraints", () => {
  const short = { ...base(), description: "too short" };
  assert.equal(validateProjectMetadata(short).valid, false);

  const badTopic = { ...base(), topics: ["Not A Slug"] };
  assert.match(validateProjectMetadata(badTopic).errors.join("\n"), /Invalid topic slug/);
});
