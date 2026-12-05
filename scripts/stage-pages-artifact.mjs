#!/usr/bin/env node
/**
 * Stage only public Project Atlas artifacts for the Pages deployment action.
 *
 * The repository also contains tests, scripts, workflow files and local caches.
 * Uploading the repository root would publish all of them. This allowlist keeps
 * the deployed artifact limited to public site content and preserves the root
 * .well-known directory and project assets.
 */

import { access, cp, mkdir, rm } from "node:fs/promises";
import { constants } from "node:fs";
import { join } from "node:path";

const DEFAULT_OUTPUT = "_site";

const PUBLIC_PATHS = [
  "index.html",
  "activity.html",
  "contributions.html",
  "workstreams.html",
  "reports.html",
  "src",
  "data",
  "reports",
  "discovery",
  "mcp",
  "brand",
  "docs",
  "schema",
  ".well-known",
  "project.json",
  "projects.json",
  "projects.jsonld",
  "llms.txt",
  "sitemap.xml",
  "atlas-sitemap.xml",
  "robots.txt",
  "README.md",
  "AGENTS.md",
  "ACCESSIBILITY.md",
  "SUSTAINABILITY.md",
  "LICENSE"
];

async function copyIfPresent(source, destination) {
  try {
    await access(source, constants.F_OK);
  } catch {
    return false;
  }
  await cp(source, destination, { recursive: true, force: true });
  return true;
}

export async function stagePublicSite({ root = process.cwd(), output = DEFAULT_OUTPUT } = {}) {
  const target = join(root, output);
  await rm(target, { recursive: true, force: true });
  await mkdir(target, { recursive: true });

  const copied = [];
  for (const relative of PUBLIC_PATHS) {
    const didCopy = await copyIfPresent(join(root, relative), join(target, relative));
    if (didCopy) copied.push(relative);
  }

  for (const required of ["index.html", "data/site-data.json", "src/styles.css", ".well-known/mcp.json"]) {
    try {
      await access(join(target, required), constants.F_OK);
    } catch {
      throw new Error(`Public artifact is missing required file: ${required}`);
    }
  }

  return { output: target, copied };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  stagePublicSite()
    .then(({ output, copied }) => console.log(`Staged ${copied.length} public paths in ${output}.`))
    .catch((error) => {
      console.error(error.message || error);
      process.exitCode = 1;
    });
}
