import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  buildAtlasSitemap,
  buildSitemapIndex,
  selectProjectSitemaps
} from "../scripts/build-sitemap.mjs";

const config = {
  projects: [
    {
      project: "mgifford/occ",
      sitemap: "https://mgifford.github.io/occ/sitemap.xml",
      kind: "urlset",
      status: "verified"
    },
    {
      project: "mgifford/oln",
      sitemap: "https://mgifford.github.io/oln/sitemap.xml",
      kind: "urlset",
      status: "verified"
    },
    {
      project: "mgifford/oln",
      sitemap: "https://mgifford.github.io/oln/sitemap.xml",
      kind: "urlset",
      status: "verified"
    },
    {
      project: "mgifford/unverified",
      sitemap: "https://mgifford.github.io/unverified/sitemap.xml",
      kind: "urlset",
      status: "unverified"
    }
  ]
};

test("selects only verified, in-scope, urlset sitemaps and deduplicates", () => {
  const selected = selectProjectSitemaps(config);
  assert.deepEqual(
    selected.map((entry) => entry.loc),
    ["https://mgifford.github.io/occ/sitemap.xml", "https://mgifford.github.io/oln/sitemap.xml"]
  );
});

test("rejects nested indexes, out-of-scope hosts, and the domain sitemap", () => {
  const base = { project: "mgifford/example", kind: "urlset", status: "verified" };
  assert.throws(
    () => selectProjectSitemaps({ projects: [{ ...base, kind: "sitemapindex", sitemap: "https://mgifford.github.io/x/sitemap.xml" }] }),
    /urlset/
  );
  assert.throws(
    () => selectProjectSitemaps({ projects: [{ ...base, sitemap: "https://example.com/sitemap.xml" }] }),
    /scope/
  );
  assert.throws(
    () => selectProjectSitemaps({ projects: [{ ...base, sitemap: "https://mgifford.github.io/sitemap.xml" }] }),
    /domain sitemap/
  );
  assert.throws(
    () => selectProjectSitemaps({ projects: [{ ...base, project: "not a repo", sitemap: "https://mgifford.github.io/x/sitemap.xml" }] }),
    /project identifier/
  );
});

test("atlas sitemap contains the public pages and no fabricated lastmod", () => {
  const xml = buildAtlasSitemap();
  for (const loc of [
    "https://mgifford.github.io/",
    "https://mgifford.github.io/activity.html",
    "https://mgifford.github.io/contributions.html",
    "https://mgifford.github.io/workstreams.html",
    "https://mgifford.github.io/reports.html",
    "https://mgifford.github.io/discovery/",
    "https://mgifford.github.io/mcp/"
  ]) {
    assert.ok(xml.includes(`<loc>${loc}</loc>`), `missing ${loc}`);
  }
  assert.doesNotMatch(xml, /<lastmod>/);
});

test("sitemap index starts with the Atlas sitemap and deduplicates", () => {
  const xml = buildSitemapIndex(selectProjectSitemaps(config));
  assert.match(xml, /^<\?xml version="1.0" encoding="UTF-8"\?>/);
  assert.match(xml, /<sitemapindex xmlns="http:\/\/www.sitemaps.org\/schemas\/sitemap\/0.9">/);
  assert.ok(xml.indexOf("atlas-sitemap.xml") < xml.indexOf("occ/sitemap.xml"));
  assert.equal((xml.match(/<sitemap>/g) || []).length, 3);
  assert.doesNotMatch(xml, /<lastmod>/);
});

test("committed sitemap files are a valid index plus Atlas urlset", async () => {
  const root = await readFile("sitemap.xml", "utf8");
  const atlas = await readFile("atlas-sitemap.xml", "utf8");

  assert.match(root, /<sitemapindex /);
  assert.match(root, /atlas-sitemap\.xml/);
  assert.match(root, /oln\/sitemap\.xml/);
  assert.match(root, /occ\/sitemap\.xml/);
  assert.match(atlas, /<urlset /);
  assert.doesNotMatch(root, /<urlset /);
  assert.doesNotMatch(atlas, /<sitemapindex /);
});
