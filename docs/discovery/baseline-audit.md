# Baseline discovery audit

Date: 2026-12-05. Scope: the committed `mgifford.github.io` repository and the
public interfaces it can verify locally. External project websites were **not**
crawled for this baseline; their status is `not-tested`.

## Inventory

| Measure | Value | Source |
| --- | ---: | --- |
| Catalogue repositories | 354 | live `data/site-data.json` |
| Archived repositories | 116 | `summary.archived` |
| Forked repositories | 189 | `repos[].fork` |
| Repositories with GitHub Pages | 143 | `repos[].hasPages` |
| Repositories with an explicit homepage | 203 | `repos[].homepage` |
| Repositories with any live site (Pages or homepage) | 210 | derived |
| Repositories with a screenshot | 98 | `repos[].screenshot` |
| Featured projects | 15 | `summary.featured` |
| Themes | 5 | `data/themes` |
| Repositories with no description | 30 | `repos[].description` |
| READMEs flagged for attention | 41 | `summary.readmeNeedsAttention` |
| Activity events (90-day store) | 7,244 | `activity-data.json` |
| Browser-window events (7 days) | 1,444 | `activity-data.json` |
| Last activity collection | 2026-12-05 | `generatedAt` |
| Last repository snapshot | 2026-12-05 | `freshness.repoSnapshotGeneratedAt` |
| Last screenshot refresh | 2026-12-02 | `freshness.screenshotsGeneratedAt` |

## Check results

| Check | Result | Evidence / limitation |
| --- | --- | --- |
| Static catalogue present in initial HTML | **pass** | 60 `article.card` records; 22,063 characters of main content without JS |
| Catalogue usable with JavaScript disabled | **pass** | 60 cards, filters hidden, source/site/README links present |
| Owner-only markup absent from public HTML | **pass** | No owner panel, OAuth instructions, or owner token references in `index.html` |
| Existing public URLs preserved | **pass** | `/`, four generated pages, `sitemap.xml`, reports unchanged |
| Root sitemap valid XML | **pass** | Sitemap index; Atlas urlset plus 2 verified project sitemaps |
| Root sitemap covers project websites | **partial** | 25 verified project sitemaps across 210 declared sites; 7 in the deployed index |
| Project sitemap discovery | **partial** | Automated conditional audit and weekly reconciliation; editorial registry still supplements it |
| `projects.json` / `projects.jsonld` | **pass (unverified URLs)** | 350 registry records, 206 website links marked `unverified`; JSON-LD covers the 60 visible cards |
| `llms.txt` | **pass** | Compact index linking to the catalogue, registry, activity and 15 featured projects |
| Project metadata convention | **draft** | Schema v0.1.0 and example added; no repository has adopted it yet |
| Structured data (JSON-LD) | **partial** | Embedded `CollectionPage` + a 60-card graph matching visible content; no per-project HTML pages yet |
| MCP discovery document present | **pass** | `/.well-known/mcp.json` describes the OLN read-only server |
| MCP directory | **pass** | `/mcp/` and `/.well-known/mcp-servers.json` link the authoritative OLN and OCC cards |
| MCP endpoint reachability | **partial** | OCC initialized and returned 8 tools; OLN endpoint not re-checked in this baseline |
| Project relationships | **fail** | Workstreams group projects; no typed relationships |
| Thematic landing pages | **fail** | 5 theme labels, no pages or editorial introductions |
| Meaningful descriptions | **warning** | 29 repositories have no description; 41 READMEs need attention |
| No-JS content on generated activity pages | **pass** | Static snapshots remain; tests assert evidence links |
| Automated axe scan | **pass** | Existing suite passes in light/dark desktop/mobile |
| Non-text contrast (input borders) | **pass** | Border changed to `#6f7f78`; 4.21:1 against white |
| Homepage skip link | **pass** | Skip link and `main id="main"` added |
| Deterministic rebuild | **pass** | `build:all` produces identical artifacts from unchanged inputs |
| Weekly publish step | **fixed in Phase 1** | Was failing on missing `recent.json`; commit list now covers index, reports and screenshots |
| Stale-data behaviour | **fixed in Phase 1** | Browser ranges now end at `data.window.end` and disclose the snapshot end |
| Merge attribution | **fail** | 1,100 merged PR events credit the author, not the merger |
| Partial-source disclosure | **fail** | Some release/workflow failures can be reported as `ok` |
| Public discovery dashboard | **pass** | `/discovery/` and `discovery/latest.json`; 354 projects, no score |
| Production deployment verified | **pass** | Pages build + live HTTP checks on 2026-12-05; see deployment-evidence.md |
| Automated tests | **pass** | 384/384 pass |

## Reproduction

```bash
npm ci
npm run build:all
npm run validate:data
npm run validate:curation
npm test
```

The catalogue checks can be reproduced without a browser from
`tests/build-catalog.test.mjs`. For the no-JavaScript check, serve the repository
and open `/index.html` with JavaScript disabled: the 60 cards and the summary
line must remain, while `.controls` stays hidden.

## Known limitations

- External website status, canonical URLs and sitemap validity are unverified.
- The 206 "live site" count includes homepage URLs that may be stale or
  redirecting; no HTTP verification was performed.
- `summary.total` counts the curated, non-hidden repository snapshot, not every
  public GitHub repository and not every project website.
- Passing the existing axe scans does not establish WCAG conformance.
- Activity data is stale (23 Nov), so relative-date views are not representative
  until the P0 fixes and the next successful sync.
- No claim is made about search rankings, AI citations or MCP client support.

## Immediate follow-ups

1. Anchor browser ranges to the data window and disclose snapshot age (P0).
2. Re-run the weekly workflow after the summary/commit fixes and verify a real
   generated commit.
3. Add project sitemap discovery, `projects.json`, JSON-LD and `llms.txt` in
   Phase 2.
4. Add non-text contrast and skip-link fixes with a browser check.
