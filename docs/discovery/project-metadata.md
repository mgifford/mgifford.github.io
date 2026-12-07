# Project discovery metadata

Status: draft convention v0.1.0. The schema is
[`schema/project.schema.json`](../../schema/project.schema.json). Participating
repositories may publish an optional `project.json` at their repository root;
projects that do not adopt it remain discoverable through the central registry
using verified GitHub metadata.

## Why a small project-specific schema

Schema.org, CodeMeta, SPDX, the Citation File Format and DCAT already cover most
of the vocabulary. This schema does not replace them:

- Schema.org supplies the public web vocabulary (`SoftwareSourceCode`,
  `SoftwareApplication`, `Dataset`, `TechArticle`, `Person`).
- CodeMeta supplies software citation metadata.
- SPDX supplies license identifiers.
- CFF supplies citation metadata.
- DCAT supplies dataset catalogue semantics.

`project.json` is a small, stable interchange document for discovery facts that
those vocabularies express inconsistently across static sites: canonical site,
documentation, MCP endpoint, sitemap, relationship targets, verification state
and provenance. Where a standard field exists, the generated JSON-LD uses the
standard term (for example `codeRepository`, `license`, `sameAs`).

## Precedence

1. Project-maintained `project.json`.
2. Central editorial override (`data/curation.yml` or a future
   `data/discovery/projects.yml`), only when explicitly configured.
3. Verified GitHub repository metadata (`data/generated/repos.json`).
4. Deterministically extracted public website metadata (for example `<title>`,
   canonical link, sitemap).
5. Inferred values, labelled `inferred`.

A lower-precedence value never overwrites a higher-precedence value silently. The
registry records the selected value, its source, and any conflict in
`provenance` / `conflicts`.

## Identity

- `id` is a URI, required. The registry form is
  `https://mgifford.github.io/projects.json#repo-<github-id>`, using the
  immutable GitHub numeric repository id.
- `repository.id` is the numeric GitHub id and is the stable join key.
- `alternateNames` covers renames and translated titles.
- Relationships use `id` URIs, so renaming a repository or website does not break
  them.

## Required fields

`schemaVersion`, `id`, `name`, `description`, `repository.url`, `status`,
`metadata.provenance`, `metadata.verifiedAt`.

Everything else is optional and should be omitted rather than guessed.

## Field summary

| Area | Fields |
| --- | --- |
| Identity | `id`, `schemaVersion`, `name`, `alternateNames`, `description`, `purpose` |
| Audience | `audiences` |
| Links | `website`, `repository`, `documentation`, `sitemap`, `llmsTxt`, `citation` |
| Classification | `topics`, `standards`, `themes` |
| Governance | `license`, `maintainers`, `status`, `governance` |
| Quality | `accessibility`, `sustainability`, `limitations`, `methodology` |
| Outputs | `research`, `datasets`, `apis`, `mcp` |
| Relationships | `relatedProjects` with typed `relation` |
| Change | `contentModifiedAt`, `repository.pushedAt`, `releases` |
| Provenance | `metadata.provenance`, `metadata.verifiedAt`, `metadata.conflicts` |

## Status and provenance vocabularies

Project status: `experimental`, `active`, `maintained`, `dormant`, `archived`,
`historical`, `unknown`. `maintained` is an editorial statement, not a commit
recency inference.

Provenance: `project-declared`, `editorial`, `github-verified`,
`website-extracted`, `inferred`.

Verification: `verified`, `unverified`, `stale`, `unavailable`, `invalid`.
A record is never deleted solely because a fetch failed; it becomes `stale` or
`unavailable` with the last successful verification date preserved.

## Relationship vocabulary

`dependsOn`, `implements`, `evaluates`, `providesEvidenceFor`, `extends`,
`comparesWith`, `sharesMethodologyWith`, `relatedResearch`, `usesStandard`,
`providesDatasetFor`, `informedBy`.

Each relationship must carry a short public rationale and a provenance value. A
conceptual relationship must not be rendered as a technical integration.

## Dates

- `contentModifiedAt` requires evidence of substantive public content change.
- `repository.pushedAt` is code activity, not published content activity.
- `metadata.verifiedAt` is a successful retrieval, not a modification date.
- Sitemap `lastmod` is omitted unless a reliable content date exists.
- Crawl time, workflow time, generation time and footer clocks are never used as
  `lastmod` or `contentModifiedAt`.

## Automated ingestion

The daily discovery workflow rechecks every adopted declaration first, then uses
the remaining budget for a rotating subset of new repositories. The weekly workflow
checks all repositories. The source is the
repository's `raw.githubusercontent.com` URL for its default branch.

- Valid declarations are stored in
  `data/generated/discovery/project-metadata.json` with their content hash.
- The immutable `repository.id` and `fullName` must match the GitHub snapshot;
  mismatches are rejected as invalid.
- ETags avoid re-downloading unchanged declarations.
- 404s, malformed JSON, schema failures and transient failures never replace the
  last valid declaration.
- The registry merges valid declarations with `provenance: project-declared` and
  records conflicts with GitHub/editorial values.
- Project Atlas publishes its own root `project.json` as a working example.

## Adoption

1. Copy `project.json` from the example in
   [`schema/examples/project.json`](../../schema/examples/project.json) or the
   Atlas root [`project.json`](../../project.json).
2. Keep only fields the project can support with evidence.
3. Validate with `npm run validate:metadata -- path/to/project.json`.
4. Publish `sitemap.xml` and, optionally, `llms.txt`.
5. Add the repository to Project Atlas curation if it is not already in the
   configured owner account.

Projects without `project.json` continue to appear in the catalogue with
GitHub-verified data and provenance `github-verified`.

## Visible catalogue precedence

`build-site-data` applies a validated declaration after editorial curation. This
means the declared name, description, themes, topics and website control the
visible catalogue, search metadata and site-data-derived views. Editorial
`visibility`, featured state, sort rank and screenshots remain editorial because
they govern presentation, not project identity. A `projectMetadata` object records
the declaration's provenance, verification date and conflicts.

The registry and JSON-LD read the same declaration state directly, so a rebuild
does not depend on a second metadata source.

## Registry outputs

From the same catalogue snapshot the build now writes:

- `projects.json` — canonical registry with stable IDs, provenance, website
  status (`unverified`), theme counts and limitations.
- `projects.jsonld` — schema.org `CollectionPage`, `ItemList`, `Person` and
  `SoftwareSourceCode` nodes.
- `llms.txt` — a compact index that links to authoritative sources rather than
  duplicating documentation.

Website links declared as `http://` are retained for compatibility but marked
`unverified`; the registry does not rewrite them to `https://`.

## Conflict reporting

When a project declares a website that differs from GitHub, the declared value
wins, and the registry records both values plus `provenance: project-declared`.
When a declared value is malformed or unsafe, the record is `invalid`, the build
keeps the last verified value, and the audit reports the problem. The build never
executes content from remote metadata.
