# Deployment evidence

Last verified: 2026-12-05.

## GitHub Pages configuration

Verified through the GitHub Pages API:

- `build_type`: **legacy** (branch deployment)
- `source`: **master**, path **/**
- status: **built**
- custom domain: none
- HTTPS enforcement: not enabled at the Pages level

This is not the Actions-based Pages deployment mechanism. The current branch
deployment is working and was verified end to end, but migrating to the explicit
`actions/deploy-pages` flow remains an open operational task.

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

- Legacy branch deployment is not the explicitly preferred Actions deployment.
- `https_enforced` is false at the Pages level.
- The daily and weekly discovery workflows completed manual production
  dispatches successfully on 2026-12-05. Their scheduled cadence has not yet
  been observed.
- OCC's card is v0.2.0 with 14 tools while its live endpoint still exposes 8;
  this is an OCC deployment/card issue, not an Atlas publication failure.
