import assert from "node:assert/strict";
import test from "node:test";

import {
  buildJsonLd,
  buildLlmsTxt,
  buildProject,
  buildRegistry,
  projectId
} from "../scripts/build-registry.mjs";

function repo(overrides = {}) {
  return {
    id: 42,
    name: "example",
    fullName: "mgifford/example",
    url: "https://github.com/mgifford/example",
    defaultBranch: "main",
    description: "An example project for registry tests.",
    cardTitle: "Example project",
    cardSummary: "An example project for registry tests.",
    summary: "An example project for registry tests.",
    theme: "Accessibility",
    topics: ["a11y", "Open Standards"],
    hasPages: true,
    homepage: "",
    archived: false,
    fork: false,
    featured: true,
    ...overrides
  };
}

function fixture(repos = [repo()]) {
  return {
    owner: "mgifford",
    sourceGeneratedAt: "2026-11-23T18:15:11.144Z",
    freshness: { repoSnapshotGeneratedAt: "2026-11-23T18:15:11.144Z" },
    repos
  };
}

test("stable project ids use the immutable GitHub numeric id", () => {
  assert.equal(projectId(repo()), "https://mgifford.github.io/projects.json#repo-42");
  const record = buildProject(repo(), { owner: "mgifford", snapshotAt: "2026-11-23T18:15:11.144Z" });
  assert.equal(record.id, "https://mgifford.github.io/projects.json#repo-42");
  assert.equal(record.repository.id, 42);
});

test("a missing numeric id fails instead of inventing an identifier", () => {
  assert.throws(() => projectId({ name: "no-id" }), /stable GitHub numeric id/);
});

test("registry records mark website URLs as unverified and preserve status", () => {
  const record = buildProject(repo({ archived: true }), {
    owner: "mgifford",
    snapshotAt: "2026-11-23T18:15:11.144Z"
  });
  assert.equal(record.status, "archived");
  assert.equal(record.website.url, "https://mgifford.github.io/example/");
  assert.equal(record.website.status, "unverified");
  assert.equal(record.documentation.status, "unverified");
  assert.equal(record.metadata.provenance, "github-verified");
  assert.ok(!("maintainers" in record), "maintainer claims must be evidence-backed");
});

test("descriptions are clipped to the schema limit", () => {
  const record = buildProject(repo({ cardSummary: "x".repeat(500) }), {
    owner: "mgifford",
    snapshotAt: "2026-11-23T18:15:11.144Z"
  });
  assert.ok(record.description.length <= 300);
  assert.match(record.description, /\.\.\.$/);
});

test("registry is deterministic and rejects duplicate ids", () => {
  const first = buildRegistry(fixture([repo({ id: 2 }), repo({ id: 1 })]));
  const second = buildRegistry(fixture([repo({ id: 1 }), repo({ id: 2 })]));
  assert.deepEqual(first, second);
  assert.deepEqual(
    first.projects.map((project) => project.repository.id),
    [1, 2]
  );
  assert.throws(() => buildRegistry(fixture([repo(), repo()])), /Duplicate project ids/);
});

test("JSON-LD references every registry project and remains valid JSON", () => {
  const registry = buildRegistry(fixture([repo({ id: 1 }), repo({ id: 2, name: "second", fullName: "mgifford/second" })]));
  const jsonld = buildJsonLd(registry);
  assert.equal(jsonld["@context"], "https://schema.org");

  const list = jsonld["@graph"].find((node) => node["@type"] === "ItemList");
  assert.equal(list.numberOfItems, 2);
  assert.deepEqual(
    list.itemListElement.map((item) => item.position),
    [1, 2]
  );

  const sourceIds = jsonld["@graph"]
    .filter((node) => node["@type"] === "SoftwareSourceCode")
    .map((node) => node["@id"]);
  assert.deepEqual(sourceIds.sort(), registry.projects.map((project) => project.id).sort());

  const visibleOnly = buildJsonLd(registry, { includeIds: new Set([registry.projects[0].id]) });
  const visibleList = visibleOnly["@graph"].find((node) => node["@type"] === "ItemList");
  assert.equal(visibleList.numberOfItems, 1);
});

test("llms.txt is a compact index and does not copy documentation", () => {
  const data = fixture([repo()]);
  const registry = buildRegistry(data);
  const llms = buildLlmsTxt(registry, data);

  assert.match(llms, /^# Project Atlas/m);
  assert.match(llms, /\[Project catalogue\]\(https:\/\/mgifford\.github\.io\/\)/);
  assert.match(llms, /\[Machine-readable project registry\]\(https:\/\/mgifford\.github\.io\/projects\.json\)/);
  assert.match(llms, /## Limitations/);
  assert.doesNotMatch(llms, /<script/i);
  assert.ok(llms.length < 20_000);
});

test("llms.txt no longer promotes a featured project block", () => {
  const data = fixture([repo({ featured: true, cardSummary: "[x](javascript:alert(1)) <script>alert(1)</script>" })]);
  const registry = buildRegistry(data);
  const llms = buildLlmsTxt(registry, data);
  assert.doesNotMatch(llms, /## Featured projects/i);
  assert.doesNotMatch(llms, /<script/i);
});

test("a validated project.json takes precedence and records conflicts", () => {
  const declared = {
    name: "Declared name",
    description: "A declared description that is longer than the GitHub fallback.",
    website: { url: "https://declared.example/" },
    status: "maintained",
    themes: ["Standards"],
    metadata: { provenance: "project-declared", verifiedAt: "2026-12-05T00:00:00Z" }
  };
  const registry = buildRegistry(fixture(), {
    projectMetadata: { projects: { "mgifford/example": { status: "valid", data: declared } } }
  });
  const project = registry.projects[0];
  assert.equal(project.name, "Declared name");
  assert.equal(project.description, declared.description);
  assert.equal(project.website.url, declared.website.url);
  assert.equal(project.status, "maintained");
  assert.equal(project.metadata.provenance, "project-declared");
  assert.ok(project.metadata.conflicts.some((conflict) => conflict.field === "description"));
  assert.ok(project.metadata.conflicts.some((conflict) => conflict.field === "website"));
});
