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
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { chromium } from "playwright";
import AxeBuilder from "@axe-core/playwright";

import { liveUrlFor } from "./build-catalog.mjs";

const INPUT = "data/site-data.json";
const OUTPUT = "data/generated/discovery/accessibility.json";
const AUDIT_HOST = "mgifford.github.io";
const DEFAULT_MAX = 10;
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

async function auditSite(browser, repo, url, prior) {
  const record = { repository: repo.fullName, url, status: "unable-to-verify", summary: null, verifiedAt: prior?.verifiedAt || null };
  const context = await browser.newContext();
  const page = await context.newPage();
  try {
    const response = await page.goto(url, { waitUntil: "load", timeout: 25_000 });
    record.httpStatus = response?.status() || null;
    if (!response?.ok()) {
      record.reason = `HTTP ${record.httpStatus || "unknown"}`;
      return record;
    }
    if (new URL(page.url()).hostname !== AUDIT_HOST) {
      record.reason = "redirected outside the audited host";
      return record;
    }
    const results = await new AxeBuilder({ page }).withTags(TAGS).analyze();
    record.summary = summarizeViolations(results.violations);
    record.status = statusFor(record.summary);
    record.verifiedAt = new Date().toISOString();
    return record;
  } catch (error) {
    record.reason = String(error.message || error).slice(0, 160);
    return record;
  } finally {
    await page.close().catch(() => {});
    await context.close().catch(() => {});
  }
}

export async function runExternalA11yAudit(data, prior = {}, { maxProjects = DEFAULT_MAX, browser = null } = {}) {
  const all = eligibleProjects(data, data.owner || "mgifford");
  const start = Number.isInteger(prior.cursor) && prior.cursor < all.length ? prior.cursor : 0;
  const limit = maxProjects === 0 ? all.length : Math.min(maxProjects, all.length);
  const selected = Array.from({ length: limit }, (_, i) => all[(start + i) % all.length]);
  const ownBrowser = !browser;
  const activeBrowser = browser || (await chromium.launch({ headless: true }));
  const projects = { ...(prior.projects || {}) };
  try {
    for (const { repo, url } of selected) {
      const record = await auditSite(activeBrowser, repo, url, projects[repo.fullName] || null);
      if (!projects[repo.fullName] || JSON.stringify({ ...projects[repo.fullName], verifiedAt: null }) !== JSON.stringify({ ...record, verifiedAt: null })) {
        record.verifiedAt = new Date().toISOString();
      } else {
        record.verifiedAt = projects[repo.fullName].verifiedAt;
      }
      projects[repo.fullName] = record;
    }
  } finally {
    if (ownBrowser) await activeBrowser.close();
  }

  const ordered = Object.fromEntries(Object.entries(projects).sort(([a], [b]) => a.localeCompare(b)));
  const values = Object.values(ordered);
  return {
    schemaVersion: 1,
    cursor: all.length ? (start + limit) % all.length : 0,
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

async function main() {
  const all = process.argv.includes("--all");
  const maxArg = process.argv.find((arg) => arg.startsWith("--max="));
  const maxProjects = all ? 0 : maxArg ? Number(maxArg.split("=")[1]) : DEFAULT_MAX;
  const data = JSON.parse(await readFile(INPUT, "utf8"));
  const prior = existsSync(OUTPUT) ? JSON.parse(await readFile(OUTPUT, "utf8")) : {};
  const next = await runExternalA11yAudit(data, prior, { maxProjects });
  await mkdir("data/generated/discovery", { recursive: true });
  const body = `${JSON.stringify(next, null, 2)}\n`;
  if (body !== `${JSON.stringify(prior, null, 2)}\n`) {
    await writeFile(OUTPUT, body, "utf8");
    console.log(`Updated ${OUTPUT}: ${next.summary.pass} pass, ${next.summary.warning} warning, ${next.summary.fail} fail.`);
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
