#!/usr/bin/env node
/**
 * Bounded project.json discovery and ingestion.
 *
 * Checks a rotating subset of public repositories for a project.json at the
 * repository root. Validation is local and strict; a declaration is only used
 * when its immutable repository id and full name match the GitHub snapshot.
 * 404s and transient failures are recorded, never treated as metadata.
 *
 * Usage:
 *   node scripts/ingest-project-metadata.mjs
 *   node scripts/ingest-project-metadata.mjs --all
 *   node scripts/ingest-project-metadata.mjs --max=40
 */

import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { validateProjectMetadata } from "./validate-project-metadata.mjs";

const INPUT = "data/site-data.json";
const OUTPUT = "data/generated/discovery/project-metadata.json";
const DEFAULT_MAX = 20;
const TIMEOUT_MS = 10_000;
const BODY_LIMIT = 100_000;

function hash(text) {
  return createHash("sha256").update(text).digest("hex");
}

function rawUrl(repo) {
  const branch = encodeURIComponent(repo.defaultBranch || "main");
  return `https://raw.githubusercontent.com/${repo.fullName}/${branch}/project.json`;
}

async function fetchDeclaration(repo, prior, fetchImpl = fetch) {
  const headers = { "User-Agent": "project-atlas-project-json-audit" };
  if (prior?.etag) headers["If-None-Match"] = prior.etag;
  const response = await fetchImpl(rawUrl(repo), {
    headers,
    signal: AbortSignal.timeout(TIMEOUT_MS)
  });
  if (response.status === 304) return { status: "not-modified", etag: prior.etag };
  if (response.status === 404) return { status: "missing" };
  if (!response.ok) return { status: "unavailable", reason: `HTTP ${response.status}` };
  const text = await response.text();
  if (text.length > BODY_LIMIT) return { status: "invalid", errors: ["project.json exceeds size limit"] };
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    return { status: "invalid", errors: ["project.json is not valid JSON"] };
  }
  const validation = validateProjectMetadata(value);
  if (!validation.valid) return { status: "invalid", errors: validation.errors.slice(0, 20), hash: hash(text) };
  if (value.repository.id !== repo.id || value.repository.fullName.toLowerCase() !== repo.fullName.toLowerCase()) {
    return {
      status: "invalid",
      errors: ["project.json repository id/fullName does not match this GitHub repository"],
      hash: hash(text)
    };
  }
  return { status: "valid", value, etag: response.headers.get("etag") || null, hash: hash(text) };
}

export async function runProjectMetadataIngestion(data, prior = {}, { maxProjects = DEFAULT_MAX, fetchImpl = fetch, now = new Date() } = {}) {
  const repos = (data.repos || []).slice().sort((a, b) => a.fullName.localeCompare(b.fullName));
  const projects = { ...(prior.projects || {}) };
  const adopted = repos.filter((repo) => projects[repo.fullName]?.status === "valid");
  const discovery = repos.filter((repo) => projects[repo.fullName]?.status !== "valid");
  const start = Number.isInteger(prior.cursor) && prior.cursor < discovery.length ? prior.cursor : 0;
  const limit = maxProjects === 0 ? repos.length : Math.max(0, maxProjects);
  const selectedAdopted = maxProjects === 0 ? adopted : adopted.slice(0, limit);
  const remaining = Math.max(0, limit - selectedAdopted.length);
  const selectedDiscovery = maxProjects === 0
    ? discovery
    : Array.from({ length: Math.min(remaining, discovery.length) }, (_, i) => discovery[(start + i) % discovery.length]);
  const selected = maxProjects === 0 ? [...adopted, ...discovery] : [...selectedAdopted, ...selectedDiscovery];
  const nextCursor = discovery.length && maxProjects !== 0 ? (start + selectedDiscovery.length) % discovery.length : 0;

  for (let i = 0; i < selected.length; i += 5) {
    await Promise.all(
      selected.slice(i, i + 5).map(async (repo) => {
        const previous = projects[repo.fullName] || null;
        let result;
        try {
          result = await fetchDeclaration(repo, previous, fetchImpl);
        } catch (error) {
          result = { status: "unavailable", reason: String(error.message || error).slice(0, 120) };
        }
        if (result.status === "not-modified") return;
        if (result.status === "missing") {
          projects[repo.fullName] = {
            status: "missing",
            url: rawUrl(repo),
            lastValid: previous?.lastValid || (previous?.status === "valid" ? previous.data : null)
          };
          return;
        }
        if (result.status === "valid") {
          const changed = previous?.hash !== result.hash;
          projects[repo.fullName] = {
            status: "valid",
            url: rawUrl(repo),
            etag: result.etag,
            hash: result.hash,
            data: result.value,
            verifiedAt: changed || !previous?.verifiedAt ? now.toISOString() : previous.verifiedAt
          };
          return;
        }
        projects[repo.fullName] = {
          status: result.status,
          url: rawUrl(repo),
          errors: result.errors || [],
          reason: result.reason || null,
          hash: result.hash || previous?.hash || null,
          lastValid: previous?.lastValid || (previous?.status === "valid" ? previous.data : null)
        };
      })
    );
  }

  const ordered = Object.fromEntries(Object.entries(projects).sort(([a], [b]) => a.localeCompare(b)));
  const values = Object.values(ordered);
  return {
    schemaVersion: 1,
    cursor: nextCursor,
    summary: {
      valid: values.filter((entry) => entry.status === "valid").length,
      invalid: values.filter((entry) => entry.status === "invalid").length,
      missing: values.filter((entry) => entry.status === "missing").length,
      unavailable: values.filter((entry) => entry.status === "unavailable").length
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
  const next = await runProjectMetadataIngestion(data, prior, { maxProjects });
  await mkdir("data/generated/discovery", { recursive: true });
  const body = `${JSON.stringify(next, null, 2)}\n`;
  if (body !== `${JSON.stringify(prior, null, 2)}\n`) {
    await writeFile(OUTPUT, body, "utf8");
    console.log(`Updated ${OUTPUT}: ${next.summary.valid} valid, ${next.summary.invalid} invalid.`);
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
