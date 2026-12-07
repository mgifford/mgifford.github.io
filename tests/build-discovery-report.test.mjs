import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { buildDiscoveryReport, renderDiscoveryHtml } from "../scripts/build-discovery-report.mjs";

function repo(overrides = {}) {
  return {
    id: 1,
    name: "example",
    fullName: "mgifford/example",
    url: "https://github.com/mgifford/example",
    description: "An example project with a substantive public description.",
    cardSummary: "An example project with a substantive public description.",
    summary: "An example project with a substantive public description.",
    hasPages: true,
    homepage: "",
    archived: false,
    ...overrides
  };
}

function data(repos = [repo()]) {
  return {
    owner: "mgifford",
    sourceGeneratedAt: "2026-11-23T18:15:11.144Z",
    activity: { timezone: "America/Toronto" },
    repos
  };
}

function registry(repos = [repo()]) {
  return {
    projects: repos.map((item) => ({
      id: `https://mgifford.github.io/projects.json#repo-${item.id}`,
      repository: { id: item.id, url: item.url, fullName: item.fullName }
    }))
  };
}

test("reports missing descriptions and unregistered sitemaps as warnings", () => {
  const report = buildDiscoveryReport(data([repo({ description: "short", cardSummary: "short", summary: "short" })]), registry(), { projects: [] }, { catalogueCards: 1 });
  const project = report.projects[0];
  assert.equal(project.checks.description.status, "warning");
  assert.equal(project.checks.website.status, "pass");
  assert.equal(project.checks.sitemap.status, "warning");
  assert.match(project.recommendations.join(" "), /sitemap/i);
  assert.equal(report.summary.descriptionWarnings, 1);
});

test("a registered verified sitemap becomes a pass", () => {
  const report = buildDiscoveryReport(
    data([repo()]),
    registry(),
    { projects: [{ project: "mgifford/example", sitemap: "https://mgifford.github.io/example/sitemap.xml", kind: "urlset", status: "verified" }] },
    { catalogueCards: 1 }
  );
  assert.equal(report.projects[0].checks.sitemap.status, "pass");
});

test("projects without websites are not treated as sitemap failures", () => {
  const report = buildDiscoveryReport(
    data([repo({ hasPages: false, homepage: "" })]),
    registry(),
    { projects: [] },
    { catalogueCards: 1 }
  );
  assert.equal(report.projects[0].checks.website.status, "not-applicable");
  assert.equal(report.projects[0].checks.sitemap.status, "not-applicable");
});

test("live checks remain not tested and no aggregate score is produced", () => {
  const report = buildDiscoveryReport(data(), registry(), { projects: [] }, { catalogueCards: 1 });
  const external = report.siteChecks.find((check) => check.id === "external_urls");
  assert.equal(external.status, "not-tested");
  assert.ok(!("score" in report.summary));
  assert.equal(report.projects[0].checks.projectMetadata.status, "not-tested");
});

test("link audit results are reflected as project and site checks", () => {
  const linkState = {
    summary: { checked: 1, pass: 0, warning: 0, fail: 1, unableToVerify: 0, brokenLinks: 1 },
    projects: {
      "mgifford/example": { overall: "fail", homepage: { status: 200 }, canonical: { status: "pass" }, links: [] }
    }
  };
  const report = buildDiscoveryReport(data(), registry(), { projects: [] }, { catalogueCards: 1, linkState });
  assert.equal(report.projects[0].checks.homepageLinks.status, "fail");
  assert.equal(report.siteChecks.find((check) => check.id === "external_urls").status, "fail");
});

test("MCP audit results replace the not-tested placeholder", () => {
  const mcpState = {
    summary: { checked: 2, pass: 1, warning: 1, fail: 0, drifted: 1 },
    servers: {}
  };
  const report = buildDiscoveryReport(data(), registry(), { projects: [] }, { catalogueCards: 1, mcpState });
  const check = report.siteChecks.find((item) => item.id === "mcp");
  assert.equal(check.status, "warning");
  assert.match(check.evidence, /2 endpoints checked/);
});

test("external accessibility results replace the not-tested placeholder", () => {
  const a11yState = {
    summary: { checked: 2, pass: 1, warning: 0, fail: 1, unableToVerify: 0 },
    projects: { "mgifford/example": { status: "fail", summary: { total: 2 } } }
  };
  const report = buildDiscoveryReport(data(), registry(), { projects: [] }, { catalogueCards: 1, a11yState });
  const check = report.siteChecks.find((item) => item.id === "accessibility");
  assert.equal(check.status, "fail");
  assert.equal(report.projects[0].checks.externalAccessibility.status, "fail");
  assert.match(check.evidence, /2 Atlas-host sites screened/);
});

test("catalogue website reachability is summarized from the full check", () => {
  const websiteState = {
    summary: { checked: 210, live: 185, missing: 8, unavailable: 3, unverified: 14 },
    projects: {}
  };
  const report = buildDiscoveryReport(data(), registry(), { projects: [] }, { catalogueCards: 1, websiteState });
  const check = report.siteChecks.find((item) => item.id === "catalogue_websites");
  assert.equal(check.status, "fail");
  assert.match(check.evidence, /185 live, 8 missing/);
});

test("report and HTML are deterministic and accessible", () => {
  const report = buildDiscoveryReport(data(), registry(), { projects: [] }, { catalogueCards: 1 });
  assert.deepEqual(report, buildDiscoveryReport(data(), registry(), { projects: [] }, { catalogueCards: 1 }));
  const html = renderDiscoveryHtml(report, { generatedAt: report.sourceSnapshotAt, timeZone: "America/Toronto" });
  assert.match(html, /<h1>Discovery audit<\/h1>/);
  assert.match(html, /<caption>Discovery checks and their evidence\.<\/caption>/);
  assert.match(html, /Not tested/);
  assert.match(html, /latest\.json/);
  assert.doesNotMatch(html, /<script>alert/);
});

test("committed dashboard and JSON agree on the project count", async () => {
  const json = JSON.parse(await readFile("discovery/latest.json", "utf8"));
  const html = await readFile("discovery/index.html", "utf8");
  assert.ok(json.projects.length > 0);
  assert.match(html, new RegExp(`<dd>${json.projects.length}</dd>`));
  assert.match(html, /<main id="main"/);
});
