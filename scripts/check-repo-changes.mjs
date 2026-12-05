#!/usr/bin/env node
/**
 * Cheap conditional check for repository metadata changes.
 *
 * One ETag-aware request to the most-recently-updated repository page. A changed
 * fingerprint tells the daily workflow to run the existing sync-repos pipeline;
 * unchanged days skip that expensive scan. This is a trigger, not a metadata
 * source: sync-repos remains authoritative.
 *
 * Usage:
 *   GH_TOKEN=... node scripts/check-repo-changes.mjs
 * Prints "true" or "false" to stdout.
 */

import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";

const STATE = "data/generated/discovery/repo-head.json";
const API = "https://api.github.com";

function stableRepo(value) {
  return {
    id: value.id,
    fullName: value.full_name,
    name: value.name,
    updatedAt: value.updated_at,
    pushedAt: value.pushed_at,
    archived: value.archived,
    visibility: value.visibility,
    homepage: value.homepage,
    hasPages: value.has_pages,
    defaultBranch: value.default_branch
  };
}

export function fingerprintRepos(repos) {
  return JSON.stringify(
    (repos || [])
      .map(stableRepo)
      .sort((a, b) => a.id - b.id)
  );
}

export async function checkRepoChanges({
  owner = process.env.GH_OWNER || "mgifford",
  token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN || "",
  statePath = STATE,
  fetchImpl = fetch
} = {}) {
  if (!token) throw new Error("GH_TOKEN or GITHUB_TOKEN is required");

  const prior = existsSync(statePath) ? JSON.parse(await readFile(statePath, "utf8")) : null;
  const headers = {
    Accept: "application/vnd.github+json",
    Authorization: `Bearer ${token}`,
    "User-Agent": "project-atlas-repo-check"
  };
  if (prior?.etag) headers["If-None-Match"] = prior.etag;

  const response = await fetchImpl(
    `${API}/users/${encodeURIComponent(owner)}/repos?per_page=100&type=owner&sort=updated&direction=desc`,
    { headers, signal: AbortSignal.timeout(20_000) }
  );

  if (response.status === 304) return { changed: false, reason: "not-modified" };
  if (!response.ok) throw new Error(`GitHub API returned ${response.status}`);

  const repos = await response.json();
  const fingerprint = fingerprintRepos(repos);
  if (prior?.fingerprint === fingerprint) return { changed: false, reason: "same-fingerprint" };

  await mkdir(statePath.replace(/\/[^/]+$/, ""), { recursive: true });
  await writeFile(
    statePath,
    `${JSON.stringify({ etag: response.headers.get("etag") || null, fingerprint }, null, 2)}\n`,
    "utf8"
  );
  return { changed: true, reason: prior ? "metadata-changed" : "first-run" };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  checkRepoChanges()
    .then(({ changed }) => console.log(changed ? "true" : "false"))
    .catch((error) => {
      console.error(error.message || error);
      process.exitCode = 1;
    });
}
