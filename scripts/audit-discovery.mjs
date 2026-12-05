#!/usr/bin/env node
/**
 * Bounded project sitemap discovery and verification.
 *
 * Each run checks a rotating subset of declared project websites (or all with
 * --all), using conditional HTTP requests and content hashes. State is kept in
 * data/generated/discovery/state.json so unchanged projects do not rewrite it.
 * The audit never crawls a site and never treats a declared URL as reachable.
 */

import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import yaml from "js-yaml";

const INPUT = "data/site-data.json";
const MANUAL_SITEMAPS = "data/discovery/sitemaps.yml";
const OUTPUT = "data/generated/discovery/state.json";
const MAX_URLS = 20;
const TIMEOUT_MS = 10_000;

function sha256(text) {
  return createHash("sha256").update(text).digest("hex");
}

function websiteFor(repo, owner) {
  if (repo.homepage && /^https?:\/\//.test(repo.homepage)) return repo.homepage;
  if (repo.hasPages) return `https://${owner || "mgifford"}.github.io/${repo.name}/`;
  return "";
}

/** Parses a urlset and enforces same-origin and project-path scope. */
export function parseSitemap(xml, website) {
  if (typeof xml !== "string" || !xml.trim()) return { valid: false, reason: "empty" };
  if (/<sitemapindex[\s>]/i.test(xml)) return { valid: false, reason: "nested-sitemap-index" };
  if (!/<urlset[\s>]/i.test(xml)) return { valid: false, reason: "not-a-urlset" };

  const locs = [...xml.matchAll(/<loc>\s*([^<]+?)\s*<\/loc>/gi)].map((match) => match[1].trim());
  if (!locs.length) return { valid: false, reason: "no-urls" };
  if (locs.length > 50_000) return { valid: false, reason: "too-many-urls" };

  const base = new URL(website);
  const prefix = base.pathname.endsWith("/") ? base.pathname : `${base.pathname}/`;
  for (const loc of locs) {
    let parsed;
    try {
      parsed = new URL(loc);
    } catch {
      return { valid: false, reason: `invalid-url:${loc.slice(0, 80)}` };
    }
    if (parsed.protocol !== "https:" || parsed.origin !== base.origin) {
      return { valid: false, reason: `out-of-scope:${loc.slice(0, 80)}` };
    }
    if (prefix !== "/" && !parsed.pathname.startsWith(prefix)) {
      return { valid: false, reason: `outside-project-path:${loc.slice(0, 80)}` };
    }
  }

  return { valid: true, urls: locs };
}

async function fetchSitemap(url, prior, fetchImpl) {
  const headers = { "User-Agent": "project-atlas-discovery-audit", Accept: "application/xml, text/xml;q=0.9, */*;q=0.1" };
  if (prior?.etag) headers["If-None-Match"] = prior.etag;
  if (prior?.lastModified) headers["If-Modified-Since"] = prior.lastModified;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetchImpl(url, { headers, redirect: "follow", signal: controller.signal });
    const body = response.status === 304 ? "" : await response.text();
    return {
      status: response.status,
      ok: response.ok,
      finalUrl: response.url || url,
      etag: response.headers.get?.("etag") || null,
      lastModified: response.headers.get?.("last-modified") || null,
      body
    };
  } finally {
    clearTimeout(timer);
  }
}

/** Audits one project. Prior state is reused for 304s and temporary failures. */
export async function auditProject(repo, { owner, prior = null, manualSitemap = null, fetchImpl = fetch, now = new Date() }) {
  const website = websiteFor(repo, owner);
  if (!website) {
    return { repository: repo.fullName, website: "", sitemap: "", status: "not-applicable", urls: 0 };
  }

  const base = website.endsWith("/") ? website : `${website}/`;
  const sitemap = manualSitemap || new URL("sitemap.xml", base).toString();
  const next = {
    repository: repo.fullName,
    website,
    sitemap,
    status: "unavailable",
    httpStatus: null,
    finalUrl: null,
    urls: prior?.urls || 0,
    hash: prior?.hash || null,
    etag: prior?.etag || null,
    lastModified: prior?.lastModified || null,
    verifiedAt: prior?.verifiedAt || null,
    reason: null,
    lastValid: prior?.lastValid || null
  };

  try {
    const response = await fetchSitemap(sitemap, prior, fetchImpl);
    next.httpStatus = response.status;
    next.finalUrl = response.finalUrl;
    next.etag = response.etag;
    next.lastModified = response.lastModified;

    if (response.status === 304) {
      next.status = prior?.status || "unavailable";
      next.reason = prior?.reason || null;
      next.urls = prior?.urls || 0;
      next.hash = prior?.hash || null;
      return next;
    }

    if (response.status === 404 || response.status === 410) {
      next.status = "missing";
      next.reason = "missing";
      return next;
    }
    if (!response.ok) {
      next.status = "unavailable";
      next.reason = `http-${response.status}`;
      return next;
    }

    const finalOrigin = new URL(response.finalUrl).origin;
    if (finalOrigin !== new URL(website).origin) {
      next.status = "invalid";
      next.reason = "cross-origin-redirect";
      return next;
    }

    const parsed = parseSitemap(response.body, website);
    if (!parsed.valid) {
      next.status = "invalid";
      next.reason = parsed.reason;
      return next;
    }

    const hash = sha256(response.body);
    next.status = "verified";
    next.urls = parsed.urls.length;
    next.hash = hash;
    next.reason = null;
    next.lastValid = { sitemap, urls: parsed.urls.length, hash, verifiedAt: prior?.lastValid?.verifiedAt || null };
    if (!prior || prior.status !== "verified" || prior.hash !== hash || prior.urls !== parsed.urls.length) {
      next.verifiedAt = now.toISOString();
      next.lastValid.verifiedAt = next.verifiedAt;
    } else {
      next.verifiedAt = prior.verifiedAt;
      next.lastValid.verifiedAt = prior.lastValid?.verifiedAt || prior.verifiedAt;
    }
    return next;
  } catch (error) {
    next.status = "unavailable";
    next.reason = error?.name === "AbortError" ? "timeout" : `network-error:${String(error.message || error).slice(0, 120)}`;
    return next;
  }
}

function manualSitemaps(config) {
  const map = new Map();
  for (const entry of config?.projects || []) {
    if (entry.project && entry.sitemap && entry.status === "verified") map.set(entry.project, entry.sitemap);
  }
  return map;
}

async function mapWithConcurrency(items, limit, worker) {
  const queue = [...items];
  const results = new Array(items.length);
  let index = 0;
  const workers = Array.from({ length: Math.max(1, Math.min(limit, items.length || 1)) }, async () => {
    while (queue.length) {
      const item = queue.shift();
      const position = index;
      index += 1;
      results[position] = await worker(item);
    }
  });
  await Promise.all(workers);
  return results;
}

export async function runAudit(data, state, {
  fetchImpl = fetch,
  maxUrls = MAX_URLS,
  now = new Date(),
  sitemapConfig = {}
} = {}) {
  const owner = data.owner || "mgifford";
  const manual = manualSitemaps(sitemapConfig);
  const repos = (data.repos || [])
    .filter((repo) => websiteFor(repo, owner))
    .sort((a, b) => a.fullName.localeCompare(b.fullName));

  const priorProjects = state?.projects || {};
  const start = Number.isInteger(state?.cursor) && state.cursor < repos.length ? state.cursor : 0;
  const count = maxUrls === 0 ? repos.length : Math.max(0, Math.min(maxUrls, repos.length));
  const selected = [];
  for (let i = 0; i < count; i += 1) selected.push(repos[(start + i) % repos.length]);

  const projects = { ...priorProjects };
  const audited = await mapWithConcurrency(selected, 5, (repo) =>
    auditProject(repo, {
      owner,
      prior: priorProjects[repo.fullName] || null,
      manualSitemap: manual.get(repo.fullName) || null,
      fetchImpl,
      now
    })
  );
  for (const project of audited) projects[project.repository] = project;

  const ordered = Object.fromEntries(Object.entries(projects).sort((a, b) => a[0].localeCompare(b[0])));
  const values = Object.values(ordered);
  return {
    schemaVersion: 1,
    cursor: repos.length ? (start + count) % repos.length : 0,
    totalProjects: repos.length,
    summary: {
      checked: values.length,
      verified: values.filter((p) => p.status === "verified").length,
      missing: values.filter((p) => p.status === "missing").length,
      invalid: values.filter((p) => p.status === "invalid").length,
      unavailable: values.filter((p) => p.status === "unavailable").length,
      notApplicable: values.filter((p) => p.status === "not-applicable").length
    },
    projects: ordered
  };
}

async function main() {
  const all = process.argv.includes("--all");
  const maxArg = process.argv.find((arg) => arg.startsWith("--max="));
  const maxUrls = all ? 0 : maxArg ? Number(maxArg.split("=")[1]) : MAX_URLS;

  const data = JSON.parse(await readFile(INPUT, "utf8"));
  const config = existsSync(MANUAL_SITEMAPS) ? yaml.load(await readFile(MANUAL_SITEMAPS, "utf8")) || {} : {};
  const prior = existsSync(OUTPUT) ? JSON.parse(await readFile(OUTPUT, "utf8")) : { projects: {} };
  const next = await runAudit(data, prior, { maxUrls, sitemapConfig: config });

  await mkdir("data/generated/discovery", { recursive: true });
  const body = `${JSON.stringify(next, null, 2)}\n`;
  if (body !== `${JSON.stringify(prior, null, 2)}\n`) {
    await writeFile(OUTPUT, body, "utf8");
    console.log(`Updated ${OUTPUT}: ${next.summary.verified} verified of ${next.summary.checked} checked.`);
  } else {
    console.log(`${OUTPUT} is unchanged.`);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error) => {
    console.error(error.message || error);
    process.exitCode = 1;
  });
}
