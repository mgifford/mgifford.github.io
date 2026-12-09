#!/usr/bin/env node
/**
 * Build the static Project Atlas pages.
 *
 * Every page is generated with meaningful content in the initial HTML so the
 * dashboard works without JavaScript (progressive enhancement). The browser
 * script only adds filtering, URL state, and live re-rendering.
 *
 * Outputs:
 *   activity.html, contributions.html, workstreams.html, reports.html
 *   reports/activity/current-pay-period.md, previous-pay-period.md
 *
 * The domain sitemap is owned by scripts/build-sitemap.mjs.
 */

import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import yaml from "js-yaml";

import { summarizeEvents } from "../src/activity.mjs";
import { RANGE_OPTIONS, SAVED_QUESTIONS } from "../src/activity-filters.mjs";
import { getUserContributions } from "../src/queries.mjs";
import {
  escapeAttribute,
  escapeHtml,
  externalLink,
  renderRangeSummary,
  renderSavedQuestions
} from "../src/render.mjs";
import { renderActivityView, renderContributionsView, renderWorkstreamsView } from "../src/views.mjs";
import {
  endOfZonedDay,
  formatLocalDate,
  formatLocalDateTime,
  getZonedParts,
  previousSemiMonthlyPeriod,
  resolveDateRange,
  resolveSemiMonthlyPeriod,
  startOfZonedDay
} from "../src/time.mjs";

const SITE_URL = "https://mgifford.github.io";
const DEFAULT_TIME_ZONE = "America/Toronto";

const INPUT_ACTIVITY = "data/activity-data.json";
const INPUT_ACTIVITY_EXTENDED = "data/activity-extended.json";
const INPUT_WORKSTREAMS = "data/workstreams.yml";

const PAGE_FILES = {
  activity: "activity.html",
  contributions: "contributions.html",
  workstreams: "workstreams.html",
  reports: "reports.html",
  discovery: "discovery/"
};

const NAV = [
  { id: "projects", label: "Projects", href: "index.html" },
  { id: "activity", label: "Recent Activity", href: "activity.html" },
  { id: "contributions", label: "My Contributions", href: "contributions.html" },
  { id: "workstreams", label: "Workstreams", href: "workstreams.html" },
  { id: "reports", label: "Reports", href: "reports.html" },
  { id: "discovery", label: "Discovery", href: "discovery/" },
  { id: "mcp", label: "MCP", href: "mcp/" },
  { id: "about", label: "About Mike Gifford", href: "https://ox.ca/" }
];

async function readJson(path, fallback) {
  if (!existsSync(path)) return fallback;
  try {
    return JSON.parse(await readFile(path, "utf8"));
  } catch {
    return fallback;
  }
}

async function readYaml(path, fallback) {
  if (!existsSync(path)) return fallback;
  return yaml.load(await readFile(path, "utf8")) || fallback;
}

async function writeFileEnsured(path, contents) {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, contents, "utf8");
}

// Apply an explicit saved theme before the first paint. "System" is the default
// and needs no script: the stylesheet follows prefers-color-scheme, so the OS
// setting keeps being honoured (and keeps being followed if it changes).
const THEME_SCRIPT = `<script>
  (function () {
    var key = "mgiffordRepoCatalogTheme";
    var allowed = { light: true, dark: true };
    var saved = "";
    try {
      saved = window.localStorage.getItem(key) || "";
    } catch (error) {
      saved = "";
    }
    if (allowed[saved]) {
      document.documentElement.setAttribute("data-theme", saved);
    }
  })();
</script>`;

function displayPreferences() {
  return `<details class="display-preferences" id="display-preferences" data-display-preferences hidden>
  <summary class="display-preferences__summary">Display preferences<span class="display-preferences__chevron" aria-hidden="true"></span></summary>
  <form class="display-preferences__panel" id="display-preferences-form" aria-label="Display preferences">
    <fieldset class="display-preferences__group">
      <legend>Color theme</legend>
      <label class="display-preferences__option"><input type="radio" name="theme" value="system" checked /> System</label>
      <label class="display-preferences__option"><input type="radio" name="theme" value="light" /> Light</label>
      <label class="display-preferences__option"><input type="radio" name="theme" value="dark" /> Dark</label>
    </fieldset>
    <p class="display-preferences__hint">Saved on this device. System follows your device setting.</p>
    <button type="button" class="btn btn--ghost display-preferences__reset" data-reset-display-preferences>Reset to defaults</button>
    <p class="display-preferences__status" data-display-preferences-status role="status"></p>
  </form>
</details>`;
}

function siteHeader(currentPage) {
  const items = NAV.map((item) => {
    const current = item.id === currentPage ? ' aria-current="page"' : "";
    return `        <li><a href="${escapeAttribute(item.href)}"${current}>${escapeHtml(item.label)}</a></li>`;
  }).join("\n");

  return `<header class="site-header">
  <div class="site-header__inner">
    <a class="site-brand" href="index.html">Project Atlas <span class="site-brand__sub">by Mike Gifford</span></a>
    <nav aria-label="Main">
      <ul class="site-nav">
${items}
      </ul>
    </nav>
    ${displayPreferences()}
  </div>
</header>`;
}

function siteFooter(generatedAt, timeZone) {
  return `<footer class="site-footer">
  <p>Project Atlas is a static catalogue of public GitHub work. Activity is collected from public GitHub data; private repositories and authenticated-only signals are never published.</p>
  <p class="muted">Activity data generated ${escapeHtml(generatedAt ? formatLocalDateTime(generatedAt, timeZone) : "not yet generated")} · Reporting time zone: ${escapeHtml(timeZone)} · <a href="mcp/">MCP servers<span class="visually-hidden"> (static directory)</span></a> · <a href="https://github.com/mgifford/mgifford.github.io">Source repository<span class="visually-hidden"> (opens in a new tab)</span></a></p>
</footer>`;
}

export function pageShell({ pageId, title, description, h1, lede, tools = "", body, generatedAt, timeZone }) {
  const canonical = `${SITE_URL}/${PAGE_FILES[pageId] || ""}`;
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(title)}</title>
  <meta name="description" content="${escapeAttribute(description)}" />
  <link rel="canonical" href="${escapeAttribute(canonical)}" />
  <meta property="og:type" content="website" />
  <meta property="og:title" content="${escapeAttribute(title)}" />
  <meta property="og:description" content="${escapeAttribute(description)}" />
  <meta property="og:url" content="${escapeAttribute(canonical)}" />
  <meta name="color-scheme" content="light dark" />
  ${THEME_SCRIPT}
  <link rel="stylesheet" href="src/styles.css" />
<!-- Project visual identity -->
<meta property="og:site_name" content="Project Atlas">
<link rel="icon" href="https://mgifford.github.io/brand/favicon.ico" sizes="any">
<link rel="icon" href="https://mgifford.github.io/brand/favicon-96.png" type="image/png" sizes="96x96">
<link rel="icon" href="https://mgifford.github.io/brand/favicon.svg" type="image/svg+xml" sizes="any">
<link rel="apple-touch-icon" href="https://mgifford.github.io/brand/apple-touch-icon.png" sizes="180x180">
<meta property="og:image" content="https://mgifford.github.io/brand/social.png">
<meta property="og:image:type" content="image/png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="Project Atlas. Discover projects. Follow the evidence. Understand the connections.">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:image" content="https://mgifford.github.io/brand/social.png">
<meta name="twitter:image:alt" content="Project Atlas. Discover projects. Follow the evidence. Understand the connections.">
</head>
<body>
  <a class="skip-link" href="#main">Skip to main content</a>
  ${siteHeader(pageId)}
  <main id="main" class="atlas-main">
    <div class="atlas-intro">
      <p class="eyebrow">Project Atlas</p>
      <h1>${escapeHtml(h1)}</h1>
      <p class="lede">${lede}</p>
    </div>
${tools}
    <div id="atlas-results" data-view="${escapeAttribute(pageId)}">
${body}
    </div>
  </main>
  ${siteFooter(generatedAt, timeZone)}
  <script type="module" src="src/activity-app.js"></script>
</body>
</html>
`;
}

function noScriptNote() {
  return `<noscript>
    <p class="notice">This page shows a fixed snapshot for the default date range. Interactive date filters require JavaScript. Every value below is also available in the page text and its source links.</p>
  </noscript>`;
}

function rangeOptionsMarkup() {
  return RANGE_OPTIONS.map(
    (range) =>
      `          <option value="${escapeAttribute(range.value)}"${range.value === "last_7_days" ? " selected" : ""}>${escapeHtml(range.label)}</option>`
  ).join("\n");
}

function filterForm(pageId, { showWorkstream, showCategory, showRepository }) {
  return `<form id="atlas-filters" class="filters js-only" method="get" action="${escapeAttribute(
    PAGE_FILES[pageId]
  )}" data-view="${escapeAttribute(pageId)}">
  <div class="filters__grid">
    <div class="filters__field">
      <label for="f-range">Date range</label>
      <select id="f-range" name="range" aria-describedby="f-range-help">
${rangeOptionsMarkup()}
      </select>
      <p id="f-range-help" class="filters__help">Times use the configured reporting time zone. "This week" starts Monday 00:00.</p>
    </div>
    <div class="filters__field" data-custom-range hidden>
      <label for="f-from">From date</label>
      <input id="f-from" name="from" type="date" />
    </div>
    <div class="filters__field" data-custom-range hidden>
      <label for="f-to">To date</label>
      <input id="f-to" name="to" type="date" />
    </div>
${
  showWorkstream
    ? `    <div class="filters__field">
      <label for="f-workstream">Workstream</label>
      <select id="f-workstream" name="workstream">
        <option value="all">All workstreams</option>
      </select>
    </div>`
    : ""
}
${
  showCategory
    ? `    <div class="filters__field">
      <label for="f-category">Activity type</label>
      <select id="f-category" name="category">
        <option value="all">All activity types</option>
      </select>
    </div>`
    : ""
}
${
  showRepository
    ? `    <div class="filters__field">
      <label for="f-repository">Project</label>
      <select id="f-repository" name="repository">
        <option value="all">All projects</option>
      </select>
    </div>`
    : ""
}
    <div class="filters__field">
      <label for="f-search">Search</label>
      <input id="f-search" name="q" type="search" placeholder="Title, project, or actor" />
    </div>
    <div class="filters__field filters__field--check">
      <label><input id="f-exclude-automated" name="automation" type="checkbox" value="exclude" /> Exclude routine automation</label>
    </div>
  </div>
  <div class="filters__actions">
    <button class="btn btn--primary" type="submit">Apply filters</button>
    <a class="btn btn--ghost" href="${escapeAttribute(PAGE_FILES[pageId])}" data-reset-link>Reset</a>
  </div>
</form>
<div id="atlas-status" class="atlas-status" role="status" aria-live="polite"></div>`;
}

function savedQuestionsSection() {
  return `<section class="atlas-section js-only" aria-labelledby="saved-questions-heading" id="saved-questions">
  <h2 id="saved-questions-heading">Common questions</h2>
  <p class="muted">Each link applies filters to this page. The same filters power the deterministic reports.</p>
  ${renderSavedQuestions(SAVED_QUESTIONS)}
</section>`;
}

export function buildReportMarkdown({ title, range, period, contributions, coverage, timeZone, generatedAt, edition = null, editionNote = "" }) {
  const lines = [
    `# ${title}`,
    "",
    `Generated: ${generatedAt}`,
    ...(edition ? [`Edition: ${edition === "preliminary" ? "Preliminary" : "Final"}`] : []),
    `Range: ${range.summary}`,
    `Time zone: ${timeZone}`,
    ...(editionNote ? ["", editionNote] : []),
    "",
    "## Summary",
    "",
    `- Human events: ${period.summary.human}`,
    `- Automated events: ${period.summary.automated}`,
    `- Projects with activity: ${period.summary.repositories.length}`,
    `- Completed or merged: ${period.completedWork.length}`,
    `- In progress: ${period.inProgressWork.length}`,
    `- Discussions and reviews: ${period.discussions.length}`,
    `- Attributable contributions by ${contributions.user}: ${contributions.items.length}`,
    "",
    "## Completed and merged work",
    ""
  ];

  const pushEvents = (events, emptyLabel) => {
    if (!events.length) {
      lines.push(`- None recorded in this period.`);
      return;
    }
    for (const event of events.slice(0, 40)) {
      lines.push(`- ${formatLocalDateTime(event.timestamp, timeZone)} · [${event.repository}](${event.url}) · ${event.actor} · ${event.title}`);
    }
    if (emptyLabel) lines.push("");
  };

  pushEvents(period.completedWork);

  lines.push("", "## Work in progress", "");
  pushEvents(period.inProgressWork);

  lines.push("", "## Discussions and reviews", "");
  pushEvents(period.discussions);

  lines.push("", "## Projects", "", "| Project | Human events | Automated | Last human activity |", "| --- | --- | --- | --- |");
  for (const project of period.projects) {
    lines.push(
      `| ${project.repository} | ${project.humanEventCount} | ${project.automatedEventCount} | ${project.lastHumanActivityAt ? formatLocalDateTime(project.lastHumanActivityAt, timeZone) : "not recorded"} |`
    );
  }

  lines.push("", `## Contributions by ${contributions.user}`, "", "| Type | Count |", "| --- | --- |");
  const byType = contributions.byType || {};
  if (!Object.keys(byType).length) lines.push("| None recorded | 0 |");
  for (const [type, count] of Object.entries(byType).sort((a, b) => b[1] - a[1])) {
    lines.push(`| ${type} | ${count} |`);
  }

  lines.push("", "## Automation", "");
  if (!period.automation.length) {
    lines.push("- None recorded in this period.");
  } else {
    for (const event of period.automation.slice(0, 20)) {
      lines.push(`- ${formatLocalDateTime(event.timestamp, timeZone)} · ${event.repository} · ${event.actor} · ${event.title}`);
    }
  }

  lines.push("", "## Coverage and limitations", "");
  lines.push(
    `- Collection window: ${coverage?.window?.start || "unknown"} to ${coverage?.window?.end || "unknown"} (${coverage?.lookbackDays ?? "unknown"} day lookback).`
  );
  for (const source of coverage?.sources || []) {
    lines.push(`- ${source.label}: ${source.status}${source.reasons?.length ? ` (${source.reasons.join(", ")})` : ""}.`);
  }
  for (const limitation of coverage?.limitations || []) {
    lines.push(`- ${limitation}`);
  }

  lines.push("");
  return lines.join("\n");
}

function reportsView({ reports, timeZone, inProgress = null }) {
  const sections = reports
    .map(
      (report) => `<section class="atlas-section" aria-labelledby="report-${escapeAttribute(report.id)}-heading">
  <h2 id="report-${escapeAttribute(report.id)}-heading">${escapeHtml(report.title)}</h2>
  ${renderRangeSummary(report.range)}
  <p class="muted"><strong>${report.edition === "preliminary" ? "Preliminary edition" : "Final edition"}</strong>${report.editionNote ? ` — ${escapeHtml(report.editionNote)}` : ""}</p>
  <p><strong>${report.period.summary.human}</strong> human events, <strong>${report.period.summary.automated}</strong> automated events, across <strong>${report.period.projects.length}</strong> projects. <strong>${report.period.completedWork.length}</strong> completed and merged items.</p>
  ${
    report.period.completedWork.length
      ? `<h3>Completed and merged</h3>
  <ul class="activity-list">
${report.period.completedWork
  .slice(0, 15)
  .map(
    (event) =>
      `    <li class="activity-item"><p class="activity-item__meta">${escapeHtml(formatLocalDateTime(event.timestamp, timeZone))}</p><p class="activity-item__title">${externalLink(event.url, event.title || event.eventType)}</p><p class="activity-item__context">${escapeHtml(event.repository)} · ${escapeHtml(event.actor)}</p></li>`
  )
  .join("\n")}
  </ul>`
      : '<p class="muted">No completed or merged work recorded in this period.</p>'
  }
  <p><a href="${escapeAttribute(report.markdownPath)}">Read the full report in Markdown</a> · <a href="${escapeAttribute(report.githubPath)}">View the report source on GitHub<span class="visually-hidden"> (opens in a new tab)</span></a></p>
</section>`
    )
    .join("\n");

  return `<section class="atlas-section" aria-labelledby="reports-intro-heading">
  <h2 id="reports-intro-heading">Deterministic reports</h2>
  <p>Reports are generated from the same activity records as the dashboard. They contain no AI-generated summaries and no inferred next steps. Pay periods are the 1st–15th and 16th–last day in the reporting time zone. Preliminary editions publish on the 14th and the last day; final editions publish on the 15th and the 1st.</p>
</section>
${inProgress ? `<section class="atlas-section" aria-labelledby="report-current-heading">
  <h2 id="report-current-heading">Current pay period</h2>
  <p>${escapeHtml(inProgress.message)}</p>
</section>` : ""}
${sections}`;
}

function summarizePeriodFor(events) {
  const summary = summarizeEvents(events);
  const byTime = (list) => [...list].sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
  const completedWork = byTime(events.filter((event) => event.outcome === "completed" && event.substantive !== false));
  const inProgressWork = byTime(events.filter((event) => event.outcome === "in_progress" && event.substantive === true));
  const discussions = byTime(events.filter((event) => event.outcome === "discussion" && !event.automated));
  const automation = byTime(events.filter((event) => event.automated));

  const byRepo = new Map();
  for (const event of events) {
    if (!byRepo.has(event.repository)) byRepo.set(event.repository, []);
    byRepo.get(event.repository).push(event);
  }
  const projects = [...byRepo.entries()]
    .map(([repository, repoEvents]) => {
      const human = repoEvents.filter((event) => !event.automated);
      const latest = byTime(repoEvents)[0];
      const latestHuman = byTime(human)[0];
      return {
        repository,
        humanEventCount: human.length,
        automatedEventCount: repoEvents.length - human.length,
        lastHumanActivityAt: latestHuman?.timestamp || null,
        lastActivityAt: latest?.timestamp || null
      };
    })
    .sort((a, b) => (b.lastActivityAt || "").localeCompare(a.lastActivityAt || ""));

  return { summary, completedWork, inProgressWork, discussions, automation, projects };
}

async function main() {
  const config = await readYaml(INPUT_WORKSTREAMS, { workstreams: [], reporting: {}, actor: {} });
  const recentActivity = await readJson(INPUT_ACTIVITY, null);
  const olderActivity = await readJson(INPUT_ACTIVITY_EXTENDED, { events: [] });
  const activity = recentActivity
    ? { ...recentActivity, events: [...(recentActivity.events || []), ...(olderActivity.events || [])] }
    : null;

  const timeZone = activity?.timezone || config.timezone || DEFAULT_TIME_ZONE;
  const generatedAt = activity?.generatedAt || new Date().toISOString();
  const now = new Date(process.env.ACTIVITY_NOW || generatedAt);
  const identity = {
    login: config.actor?.login || activity?.identity?.login || "mgifford",
    aliases: config.actor?.aliases || activity?.identity?.aliases || []
  };
  const coverage = activity?.coverage || null;
  const events = activity?.events || [];
  const repositoryIndex = activity?.repositoryIndex || [];

  // Workstream config can come from the browser payload (which carries the
  // membership arrays) when the YAML is unavailable.
  const workstreamConfig = Array.isArray(config.workstreams) && config.workstreams.length
    ? config
    : { workstreams: activity?.workstreams || [] };

  const defaultRange = resolveDateRange("last_7_days", { now, timeZone });

  const activityPage = pageShell({
    pageId: "activity",
    title: "Recent Activity | Project Atlas",
    description:
      "Which GitHub projects were updated this week? A date-ranged, evidence-linked activity index for Mike Gifford's open-source work, with automated activity separated from human contributions.",
    h1: "Recent activity",
    lede:
      "Which projects were updated this week? Activity grouped by date, project, and type, with links to the commits, pull requests, issues, and releases that prove it. Automated maintenance is labelled and never counted as personal work.",
    tools: `${noScriptNote()}
${filterForm("activity", { showWorkstream: true, showCategory: true, showRepository: true })}`,
    body: `${savedQuestionsSection()}
${renderActivityView({ events, repositoryIndex, coverage, range: defaultRange, timeZone })}`,
    generatedAt,
    timeZone
  });

  const contributionsPage = pageShell({
    pageId: "contributions",
    title: "My Contributions | Project Atlas",
    description:
      "Public GitHub contributions attributed to Mike Gifford over a selected date range, including work in repositories he does not own.",
    h1: "My contributions",
    lede:
      "What have I actually worked on? Only public events attributed to the configured account or commit identities are counted, and authored, reviewed, commented, and merged work are distinguished.",
    tools: `${noScriptNote()}
${filterForm("contributions", { showWorkstream: true, showCategory: true, showRepository: false })}`,
    body: renderContributionsView({ events, coverage, range: defaultRange, timeZone, identity }),
    generatedAt,
    timeZone
  });

  const workstreamsPage = pageShell({
    pageId: "workstreams",
    title: "Workstreams | Project Atlas",
    description:
      "Configurable workstreams that group related repositories, with recent activity and open work for each research or development area.",
    h1: "Workstreams",
    lede:
      "Projects grouped by the questions they answer. Workstreams are configured explicitly so a project can belong to more than one area of work.",
    body: renderWorkstreamsView({
      events,
      repositoryIndex,
      coverage,
      range: defaultRange,
      timeZone,
      config: workstreamConfig
    }),
    generatedAt,
    timeZone
  });

  const local = getZonedParts(now, timeZone);
  const lastDayOfMonth = new Date(Date.UTC(local.year, local.month, 0)).getUTCDate();
  const todayStart = startOfZonedDay(now, timeZone);
  const yesterdayEnd = endOfZonedDay(new Date(todayStart.getTime() - 1), timeZone);
  const currentPeriod = resolveSemiMonthlyPeriod(now, timeZone);
  const previousPeriod = previousSemiMonthlyPeriod(now, timeZone);

  const makeRange = (startMs, endMs, label) => ({
    preset: "custom",
    timeZone,
    start: new Date(startMs).toISOString(),
    end: new Date(endMs).toISOString(),
    startMs,
    endMs,
    label,
    summary: `${formatLocalDateTime(startMs, timeZone)} – ${formatLocalDateTime(endMs, timeZone)} (${timeZone})`,
    rolling: false,
    days: Math.floor((endMs - startMs) / 86_400_000) + 1
  });

  const buildModel = (id, title, range, edition, editionNote, markdownPath, githubPath) => {
    const scoped = events.filter((event) => {
      const time = new Date(event.timestamp).getTime();
      return time >= range.startMs && time <= range.endMs;
    });
    const contributionItems = getUserContributions(events, identity.login, range, { aliases: identity.aliases });
    return {
      id,
      title,
      range,
      edition,
      editionNote,
      period: summarizePeriodFor(scoped),
      contributions: {
        user: identity.login,
        items: contributionItems,
        byType: contributionItems.reduce((acc, item) => {
          acc[item.eventType] = (acc[item.eventType] || 0) + 1;
          return acc;
        }, {})
      },
      markdownPath,
      githubPath
    };
  };

  // The current period is not reported on its first day: there is no completed
  // day yet. On the 14th it is preliminary and includes the 14th; on the last
  // day it is preliminary through the penultimate day. On the 15th it is final.
  let currentReport = null;
  let inProgress = null;
  if (local.day === 1 || local.day === 16) {
    inProgress = {
      message: `The current pay period (${currentPeriod.label}) is in progress. The preliminary edition publishes on ${
        currentPeriod.half === "first" ? "the 14th" : "the last day of the month"
      }.`
    };
  } else {
    const isFinal = local.day === 15;
    const endMs = isFinal
      ? currentPeriod.endMs
      : local.day === lastDayOfMonth
        ? yesterdayEnd.getTime()
        : endOfZonedDay(now, timeZone).getTime();
    const edition = isFinal ? "final" : "preliminary";
    const through = formatLocalDate(endMs, timeZone);
    const editionNote = isFinal
      ? "Final edition for this pay period."
      : `Covers activity collected through ${through}. The final edition publishes after the period closes.`;
    currentReport = buildModel(
      "current-pay-period",
      `Current pay period: ${currentPeriod.label}`,
      makeRange(currentPeriod.startMs, endMs, currentPeriod.label),
      edition,
      editionNote,
      "reports/activity/current-pay-period.md",
      "https://github.com/mgifford/mgifford.github.io/blob/master/reports/activity/current-pay-period.md"
    );
  }

  const previousReport = buildModel(
    "previous-pay-period",
    `Previous pay period: ${previousPeriod.label}`,
    makeRange(previousPeriod.startMs, previousPeriod.endMs, previousPeriod.label),
    "final",
    "Final edition for the preceding pay period.",
    "reports/activity/previous-pay-period.md",
    "https://github.com/mgifford/mgifford.github.io/blob/master/reports/activity/previous-pay-period.md"
  );

  const reports = [currentReport, previousReport].filter(Boolean);

  const reportsPage = pageShell({
    pageId: "reports",
    title: "Reports | Project Atlas",
    description:
      "Deterministic semi-monthly pay-period activity reports for Mike Gifford's open-source projects, with source links and explicit coverage limitations.",
    h1: "Reports",
    lede:
      "Deterministic pay-period summaries built from the same activity evidence as the dashboard. Preliminary editions publish on the 14th and last day; final editions publish on the 15th and 1st.",
    body: reportsView({ reports, timeZone, inProgress }),
    generatedAt,
    timeZone
  });

  const skipReports = process.env.SKIP_REPORTS === "1";
  const outputs = {
    [PAGE_FILES.activity]: activityPage,
    [PAGE_FILES.contributions]: contributionsPage,
    [PAGE_FILES.workstreams]: workstreamsPage,
    ...(skipReports ? {} : { [PAGE_FILES.reports]: reportsPage })
  };

  for (const [file, contents] of Object.entries(outputs)) {
    await writeFileEnsured(file, contents);
  }

  if (!skipReports) {
    await writeFileEnsured(
      "reports/activity/current-pay-period.md",
      currentReport
        ? buildReportMarkdown({
            title: `Project Atlas pay-period report: ${currentPeriod.label}`,
            range: currentReport.range,
            period: currentReport.period,
            contributions: currentReport.contributions,
            coverage,
            timeZone,
            generatedAt,
            edition: currentReport.edition,
            editionNote: currentReport.editionNote
          })
        : `# Current pay period\n\nThe current pay period (${currentPeriod.label}) is in progress. The preliminary edition publishes on ${
            currentPeriod.half === "first" ? "the 14th" : "the last day of the month"
          }.\n`
    );
    await writeFileEnsured(
      "reports/activity/previous-pay-period.md",
      buildReportMarkdown({
        title: `Project Atlas pay-period report: ${previousPeriod.label}`,
        range: previousReport.range,
        period: previousReport.period,
        contributions: previousReport.contributions,
        coverage,
        timeZone,
        generatedAt,
        edition: "final",
        editionNote: previousReport.editionNote
      })
    );
  }

  console.log(
    skipReports
      ? `Wrote ${Object.keys(outputs).length} static pages; pay-period reports left unchanged.`
      : `Wrote ${Object.keys(outputs).length} static pages and ${reports.length} pay-period reports.`
  );
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
