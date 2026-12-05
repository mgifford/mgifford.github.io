# Federated discovery architecture

Status: Phase 1 proposal, 2026-12-05. This document records the current
architecture, what can be reused, the gaps, and the proposed design for
federated SEO/AEO, project metadata, sitemaps, relationships and continuous
maintenance. It does not claim that later phases are implemented.

## 1. Current architecture

Project Atlas is a static GitHub Pages site with four generated views and an
interactive catalogue:

```text
GitHub API
  ├─ scripts/sync-repos.mjs ──────► data/generated/repos.json
  │                                  data/generated/changes.json
  └─ scripts/collect-activity.mjs ─► data/activity-data.json
                                     data/activity-extended.json
                                     data/generated/activity/*.json
             │
             ▼
  scripts/build-site-data.mjs ─────► data/site-data.json
             │
             ├─ scripts/build-catalog.mjs ─► static project cards in index.html
             └─ scripts/build-pages.mjs ───► activity/contributions/workstreams/reports
                                             sitemap.xml, reports/*.md
```

- `data/curation.yml` and `data/workstreams.yml` are the editorial inputs.
- `data/site-data.json` is the canonical browser payload for the catalogue.
- The activity collectors already normalize evidence, attribute actors, classify
  automation, deduplicate, and publish coverage limitations.
- The homepage grid was client-rendered until Phase 1; the build now writes
  semantic cards into `index.html` and the browser enhancement replaces them
  only after its data loads.
- Owner mode is not exposed in public HTML. The remaining owner code is guarded
  but has no public interface.

### Existing public interfaces

- `/` catalogue, `/activity.html`, `/contributions.html`, `/workstreams.html`,
  `/reports.html`
- `/sitemap.xml` (5 URLs, all Atlas pages)
- `/.well-known/mcp.json` (OLN MCP discovery document, unchanged)
- `/mcp/` static directory and `/.well-known/mcp-servers.json` (OLN + OCC links)
- `/robots.txt` (domain-level, points at the sitemap)
- `/reports/activity/latest-{week,month}.md`

## 2. Infrastructure that can be reused

| Existing component | Reuse |
| --- | --- |
| `sync-repos.mjs` | Single source of repository metadata. Extend, never duplicate. |
| `collect-activity.mjs` | Existing GitHub client, budget, cache, coverage model. |
| `build-site-data.mjs` | Join point for curation, screenshots, activity, themes. |
| `build-catalog.mjs` | New deterministic projection into static HTML. |
| `build-pages.mjs` | Pattern for generated static pages and sitemap output. |
| `src/filters.mjs` | Same selection/sort logic for static and interactive views. |
| `src/render.mjs` | Escaping, accessible tables, external links, coverage. |
| `src/time.mjs` | Reporting time zone and deterministic date formatting. |
| `src/activity.mjs` | Evidence normalization and automation taxonomy. |
| `validate-generated-data.mjs` | Schema/coverage validation entry point. |
| `validate-curation.mjs` | Editorial reference validation. |
| `tests/` | Node test + Playwright + axe pattern for new discovery tests. |
| Workflows | Weekly sync, monthly screenshots, validation gates. |

The rule for later phases: one collector, many projections. A new JSON/JSON-LD,
sitemap or `llms.txt` file must be derived from `data/site-data.json` plus
explicit project metadata; it must not call GitHub independently.

## 3. Gap analysis

### Publishing and discoverability

1. ~~The homepage catalogue required JavaScript.~~ Fixed in Phase 1.
2. ~~Owner-only OAuth instructions were present in public HTML.~~ Removed in
   Phase 1; owner functionality now has no public entry point.
3. The root sitemap lists only Atlas pages, not the 206 projects with a live
   site. Project sitemaps are not discovered or validated.
4. There is no `projects.json`, `projects.jsonld`, `llms.txt`, or project
   metadata convention.
5. Themes are limited to five broad values; there are no thematic landing pages
   with editorial introductions.
6. Descriptions are per-repository and sometimes weak: 29 of 350 curated
   repositories have no description; 41 READMEs are flagged for attention.
7. Relationships between projects are not modelled. Workstreams group projects
   but do not carry typed relationships.

### Automation and evidence

8. The weekly workflow previously failed before committing because it read a
   non-existent `recent.json` (fixed in Phase 1), and omitted `reports.html`,
   `index.html` and screenshot files from its commit.
9. Relative date ranges in the browser use wall-clock time instead of the data
   window, so stale data renders as zero activity. Not yet fixed; tracked as
   P0 in the backlog.
10. Releases and workflow failures can be recorded as `status: "ok"` because
    some failure reasons are not classified as availability failures.
11. Merged pull requests are attributed to the PR author, not the merger.
12. Daily and weekly discovery workflows now exist; the daily job audits a bounded rotating subset and the weekly job audits all declared websites. Conditional HTTP, content hashes and a shared publish lock are implemented. Repository metadata still refreshes on the weekly sync.

### Security, accessibility, sustainability

13. The catalogue previously had raw `innerHTML` paths for owner data and
    featured narratives; escaping must be enforced in any new renderer.
14. Input borders are 1.79:1; the homepage had no skip link. Add to the Phase 1
    follow-up list; do not claim WCAG conformance from axe checks alone.
15. There is no per-run accounting of HTTP bytes, pages skipped, or cache
    effectiveness.

## 4. Proposed architecture

Five layers, each replaceable and testable:

1. **Source layer** — `data/site-data.json` (repository, curation, activity
   summary), optional `project.json` from participating repositories, and
   explicit editorial configuration. No new independent GitHub calls.
2. **Registry layer** — a deterministic `projects.json` assembled from source
   records, with provenance, stable identifiers, verification state and
   conflicts. JSON-LD is a projection of the same model.
3. **Discovery layer** — static HTML catalogue and thematic pages, root sitemap
   index, per-project sitemap references, `llms.txt`, MCP registry documents.
4. **Audit layer** — bounded checks of URLs, sitemaps, metadata, structured data,
   links, no-JS content, MCP endpoints and accessibility. Results are published
   as pass/fail/warning/not-applicable/not-tested/unable-to-verify, never as a
   single score.
5. **Automation layer** — deployment-triggered build, daily incremental refresh,
   weekly reconciliation, manual dispatch, and failure isolation. All writers
   publish only when a content hash changes.

### Metadata precedence

1. Project-maintained `project.json` (validated, versioned).
2. Central editorial override, explicitly configured.
3. Verified GitHub repository metadata from `repos.json`.
4. Deterministically extracted public website metadata.
5. Inferred values, labelled as inferred and never promoted automatically.

Conflicts are recorded in the registry (`provenance`, `conflicts`) rather than
silently overwritten. See [project-metadata.md](project-metadata.md).

### Stable identity

Use the immutable GitHub numeric repository id as the stable key, with a
readable canonical URI:

```text
https://mgifford.github.io/projects.json#repo-<github-id>
```

Display names, repository names and URLs may change; the numeric id does not.
Relationships and OLN cross-references use the URI, not the repository name.

### Sitemap model

- `/sitemap.xml` is a sitemap index (implemented).
- `/atlas-sitemap.xml` lists Atlas pages (activity, contributions, workstreams,
  reports; thematic pages later).
- Each verified project may contribute its sitemap through
  `data/discovery/sitemaps.yml`. Only verified, in-scope, `urlset` sitemaps are
  published; nested indexes and out-of-scope hosts are rejected. OLN and OCC are
  registered initially.
- The build preserves the last known valid project sitemap during temporary
  failures and marks it stale; it never fabricates `lastmod`.
- Nested project sitemap indexes are flattened one level; unsupported nesting is
  reported, not silently followed.

### Change detection

Keep separate fields: repository created/updated/pushed, latest release, last
successful Pages deployment, public content modified, metadata verified, audit
run. A commit is not a content change. A crawl is not a modification date.
Where a reliable content date is unavailable, omit `lastmod`.

## 5. Phased plan

### Phase 1 — foundation (this change)

- Architecture assessment, reuse inventory, gap analysis.
- Versioned metadata schema and precedence rules.
- Static catalogue with progressive enhancement.
- Remove owner-only markup from public HTML.
- Repair weekly/monthly/validate workflows around the catalogue.
- Baseline discovery audit and tests.

### Phase 2 — federated metadata

- ~~Registry generator (`projects.json`, `projects.jsonld`).~~ Implemented from
  `data/site-data.json` with stable IDs and unverified website status.
- Optional `project.json` adoption and validation. Schema and example exist;
  adoption/validation tooling remains.
- Thematic landing pages with editorial gate. Not started.
- ~~`llms.txt` generation from the registry.~~ Implemented as a compact index.
- JSON-LD for the catalogue and project pages. `CollectionPage` and the
  visible-catalogue graph are published; per-project pages remain future work.

### Phase 3 — continuous maintenance

- Daily incremental workflow (conditional requests, hashes, affected rebuilds). Implemented for sitemap/URL discovery; repository metadata remains weekly.
- Weekly reconciliation workflow. Initial implementation complete; live URL/accessibility checks remain future work.
- Sitemap index and project sitemap validation.
- Failure recovery and stale-record policy.
- Optional IndexNow/Search Console configuration.

### Phase 4 — relationships and machine discovery

- Typed relationships and accessible relationship views.
- OLN interoperability via stable identifiers.
- MCP registry (`mcp-servers.json`) and human directory.
- API/dataset discovery.

### Phase 5 — evaluation and reuse

- AEO question fixtures and local retrieval evaluation.
- Repository-specific recommendations.
- Reusable adoption package and workflow.
- External adoption documentation.

## 6. Prioritized backlog

### P0 — correctness and publication

1. ~~Anchor browser relative ranges to `data.window.end`; disclose snapshot age.~~
   Done in Phase 1.
2. Fix activity availability classification (network/5xx/retry reasons) and
   release/workflow `reason: null`.
3. Attribute merges and closed issues to the acting user where evidence exists.
4. Make page/integration tests inject a fixed `now` and stop depending on
   committed data age. Partial: ranges now anchor to the snapshot, so the suite
   is stable; explicit fixture clocks remain preferable.
5. ~~Add `git diff --exit-code` to validation.~~ Done for generated artifacts.

### P1 — discovery foundation

6. ~~Generate `projects.json` with stable ids, provenance, verification state.~~ Done.
7. ~~Generate `projects.jsonld` from the registry.~~ Done.
8. Add `atlas-sitemap.xml` and convert `/sitemap.xml` to an index.
9. Add project metadata validation and precedence/conflict reporting.
10. ~~Add `llms.txt` with links, not duplicated documentation.~~ Done.
11. Add thematic pages with an editorial-introduction requirement.

### P2 — automation and audit

12. Daily incremental workflow with conditional HTTP and content hashes.
13. Weekly reconciliation and discovery report (`discovery/latest.json`).
14. Link/sitemap/MCP/structured-data audit with mocked fixtures.
15. Search-engine notification support, disabled by default.

### P3 — relationships and reuse

16. Typed relationship graph and accessible HTML.
17. OLN cross-reference layer.
18. ~~MCP service directory~~; optional read-only Atlas MCP remains future work.
19. AEO evaluation fixtures and repository recommendation reports.
20. Reusable adoption package for other GitHub users/organizations.

## 7. Non-goals for Phase 1

- No database, external hosting, proprietary SEO service or mandatory AI
  service.
- No new MCP server.
- No automatic repository modification or issue creation.
- No LLM-generated project descriptions.
- No claim that publishing metadata guarantees indexing or citations.
