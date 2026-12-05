#!/usr/bin/env node
/**
 * Bounded canonical, redirect and broken-link audit.
 *
 * For each selected project website this checks:
 * - the homepage redirect chain and final status
 * - the canonical link and robots directives
 * - a small number of same-origin links found on the homepage
 *
 * It never crawls beyond the homepage's immediate links, never follows external
 * links, and keeps the previous result when a temporary failure occurs.
 */

import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";

const INPUT = "data/site-data.json";
const OUTPUT = "data/generated/discovery/links.json";
const MAX_PROJECTS = 20;
const MAX_LINKS = 10;
const MAX_REDIRECTS = 5;
const BODY_LIMIT = 1_000_000;
const TIMEOUT_MS = 10_000;

function websiteFor(repo, owner) {
  if (repo.homepage && /^https?:\/\//.test(repo.homepage)) return repo.homepage;
  if (repo.hasPages) return `https://${owner || "mgifford"}.github.io/${repo.name}/`;
  return "";
}

function decodeEntities(value) {
  return String(value || "").replace(/&(amp|quot|apos|lt|gt);/gi, (_, key) => ({ amp: "&", quot: '"', apos: "'", lt: "<", gt: ">" })[key.toLowerCase()] || _);
}

/** Parses the small set of head elements this audit needs. */
export function parseHead(html) {
  const head = html.match(/<head\b[^>]*>([\s\S]*?)<\/head\s*>/i)?.[1] || html;
  const result = { canonical: "", robots: "" };
  for (const match of head.matchAll(/<(link|meta)\b([^>]*)>/gi)) {
    const attrs = {};
    for (const attr of match[2].matchAll(/([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) {
      attrs[attr[1].toLowerCase()] = decodeEntities(attr[2] ?? attr[3] ?? attr[4] ?? "");
    }
    if (match[1].toLowerCase() === "link" && String(attrs.rel || "").toLowerCase().split(/\s+/).includes("canonical") && attrs.href) {
      result.canonical = attrs.href;
    }
    if (match[1].toLowerCase() === "meta" && String(attrs.name || "").toLowerCase() === "robots") {
      result.robots = String(attrs.content || "").toLowerCase();
    }
  }
  return result;
}

/** Same-origin links from the homepage, excluding fragments and non-HTTP schemes. */
export function extractLinks(html, pageUrl, maxLinks = MAX_LINKS) {
  const base = new URL(pageUrl);
  const seen = new Set();
  const links = [];
  for (const match of html.matchAll(/<a\b[^>]*\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)) {
    const raw = decodeEntities(match[1] ?? match[2] ?? match[3] ?? "").trim();
    if (!raw || raw.startsWith("#") || /^(mailto|tel|javascript|data):/i.test(raw)) continue;
    let url;
    try {
      url = new URL(raw, pageUrl);
    } catch {
      continue;
    }
    url.hash = "";
    if (!["http:", "https:"].includes(url.protocol) || url.origin !== base.origin) continue;
    if (url.href === new URL(pageUrl).href) continue;
    if (seen.has(url.href)) continue;
    seen.add(url.href);
    links.push(url.href);
    if (links.length >= maxLinks) break;
  }
  return links;
}

function sameUrl(a, b) {
  try {
    const left = new URL(a);
    const right = new URL(b);
    left.hash = "";
    right.hash = "";
    return `${left.origin}${left.pathname.replace(/\/$/, "")}${left.search}` === `${right.origin}${right.pathname.replace(/\/$/, "")}${right.search}`;
  } catch {
    return false;
  }
}

async function readBoundedText(response) {
  const length = Number(response.headers.get?.("content-length"));
  if (Number.isFinite(length) && length > BODY_LIMIT) throw new Error("response exceeds size limit");
  const text = await response.text();
  if (text.length > BODY_LIMIT) throw new Error("response exceeds size limit");
  return text;
}

async function follow(url, fetchImpl) {
  const chain = [];
  const seen = new Set();
  let current = url;
  for (let i = 0; i <= MAX_REDIRECTS; i += 1) {
    if (seen.has(current)) return { ok: false, status: "fail", reason: "redirect-loop", chain, finalUrl: current };
    seen.add(current);
    const response = await fetchImpl(current, {
      redirect: "manual",
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { "User-Agent": "project-atlas-link-audit", Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.1" }
    });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get?.("location");
      await response.body?.cancel?.();
      if (!location) return { ok: false, status: "fail", reason: "redirect-without-location", chain, finalUrl: current };
      let next;
      try {
        next = new URL(location, current).href;
      } catch {
        return { ok: false, status: "fail", reason: "invalid-redirect", chain, finalUrl: current };
      }
      chain.push({ from: current, to: next, status: response.status });
      current = next;
      continue;
    }
    return { response, chain, finalUrl: current };
  }
  return { ok: false, status: "fail", reason: "redirect-limit", chain, finalUrl: current };
}

/** Audits one website. Network failures are recorded, never thrown. */
export async function auditLinkProject(repo, { owner = "mgifford", prior = null, fetchImpl = fetch, now = new Date(), maxLinks = MAX_LINKS } = {}) {
  const website = websiteFor(repo, owner);
  if (!website) return { repository: repo.fullName, website: "", overall: "not-applicable", reason: "No declared website." };
  const record = { repository: repo.fullName, website, overall: "unable-to-verify", homepage: null, canonical: null, redirects: null, links: [], verifiedAt: prior?.verifiedAt || null };

  try {
    const home = await follow(website, fetchImpl);
    if (home.ok === false) {
      record.homepage = { status: home.status, reason: home.reason };
      record.overall = "unable-to-verify";
      record.verifiedAt = prior?.verifiedAt || now.toISOString();
      return record;
    }
    const response = home.response;
    record.homepage = { status: response.status, ok: response.ok, finalUrl: home.finalUrl };
    record.redirects = {
      count: home.chain.length,
      crossOrigin: home.chain.some((hop) => new URL(hop.from).host !== new URL(hop.to).host),
      chain: home.chain
    };
    if ([404, 410].includes(response.status)) {
      record.overall = "fail";
      record.canonical = { status: "not-tested", reason: "homepage missing" };
      record.verifiedAt = prior?.verifiedAt || now.toISOString();
      return record;
    }
    if (!response.ok) {
      record.overall = "unable-to-verify";
      record.verifiedAt = prior?.verifiedAt || now.toISOString();
      return record;
    }

    const contentType = String(response.headers.get?.("content-type") || "").toLowerCase();
    if (!contentType.includes("text/html") && !contentType.includes("application/xhtml")) {
      record.homepage.reason = `unexpected content type: ${contentType || "none"}`;
      record.overall = "fail";
      record.verifiedAt = prior?.verifiedAt || now.toISOString();
      return record;
    }

    const html = await readBoundedText(response);
    const head = parseHead(html);
    if (!head.canonical) {
      record.canonical = { status: "warning", reason: "missing" };
    } else {
      let canonicalUrl;
      try {
        canonicalUrl = new URL(head.canonical, home.finalUrl).href;
      } catch {
        canonicalUrl = "";
      }
      if (!canonicalUrl) record.canonical = { status: "fail", reason: "invalid", value: head.canonical };
      else if (new URL(canonicalUrl).origin !== new URL(home.finalUrl).origin) record.canonical = { status: "warning", reason: "cross-origin", value: canonicalUrl };
      else if (sameUrl(canonicalUrl, home.finalUrl)) record.canonical = { status: "pass", value: canonicalUrl };
      else record.canonical = { status: "warning", reason: "mismatch", value: canonicalUrl };
    }

    const robots = head.robots;
    record.robots = { noindex: /\bnoindex\b/.test(robots), nofollow: /\bnofollow\b/.test(robots) };

    const candidates = extractLinks(html, home.finalUrl, maxLinks);
    const links = [];
    for (const url of candidates) {
      try {
        const result = await follow(url, fetchImpl);
        if (result.ok === false) links.push({ url, status: result.status, reason: result.reason });
        else {
          const linkResponse = result.response;
          links.push({
            url,
            status: linkResponse.ok ? "pass" : [404, 410].includes(linkResponse.status) ? "fail" : "unable-to-verify",
            httpStatus: linkResponse.status,
            finalUrl: result.finalUrl
          });
        }
      } catch (error) {
        links.push({ url, status: "unable-to-verify", reason: String(error.message || error).slice(0, 120) });
      }
    }
    record.links = links;

    const hasBroken = links.some((link) => link.status === "fail");
    const hasUnverified = links.some((link) => link.status === "unable-to-verify");
    const warnings = record.canonical.status === "warning" || record.redirects.crossOrigin || record.robots.noindex || record.robots.nofollow;
    record.overall = hasBroken ? "fail" : hasUnverified ? "unable-to-verify" : warnings ? "warning" : "pass";
    if (!prior || JSON.stringify({ ...prior, verifiedAt: null }) !== JSON.stringify({ ...record, verifiedAt: null })) {
      record.verifiedAt = now.toISOString();
    }
    return record;
  } catch (error) {
    record.homepage = { status: "unable-to-verify", reason: String(error.message || error).slice(0, 120) };
    record.overall = "unable-to-verify";
    return record;
  }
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

export async function runLinkAudit(data, prior = {}, { maxProjects = MAX_PROJECTS, fetchImpl = fetch, now = new Date(), maxLinks = MAX_LINKS } = {}) {
  const owner = data.owner || "mgifford";
  const repos = (data.repos || []).filter((repo) => websiteFor(repo, owner)).sort((a, b) => a.fullName.localeCompare(b.fullName));
  const start = Number.isInteger(prior.cursor) && prior.cursor < repos.length ? prior.cursor : 0;
  const count = maxProjects === 0 ? repos.length : Math.min(maxProjects, repos.length);
  const selected = Array.from({ length: count }, (_, i) => repos[(start + i) % repos.length]);
  const projects = { ...(prior.projects || {}) };
  const audited = await mapWithConcurrency(selected, 4, (repo) =>
    auditLinkProject(repo, { owner, prior: projects[repo.fullName] || null, fetchImpl, now, maxLinks })
  );
  for (const record of audited) projects[record.repository] = record;
  const ordered = Object.fromEntries(Object.entries(projects).sort(([a], [b]) => a.localeCompare(b)));
  const values = Object.values(ordered);
  return {
    schemaVersion: 1,
    cursor: repos.length ? (start + count) % repos.length : 0,
    summary: {
      checked: values.length,
      pass: values.filter((p) => p.overall === "pass").length,
      warning: values.filter((p) => p.overall === "warning").length,
      fail: values.filter((p) => p.overall === "fail").length,
      unableToVerify: values.filter((p) => p.overall === "unable-to-verify").length,
      brokenLinks: values.reduce((sum, p) => sum + (p.links || []).filter((l) => l.status === "fail").length, 0)
    },
    projects: ordered
  };
}

async function main() {
  const all = process.argv.includes("--all");
  const maxArg = process.argv.find((arg) => arg.startsWith("--max="));
  const maxProjects = all ? 0 : maxArg ? Number(maxArg.split("=")[1]) : MAX_PROJECTS;
  const data = JSON.parse(await readFile(INPUT, "utf8"));
  const prior = existsSync(OUTPUT) ? JSON.parse(await readFile(OUTPUT, "utf8")) : {};
  const maxLinks = Number(process.env.LINK_AUDIT_MAX_LINKS || MAX_LINKS);
  const next = await runLinkAudit(data, prior, { maxProjects, maxLinks });
  await mkdir("data/generated/discovery", { recursive: true });
  const body = `${JSON.stringify(next, null, 2)}\n`;
  if (body !== `${JSON.stringify(prior, null, 2)}\n`) {
    await writeFile(OUTPUT, body, "utf8");
    console.log(`Updated ${OUTPUT}: ${next.summary.checked} checked, ${next.summary.brokenLinks} broken links.`);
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
