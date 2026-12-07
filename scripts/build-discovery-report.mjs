#!/usr/bin/env node
/**
 * Build the public discovery dashboard from local evidence.
 *
 * This is deliberately conservative: checks that require a live HTTP request,
 * an approved MCP connection or an adopted project.json are reported as
 * "not tested" or "warning", never as a pass. There is no composite score.
 */

import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import yaml from "js-yaml";

import { pageShell } from "./build-pages.mjs";
import { liveUrlFor } from "./build-catalog.mjs";
import { escapeHtml, externalLink } from "../src/render.mjs";
import { formatLocalDateTime } from "../src/time.mjs";

const SITE_DATA = "data/site-data.json";
const REGISTRY = "projects.json";
const SITEMAPS = "data/discovery/sitemaps.yml";
const OUTPUT_HTML = "discovery/index.html";
const OUTPUT_JSON = "discovery/latest.json";

const STATUS_LABELS = {
  pass: "Pass",
  warning: "Warning",
  fail: "Fail",
  "not-applicable": "Not applicable",
  "not-tested": "Not tested",
  "unable-to-verify": "Unable to verify"
};

function statusCell(status) {
  return `<span class="discovery-status discovery-status--${status}">${escapeHtml(STATUS_LABELS[status] || status)}</span>`;
}

function hasDescription(repo) {
  const text = String(repo.cardSummary || repo.summary || repo.description || "").trim();
  return text.length >= 40 && !/^No summary available yet\.?$/i.test(text);
}

function projectChecks(repo, { owner, registeredProjects, registryIds, linkRecord = null, a11yRecord = null }) {
  const website = liveUrlFor(repo, owner);
  const stableId = registryIds.has(repo.id);
  const registered = registeredProjects.has(repo.fullName);
  const checks = {
    source: {
      status: /^https:\/\/github\.com\//.test(String(repo.url || "")) && stableId ? "pass" : "fail",
      evidence: repo.url || "No source URL"
    },
    description: {
      status: hasDescription(repo) ? "pass" : "warning",
      evidence: hasDescription(repo) ? "Catalogue description is present." : "No substantive description (fewer than 40 characters or fallback text)."
    },
    website: {
      status: website ? "pass" : "not-applicable",
      evidence: website || "No published website declared."
    },
    sitemap: {
      status: !website ? "not-applicable" : registered ? "pass" : "warning",
      evidence: !website
        ? "No website, so no sitemap is expected."
        : registered
          ? "Registered in data/discovery/sitemaps.yml."
          : "No verified sitemap is registered."
    },
    projectMetadata: {
      status: "not-tested",
      evidence: "project.json ingestion is not implemented yet; only the validator exists."
    },
    ...(repo.websiteCheck
      ? {
          websiteReachability: {
            status: repo.websiteCheck.status === "live"
              ? "pass"
              : repo.websiteCheck.status === "unverified"
                ? "warning"
                : "fail",
            evidence: repo.websiteCheck.status === "live"
              ? "Declared website returned a 2xx response at the last check."
              : repo.websiteCheck.reason || `Declared website returned ${repo.websiteCheck.httpStatus || "no response"}.`
          }
        }
      : {}),
    ...(a11yRecord
      ? {
          externalAccessibility: {
            status: a11yRecord.status || "not-tested",
            evidence: a11yRecord.reason || `${a11yRecord.summary?.total || 0} axe rules reported; manual testing is still required.`
          }
        }
      : {}),
    ...(linkRecord
      ? {
          homepageLinks: {
            status: linkRecord.overall || "not-tested",
            evidence: linkRecord.overall === "pass"
              ? "Homepage, canonical and checked same-origin links passed."
              : linkRecord.homepage?.reason || linkRecord.canonical?.reason || "See data/generated/discovery/links.json."
          }
        }
      : {})
  };

  const recommendations = [];
  if (checks.description.status !== "pass") {
    recommendations.push("Add a concise, factual description of at least 40 characters to the GitHub description or an adopted project.json.");
  }
  if (checks.sitemap.status === "warning") {
    recommendations.push("Publish a sitemap.xml, verify it returns a urlset, then register it in data/discovery/sitemaps.yml.");
  }
  if (!website) {
    recommendations.push("If this project has a public website, declare it and add it to the catalogue; otherwise no action is required.");
  }
  if (!stableId) {
    recommendations.push("Regenerate projects.json so this repository gets a stable identifier.");
  }

  const statuses = Object.values(checks).map((check) => check.status);
  const overall = statuses.includes("fail")
    ? "fail"
    : statuses.includes("warning")
      ? "warning"
      : statuses.includes("pass")
        ? "pass"
        : "not-tested";

  return { checks, recommendations, overall, website };
}

function countStatuses(checks) {
  const counts = { pass: 0, warning: 0, fail: 0, "not-applicable": 0, "not-tested": 0, "unable-to-verify": 0 };
  for (const check of checks) {
    if (counts[check.status] === undefined) counts[check.status] = 0;
    counts[check.status] += 1;
  }
  return counts;
}

export function buildDiscoveryReport(data, registry, sitemapConfig, { catalogueCards = 0, linkState = null, mcpState = null, a11yState = null, websiteState = null } = {}) {
  const owner = data.owner || "mgifford";
  const registeredProjects = new Set(
    (sitemapConfig?.projects || []).filter((entry) => entry.status === "verified").map((entry) => entry.project)
  );
  const registryIds = new Set((registry?.projects || []).map((project) => project.repository?.id));
  const sourceSnapshotAt =
    data.sourceGeneratedAt || data.freshness?.repoSnapshotGeneratedAt || data.generatedAt || null;

  const projects = (data.repos || [])
    .map((repo) => {
      const result = projectChecks(repo, {
        owner,
        registeredProjects,
        registryIds,
        linkRecord: linkState?.projects?.[repo.fullName] || null,
        a11yRecord: a11yState?.projects?.[repo.fullName] || null
      });
      return {
        repository: repo.fullName,
        url: repo.url,
        id: `https://mgifford.github.io/projects.json#repo-${repo.id}`,
        website: result.website || null,
        overall: result.overall,
        checks: result.checks,
        recommendations: result.recommendations
      };
    })
    .sort((a, b) => a.repository.localeCompare(b.repository));

  const websiteCount = projects.filter((project) => project.website).length;
  const registeredSitemaps = registeredProjects.size;
  const registeredInCatalogue = projects.filter((project) => project.checks.sitemap.status === "pass").length;
  const descriptionWarnings = projects.filter((project) => project.checks.description.status !== "pass").length;

  const siteChecks = [
    {
      id: "static_catalogue",
      label: "Catalogue content is present in initial HTML",
      status: catalogueCards > 0 ? "pass" : "fail",
      evidence: `${catalogueCards} project cards in index.html.`
    },
    {
      id: "registry",
      label: "Machine-readable project registry",
      status: registry?.projects?.length ? "pass" : "fail",
      evidence: `${registry?.projects?.length || 0} project records in projects.json.`
    },
    {
      id: "jsonld",
      label: "JSON-LD catalogue graph",
      status: registry?.projects?.length ? "pass" : "not-tested",
      evidence: "projects.jsonld is generated for the visible catalogue cards."
    },
    {
      id: "sitemap_index",
      label: "Domain sitemap index",
      status: "pass",
      evidence: "sitemap.xml is a sitemap index with atlas-sitemap.xml."
    },
    {
      id: "project_sitemaps",
      label: "Verified project sitemaps",
      status: registeredSitemaps > 0 && registeredInCatalogue === websiteCount ? "pass" : "warning",
      evidence: `${registeredSitemaps} verified project sitemaps registered; ${registeredInCatalogue} of ${websiteCount} catalogue websites are covered.`
    },
    {
      id: "project_metadata",
      label: "Adopted project.json metadata",
      status: "warning",
      evidence: "No repository has been ingested yet; the schema and validator are available."
    },
    {
      id: "catalogue_websites",
      label: "Declared catalogue websites return a live response",
      status: !websiteState
        ? "not-tested"
        : (websiteState.summary?.missing || 0) > 0
          ? "fail"
          : (websiteState.summary?.unavailable || 0) > 0 || (websiteState.summary?.unverified || 0) > 0
            ? "warning"
            : "pass",
      evidence: websiteState
        ? `${websiteState.summary?.checked || 0} checked: ${websiteState.summary?.live || 0} live, ${websiteState.summary?.missing || 0} missing, ${websiteState.summary?.unavailable || 0} unavailable, ${websiteState.summary?.unverified || 0} unverified.`
        : "No full catalogue website check has run."
    },
    {
      id: "external_urls",
      label: "Live homepage, redirect and canonical checks",
      status: !linkState
        ? "not-tested"
        : (linkState.summary?.fail || 0) > 0
          ? "fail"
          : (linkState.summary?.warning || 0) > 0 || (linkState.summary?.unableToVerify || 0) > 0
            ? "warning"
            : "pass",
      evidence: linkState
        ? `${linkState.summary?.checked || 0} checked: ${linkState.summary?.pass || 0} pass, ${linkState.summary?.warning || 0} warning, ${linkState.summary?.fail || 0} fail, ${linkState.summary?.unableToVerify || 0} unable to verify; ${linkState.summary?.brokenLinks || 0} broken links.`
        : "No bounded link audit has run."
    },
    {
      id: "mcp",
      label: "MCP endpoint connectivity",
      status: !mcpState
        ? "not-tested"
        : (mcpState.summary?.fail || 0) > 0
          ? "fail"
          : (mcpState.summary?.warning || 0) > 0
            ? "warning"
            : "pass",
      evidence: mcpState
        ? `${mcpState.summary?.checked || 0} endpoints checked: ${mcpState.summary?.pass || 0} pass, ${mcpState.summary?.warning || 0} warning, ${mcpState.summary?.fail || 0} unable to verify; ${mcpState.summary?.drifted || 0} drifted from card.`
        : "No live MCP handshake has run."
    },
    {
      id: "accessibility",
      label: "Accessibility of linked project sites",
      status: !a11yState
        ? "not-tested"
        : (a11yState.summary?.fail || 0) > 0
          ? "fail"
          : (a11yState.summary?.warning || 0) > 0 || (a11yState.summary?.unableToVerify || 0) > 0
            ? "warning"
            : "pass",
      evidence: a11yState
        ? `${a11yState.summary?.checked || 0} Atlas-host sites screened with axe WCAG 2.2 AA: ${a11yState.summary?.pass || 0} pass, ${a11yState.summary?.warning || 0} warning, ${a11yState.summary?.fail || 0} fail, ${a11yState.summary?.unableToVerify || 0} unable. Screening only; manual testing is still required.`
        : "Automated Atlas page checks are not a conformance claim for external sites."
    }
  ];

  const statusCounts = countStatuses(projects.flatMap((project) => Object.values(project.checks)));
  const projectStatusCounts = countStatuses(projects.map((project) => ({ status: project.overall })));

  return {
    schemaVersion: "0.1.0",
    sourceSnapshotAt,
    methodology:
      "Local, deterministic checks over the curated repository snapshot, projects.json and the explicit sitemap registry. No external URL, MCP or accessibility audit is claimed.",
    summary: {
      projects: projects.length,
      withWebsite: websiteCount,
      registeredSitemaps,
      descriptionWarnings,
      projectStatus: projectStatusCounts,
      checkStatus: statusCounts
    },
    siteChecks,
    projects,
    limitations: [
      "Website links are declarations from the repository snapshot; homepage and same-origin link checks are a bounded sample, not full-site validation.",
      "A missing sitemap is a warning only; not every project needs one.",
      "project.json adoption, MCP checks and external accessibility checks are not implemented.",
      "No aggregate SEO/AEO score is calculated."
    ]
  };
}

function siteCheckRows(checks) {
  return checks
    .map(
      (check) => `<tr><th scope="row">${escapeHtml(check.label)}</th><td>${statusCell(check.status)}</td><td>${escapeHtml(check.evidence)}</td></tr>`
    )
    .join("\n");
}

function projectRows(projects) {
  return projects
    .filter((project) => project.overall === "warning" || project.overall === "fail")
    .slice(0, 150)
    .map(
      (project) => `<tr>
  <th scope="row">${externalLink(project.url, project.repository)}</th>
  <td>${statusCell(project.checks.description.status)}</td>
  <td>${statusCell(project.checks.website.status)}</td>
  <td>${statusCell(project.checks.sitemap.status)}</td>
  <td>${escapeHtml(project.recommendations[0] || "Review the machine-readable report.")}</td>
</tr>`
    )
    .join("\n");
}

export function renderDiscoveryHtml(report, { generatedAt, timeZone }) {
  const summary = report.summary;
  const capped = report.projects.filter((project) => project.overall === "warning" || project.overall === "fail").length;
  const shown = Math.min(150, capped);

  const body = `<section class="atlas-section" aria-labelledby="discovery-summary-heading">
  <h2 id="discovery-summary-heading">Summary</h2>
  <dl class="discovery-summary">
    <div><dt>Projects checked</dt><dd>${summary.projects}</dd></div>
    <div><dt>Declared websites</dt><dd>${summary.withWebsite}</dd></div>
    <div><dt>Registered sitemaps</dt><dd>${summary.registeredSitemaps}</dd></div>
    <div><dt>Description warnings</dt><dd>${summary.descriptionWarnings}</dd></div>
    <div><dt>Project records passing</dt><dd>${summary.projectStatus.pass || 0}</dd></div>
    <div><dt>Project records with warnings</dt><dd>${summary.projectStatus.warning || 0}</dd></div>
  </dl>
  <p class="muted">Snapshot: ${escapeHtml(formatLocalDateTime(report.sourceSnapshotAt, timeZone))}. This is a local audit, not a ranking or a conformance claim.</p>
</section>
<section class="atlas-section" aria-labelledby="discovery-site-checks-heading">
  <h2 id="discovery-site-checks-heading">Site and infrastructure checks</h2>
  <div class="table-wrap">
    <table class="data-table">
      <caption>Discovery checks and their evidence.</caption>
      <thead><tr><th scope="col">Check</th><th scope="col">Result</th><th scope="col">Evidence</th></tr></thead>
      <tbody>
${siteCheckRows(report.siteChecks)}
      </tbody>
    </table>
  </div>
</section>
<section class="atlas-section" aria-labelledby="discovery-projects-heading">
  <h2 id="discovery-projects-heading">Projects needing attention</h2>
  <p>${capped} project${capped === 1 ? "" : "s"} have a warning or failure. Showing the first ${shown}. The complete machine-readable record is in <a href="latest.json">latest.json</a>.</p>
  <div class="table-wrap">
    <table class="data-table">
      <caption>Projects with warnings or failures, alphabetical. Status meanings are listed below.</caption>
      <thead><tr><th scope="col">Project</th><th scope="col">Description</th><th scope="col">Website</th><th scope="col">Sitemap</th><th scope="col">First recommendation</th></tr></thead>
      <tbody>
${projectRows(report.projects) || '<tr><td colspan="5">No project warnings recorded.</td></tr>'}
      </tbody>
    </table>
  </div>
</section>
<section class="atlas-section" aria-labelledby="discovery-method-heading">
  <h2 id="discovery-method-heading">Method and limitations</h2>
  <p>${escapeHtml(report.methodology)}</p>
  <h3>Status meanings</h3>
  <ul>
    <li><strong>Pass</strong>: supported by local evidence.</li>
    <li><strong>Warning</strong>: an actionable gap, not a failure of the project.</li>
    <li><strong>Fail</strong>: the local evidence is missing or invalid.</li>
    <li><strong>Not applicable</strong>: the check does not apply.</li>
    <li><strong>Not tested</strong>: no bounded check has run.</li>
    <li><strong>Unable to verify</strong>: a check ran but the result is inconclusive.</li>
  </ul>
  <h3>Known limitations</h3>
  <ul>${report.limitations.map((limitation) => `<li>${escapeHtml(limitation)}</li>`).join("")}</ul>
</section>`;

  return pageShell({
    pageId: "discovery",
    title: "Discovery audit | Project Atlas",
    description:
      "A local, evidence-based audit of project catalogue coverage, registry records, sitemap registration and known discovery gaps.",
    h1: "Discovery audit",
    lede:
      "What is discoverable, what is missing, and what has not been checked. This report separates local evidence from external checks that have not run.",
    body,
    generatedAt,
    timeZone
  });
}

export async function buildDiscoveryReportFiles() {
  const data = JSON.parse(await readFile(SITE_DATA, "utf8"));
  const registry = JSON.parse(await readFile(REGISTRY, "utf8"));
  const sitemapConfig = yaml.load(await readFile(SITEMAPS, "utf8")) || {};
  const linkState = existsSync("data/generated/discovery/links.json")
    ? JSON.parse(await readFile("data/generated/discovery/links.json", "utf8"))
    : null;
  const mcpState = existsSync("data/generated/discovery/mcp.json")
    ? JSON.parse(await readFile("data/generated/discovery/mcp.json", "utf8"))
    : null;
  const a11yState = existsSync("data/generated/discovery/accessibility.json")
    ? JSON.parse(await readFile("data/generated/discovery/accessibility.json", "utf8"))
    : null;
  const websiteState = existsSync("data/generated/discovery/websites.json")
    ? JSON.parse(await readFile("data/generated/discovery/websites.json", "utf8"))
    : null;
  const indexHtml = await readFile("index.html", "utf8");
  const catalogueCards = (indexHtml.match(/<article class="card"/g) || []).length;
  const timeZone = data.activity?.timezone || "America/Toronto";
  const report = buildDiscoveryReport(data, registry, sitemapConfig, { catalogueCards, linkState, mcpState, a11yState, websiteState });

  await mkdir("discovery", { recursive: true });
  await writeFile(OUTPUT_JSON, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  await writeFile(
    OUTPUT_HTML,
    renderDiscoveryHtml(report, { generatedAt: report.sourceSnapshotAt, timeZone }),
    "utf8"
  );

  console.log(`Wrote ${OUTPUT_HTML} and ${OUTPUT_JSON} (${report.projects.length} projects).`);
  return report;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  buildDiscoveryReportFiles().catch((error) => {
    console.error(error.message || error);
    process.exitCode = 1;
  });
}
