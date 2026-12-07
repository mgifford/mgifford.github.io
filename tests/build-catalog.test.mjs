import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  renderCard,
  renderCatalogue,
  renderIndexRegions,
  replaceRegion,
  selectCatalogueRepos
} from "../scripts/build-catalog.mjs";

const baseRepo = {
  name: "example",
  url: "https://github.com/mgifford/example",
  defaultBranch: "main",
  description: "An example project.",
  cardTitle: "Example",
  cardSummary: "An example project.",
  summary: "An example project.",
  language: "JavaScript",
  theme: "Accessibility",
  stars: 3,
  watchers: 3,
  hasPages: false,
  homepage: "",
  archived: false,
  featured: false,
  screenshot: "",
  readme: { needsAttention: false },
  aiQuality: { hasAgentsMd: false, hasCopilotInstructions: false }
};

function fixtureData(repos = [baseRepo]) {
  return {
    owner: "mgifford",
    sortingDefaults: { public: "created" },
    displayDefaults: { publicScope: "curated", publicCuratedMax: 60 },
    themes: ["Accessibility"],
    summary: { total: repos.length, archived: 0, featured: 0 },
    freshness: {
      repoSnapshotGeneratedAt: "2026-11-23T18:15:11.144Z",
      screenshotsGeneratedAt: "2026-12-02T04:53:25.929Z",
      activityGeneratedAt: "2026-11-23T20:14:51.558Z",
      repoCountDelta: 0
    },
    activity: { timezone: "America/Toronto" },
    repos
  };
}

test("renders a semantic card with source, website and README links", () => {
  const html = renderCard(
    { ...baseRepo, homepage: "https://example.test/", hasPages: true, screenshot: "src/assets/screenshots/example.png" },
    "mgifford"
  );

  assert.match(html, /<article class="card"/);
  assert.match(html, /<h3 class="card__title">/);
  assert.match(html, /https:\/\/github\.com\/mgifford\/example/);
  assert.match(html, /https:\/\/example\.test\//);
  assert.match(html, /blob\/main\/README\.md/);
  assert.match(html, /alt="Screenshot of Example"/);
  assert.doesNotMatch(html, /<script/i);
});

test("escapes repository metadata used in text and attributes", () => {
  const html = renderCard(
    {
      ...baseRepo,
      name: "evil\" onmouseover=\"alert(1)",
      cardTitle: "<img src=x onerror=alert(1)>",
      cardSummary: "</p><script>alert(1)</script>",
      url: "https://github.com/mgifford/evil\" onmouseover=\"alert(1)",
      homepage: "https://example.test/?q=\"><script>alert(1)</script>"
    },
    "mgifford"
  );

  assert.doesNotMatch(html, /<script/i);
  assert.doesNotMatch(html, /<img src=x/);
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.match(html, /&quot;/);
});

test("selects only public unarchived repositories and respects the curated cap", () => {
  const repos = [
    { ...baseRepo, name: "a", archived: true },
    { ...baseRepo, name: "b" },
    { ...baseRepo, name: "c" },
    { ...baseRepo, name: "d" }
  ];
  const data = fixtureData(repos);
  data.displayDefaults.publicCuratedMax = 2;

  const { visible } = selectCatalogueRepos(data);
  assert.equal(visible.length, 2);
  assert.ok(visible.every((repo) => !repo.archived));
});

test("empty catalogues fail closed instead of publishing a blank page", () => {
  const data = fixtureData([]);
  data.repos = [];
  assert.throws(() => renderCatalogue(data), /empty catalogue/i);
});

test("marked region replacement is deterministic and fails on missing markers", () => {
  const html = "<div><!-- catalogue:start -->old<!-- catalogue:end --></div>";
  const replaced = replaceRegion(html, "catalogue", "new");
  assert.equal(replaced, "<div><!-- catalogue:start -->\nnew\n<!-- catalogue:end --></div>");
  assert.equal(replaceRegion(replaced, "catalogue", "new"), replaced);
  assert.throws(() => replaceRegion("<div></div>", "catalogue", "new"), /missing/i);
});

test("index regions are stable across repeated renders", () => {
  const data = fixtureData([baseRepo, { ...baseRepo, name: "second", cardTitle: "Second" }]);
  assert.deepEqual(renderIndexRegions(data), renderIndexRegions(data));
});

test("generated index.html contains a no-JavaScript catalogue and no owner markup", async () => {
  const html = await readFile("index.html", "utf8");

  assert.match(html, /<h2 id="catalogue-heading"/);
  assert.match(html, /id="repo-grid"/);
  assert.match(html, /class="controls"[^>]*hidden/);
  assert.match(html, /<article class="card"/);
  assert.match(html, /https:\/\/github\.com\/mgifford\//);
  assert.doesNotMatch(html, /id="owner-panel"/);
  assert.doesNotMatch(html, /id="owner-access"/);
  assert.doesNotMatch(html, /id="enable-owner"/);
  assert.doesNotMatch(html, /MGIFFORD_TOKEN/);
  assert.doesNotMatch(html, /<script>alert/);
});

test("a missing website is not rendered as a live link", () => {
  const repo = {
    name: "weekly-dispatch",
    fullName: "mgifford/weekly-dispatch",
    url: "https://github.com/mgifford/weekly-dispatch",
    homepage: "https://mgifford.github.io/weekly-dispatch/",
    hasPages: true,
    websiteCheck: { url: "https://mgifford.github.io/weekly-dispatch/", status: "missing", httpStatus: 404 }
  };
  const html = renderCard(repo, "mgifford");
  assert.match(html, /Website unavailable \(HTTP 404\)/);
  assert.doesNotMatch(html, />Published site</);
});
