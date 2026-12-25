# Continuous discovery workflows

Status: partially implemented. The daily/weekly sitemap audit and shared publish
lock exist in `.github/workflows/discovery-daily.yml` and
`discovery-weekly.yml`. The daily job also performs a one-request ETag check of
the most-recently-updated repository page and runs the existing `sync-repos`
pipeline only when metadata changed. Every run checks all 210 declared websites for
live status before rebuilding the catalogue. The daily job also checks homepage redirects,
canonical links and up to ten same-origin links per selected site; the weekly job
does the same for all sites with three links per site. Both jobs perform a
read-only MCP `initialize` and `tools/list` check against every advertised
endpoint and compare live identity/tools with the card. They also run a bounded
axe-core WCAG 2.2 AA screening of Atlas-host project sites (10 daily, 50 weekly)
and publish rule counts. This is a screening signal, not a conformance claim or a
substitute for manual testing.

The accessibility screening saves its results and position after every site and
allows each site 45 seconds. A site that stalls is recorded as
`unable-to-verify`, and the step has its own time limit, so a slow site cannot
stop the rest of the refresh from being published.

All five publishing workflows commit through `scripts/commit-generated.sh`, which
sets aside tracked files that a job changed but does not publish before it
rebases. `scheduled-health.yml` records any scheduled run that failed, timed out
or was cancelled in one open issue.

## Design constraints

- One metadata collector. Discovery jobs consume `repos.json`,
  `activity-data.json` and `project.json`; they do not re-query GitHub for the
  same fields.
- Static output only. No database and no server-side runtime.
- Publish only when generated public content changes.
- A failure for one project never blocks the rest of the catalogue.
- Every scheduled workflow also supports `workflow_dispatch` and a dry run.
- Conservative timeouts, bounded concurrency and conditional HTTP.
- No LLM calls.

## A. Deployment-triggered build

Trigger: push to `master` that changes the catalogue, curation, workstreams,
schemas or discovery builder.

1. `npm ci`
2. `npm run build:all` (data → static catalogue → pages)
3. Validate generated data, curation and metadata schema.
4. `git diff --exit-code` on generated artifacts.
5. Run unit/integration tests with mocked network.
6. Optional bounded live checks (not on every pull request).

Individual project repositories can notify Atlas through
`repository_dispatch`, but this is optional. The daily/weekly jobs must discover
changes without it.

## B. Daily incremental refresh

Goal: detect meaningful changes without rescanning the ecosystem.

| Step | Work | Bound |
| --- | --- | --- |
| 1 | Load cached `repos.json`, `projects.json`, last audit state | local |
| 2 | GitHub metadata refresh for repositories changed since last run | ≤ 120 repos, existing budget |
| 3 | Detect new, renamed, transferred, archived, deleted repositories | local diff |
| 4 | Check GitHub Pages / homepage URLs with conditional GET | only changed or due records |
| 5 | Fetch `project.json`, sitemap and `llms.txt` for changed projects | ≤ 50 requests, 10 s timeout |
| 6 | Validate metadata and sitemaps | local, fail per record |
| 7 | Recompute content fingerprints for changed URLs | hash only |
| 8 | Rebuild affected registry records and HTML pages | local |
| 9 | Publish only if a content hash changed | git diff |
| 10 | Append run metrics to `data/generated/discovery/latest-run.json` | local |

Do not update a page merely to show a new generation timestamp. Do not commit
when only operational timestamps changed: keep those in a separate run record
that is either committed intentionally or retained as an artifact.

Use `If-None-Match` / `If-Modified-Since`; store ETag and `Last-Modified` beside
the content hash. A 304 is a successful unchanged result, not a failure.

### Change detection fields

| Field | Meaning | Allowed source |
| --- | --- | --- |
| `repository.createdAt` | repository creation | GitHub API |
| `repository.pushedAt` | code push | GitHub API |
| `release.publishedAt` | release publication | GitHub API |
| `deployment.succeededAt` | successful Pages deployment | GitHub deployment API |
| `contentModifiedAt` | substantive public content change | evidence only |
| `metadata.verifiedAt` | successful metadata retrieval | this run |
| `audit.checkedAt` | audit execution | this run |

For `lastmod`, prefer a verified content date; omit it otherwise. Never use
workflow time, crawl time, footer clocks or unrelated commits.

## C. Weekly comprehensive reconciliation

Runs after the daily job, away from the top-of-hour GitHub Actions peak.

1. Full public repository inventory (paginated, bounded).
2. Rename/transfer continuity via numeric repository id.
3. Archived/deleted detection with a configurable grace period.
4. Project URL verification: status, redirect chain, canonical, robots meta.
5. Sitemap discovery and validation (syntax, scope, HTTP status, URL count).
6. Project metadata validation and conflict report.
7. Relationship integrity (all targets resolve, no self/duplicate edges).
8. Link audit over changed pages only.
9. MCP endpoint checks (OPTIONS/initialize where supported), read-only.
10. Accessibility checks with axe on generated Atlas pages and a bounded sample
    of project pages; report as automated checks, not conformance.
11. Generate `discovery/latest.json` and a human-readable report.
12. Publish only changed records and reports.

Crawl policy: same-origin only by default; maximum 50 pages per project per run;
no asset downloads; no historical report archives; respect `robots.txt`.

## D. Manual execution

Every workflow supports `workflow_dispatch` with:

- `project` (optional repository full name)
- `theme` (optional)
- `mode`: `incremental` | `full` | `audit-only`
- `dry_run`: boolean
- `force_refresh`: boolean
- `check_mcp`: boolean
- `check_sitemaps`: boolean

Invalid input fails before making network requests. Dry runs write artifacts but
never commit.

## E. Failure handling

- Per-record results: `pass`, `fail`, `warning`, `not-applicable`, `not-tested`,
  `unable-to-verify`.
- A failed URL keeps the last verified record and becomes `stale` after a
  configurable interval (proposed: 14 days), `unavailable` after 30 days.
- Records are never deleted because of a temporary failure. Removal requires
  either confirmed repository deletion or an explicit editorial decision.
- Rate limits stop the job cleanly and preserve previous data.
- Partial runs publish successful records and disclose the failed set.
- Workflows use `concurrency` groups with `cancel-in-progress: false`.
- No unbounded retries; use exponential backoff with a small cap and an overall
  deadline shorter than the job timeout.
- Writes are atomic (temporary file + rename) so a timeout cannot truncate data.

## F. Search engine notifications

Optional and disabled by default:

- Google Search Console and Bing Webmaster Tools: documented manual property
  verification and sitemap submission. No API dependency in the build.
- IndexNow: only for added, substantively modified or removed eligible URLs;
  verify key ownership; deduplicate batches; record results without secrets.
- Never use Google's restricted Indexing API as a general indexing service.

## G. Operational metrics

Record per run: GitHub API requests, outbound HTTP requests, bytes transferred
(where available), workflow duration, pages checked/skipped/unchanged, cache
hits/304s, failed requests, artifact sizes. Present these as operational
indicators, not carbon measurements.

## H. Test strategy

### Deterministic unit tests

- Metadata precedence, conflict reporting, stable ids, rename/archival/recovery.
- Schema validation for valid, invalid, malicious and partial documents.
- URL validation: schemes, credentials, fragments, redirects, private hosts.
- Sitemap parsing, index flattening, scope checks, size/count limits.
- Change detection: 200/304, ETag, content hash, timestamp-only changes.
- Deterministic serialization and stable ordering.
- Incremental rebuild selects only affected records.
- Failure isolation: one bad project does not remove others.
- MCP document validation and backward compatibility.

### Integration tests

- Static catalogue with JavaScript disabled contains project names, descriptions,
  source links and website links.
- Existing public URLs and anchors remain valid.
- Generated JSON is valid and matches visible HTML.
- No owner-only or private fields appear in public artifacts.
- Axe scans in light, dark and forced-colors modes; keyboard navigation.
- `npm run build:all` produces no diff on unchanged inputs.

### Live checks

Separate, bounded and opt-in. Never required for routine test execution or pull
requests. Live failures produce audit findings, not false test regressions.

### Fixtures

Use committed fixtures for: metadata present/absent/invalid, sitemap present/
absent/index, API present, MCP present, archived repo, renamed repo, dead URL,
slow URL, malicious HTML, oversized sitemap, duplicate URLs and a project that
recovers after failure.
