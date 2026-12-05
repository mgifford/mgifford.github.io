#!/usr/bin/env node
/**
 * Build the domain sitemap index and the Atlas page sitemap.
 *
 *   sitemap.xml        sitemap index (Atlas + explicitly verified projects)
 *   atlas-sitemap.xml  Atlas pages only
 *
 * Project sitemaps come from data/discovery/sitemaps.yml. The build does not
 * guess paths, crawl, or publish an unverified/stale sitemap. It also refuses
 * nested sitemap indexes and out-of-scope URLs. No lastmod is invented: the
 * build has no evidence of page modification dates.
 */

import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import yaml from "js-yaml";

const SITE_URL = "https://mgifford.github.io";
const SCOPE_PREFIX = `${SITE_URL}/`;
const CONFIG_PATH = "data/discovery/sitemaps.yml";
const ROOT_PATH = "sitemap.xml";
const ATLAS_PATH = "atlas-sitemap.xml";

const ATLAS_PAGES = [
  { loc: `${SITE_URL}/`, priority: "1.0" },
  { loc: `${SITE_URL}/activity.html`, priority: "0.9" },
  { loc: `${SITE_URL}/contributions.html`, priority: "0.8" },
  { loc: `${SITE_URL}/workstreams.html`, priority: "0.7" },
  { loc: `${SITE_URL}/reports.html`, priority: "0.6" },
  { loc: `${SITE_URL}/discovery/`, priority: "0.5" },
  { loc: `${SITE_URL}/mcp/`, priority: "0.5" }
];

function escapeXml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function projectPattern() {
  return /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
}

/** Validates and normalizes the explicit project sitemap registry. */
export function selectProjectSitemaps(config) {
  const entries = Array.isArray(config?.projects) ? config.projects : [];
  const selected = [];
  const seen = new Set();

  for (const entry of entries) {
    if (!entry || entry.status !== "verified") continue;
    if (!projectPattern().test(String(entry.project || ""))) {
      throw new Error(`Invalid project identifier in sitemap registry: ${entry.project}`);
    }
    if (entry.kind !== "urlset") {
      throw new Error(`Project sitemap ${entry.sitemap} must be a urlset; nested sitemap indexes are not supported.`);
    }

    let url;
    try {
      url = new URL(entry.sitemap);
    } catch {
      throw new Error(`Invalid project sitemap URL: ${entry.sitemap}`);
    }
    if (url.protocol !== "https:" || url.hostname !== "mgifford.github.io") {
      throw new Error(`Project sitemap is outside the permitted scope: ${entry.sitemap}`);
    }
    if (url.pathname === "/sitemap.xml" || url.pathname === "/atlas-sitemap.xml") {
      throw new Error(`Project sitemap cannot point at the domain sitemap: ${entry.sitemap}`);
    }

    const loc = url.toString();
    if (seen.has(loc)) continue;
    seen.add(loc);
    selected.push({ project: entry.project, loc, verifiedAt: entry.verifiedAt || null });
  }

  return selected.sort((a, b) => a.project.localeCompare(b.project) || a.loc.localeCompare(b.loc));
}

export function buildAtlasSitemap(pages = ATLAS_PAGES) {
  const rows = pages.map(
    (page) =>
      `  <url>\n    <loc>${escapeXml(page.loc)}</loc>\n    <priority>${escapeXml(page.priority)}</priority>\n  </url>`
  );
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${rows.join("\n")}\n</urlset>\n`;
}

export function buildSitemapIndex(projectSitemaps = []) {
  const children = [
    { loc: `${SITE_URL}/atlas-sitemap.xml` },
    ...projectSitemaps.map((entry) => ({ loc: entry.loc }))
  ];
  const seen = new Set();
  const rows = [];
  for (const child of children) {
    if (seen.has(child.loc)) continue;
    seen.add(child.loc);
    rows.push(`  <sitemap>\n    <loc>${escapeXml(child.loc)}</loc>\n  </sitemap>`);
  }
  return `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${rows.join("\n")}\n</sitemapindex>\n`;
}

export async function buildSitemaps({ configPath = CONFIG_PATH, auditPath = "data/generated/discovery/state.json" } = {}) {
  const config = yaml.load(await readFile(configPath, "utf8")) || {};
  let discovered = [];
  if (existsSync(auditPath)) {
    const audit = JSON.parse(await readFile(auditPath, "utf8"));
    discovered = Object.values(audit.projects || {})
      .filter((project) => project.status === "verified" && project.sitemap)
      // Keep external discoveries in the audit state for reporting, but do not
      // put off-domain URLs in this domain's sitemap index.
      .filter((project) => project.sitemap.startsWith("https://mgifford.github.io/"))
      .map((project) => ({
        project: project.repository,
        sitemap: project.sitemap,
        kind: "urlset",
        status: "verified",
        verifiedAt: project.lastValid?.verifiedAt || project.verifiedAt || null
      }));
  }
  const projects = selectProjectSitemaps({
    ...config,
    projects: [...(config.projects || []), ...discovered]
  });
  const atlas = buildAtlasSitemap();
  const root = buildSitemapIndex(projects);

  await writeFile(ATLAS_PATH, atlas, "utf8");
  await writeFile(ROOT_PATH, root, "utf8");

  console.log(`Wrote ${ROOT_PATH} (${projects.length + 1} child sitemaps) and ${ATLAS_PATH} (${ATLAS_PAGES.length} URLs).`);
  return { root, atlas, projects };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  buildSitemaps().catch((error) => {
    console.error(error.message || error);
    process.exitCode = 1;
  });
}
