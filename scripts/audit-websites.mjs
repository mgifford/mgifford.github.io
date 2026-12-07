#!/usr/bin/env node
/**
 * Bounded live-status audit for every declared catalogue website.
 *
 * A 2xx response is evidence that the URL is reachable now, not a claim about
 * content quality. 404/410 are missing; other HTTP failures are unavailable;
 * DNS/TLS/timeout failures remain unverified rather than being called dead.
 */

import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { liveUrlFor } from "./build-catalog.mjs";

const INPUT = "data/site-data.json";
const OUTPUT = "data/generated/discovery/websites.json";
const TIMEOUT_MS = 15_000;

export function classify(response) {
  if (response.status >= 200 && response.status < 300) return "live";
  if (response.status === 404 || response.status === 410) return "missing";
  return "unavailable";
}

async function checkWebsite(repo, owner, fetchImpl) {
  const url = liveUrlFor(repo, owner);
  if (!url) return null;
  const record = { repository: repo.fullName, url, status: "unverified", httpStatus: null, finalUrl: null };
  try {
    const response = await fetchImpl(url, {
      redirect: "follow",
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { "User-Agent": "project-atlas-live-site-audit", Accept: "text/html,application/xhtml+xml,*/*" }
    });
    record.httpStatus = response.status;
    record.finalUrl = response.url || url;
    record.status = classify(response);
    if (response.body) {
      const reader = response.body.getReader();
      await reader.read().catch(() => {});
      reader.cancel().catch(() => {});
    }
  } catch (error) {
    record.reason = String(error.message || error).slice(0, 120);
  }
  return record;
}

export async function runWebsiteAudit(data, { owner = data.owner || "mgifford", fetchImpl = fetch } = {}) {
  const repos = (data.repos || []).slice().sort((a, b) => a.fullName.localeCompare(b.fullName));
  const projects = {};
  for (let i = 0; i < repos.length; i += 10) {
    const batch = repos.slice(i, i + 10);
    const records = await Promise.all(
      batch.map(async (repo) => {
        const result = await checkWebsite(repo, owner, fetchImpl);
        return result ? [repo.fullName, result] : null;
      })
    );
    for (const entry of records) if (entry) projects[entry[0]] = entry[1];
  }
  const values = Object.values(projects);
  return {
    schemaVersion: 1,
    scope: "Declared catalogue websites; 2xx means reachable at check time, not a content or accessibility claim.",
    summary: {
      checked: values.length,
      live: values.filter((record) => record.status === "live").length,
      missing: values.filter((record) => record.status === "missing").length,
      unavailable: values.filter((record) => record.status === "unavailable").length,
      unverified: values.filter((record) => record.status === "unverified").length
    },
    projects
  };
}

async function main() {
  const data = JSON.parse(await readFile(INPUT, "utf8"));
  const prior = existsSync(OUTPUT) ? JSON.parse(await readFile(OUTPUT, "utf8")) : {};
  const next = await runWebsiteAudit(data);
  await mkdir("data/generated/discovery", { recursive: true });
  const body = `${JSON.stringify(next, null, 2)}\n`;
  if (body !== `${JSON.stringify(prior, null, 2)}\n`) {
    await writeFile(OUTPUT, body, "utf8");
    console.log(`Updated ${OUTPUT}: ${next.summary.live} live, ${next.summary.missing} missing, ${next.summary.unavailable} unavailable, ${next.summary.unverified} unverified.`);
  } else {
    console.log(`${OUTPUT} is unchanged.`);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error) => {
    console.error(error.message || error);
    process.exit(1);
  });
}
