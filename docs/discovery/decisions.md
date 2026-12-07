# Decision log and lessons learned

## Decisions

### D1 — Keep one metadata collector

**Decision:** Discovery artifacts consume `data/generated/repos.json`,
`data/site-data.json` and `data/activity-*.json`. They never query GitHub for
the same repository fields independently.

**Why:** avoids rate-limit duplication, divergent values and double maintenance.
**Consequence:** new collectors must extend the existing sync rather than add a
parallel script.

### D2 — Static-first catalogue with a generated region

**Decision:** `index.html` contains build-time project cards between
`<!-- catalogue:start -->` and `<!-- catalogue:end -->`. JavaScript clears and
replaces that grid only after its data is loaded.

**Why:** crawlers and no-JS users get the full curated view; the interactive
filters remain. A separate no-JS page would create duplicate URLs and drift.
**Consequence:** `index.html` is partially generated. `npm run build:all` and CI
must run before committing changes to the catalogue or its inputs.

### D3 — Fail closed on an empty catalogue

**Decision:** `build-catalog.mjs` throws if zero public repositories are selected.

**Why:** a pipeline failure must not silently replace a populated catalogue with
an empty page.
**Consequence:** a legitimate empty catalogue would require an explicit code
change, which is preferable to accidental blanking.

### D4 — Stable identity is the GitHub numeric id

**Decision:** registry URIs use `#repo-<github-id>`; relationships reference that
URI.

**Why:** repository names and owner logins change; the numeric id survives
renames and transfers.
**Consequence:** display names are always derived, never used as keys.

### D5 — Metadata precedence is explicit and conflicts are published

**Decision:** project-declared > editorial > GitHub-verified > website-extracted >
inferred, with conflict records.

**Why:** project maintainers own their descriptions; the centre must not silently
overwrite them, and readers need provenance.

### D6 — Sitemap index, not a flat list of ecosystem URLs (implemented)

**Decision:** `/sitemap.xml` becomes an index; Atlas pages live in
`/atlas-sitemap.xml`; project sitemaps are referenced only after verification.

**Why:** the protocol limits a single sitemap to 50,000 URLs and 50 MB, and
per-project ownership is clearer.
**Consequence:** project sitemap failures must preserve the last valid copy and
be reported as stale.

### D7 — No new MCP server in Phase 1

**Decision:** publish and validate registry metadata first; evaluate a read-only
Atlas MCP service only if static JSON and HTML are insufficient.

**Why:** an MCP server adds runtime, hosting, security and maintenance cost
without evidence of demand.

### D8 — No LLM-generated catalogue copy

**Decision:** descriptions come from project metadata, editorial overrides or
verified repository text. Any future AI assistance requires provenance, review
and approval.

**Why:** accuracy and reproducibility; the project distinguishes verified,
inferred and editorial content.

### D9 — Operational timestamps do not trigger publication

**Decision:** run timestamps live in a separate run record or artifact. Generated
HTML only changes when substantive content changes.

**Why:** avoids daily meaningless commits and noisy diffs.
**Consequence:** `lastmod` uses evidence-backed content dates only.

### D10 — Owner mode is not part of public HTML

**Decision:** remove owner panel, OAuth instructions and owner badge from
`index.html`; keep owner-specific code guarded and unreachable until a separately
secured interface exists.

**Why:** no credentials or internal owner workflows in public artifacts; reduces
HTML and attack surface.

### D11 — Registry is a projection, not a second inventory

**Decision:** `projects.json`, `projects.jsonld` and `llms.txt` are generated from
`data/site-data.json` by `scripts/build-registry.mjs`. Website URLs carry the latest
bounded live-status check (`verified`, `unavailable` or `unverified`); `http://`
declarations are preserved rather than rewritten.

**Why:** one inventory, stable keys, deterministic outputs and explicit
provenance. Rewriting a project's declared URL would fabricate evidence.

**Consequence:** a `verified` website means a 2xx response at check time, not a
content or accessibility claim. JSON-LD covers the 60 cards actually rendered on
the homepage so structured data matches visible content.

## Lessons and open limitations

- The weekly workflow could fail for weeks without anyone noticing because the
  commit step was skipped and the site continued to serve a valid-looking
  snapshot. Monitoring must check publication, not just job startup.
- Generated artifacts were reproducible, but their inputs were stale. Build
  determinism does not imply data freshness.
- The no-JS activity pages were strong, while the homepage was not; testing only
  generated pages hid the gap. Test the primary page in both modes.
- A single summary step can block the whole pipeline when it is not isolated.
  Reporting steps should not be able to prevent publication.
- The existing activity tests are time-dependent. Tests must inject `now` and
  use fixtures rather than committed production data.
- Accessibility scanners found no axe violations while non-text contrast and
  skip-link gaps remained. Automated checks are a floor, not a certificate.
- The project taxonomy has five broad themes; federated thematic pages need
  editorial work, not automatic topic-to-page generation.
- The early baseline deferred external URL verification. It is now a bounded
  live-status check: 2xx is live, 404/410 is missing, other HTTP statuses are
  unavailable, and DNS/TLS/timeout is unverified. Never describe unverified sites
  as "working" or "current".
- GitHub's REST list-pull-requests endpoint does not expose `merged_by`, and a
  per-PR detail fetch would add roughly 1,100 requests per run. Merge events keep
  the author attribution and `mergedByKnown: false`; a batched GraphQL enrichment
  is the evidence-based way to fix this later, not a guess.
- Registry verification timestamps currently change when the source snapshot
  changes, so a weekly sync can rewrite `projects.json` even when no project
  content changed. A per-project state file should suppress unchanged records.
- See [`session-lessons.md`](session-lessons.md) for the 2026-12-07 publication,
  workflow-race, artifact and live-status lessons.
