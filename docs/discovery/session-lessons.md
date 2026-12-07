# Session lessons learned: publication and discovery

Date: 2026-12-07.

This session moved Project Atlas from a working static site to an explicit
Actions-deployed site with scheduled sitemap, link, MCP, accessibility and
website-status checks. These are the operational lessons that should survive the
session.

## 1. Configuration is not deployment

`weekly-dispatch` had GitHub Pages enabled with `build_type: workflow`, but the
repository had no workflow and no deployment. The URL returned 404. "Pages is
enabled" is not evidence that a site exists.

Check all four:

1. Pages configuration and build type.
2. A successful deployment or legacy build for the expected commit.
3. The artifact or branch source actually contains the site.
4. The live URL returns a response.

## 2. `GITHUB_TOKEN` pushes do not trigger `on: push` workflows

Scheduled jobs commit with the repository `GITHUB_TOKEN`; those commits do not
start a separate `push` deployment workflow. The Pages workflow therefore also
listens for `workflow_run` completion from every publishing workflow, and checks
out `master` explicitly.

If a new publisher workflow is added, add it to the Pages `workflow_run` list or
its commits will not deploy.

## 3. Queued scheduled jobs carry an old commit

Two jobs dispatched together started from the same SHA. The daily job committed
first; the weekly job then failed with `fetch first`. Shared concurrency does not
refresh a queued run's checkout.

Every scheduled publisher now:

- pulls/rebase before building, and
- pulls/rebase again before pushing.

A queued job is not a job with the latest code.

## 4. Generated-file conflicts are resolved by regeneration

The featured-removal PR conflicted only in generated `index.html` regions. The
right resolution was to keep the current source head, remove the obsolete
section, and run the project's builders. Hand-merging generated cards would have
produced a mixture of old and new data.

For every generated conflict:

1. resolve the source/template, not the generated block;
2. rebuild with the current data;
3. verify the generated diff contains only expected changes.

## 5. The public artifact is an allowlist, not the repository

Staging only public paths prevents tests, scripts, workflows and local caches
from being served. It also exposed that root Markdown files and child Pages
projects can share a URL path.

Current policy:

- Root `robots.txt` is domain-wide and applies to every child project path.
- Root `sitemap.xml` is a domain-level sitemap index.
- Child Pages sites are independent deployments; do not copy them into root.
- Root filenames must not accidentally collide with child project paths.
- `ACCESSIBILITY.md` and `SUSTAINABILITY.md` are local contributor instructions;
  the child Pages projects own those public URLs.

## 6. "Live" must be evidence

The catalogue was labelling declared websites as live. A full check of 210
declared URLs found 185 live, 8 missing, 3 unavailable and 14 unverified.

Rules now:

- 2xx: live link.
- 404/410: missing; no dead link.
- 403/5xx: unavailable; no dead link.
- DNS/TLS/timeout: unverified, not declared dead.
- A live check proves reachability at that moment, not content quality,
  accessibility or ownership.

## 7. Bounded audits need explicit scope

Sitemap, link, MCP and accessibility audits all have limits:

- Sitemap and link audits use conditional requests and bounded samples.
- MCP audits perform only `initialize` and `tools/list`; they never call tools.
- Accessibility screening covers Atlas-host sites only; it is not a conformance
  claim and does not replace manual testing.
- External links are not followed except for same-origin link checks.

Publish the limitation with the result. A clean audit is not a certificate.

## 8. Remote project metadata is untrusted input

`project.json` ingestion now validates the schema, immutable repository id,
full name, URLs and size. It:

- rechecks adopted declarations daily before discovering new ones;
- retains the last valid declaration on 404/invalid/transient failure;
- records conflicts instead of silently overwriting GitHub/editorial values;
- applies declared identity fields to the visible catalogue, while preserving
  editorial visibility, featured state, sorting and screenshots.

The registry, JSON-LD, `llms.txt`, site data and cards now derive from the same
validated declaration state.

## 9. Determinism does not imply freshness or correctness

Deterministic builds can reproduce stale inputs. Evidence needs both:

- the build ran, and
- the source/deployment actually changed and is live.

Operational state files (ETags, statuses, timestamps) must avoid rewriting
artifacts on every run. Status changes, not crawl times, should trigger commits.

## Pre-wrap checklist

Before declaring the system done:

- `git status` is clean.
- `master` contains the deployed commit.
- The Pages workflow succeeded for that commit.
- Live `/`, `/project.json`, `/sitemap.xml` and discovery state return expected responses.
- No open PR is required for the current state.
- Generated outputs were rebuilt, not hand-edited.
- No dead URL is labelled as live.
- Any remaining limitation is written down with its evidence date.

## Known follow-ups at session close

| Item | State |
| :--- | :--- |
| Missing catalogue sites | 7 as of the final check |
| Unavailable catalogue sites | 4 as of the final check |
| Unverified sites (DNS/TLS/network) | 14 as of the final check |
| Child Pages sites without sitemaps | 126 of 143 in the survey |
| HTTPS enforcement | Blocked: GitHub reports no certificate |
| Custom-domain failures | `randm.news` DNS; `ox.ca` and `unosw.plus` not HTTPS-enforced |
| `weekly-dispatch` site | Pages disabled and homepage cleared; add a real static build if wanted |
| Root policy collisions | Resolved: child Pages projects own `/ACCESSIBILITY.md/` and `/SUSTAINABILITY.md/` |

These are child-repository and platform follow-ups, not unfinished Project Atlas
session work.
