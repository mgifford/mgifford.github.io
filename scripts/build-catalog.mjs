#!/usr/bin/env node
/**
 * Build the static, crawlable project catalogue in index.html.
 *
 * The catalogue is generated from the same `data/site-data.json` that powers
 * the interactive filters. Cards are real HTML in the initial response; the
 * browser enhancement clears and replaces them only after its data loads.
 * This keeps the homepage usable without JavaScript and makes project names,
 * descriptions, links and status discoverable by crawlers and answer engines.
 *
 * Deterministic: no timestamps are generated here. All dates come from the
 * input snapshot, so rebuilding unchanged inputs produces identical HTML.
 */

import { readFile, writeFile } from "node:fs/promises";

import { applyPublicScope, filterRepos, sortRepos } from "../src/filters.mjs";
import { escapeAttribute, escapeHtml, externalLink } from "../src/render.mjs";
import { formatLocalDateTime } from "../src/time.mjs";

const INDEX_PATH = "index.html";
const SITE_DATA_PATH = "data/site-data.json";
const PLACEHOLDER_IMAGE = "src/assets/placeholder.svg";

const REGIONS = ["stats", "summary", "catalogue", "freshness"];

function regionPattern(name) {
  return new RegExp(`<!-- ${name}:start -->[\\s\\S]*?<!-- ${name}:end -->`);
}

/** Replaces a marked region and fails loudly when the marker is missing. */
export function replaceRegion(html, name, content) {
  const pattern = regionPattern(name);
  if (!pattern.test(html)) {
    throw new Error(`index.html is missing the "${name}" generated-region markers.`);
  }
  return html.replace(pattern, `<!-- ${name}:start -->\n${content}\n<!-- ${name}:end -->`);
}

export function liveUrlFor(repo, owner) {
  if (repo.homepage && /^https?:\/\//.test(repo.homepage)) return repo.homepage;
  if (repo.hasPages) return `https://${owner}.github.io/${repo.name}/`;
  return "";
}

export function readmeUrlFor(repo) {
  return `${repo.url}/blob/${repo.defaultBranch || "main"}/README.md`;
}

/** Selects the same records the browser shows for its default public view. */
export function selectCatalogueRepos(data) {
  const filters = {
    search: "",
    theme: "all",
    sortBy: data?.sortingDefaults?.public || "stars",
    archivedMode: "hide",
    publicScope: data?.displayDefaults?.publicScope || "curated",
    hasOpenIssues: false
  };
  const publicRepos = (data?.repos || []).filter((repo) => !repo.archived);
  const filtered = filterRepos(publicRepos, filters);
  const sorted = sortRepos(filtered, filters.sortBy);
  const visible = applyPublicScope(sorted, {
    ownerMode: false,
    publicScope: filters.publicScope,
    sortBy: filters.sortBy,
    curatedMax: data?.displayDefaults?.publicCuratedMax || 60
  });

  return { filters, visible, filteredCount: sorted.length };
}

function renderFlags(repo) {
  const flags = [];
  if (repo.archived) flags.push("Archived");
  if (repo.fork) flags.push("Fork");
  if (repo.readme?.needsAttention) flags.push("README needs update");
  if (repo.readme?.hasAiDisclosure) flags.push("AI disclosure");
  if (repo.aiQuality?.hasAgentsMd) flags.push("Has AGENTS.md");
  if (repo.aiQuality?.hasCopilotInstructions) flags.push("Has Copilot instructions");
  return flags;
}

/** One semantic project card. All remote strings are escaped. */
export function renderCard(repo, owner) {
  const title = repo.cardTitle || repo.name;
  const description = repo.cardSummary || repo.summary || repo.description || "No description recorded.";
  const liveUrl = liveUrlFor(repo, owner);
  const websiteStatus = repo.websiteCheck?.status || "unverified";
  const websiteLive = websiteStatus === "live";
  const image = repo.screenshot || PLACEHOLDER_IMAGE;
  const imageAlt = repo.screenshot ? `Screenshot of ${title}` : `Placeholder image for ${title}`;
  const imageHref = websiteLive ? liveUrl : repo.url;
  const imageLabel = websiteLive ? `Open the published website for ${title}` : `Open the source repository for ${title}`;
  const flags = renderFlags(repo);
  const meta = [repo.language || "Unknown language", repo.theme || "General", `${Number(repo.stars || 0)} stars`, `${Number(repo.watchers || 0)} watchers`];

  const links = [];
  if (liveUrl && liveUrl !== repo.url) {
    if (websiteLive) links.push(externalLink(liveUrl, "Published site"));
    else if (websiteStatus === "unverified") links.push(externalLink(liveUrl, "Website (unverified)"));
    else links.push(`<span class="muted">Website unavailable${repo.websiteCheck?.httpStatus ? ` (HTTP ${repo.websiteCheck.httpStatus})` : ""}</span>`);
  }
  links.push(externalLink(repo.url, "Source repository"));
  links.push(externalLink(readmeUrlFor(repo), "README"));

  return `<article class="card" data-project="${escapeAttribute(repo.name)}">
  <div class="card__image-wrap">
    <a class="card__image-link" href="${escapeAttribute(imageHref)}" target="_blank" rel="noreferrer noopener" aria-label="${escapeAttribute(imageLabel)}">
      <img class="card__image" src="${escapeAttribute(image)}" alt="${escapeAttribute(imageAlt)}" loading="lazy" decoding="async" />
    </a>
  </div>
  <div class="card__body">
    <h3 class="card__title"><a class="card__title-link" href="${escapeAttribute(repo.url)}" target="_blank" rel="noreferrer noopener">${escapeHtml(title)}<span class="visually-hidden"> (opens in a new tab)</span></a></h3>
    <p class="card__desc">${escapeHtml(description)}</p>
    <p class="card__meta">${escapeHtml(meta.join(" · "))}</p>
${flags.length ? `    <p class="card__flags">${escapeHtml(flags.join(" · "))}</p>\n` : ""}    <p class="card__links">${links.join(" · ")}</p>
  </div>
</article>`;
}

export function renderCatalogue(data) {
  const { visible, filteredCount } = selectCatalogueRepos(data);
  if (!visible.length) {
    throw new Error("Refusing to generate an empty catalogue: no public repositories were selected.");
  }

  const cards = visible.map((repo) => renderCard(repo, data.owner || "mgifford")).join("\n");
  return {
    cards,
    count: visible.length,
    filteredCount,
    text: `${visible.length} of ${filteredCount} projects shown in the curated view. The interactive filters offer the complete public inventory.`
  };
}

export function renderStats(data) {
  const total = data?.summary?.total || data?.repos?.length || 0;
  const archived = data?.summary?.archived || 0;
  const themes = (data?.themes || []).length;
  return `<article class="story__card"><strong>${escapeHtml(total)}</strong><span>Repositories tracked</span></article>
<article class="story__card"><strong>${escapeHtml(archived)}</strong><span>Archived projects</span></article>
<article class="story__card"><strong>${escapeHtml(themes)}</strong><span>Curated themes</span></article>`;
}

export function renderSummaryLine(data, catalogue) {
  const total = data?.summary?.total || data?.repos?.length || 0;
  const archived = data?.summary?.archived || 0;
  return `<p>${escapeHtml(catalogue.text)} ${escapeHtml(total)} public repositories in the catalogue · ${escapeHtml(archived)} archived.</p>`;
}

export function renderFreshness(data) {
  const freshness = data?.freshness || {};
  const timeZone = data?.activity?.timezone || "America/Toronto";
  const stamp = (value) => (value ? formatLocalDateTime(value, timeZone) : "not recorded");
  const delta = Number(freshness.repoCountDelta || 0);
  return `<p class="muted">Data freshness: repository snapshot ${escapeHtml(stamp(freshness.repoSnapshotGeneratedAt || data?.sourceGeneratedAt))} · screenshots ${escapeHtml(stamp(freshness.screenshotsGeneratedAt))} · activity ${escapeHtml(stamp(freshness.activityGeneratedAt))} · repository delta ${escapeHtml(delta > 0 ? `+${delta}` : delta)}.</p>`;
}

/** Builds the four generated regions for index.html. */
export function renderIndexRegions(data) {
  const catalogue = renderCatalogue(data);
  return {
    stats: renderStats(data),
    summary: renderSummaryLine(data, catalogue),
    catalogue: catalogue.cards,
    freshness: renderFreshness(data)
  };
}

export async function buildIndex({ indexPath = INDEX_PATH, dataPath = SITE_DATA_PATH } = {}) {
  const data = JSON.parse(await readFile(dataPath, "utf8"));
  const original = await readFile(indexPath, "utf8");
  const regions = renderIndexRegions(data);

  let html = original;
  for (const name of REGIONS) {
    html = replaceRegion(html, name, regions[name]);
  }

  if (html === original) {
    console.log("index.html catalogue is already current.");
    return false;
  }

  await writeFile(indexPath, html, "utf8");
  console.log(`Wrote static catalogue (${regions.catalogue.split("<article").length - 1} projects) to ${indexPath}.`);
  return true;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  buildIndex().catch((error) => {
    console.error(error.message || error);
    process.exitCode = 1;
  });
}
