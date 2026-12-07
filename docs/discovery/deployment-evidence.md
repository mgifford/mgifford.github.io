# Deployment evidence

Last verified: 2026-12-05.

## GitHub Pages configuration

Verified through the GitHub Pages API:

- `build_type`: **workflow** (GitHub Actions artifact deployment)
- source branch metadata remains `master` /**
- status: **built**
- custom domain: none
- HTTPS enforcement: not enabled; GitHub reports “The certificate does not exist yet”

Deployment uses `.github/workflows/pages.yml` with `actions/upload-pages-artifact`
and `actions/deploy-pages`. It triggers on push to `master`, manual dispatch, and
successful completion of every publishing workflow, so `GITHUB_TOKEN` commits
still deploy.

## End-to-end refresh

A manual `Weekly Repository and Activity Sync` run was dispatched on `master`:

- Run: https://github.com/mgifford/mgifford.github.io/actions/runs/47552206413
- Result: **success**
- Trigger commit: `e1415c9f`
- Live `data/site-data.json` snapshot: `2026-12-05T18:11:35.300Z`
- Repositories: **354** (previously 350)
- OLN and OCC are present in the live catalogue after this run
- Pages build for the resulting commit completed at `2026-12-05T18:13:41Z`

Live checks after the refresh:

| URL | Result |
|---|---|
| `https://mgifford.github.io/index.html` | 200; static catalogue includes OLN and OCC |
| `https://mgifford.github.io/data/site-data.json` | 200; 354 repositories, 5 December snapshot |
| `https://mgifford.github.io/projects.json` | 200 |
| `https://mgifford.github.io/llms.txt` | 200 |
| `https://mgifford.github.io/sitemap.xml` | 200; sitemap index |
| `https://mgifford.github.io/atlas-sitemap.xml` | 200 |
| `https://mgifford.github.io/discovery/` | 200 |
| `https://mgifford.github.io/.well-known/mcp.json` | 200; unchanged OLN-only card |
| `https://mgifford.github.io/.well-known/mcp-servers.json` | 200; OLN + OCC directory |
| `https://mgifford.github.io/mcp/` | 200 |

Live search against the refreshed snapshot:

- `?q=health` → 5 projects, including `occ`
- `?issues=open&q=health` → 2 projects (`daily-hhs`, `openapi-reference`)
- `?q=oln` → `oln`
- `?q=occ` → `occ` and one substring match

OCC has zero open issues, so `issues=open` excludes it. OLN's metadata does not
contain “health”, so `q=health` does not match it.

## Publication model

- A successful Git commit is **not** treated as publication evidence.
- The check above uses the Pages build record plus live HTTP responses.
- Scheduled writers share `concurrency: atlas-publish` so they cannot publish
  over one another.
- The daily/weekly discovery jobs are defined but not yet observed on a schedule.

## Actions deployment evidence

- Pages workflow: https://github.com/mgifford/mgifford.github.io/actions/runs/47556758588
- Daily discovery → Pages chain: https://github.com/mgifford/mgifford.github.io/actions/runs/47556908875 → https://github.com/mgifford/mgifford.github.io/actions/runs/47556936602
- Artifact deployment excludes tests, scripts, workflows, `node_modules`, and git metadata.
- Verified live: `/tests/accessibility.test.mjs`, `/scripts/audit-discovery.mjs` and `/package.json` return **404**; `/`, `/mcp/`, `/.well-known/mcp.json`, `projects.json`, sitemap, discovery and brand assets return **200**.

## Daily repository metadata evidence

The daily job’s ETag/fingerprint check detected a metadata change and exercised the
full incremental path:

- Daily run: https://github.com/mgifford/mgifford.github.io/actions/runs/47557946591
- Commit: `f20fe1f`
- Files changed: 10 (`repos.json`, `site-data.json`, `projects.json`, discovery state, index and changes report)
- Report editions: **not changed** (`SKIP_REPORTS=1` kept `reports.html` and `reports/activity/*` frozen)
- Pages deployment: https://github.com/mgifford/mgifford.github.io/actions/runs/47558021957
- Live non-public check after deploy: `/tests/accessibility.test.mjs` → 404

## project.json ingestion evidence

- Daily run: https://github.com/mgifford/mgifford.github.io/actions/runs/47564308386
- Commit: `032cbf9`
- Pages deployment: https://github.com/mgifford/mgifford.github.io/actions/runs/47564381548
- Ingested: 1 valid declaration (Project Atlas), 353 missing, 0 invalid.
- Registry: `projectDeclared: 1`, Atlas `provenance: project-declared`, 4 recorded conflicts (description, website, status, themes).
- Live declaration: https://mgifford.github.io/project.json (200).

The daily run rechecks adopted declarations first, then uses the remaining budget for
new discovery. The weekly run checks every repository.

The same run rebuilds `data/site-data.json` after ingestion, so declared titles,
descriptions, themes, topics and websites reach the visible catalogue without a
second-day delay.

- Production verification: https://github.com/mgifford/mgifford.github.io/actions/runs/47768481492
- Commit: `089d0a6`
- Pages deployment: https://github.com/mgifford/mgifford.github.io/actions/runs/47768603499
- Live homepage card: **Project Atlas**, declared description, **Discovery** theme and `https://mgifford.github.io/`
- Live registry: `projectDeclared: 1`, five recorded conflicts

## Child Pages estate and sitemap coverage

The 2026-12-07 survey found 143 Pages sites: 139 on `mgifford.github.io` and four
custom domains. Sixteen had a working sitemap; five verified same-host sitemaps were
missing from the central index. They are now registered in
`data/discovery/sitemaps.yml`, and `sitemap.xml` contains Atlas plus 12 project
sitemaps.

See [`pages-estate-survey.md`](pages-estate-survey.md) for the full inventory and
custom-domain findings. The `ACCESSIBILITY.md` / `SUSTAINABILITY.md` collision is
accepted: the child Pages projects own those URLs; the root Markdown files are local
contributor instructions and are no longer included in the Pages artifact or claimed
as public statement URLs.

## External accessibility screening evidence

- Daily run: https://github.com/mgifford/mgifford.github.io/actions/runs/47774566125
- Commit: `d02463a`
- Pages deployment: https://github.com/mgifford/mgifford.github.io/actions/runs/47774728319
- Live state: https://mgifford.github.io/data/generated/discovery/accessibility.json (200)
- Scope: public `https://mgifford.github.io` project sites only, axe-core WCAG 2.2 AA tags.
- Result: 12 sites checked, 6 pass, 6 fail, 0 warning, 0 unable.
- Most frequent rules: `color-contrast` (4 sites), `link-in-text-block` (2),
  `label-content-name-mismatch` (2), `scrollable-region-focusable` (1),
  `target-size` (1).

This is an automated screening signal. It is not a conformance claim and does not
replace manual keyboard, screen-reader or user testing.

## MCP endpoint audit evidence

- Daily run: https://github.com/mgifford/mgifford.github.io/actions/runs/47770315666
- Commit: `127584d`
- Pages deployment: https://github.com/mgifford/mgifford.github.io/actions/runs/47770416402
- Live state: https://mgifford.github.io/data/generated/discovery/mcp.json (200)
- Result: 2 endpoints checked, 2 pass, 0 warning, 0 unable, 0 drifted.
  - OLN 0.7.0, 12 tools.
  - OCC Knowledge 0.2.0, 14 tools.
- The discovery dashboard shows **MCP endpoint connectivity: Pass**.

The audit only performs `initialize` and `tools/list`; it never calls a tool and
rejects non-HTTPS or private endpoints.

## Link and canonical audit evidence

- Daily run: https://github.com/mgifford/mgifford.github.io/actions/runs/47561562084
- Commit: `431f525`
- Pages deployment: https://github.com/mgifford/mgifford.github.io/actions/runs/47561643141
- Live state: https://mgifford.github.io/data/generated/discovery/links.json (200)
- Result: 22 sites checked, 5 pass, 11 warning, 1 fail, 5 unable to verify, 0 broken same-origin links.

The failing record is `mgifford/accessibility-handbook`: its declared homepage
`https://cds-accessibility-handbook.herokuapp.com/` returns 404. Most warnings
are missing canonical links. No broken same-origin links were found in the
checked sample.

This is a bounded sample: only the homepage and a small number of same-origin
links are checked. It is not a full-site crawl.

## Scheduled discovery evidence

Both discovery workflows were dispatched on `master` after the sitemap-scope and
publish-race fixes:

- Daily: https://github.com/mgifford/mgifford.github.io/actions/runs/47555393307
- Weekly: https://github.com/mgifford/mgifford.github.io/actions/runs/47555396915
- Daily commit: `dd95a23`
- Weekly commit: `d9cb00a`
- Pages build: `d9cb00a`, built at `2026-12-05T18:44:53Z`

Audit result after the full weekly run:

- 210 declared websites checked
- 25 verified sitemaps
- 152 missing
- 15 invalid
- 18 unavailable

The deployed sitemap index now contains the Atlas sitemap plus seven project
sitemaps: DigitalPolicies, dot-gov-scans, inclusive-emergency-readiness,
o-hat-standalone, OCC, OLN and WCAG_by_Role.

## Remaining risks

- `https_enforced` is false; the Pages API rejected enabling it with “The certificate does not exist yet”. Recheck after certificate provisioning.
- The first natural scheduled run has not occurred; the chain was verified by manual dispatch.
- The daily and weekly discovery workflows completed manual production
  dispatches successfully on 2026-12-05. Their scheduled cadence has not yet
  been observed.
- OCC's card is v0.2.0 with 14 tools while its live endpoint still exposes 8;
  this is an OCC deployment/card issue, not an Atlas publication failure.
