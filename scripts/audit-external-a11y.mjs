#!/usr/bin/env node
/**
 * Bounded external accessibility audit for Project Atlas.
 *
 * Scope is deliberately limited to public sites on mgifford.github.io. The audit
 * loads a site in Chromium, runs axe-core with WCAG 2.2 AA tags, and records rule
 * counts and help links. It is a screening signal, not a conformance claim or a
 * substitute for manual testing.
 *
 * Usage:
 *   node scripts/audit-external-a11y.mjs
 *   node scripts/audit-external-a11y.mjs --max=20
 *   node scripts/audit-external-a11y.mjs --all
 */

import { existsSync } from "node:fs";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { chromium } from "playwright";
import AxeBuilder from "@axe-core/playwright";

import { liveUrlFor } from "./build-catalog.mjs";

const INPUT = "data/site-data.json";
const OUTPUT = "data/generated/discovery/accessibility.json";
const AUDIT_HOST = "mgifford.github.io";
const DEFAULT_MAX = 10;
const SITE_TIMEOUT_MS = 45_000;
const CLOSE_TIMEOUT_MS = 5_000;
const MAX_REDIRECTS = 3;
const MAX_REFRESH_DELAY_S = 5;
const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const IMPACTS = ["critical", "serious", "moderate", "minor"];

export function eligibleProjects(data, owner = "mgifford") {
  const seen = new Set();
  return (data.repos || [])
    .map((repo) => ({ repo, url: liveUrlFor(repo, owner) }))
    .filter((item) => {
      if (!item.url) return false;
      try {
        const url = new URL(item.url);
        if (url.protocol !== "https:" || url.hostname !== AUDIT_HOST) return false;
      } catch {
        return false;
      }
      if (seen.has(item.url)) return false;
      seen.add(item.url);
      return true;
    })
    .sort((a, b) => a.repo.fullName.localeCompare(b.repo.fullName));
}

export function summarizeViolations(violations = []) {
  const rules = violations
    .map((violation) => ({
      id: violation.id,
      impact: violation.impact || "unknown",
      help: violation.help || "",
      helpUrl: violation.helpUrl || "",
      nodes: Array.isArray(violation.nodes) ? violation.nodes.length : 0
    }))
    .sort((a, b) => IMPACTS.indexOf(a.impact) - IMPACTS.indexOf(b.impact) || a.id.localeCompare(b.id));
  const counts = Object.fromEntries(IMPACTS.map((impact) => [impact, rules.filter((rule) => rule.impact === impact).length]));
  return {
    violations: rules,
    counts,
    critical: counts.critical,
    serious: counts.serious,
    moderate: counts.moderate,
    minor: counts.minor,
    total: rules.length
  };
}

export function statusFor(summary) {
  if (summary.critical > 0 || summary.serious > 0) return "fail";
  if (summary.total > 0) return "warning";
  return "pass";
}

/** Reject if `promise` takes longer than `ms`. The caller must discard the page afterwards. */
export function withTimeout(promise, ms, message) {
  let timer;
  const limit = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms);
  });
  return Promise.race([promise, limit]).finally(() => clearTimeout(timer));
}

/** Cleanup can hang on a stalled page too, so bound it and carry on. */
async function closeQuietly(target) {
  await withTimeout(target.close(), CLOSE_TIMEOUT_MS, "close timed out").catch(() => {});
}

function isNavigationError(error) {
  return /execution context was destroyed|because of a navigation|frame was detached/i.test(String(error?.message || error));
}

/** The delay in seconds of a meta refresh that leaves the current page, or null. */
export function refreshDelay(content, currentUrl) {
  const match = /^\s*(\d+)(?:\.\d*)?\s*[;,]\s*(?:url\s*=\s*)?["']?([^"']+)/i.exec(content || "");
  if (!match) return null;
  try {
    const target = new URL(match[2].trim(), currentUrl);
    const current = new URL(currentUrl);
    target.hash = "";
    current.hash = "";
    return target.href === current.href ? null : Number(match[1]);
  } catch {
    return null;
  }
}

/** Follow landing pages that redirect with a meta refresh, so the real page is audited. */
async function settleRedirects(page) {
  for (let hop = 0; hop < MAX_REDIRECTS; hop += 1) {
    const before = page.url();
    let delay;
    try {
      const content = await page.evaluate(
        () => document.querySelector('meta[http-equiv="refresh" i]')?.getAttribute("content") || ""
      );
      delay = refreshDelay(content, before);
    } catch (error) {
      if (!isNavigationError(error)) throw error;
      await page.waitForLoadState("load");
      continue;
    }
    if (delay === null || delay > MAX_REFRESH_DELAY_S) return;
    await page.waitForURL((url) => url.href !== before, { waitUntil: "load", timeout: 25_000 });
  }
}

async function inspect(page, url, record) {
  const response = await page.goto(url, { waitUntil: "load", timeout: 25_000 });
  record.httpStatus = response?.status() || null;
  if (!response?.ok()) {
    record.reason = `HTTP ${record.httpStatus || "unknown"}`;
    return;
  }
  for (let attempt = 1; ; attempt += 1) {
    await settleRedirects(page);
    if (new URL(page.url()).hostname !== AUDIT_HOST) {
      record.reason = "redirected outside the audited host";
      return;
    }
    try {
      const results = await new AxeBuilder({ page }).withTags(TAGS).analyze();
      record.summary = summarizeViolations(results.violations);
      record.status = statusFor(record.summary);
      record.verifiedAt = new Date().toISOString();
      return;
    } catch (error) {
      // A script redirect can replace the page while axe is running.
      if (attempt >= 2 || !isNavigationError(error)) throw error;
      await page.waitForLoadState("load");
    }
  }
}

async function auditSite(browser, repo, url, prior, siteTimeoutMs) {
  const record = { repository: repo.fullName, url, status: "unable-to-verify", summary: null, verifiedAt: prior?.verifiedAt || null };
  let context = null;
  let timedOut = false;
  try {
    const work = async () => {
      context = await browser.newContext();
      // Work on a copy: after a timeout, late results must not alter the record.
      const draft = { ...record };
      await inspect(await context.newPage(), url, draft);
      return draft;
    };
    const message = `audit timed out after ${siteTimeoutMs / 1000} seconds`;
    Object.assign(record, await withTimeout(work(), siteTimeoutMs, message).catch((error) => {
      timedOut = error.message === message;
      throw error;
    }));
  } catch (error) {
    record.reason = String(error.message || error).slice(0, 160);
  } finally {
    if (context) await closeQuietly(context);
  }
  return { record, timedOut };
}

function buildReport(projects, cursor) {
  const ordered = Object.fromEntries(Object.entries(projects).sort(([a], [b]) => a.localeCompare(b)));
  const values = Object.values(ordered);
  return {
    schemaVersion: 1,
    cursor,
    scope: `Public https sites on ${AUDIT_HOST} only; axe-core WCAG 2.2 AA screening, not a conformance claim.`,
    summary: {
      checked: values.length,
      pass: values.filter((record) => record.status === "pass").length,
      warning: values.filter((record) => record.status === "warning").length,
      fail: values.filter((record) => record.status === "fail").length,
      unableToVerify: values.filter((record) => record.status === "unable-to-verify").length
    },
    projects: ordered
  };
}

/**
 * Audit the next batch of sites. `onProgress` receives a complete report after every
 * site, so an interrupted run keeps its results and the next one starts further on.
 */
export async function runExternalA11yAudit(
  data,
  prior = {},
  {
    maxProjects = DEFAULT_MAX,
    launch = () => chromium.launch({ headless: true }),
    siteTimeoutMs = SITE_TIMEOUT_MS,
    onProgress = async () => {},
    log = () => {}
  } = {}
) {
  const all = eligibleProjects(data, data.owner || "mgifford");
  const start = Number.isInteger(prior.cursor) && prior.cursor < all.length ? prior.cursor : 0;
  const limit = maxProjects === 0 ? all.length : Math.min(maxProjects, all.length);
  const selected = Array.from({ length: limit }, (_, i) => all[(start + i) % all.length]);
  const projects = { ...(prior.projects || {}) };
  let report = buildReport(projects, all.length ? start : 0);
  let browser = await launch();
  try {
    for (const [index, { repo, url }] of selected.entries()) {
      log(`[${index + 1}/${selected.length}] ${url}`);
      const { record, timedOut } = await auditSite(browser, repo, url, projects[repo.fullName] || null, siteTimeoutMs);
      if (record.reason) log(`  ${record.status}: ${record.reason}`);
      if (!projects[repo.fullName] || JSON.stringify({ ...projects[repo.fullName], verifiedAt: null }) !== JSON.stringify({ ...record, verifiedAt: null })) {
        record.verifiedAt = new Date().toISOString();
      } else {
        record.verifiedAt = projects[repo.fullName].verifiedAt;
      }
      projects[repo.fullName] = record;
      report = buildReport(projects, (start + index + 1) % all.length);
      await onProgress(report);
      if (timedOut && index + 1 < selected.length) {
        // A stalled page can leave the browser unresponsive for the next site.
        await closeQuietly(browser);
        browser = await launch();
      }
    }
  } finally {
    await closeQuietly(browser);
  }
  return report;
}

async function main() {
  const all = process.argv.includes("--all");
  const maxArg = process.argv.find((arg) => arg.startsWith("--max="));
  const maxProjects = all ? 0 : maxArg ? Number(maxArg.split("=")[1]) : DEFAULT_MAX;
  const data = JSON.parse(await readFile(INPUT, "utf8"));
  const prior = existsSync(OUTPUT) ? JSON.parse(await readFile(OUTPUT, "utf8")) : {};
  await mkdir("data/generated/discovery", { recursive: true });
  const save = async (report) => {
    // Rename into place, so stopping mid-write cannot leave a truncated file.
    await writeFile(`${OUTPUT}.tmp`, `${JSON.stringify(report, null, 2)}\n`, "utf8");
    await rename(`${OUTPUT}.tmp`, OUTPUT);
  };
  const next = await runExternalA11yAudit(data, prior, { maxProjects, onProgress: save, log: (line) => console.log(line) });
  console.log(`Updated ${OUTPUT}: ${next.summary.pass} pass, ${next.summary.warning} warning, ${next.summary.fail} fail, ${next.summary.unableToVerify} unable to verify.`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main()
    .catch((error) => {
      console.error(error.message || error);
      process.exitCode = 1;
    })
    // A stalled browser connection would otherwise keep the process alive.
    .finally(() => process.exit());
}
