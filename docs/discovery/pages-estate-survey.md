# GitHub Pages estate survey

Survey date: 2026-12-07.

Source: GitHub API for `mgifford`, plus live HTTP checks of each Pages URL and
`/sitemap.xml`. This is an inventory and crawl/aggregation review, not a visual or
accessibility review.

## Estate shape

| Measure | Count |
| :--- | ---: |
| Repositories | 354 |
| Repositories with Pages | 143 |
| Served as `mgifford.github.io/<project>/` | 139 |
| Custom domains | 4 |
| Legacy Pages builds | 90 |
| Actions workflow Pages builds | 53 |
| HTTPS enforced | 137 |
| HTTPS not enforced | 6 |
| Pages status `built` | 112 |
| Pages status not returned | 27 |
| Pages status `building` | 3 |
| Pages status `errored` | 1 |

Custom domains: `diday.ca` (HTTPS enforced), and `randm.news`, `ox.ca`,
`unosw.plus` (HTTPS not enforced). `randm.news` did not resolve during the survey.

The 14 repositories deploying from `/docs` still appear at `/repo/`, not at a
root-level `/docs/<project>/` path.

## Sitemap coverage

| Measure | Count |
| :--- | ---: |
| Pages sites with a working `sitemap.xml` | 16 |
| Same-host project sitemaps | 12 |
| Custom-domain sitemaps | 3 |
| Root sitemap index | 1 |
| Sitemap 404 | 126 |
| Sitemap DNS failure | 1 |

Custom-domain sitemaps are `diday.ca`, `ox.ca` and `unosw.plus`; they must remain
outside the `mgifford.github.io` sitemap index.

The root index previously covered 7 project sitemaps. This change adds the five
verified same-host sitemaps that were missing:

- `https://mgifford.github.io/FerroEHR/sitemap.xml`
- `https://mgifford.github.io/government.github.com/sitemap.xml`
- `https://mgifford.github.io/medicare_monthly_enrollment_dashboard/sitemap.xml`
- `https://mgifford.github.io/sam_gov_md/sitemap.xml`
- `https://mgifford.github.io/wolford-or-gifsack/sitemap.xml`

The index now contains Atlas plus 12 project sitemaps.

## Central hosting model

GitHub Pages project sites are independent deployments. The root repository cannot
serve `/project/` content unless that content is copied into the root artifact,
which would duplicate independently deployed sites, create stale copies and risk
search duplication.

Do not copy child sites into root directories.

The central repository is still the right place for domain-wide discovery:

- `robots.txt` at the origin applies to the whole `mgifford.github.io` host,
  including all project paths.
- `sitemap.xml` is the domain-level sitemap index.
- `discovery/` and `projects.json` provide the catalogue of project sites.
- Root path names must not collide with project Pages paths.

## Path collisions: accepted ownership

Two project Pages URLs collide with root files:

- `https://mgifford.github.io/ACCESSIBILITY.md/`
- `https://mgifford.github.io/SUSTAINABILITY.md/`

The root repository also contains local `ACCESSIBILITY.md` and `SUSTAINABILITY.md`
contributor instructions. They are not public pages, directories or policy
statements. Live requests to the non-trailing-slash URL redirect to the child
project page:

```text
/ACCESSIBILITY.md  -> 301 -> /ACCESSIBILITY.md/
/SUSTAINABILITY.md -> 301 -> /SUSTAINABILITY.md/
```

Decision: the child project pages own those public URLs. The root repository keeps
the Markdown files as local contributor instructions but no longer includes them in
the Pages artifact or claims them as public statement URLs in `project.json`.

No other project path collides with the root public paths in the staged artifact.

## Live catalogue check

A full check of the 210 declared catalogue websites found:

- **185 live**
- **8 missing** (HTTP 404/410)
- **3 unavailable** (HTTP 403/503)
- **14 unverified** (DNS/TLS/network failures, not treated as dead)

The missing sites include `weekly-dispatch`, `bellwether`,
`accessibility-handbook`, `digital-playbook-guide-numerique`, `holmes`,
`va.gov-team`, `wai-policies-prototype` and `wai-wcag-quickref`.

The catalogue now carries a `websiteCheck` per repository. Static and interactive
cards only show a Live Site link for a confirmed 2xx response; missing/unavailable
sites are labelled with the HTTP status and link to the repository instead.
Unverified sites are labelled “Website (unverified)”.

## Recommendations

1. Keep the origin `robots.txt` permissive. It currently allows all paths and
   disallows none; this is what makes child project pages crawlable.
2. Keep the root sitemap index as the domain-level aggregator and add only
   verified same-host project sitemaps.
3. Keep custom-domain sitemaps out of the root index.
4. Resolve the `ACCESSIBILITY.md` / `SUSTAINABILITY.md` collision deliberately.
5. Add sitemaps to child repositories that lack one (126 sites); the root cannot
   manufacture a child sitemap.
6. Fix child-specific custom-domain DNS and HTTPS issues in their own repositories.
