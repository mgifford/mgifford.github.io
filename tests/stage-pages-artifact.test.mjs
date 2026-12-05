import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { stagePublicSite } from "../scripts/stage-pages-artifact.mjs";

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), "atlas-pages-"));
  const files = {
    "index.html": "<!doctype html><title>Atlas</title>",
    "data/site-data.json": "{}",
    "src/styles.css": "body{}",
    ".well-known/mcp.json": "{}",
    "projects.json": "{}",
    "llms.txt": "# Atlas",
    "tests/secret.test.mjs": "do not publish",
    "scripts/private.mjs": "do not publish",
    "node_modules/package/index.js": "do not publish"
  };
  for (const [path, body] of Object.entries(files)) {
    await mkdir(join(root, path, ".."), { recursive: true });
    await writeFile(join(root, path), body);
  }
  return root;
}

test("stages public paths and excludes tests, scripts and node_modules", async () => {
  const root = await fixture();
  try {
    const { output, copied } = await stagePublicSite({ root, output: "site" });
    const staged = await readFile(join(output, "index.html"), "utf8");
    assert.match(staged, /Atlas/);
    assert.ok(copied.includes("index.html"));
    await assert.rejects(readFile(join(output, "tests/secret.test.mjs")), /ENOENT/);
    await assert.rejects(readFile(join(output, "scripts/private.mjs")), /ENOENT/);
    await assert.rejects(readFile(join(output, "node_modules/package/index.js")), /ENOENT/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("fails when a required public file is absent", async () => {
  const root = await mkdtemp(join(tmpdir(), "atlas-pages-empty-"));
  try {
    await assert.rejects(stagePublicSite({ root, output: "site" }), /missing required file/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
