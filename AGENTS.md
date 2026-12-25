# AGENTS.md

Guidance for AI coding agents working in this repository.

## Project Purpose

This repository powers https://mgifford.github.io as **Project Atlas**: a curated
catalogue of repositories owned by mgifford, extended with a public, evidence-backed
activity dashboard.

The site has three goals:

- Public portfolio view for curated, high-signal projects.
- Public activity view answering "what changed recently, who did it, and what is still
  open?" from normalized GitHub events.
- Owner maintenance view for identifying unfinished work (open PRs, stale issues,
  README quality, archived state). Owner mode is disabled in the public deployment.

## Stack and Architecture

- Frontend: static HTML/CSS/JS
  - index.html (catalogue)
  - activity.html, contributions.html, workstreams.html, reports.html (generated)
  - src/app.js, src/activity-app.js
  - src/time.mjs, src/activity.mjs, src/queries.mjs, src/activity-filters.mjs
  - src/theme.mjs (shared display preferences: System/Light/Dark, storage-safe)
  - src/render.mjs, src/views.mjs
  - src/styles.css
- Data and automation: Node.js scripts
  - scripts/sync-repos.mjs
  - scripts/collect-activity.mjs
  - scripts/lib/github-api.mjs
  - scripts/lib/activity-mappers.mjs
  - scripts/build-site-data.mjs
  - scripts/build-registry.mjs (projects.json, projects.jsonld, llms.txt)
  - scripts/build-catalog.mjs (static catalogue region in index.html)
  - scripts/build-pages.mjs
  - scripts/build-sitemap.mjs (sitemap index + Atlas urlset)
  - scripts/build-discovery-report.mjs (discovery dashboard)
  - scripts/build-mcp-directory.mjs (static /mcp/ directory)
  - scripts/audit-discovery.mjs (conditional sitemap audit)
  - scripts/audit-links.mjs (canonical, redirect and broken-link audit)
  - scripts/check-repo-changes.mjs (daily metadata change trigger)
  - scripts/ingest-project-metadata.mjs (bounded project.json ingestion)
  - scripts/audit-mcp.mjs (read-only MCP endpoint audit)
  - scripts/audit-external-a11y.mjs (bounded axe WCAG 2.2 AA screening)
  - scripts/audit-websites.mjs (catalogue live-status audit)
  - scripts/stage-pages-artifact.mjs (public Pages artifact allowlist)
  - scripts/capture-pages-screenshots.mjs
- Discovery design and metadata
  - docs/discovery/ (architecture, workflows, baseline audit, decisions)
  - schema/project.schema.json (optional project.json convention)
  - scripts/validate-project-metadata.mjs (local adoption validator)
- Curation and configuration: YAML
  - data/curation.yml
  - data/workstreams.yml (timezone, collection scope, identities, workstreams)
- Generated artifacts
  - data/generated/repos.json
  - data/generated/changes.json
  - data/generated/screenshots.json
  - data/generated/activity/repository-index.json
  - data/generated/activity/personal-contributions.json
  - data/generated/activity/history.json
  - data/activity-data.json (recent browser payload + coverage)
  - data/activity-extended.json (older events)
  - data/site-data.json
  - project.json (Atlas declaration)
  - projects.json, projects.jsonld, llms.txt
  - index.html catalogue region (between the `catalogue:start` / `catalogue:end` markers)
  - reports/changes-latest.md
  - reports/activity/current-pay-period.md, previous-pay-period.md
  - sitemap.xml (index) and atlas-sitemap.xml
  - discovery/index.html and discovery/latest.json
  - mcp/index.html and .well-known/mcp-servers.json
  - data/generated/discovery/state.json
  - data/generated/discovery/links.json
  - data/generated/discovery/project-metadata.json
  - data/generated/discovery/mcp.json
  - data/generated/discovery/accessibility.json
  - data/generated/discovery/websites.json
  - data/generated/discovery/repo-head.json
- Automation
  - .github/workflows/pages.yml
  - .github/workflows/discovery-daily.yml
  - .github/workflows/discovery-weekly.yml
  - .github/workflows/weekly-sync.yml
  - .github/workflows/semi-monthly-reports.yml
  - .github/workflows/monthly-screenshots.yml
  - .github/workflows/scheduled-health.yml
  - .github/workflows/validate.yml

## Core Principles

- Keep the site fully static and GitHub Pages compatible.
- Keep curation human-editable in YAML.
- Keep generated files deterministic and machine-written.
- Separate public signals from owner-only maintenance signals.
- Activity is public-only. Never read notifications, private repositories, or
  authenticated-only endpoints into published data.
- Evidence over inference. Activity rows must link to a GitHub source and must not be
  derived from repository names or descriptions.
- Deterministic before generative. No LLM is required to use or build the dashboard.
- Avoid adding server-side runtime dependencies.

## Agent Operating Rules

1. Respect manual curation.
- Do not overwrite data/curation.yml structure unless asked.
- Preserve manual overrides and featured lists.

2. Treat generated files as build output.
- Regenerate instead of hand-editing files under data/generated/ when possible.
- If scripts change output schema, update build-site-data.mjs and frontend usage together.

3. Keep owner mode safe.
- Never commit personal tokens, credentials, or session data.
- Owner mode token use must remain browser-local.

4. Keep workflows lightweight.
- Weekly job: repository sync, bounded activity collection, data and static-page builds.
- Semi-monthly report job: refresh data and publish pay-period editions on the 1st,
  14th, 15th and last day of the month in America/Toronto.
- Monthly job: screenshot refresh and site-data rebuild.
- Activity collection has a hard request budget and a 20-minute workflow timeout.
- Avoid adding AI-dependent cron jobs unless explicitly requested.

5. Prefer incremental, readable changes.
- Keep scripts composable.
- Avoid broad rewrites when a small patch is enough.

6. Treat activity data as evidence.
- Preserve event ids, timestamps, actors, roles, automation status, outcomes, and
  source URLs.
- Do not infer accomplishments from repository activity. Opened != shipped; merged !=
  deployed.
- When a source is unavailable or partial, publish that status. Never present missing
  data as inactivity.
- Respect the request budget and retention policy in `data/workstreams.yml` and
  `scripts/collect-activity.mjs`.

7. Generated pages are build output.
- `activity.html`, `contributions.html`, `workstreams.html`, `reports.html`,
  and `reports/activity/*.md` are generated by `scripts/build-pages.mjs`.
- `sitemap.xml` and `atlas-sitemap.xml` are generated by
  `scripts/build-sitemap.mjs`; project sitemaps are explicit in
  `data/discovery/sitemaps.yml` and never guessed.
- Edit `src/views.mjs`, `src/render.mjs`, or `scripts/build-pages.mjs`, then run
  `npm run build:all`. Do not hand-edit the generated HTML.
- The static HTML must remain meaningful without JavaScript. Interactive controls are
  hidden until the enhancement script succeeds.
- The catalogue region of `index.html` is generated by `scripts/build-catalog.mjs`
  between the `catalogue:start` / `catalogue:end` markers (and equivalent `stats`,
  `summary`, `freshness` regions). Do not hand-edit inside those markers.
- Public HTML must not contain owner-only panels, OAuth instructions or tokens.

8. Keep time handling centralized.
- Use `src/time.mjs` for range boundaries and formatting.
- The configured reporting time zone is `America/Toronto` by default.
- Never add 24-hour arithmetic for calendar weeks; DST makes them 167 or 169 hours.

9. Keep discovery metadata federated and single-sourced.
- Reuse the existing repository and activity collectors; do not add a parallel GitHub
  metadata fetch for the same fields.
- The optional project metadata convention is `schema/project.schema.json`; see
  `docs/discovery/project-metadata.md` for precedence and conflict rules.
- Use the immutable GitHub numeric repository id for stable identifiers and
  relationships, not repository names.
- Generated JSON, JSON-LD, sitemaps, `llms.txt` and HTML must derive from the same
  registry data. The registry builder is `scripts/build-registry.mjs`; do not add a
  second source for project URLs or identifiers.
- Do not invent `lastmod` or content modification dates.
- Treat remote metadata as untrusted input: validate URLs and escape all output.

## Common Commands

Install dependencies:

```bash
npm install
```

Run full pipeline (requires `GH_TOKEN` for collection):

```bash
npm run sync:all
```

Individual steps:

```bash
npm run sync:repos
npm run sync:activity
npm run build:data
npm run build:registry
npm run build:catalog
npm run build:pages
npm run build:sitemap
npm run build:mcp
npm run build:discovery
npm run discovery:audit
```

Rebuild merged frontend data and static pages:

```bash
npm run build:all
```

Capture screenshots:

```bash
npm run screenshot:pages
```

Run local static server:

```bash
npm run start
```

## Commit and PR Conventions

Use clear, scoped messages that describe intent and impact.

Commit message style:

- Prefer conventional prefixes such as `feat:`, `fix:`, `docs:`, `chore:`, `refactor:`.
- Keep subject line concise and action-oriented.
- Mention affected area when useful, for example: `feat(ui): add owner impact dashboard`.

Pull request title style:

- Use a short scope in square brackets followed by a plain-language summary.
- Format: `[scope] Short description`
- Examples:
  - `[catalog] Improve curated homepage defaults`
  - `[automation] Capture screenshots only for changed repos`
  - `[docs] Clarify token scopes for workflows`

PR checklist expectations:

- Run relevant validation commands before opening or merging.
- Update related docs when behavior or policy changes.
- Keep generated-file updates tied to script or pipeline changes.

## Data Contract Expectations

Each repo record consumed by the frontend should include:

- identity: name, fullName, url
- status: archived, fork, visibility
- metrics: stars, watchers, openIssues, updatedAt
- metadata: language, topics, description, homepage, hasPages
- enrichment: readme summary and quality signal (including hasAiDisclosure)
- aiQuality: hasAgentsMd, hasCopilotInstructions, scannedAt
- curation overlay: theme, featured flag, optional screenshot, optional highlight
- presentation overrides when curated: cardTitle, cardSummary, featuredNarrative, manualSortRank, visibility
- optional projectMetadata when a validated project.json is declared: provenance, verifiedAt, conflicts

If this contract changes, update scripts and frontend together in the same change.

Each activity event consumed by the frontend should include:

- identity: stable `id`, `repository`, `url`
- source: `eventType`, `category`, `source`, `retrievedAt`, `timestamp`
- attribution: `actor`, `actorRole`
- automation: `automated`, optional `automationReason`
- reporting: `outcome`, `substantive`, optional `timestampPrecision`
- grouping: `workstreams`, optional `pullRequestNumber`

Derived fields (`category`, `outcome`, `substantive`, `groupKey`) are recomputed by
`normalizeEvent`. Do not add fields that cannot be justified from public evidence.

`data/activity-data.json` is the canonical recent event store and must include
`coverage` with source statuses. `data/activity-extended.json` carries older events and
is lazy-loaded. `personal-contributions.json` stores contribution ids; join them with
the activity payloads by id.

## Screenshot Policy

- Capture screenshots only for repos with a valid homepage URL or GitHub Pages indicator.
- Keep capture count bounded via MAX_SCREENSHOTS.
- Failures should be recorded in screenshots.json without failing the whole catalog unnecessarily.

## What To Avoid

- Reintroducing old reveal.js assets or build tooling.
- Committing secrets to the repository.
- Replacing curated summaries with low-quality autogenerated text without review.
- Converting this project into a server-rendered app unless explicitly requested.
- Publishing private or authenticated-only data, including notifications, private
  issues, or security alerts.
- Adding daily cron jobs, hosted LLM inference, or continuous polling without a
  documented need and cost estimate.
- Creating one HTML page per repository (thin duplicate pages).
- Inventing next actions, accomplishments, or urgency scores that the evidence does not
  support.
- Hand-editing generated activity HTML or reports.

## Preferred Next Improvements (When Requested)

- Review collection for high-value pull requests.
- Rename/transfer history continuity.
- Optional, user-triggered AI summaries over verified evidence, with review and
  disclosure.
- Project-level SEO and accessibility auditing of linked sites.
- Better theme taxonomy UX and curation workflow.
- Optional confidence scoring for README quality checks.
- Improved screenshot quality controls and retry logic.

See `docs/implementation-plan.md` for the prioritized backlog.
