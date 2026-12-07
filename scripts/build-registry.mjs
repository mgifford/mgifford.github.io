#!/usr/bin/env node
/**
 * Build the machine-readable project registry from the existing catalogue.
 *
 * Outputs (all deterministic for a given data/site-data.json):
 *   projects.json     stable ids, provenance, discovery URLs, limitations
 *   projects.jsonld   schema.org CollectionPage + ItemList + SoftwareSourceCode
 *   llms.txt          small curated discovery index, links rather than copies
 *
 * This script never calls GitHub. Website URLs come from the repository
 * snapshot and are marked "unverified" until the audit pipeline checks them.
 */

import { readFile, writeFile } from "node:fs/promises";

import { liveUrlFor, readmeUrlFor, selectCatalogueRepos } from "./build-catalog.mjs";

const SITE_URL = "https://mgifford.github.io";
const INPUT = "data/site-data.json";
const OUTPUT_JSON = "projects.json";
const OUTPUT_JSONLD = "projects.jsonld";
const OUTPUT_LLMS = "llms.txt";

export function projectId(repo) {
  if (!Number.isInteger(repo?.id) || repo.id <= 0) {
    throw new Error(`Repository ${repo?.fullName || repo?.name || "(unknown)"} has no stable GitHub numeric id.`);
  }
  return `${SITE_URL}/projects.json#repo-${repo.id}`;
}

function clip(value, max) {
  const text = String(value || "")
    .replace(/\s+/g, " ")
    .trim();
  if (text.length <= max) return text;
  return `${text.slice(0, Math.max(0, max - 3)).trimEnd()}...`;
}

function normalizeTopics(topics) {
  return [
    ...new Set(
      (Array.isArray(topics) ? topics : [])
        .map((topic) =>
          String(topic)
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, "-")
            .replace(/^-+|-+$/g, "")
        )
        .filter(Boolean)
    )
  ].sort();
}

function markdownText(value) {
  return String(value || "")
    .replace(/\s+/g, " ")
    .replace(/[[\]]/g, "\\$&")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .trim();
}

function applyDeclaration(record, repo, declared) {
  const conflicts = [];
  const note = (field, selected, other, reason) => {
    if (selected && other && String(selected) !== String(other)) conflicts.push({ field, selected: String(selected), other: String(other), reason });
  };
  note("description", declared.description, record.description, "project.json takes precedence over the catalogue/GitHub description.");
  record.name = declared.name;
  record.description = declared.description;
  if (declared.alternateNames?.length) record.alternateNames = declared.alternateNames;
  for (const field of [
    "purpose", "audiences", "standards", "license", "maintainers", "governance",
    "accessibility", "sustainability", "methodology", "limitations", "research",
    "datasets", "apis", "mcp", "relatedProjects", "contentModifiedAt", "releases"
  ]) {
    if (declared[field] !== undefined) record[field] = declared[field];
  }
  if (declared.website) {
    note("website", declared.website.url, record.website?.url, "project.json declares the canonical project website.");
    record.website = { ...declared.website, status: declared.website.status || "unverified" };
  }
  if (declared.documentation) record.documentation = { ...declared.documentation, status: declared.documentation.status || "unverified" };
  if (declared.sitemap) record.sitemap = { ...declared.sitemap, status: declared.sitemap.status || "unverified" };
  if (declared.llmsTxt) record.llmsTxt = { ...declared.llmsTxt, status: declared.llmsTxt.status || "unverified" };
  if (declared.citation) record.citation = declared.citation;
  if (declared.status) {
    note("status", declared.status, record.status, "project.json declares the project maturity status.");
    record.status = declared.status;
  }
  if (declared.themes?.length) {
    note("themes", declared.themes.join(", "), record.themes.join(", "), "project.json declares project themes.");
    record.themes = [...new Set(declared.themes)].sort();
  }
  if (declared.topics?.length) record.topics = normalizeTopics(declared.topics);
  record.metadata = {
    provenance: "project-declared",
    verifiedAt: declared.metadata.verifiedAt
  };
  const priorConflicts = Array.isArray(repo.projectMetadata?.conflicts) ? repo.projectMetadata.conflicts : [];
  const byField = new Map(priorConflicts.map((conflict) => [conflict.field, conflict]));
  for (const conflict of conflicts) {
    if (!byField.has(conflict.field)) byField.set(conflict.field, conflict);
  }
  if (byField.size) record.metadata.conflicts = [...byField.values()];
  return record;
}

/** One project record in the registry. */
export function buildProject(repo, { owner, snapshotAt, declared = null }) {
  const website = liveUrlFor(repo, owner);
  const record = {
    schemaVersion: "0.1.0",
    id: projectId(repo),
    name: repo.name,
    description: clip(repo.cardSummary || repo.summary || repo.description, 300),
    repository: {
      url: repo.url,
      id: repo.id,
      fullName: repo.fullName,
      defaultBranch: repo.defaultBranch || "main"
    },
    themes: repo.theme ? [repo.theme] : [],
    topics: normalizeTopics(repo.topics),
    status: repo.archived ? "archived" : "unknown",
    metadata: {
      provenance: "github-verified",
      verifiedAt: snapshotAt
    }
  };

  if (repo.cardTitle && repo.cardTitle !== repo.name) record.alternateNames = [repo.cardTitle];
  if (website) record.website = { url: website, status: "unverified" };
  record.documentation = { url: readmeUrlFor(repo), status: "unverified" };

  return declared ? applyDeclaration(record, repo, declared) : record;
}

/** Builds the canonical registry document. */
export function buildRegistry(data, { projectMetadata = null } = {}) {
  const owner = data.owner || "mgifford";
  const snapshotAt = data.sourceGeneratedAt || data.freshness?.repoSnapshotGeneratedAt || data.generatedAt;
  if (!snapshotAt) throw new Error("Cannot build projects.json without a source snapshot timestamp.");

  const projects = (data.repos || [])
    .map((repo) => {
      const entry = projectMetadata?.projects?.[repo.fullName];
      return buildProject(repo, {
        owner,
        snapshotAt,
        declared: entry?.status === "valid" ? entry.data : null
      });
    })
    .sort((a, b) => a.repository.id - b.repository.id);

  const ids = new Set(projects.map((project) => project.id));
  if (ids.size !== projects.length) throw new Error("Duplicate project ids in registry.");

  const themeCounts = {};
  for (const project of projects) {
    for (const theme of project.themes) themeCounts[theme] = (themeCounts[theme] || 0) + 1;
  }
  const byTheme = Object.fromEntries(
    Object.entries(themeCounts).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
  );

  return {
    schemaVersion: "0.1.0",
    canonical: `${SITE_URL}/projects.json`,
    owner,
    sourceSnapshotAt: snapshotAt,
    counts: {
      projects: projects.length,
      archived: projects.filter((project) => project.status === "archived").length,
      withWebsite: projects.filter((project) => project.website).length,
      withGitHubPages: (data.repos || []).filter((repo) => repo.hasPages).length,
      projectDeclared: projects.filter((project) => project.metadata.provenance === "project-declared").length,
      themes: Object.keys(byTheme).length
    },
    byTheme,
    limitations: [
      "Project records are derived from the curated GitHub repository snapshot; website URLs are not HTTP-verified in this build.",
      "A project status of unknown means no verified maturity metadata has been declared; it is not an inactivity judgement.",
      "Optional project.json declarations are used when present and validated; GitHub/editorial fallbacks otherwise.",
      "Private repositories, notifications and authenticated-only data are excluded."
    ],
    projects
  };
}

/**
 * JSON-LD projection. Only facts present in the registry are emitted.
 * The ItemList is limited to the cards actually rendered in index.html so the
 * structured data corresponds to visible page content.
 */
export function buildJsonLd(registry, { includeIds = null } = {}) {
  const projects = includeIds
    ? registry.projects.filter((project) => includeIds.has(project.id))
    : registry.projects;
  const graph = [
    {
      "@type": "CollectionPage",
      "@id": `${SITE_URL}/#catalogue`,
      name: "Project Atlas project catalogue",
      url: `${SITE_URL}/`,
      description:
        "A curated catalogue of public open-source projects, research and demonstrations, with links to source repositories and published websites.",
      mainEntity: { "@id": `${SITE_URL}/projects.jsonld#project-list` },
      ...(registry.owner === "mgifford" ? { maintainer: { "@id": "https://ox.ca/#person" } } : {})
    },
    {
      "@type": "ItemList",
      "@id": `${SITE_URL}/projects.jsonld#project-list`,
      numberOfItems: projects.length,
      itemListElement: projects.map((project, index) => ({
        "@type": "ListItem",
        position: index + 1,
        item: { "@id": project.id }
      }))
    }
  ];

  if (registry.owner === "mgifford") {
    graph.push({
      "@type": "Person",
      "@id": "https://ox.ca/#person",
      name: "Mike Gifford",
      url: "https://ox.ca/",
      sameAs: ["https://github.com/mgifford"]
    });
  }

  for (const project of projects) {
    const entry = {
      "@type": "SoftwareSourceCode",
      "@id": project.id,
      name: project.name,
      description: project.description,
      codeRepository: project.repository.url,
      url: project.website?.url || project.repository.url,
      keywords: [...new Set([...project.topics, ...project.themes])].sort()
    };
    if (project.alternateNames?.length) entry.alternateName = project.alternateNames;
    if (project.status === "archived") entry.creativeWorkStatus = "Archived";
    graph.push(entry);
  }

  return {
    "@context": "https://schema.org",
    "@graph": graph
  };
}

/** Generates the domain-level llms.txt index. Links, not duplicated docs. */
export function buildLlmsTxt(registry, data, { olnEndpoint = "https://oln-mcp.mike-gifford.workers.dev/mcp" } = {}) {
  const lines = [
    "# Project Atlas",
    "",
    "> A curated, evidence-linked catalogue of public open-source projects, research and demonstrations maintained by Mike Gifford. Project pages describe software and published outputs; the Open Learning Network covers concepts and sources.",
    "",
    "## Catalogue and interfaces",
    "",
    `- [Project catalogue](${SITE_URL}/)`,
    `- [Machine-readable project registry](${SITE_URL}/projects.json)`,
    `- [JSON-LD project graph](${SITE_URL}/projects.jsonld)`,
    `- [Recent activity](${SITE_URL}/activity.html)`,
    `- [Contribution evidence](${SITE_URL}/contributions.html)`,
    `- [Workstreams](${SITE_URL}/workstreams.html)`,
    `- [Activity reports](${SITE_URL}/reports.html)`,
    `- [Discovery audit](${SITE_URL}/discovery/)`,
    `- [MCP server directory](${SITE_URL}/mcp/)`,
    "",
    "## MCP servers",
    "",
    `- [OLN MCP card](${SITE_URL}/.well-known/mcp.json) — endpoint ${olnEndpoint}`,
    `- [OCC Knowledge MCP card](${SITE_URL}/occ/.well-known/mcp.json) — endpoint https://occ-mcp.mike-gifford.workers.dev/mcp`,
    "",
    "OLN and OCC are separate, independently governed servers. OCC is an independent discussion draft, not an OLN component. The linked cards are authoritative; this list is not an MCP transport.",
    "",
    "## Themes",
    ""
  ];

  for (const [theme, count] of Object.entries(registry.byTheme).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))) {
    lines.push(`- ${markdownText(theme)}: ${count} project${count === 1 ? "" : "s"}`);
  }

  lines.push("", "## Featured projects", "");
  const featured = (data.repos || [])
    .filter((repo) => repo.featured && !repo.archived)
    .sort((a, b) => (a.manualSortRank ?? Infinity) - (b.manualSortRank ?? Infinity) || a.name.localeCompare(b.name))
    .slice(0, 15);

  for (const repo of featured) {
    const url = liveUrlFor(repo, data.owner || "mgifford") || repo.url;
    const description = clip(repo.cardSummary || repo.summary || repo.description, 180);
    lines.push(`- [${markdownText(repo.cardTitle || repo.name)}](${url}): ${markdownText(description)} Source: ${repo.url}`);
  }

  if (!featured.length) lines.push("- No featured projects are configured.");

  lines.push(
    "",
    "## Limitations",
    "",
    "- Website links are declared by the source repository and are not HTTP-verified in this build.",
    "- Repository activity is not evidence that a published site changed.",
    "- Structured data describes the visible catalogue; it does not imply standards conformance or endorsement.",
    "- No claim is made about search ranking, AI citations or MCP client support.",
    ""
  );

  return `${lines.join("\n")}\n`;
}

export async function buildRegistryFiles({ input = INPUT } = {}) {
  const data = JSON.parse(await readFile(input, "utf8"));
  let projectMetadata = null;
  try {
    projectMetadata = JSON.parse(await readFile("data/generated/discovery/project-metadata.json", "utf8"));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  const registry = buildRegistry(data, { projectMetadata });
  const visibleIds = new Set(selectCatalogueRepos(data).visible.map((repo) => projectId(repo)));
  const olnCard = JSON.parse(await readFile(".well-known/mcp.json", "utf8"));
  const olnEndpoint = olnCard?.transport?.url;
  if (!olnEndpoint) throw new Error("OLN MCP card is missing transport.url");
  const json = `${JSON.stringify(registry, null, 2)}\n`;
  const jsonld = `${JSON.stringify(buildJsonLd(registry, { includeIds: visibleIds }), null, 2)}\n`;
  const llms = buildLlmsTxt(registry, data, { olnEndpoint });

  await writeFile(OUTPUT_JSON, json, "utf8");
  await writeFile(OUTPUT_JSONLD, jsonld, "utf8");
  await writeFile(OUTPUT_LLMS, llms, "utf8");

  console.log(`Wrote ${OUTPUT_JSON}, ${OUTPUT_JSONLD}, ${OUTPUT_LLMS} (${registry.projects.length} projects).`);
  return { registry, json, jsonld, llms };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  buildRegistryFiles().catch((error) => {
    console.error(error.message || error);
    process.exitCode = 1;
  });
}
