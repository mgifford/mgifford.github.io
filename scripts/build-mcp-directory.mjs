#!/usr/bin/env node
/**
 * Build the static MCP server directory at /mcp/.
 *
 * This page is a directory only. It does not proxy, host or probe MCP servers.
 * The canonical server cards remain authoritative; the OLN endpoint is read
 * from the existing root card so the directory cannot drift from it.
 */

import { mkdir, readFile, writeFile } from "node:fs/promises";

import { escapeHtml } from "../src/render.mjs";

const SITE_URL = "https://mgifford.github.io";
const OLN_CARD = ".well-known/mcp.json";
const OCC_CARD = `${SITE_URL}/occ/.well-known/mcp.json`;
const OCC_ENDPOINT = "https://occ-mcp.mike-gifford.workers.dev/mcp";
const OUTPUT = "mcp/index.html";

const NAV = [
  ["/index.html", "Projects"],
  ["/activity.html", "Recent Activity"],
  ["/contributions.html", "My Contributions"],
  ["/workstreams.html", "Workstreams"],
  ["/reports.html", "Reports"],
  ["/discovery/", "Discovery"],
  ["/mcp/", "MCP"],
  ["https://ox.ca/", "About Mike Gifford"]
];

export function buildMcpPage({ olnEndpoint, olnCard = `${SITE_URL}/.well-known/mcp.json` }) {
  if (!/^https:\/\//.test(olnEndpoint)) throw new Error("OLN endpoint must be an HTTPS URL");

  const nav = NAV.map(
    ([href, label]) => `<li><a href="${href}"${href === "/mcp/" ? ' aria-current="page"' : ""}>${label}</a></li>`
  ).join("\n            ");

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>MCP servers on this domain | Project Atlas</title>
  <meta name="description" content="A static directory of the independent MCP servers published on mgifford.github.io, with links to their canonical server cards." />
  <link rel="canonical" href="${SITE_URL}/mcp/" />
  <meta property="og:type" content="website" />
  <meta property="og:title" content="MCP servers on this domain" />
  <meta property="og:description" content="A static directory of the independent MCP servers published on mgifford.github.io." />
  <meta property="og:url" content="${SITE_URL}/mcp/" />
  <meta name="color-scheme" content="light dark" />
  <link rel="stylesheet" href="/src/styles.css" />
<!-- Project visual identity -->
<meta property="og:site_name" content="Project Atlas">
<link rel="icon" href="https://mgifford.github.io/brand/favicon.ico" sizes="any">
<link rel="icon" href="https://mgifford.github.io/brand/favicon-96.png" type="image/png" sizes="96x96">
<link rel="icon" href="https://mgifford.github.io/brand/favicon.svg" type="image/svg+xml" sizes="any">
<link rel="apple-touch-icon" href="https://mgifford.github.io/brand/apple-touch-icon.png" sizes="180x180">
<meta property="og:image" content="https://mgifford.github.io/brand/social.png">
<meta property="og:image:type" content="image/png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="Project Atlas. Discover projects. Follow the evidence. Understand the connections.">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:image" content="https://mgifford.github.io/brand/social.png">
<meta name="twitter:image:alt" content="Project Atlas. Discover projects. Follow the evidence. Understand the connections.">
</head>
<body>
  <a class="skip-link" href="#main">Skip to main content</a>
  <header class="site-header">
    <div class="site-header__inner">
      <a class="site-brand" href="/index.html">Project Atlas <span class="site-brand__sub">by Mike Gifford</span></a>
      <nav aria-label="Main">
        <ul class="site-nav">
            ${nav}
        </ul>
      </nav>
    </div>
  </header>
  <main id="main" class="atlas-main">
    <div class="atlas-intro">
      <p class="eyebrow">Project Atlas</p>
      <h1>MCP servers on this domain</h1>
      <p class="lede">Two separate, independently governed MCP servers are published here. The canonical server cards remain authoritative.</p>
    </div>

    <section class="atlas-section" aria-labelledby="mcp-servers-heading">
      <h2 id="mcp-servers-heading">Servers</h2>
      <p>OLN and OCC are separate services. Listing them together does not imply federation, endorsement, shared governance or uptime.</p>
      <ul class="workstream-grid">
        <li class="workstream-card">
          <h3><a href="${olnCard}">OLN</a></h3>
          <p>Read-only access to approved public records, sources and relationships in the Open Learning Network.</p>
          <p><strong>Canonical card:</strong> <a href="${olnCard}">${olnCard}</a></p>
          <p><strong>Endpoint:</strong> <code>${escapeHtml(olnEndpoint)}</code></p>
          <pre class="mcp-command"><code>claude mcp add --transport http oln ${escapeHtml(olnEndpoint)}</code></pre>
        </li>
        <li class="workstream-card">
          <h3><a href="${OCC_CARD}">OCC Knowledge</a></h3>
          <p>Read-only access to the Open Care Commons discussion draft's catalogue, requirements, gaps and research data. OCC is an independent discussion draft, not an OLN component.</p>
          <p><strong>Canonical card:</strong> <a href="${OCC_CARD}">${OCC_CARD}</a></p>
          <p><strong>Endpoint:</strong> <code>${OCC_ENDPOINT}</code></p>
          <p><a href="${SITE_URL}/occ/llms.txt">OCC llms.txt</a></p>
          <pre class="mcp-command"><code>claude mcp add --transport http occ-knowledge ${OCC_ENDPOINT}</code></pre>
        </li>
      </ul>
    </section>

    <section class="atlas-section" aria-labelledby="mcp-directory-note-heading">
      <h2 id="mcp-directory-note-heading">About this directory</h2>
      <p>This page is a static directory only. It is not an MCP transport, does not proxy requests, and makes no uptime or capability claims beyond the linked canonical cards.</p>
      <p>Machine-readable directory: <a href="/.well-known/mcp-servers.json"><code>/.well-known/mcp-servers.json</code></a>. The original <a href="/.well-known/mcp.json">OLN single-server card</a> remains unchanged.</p>
    </section>
  </main>

  <footer class="site-footer">
    <p>Project Atlas is a static catalogue of public GitHub work. This directory contains no tracking, analytics or third-party scripts.</p>
    <p class="muted"><a href="/index.html">Project catalogue</a> · <a href="/discovery/">Discovery audit</a> · <a href="https://github.com/mgifford/mgifford.github.io">Source repository</a></p>
  </footer>
</body>
</html>
`;
}

export async function buildMcpDirectory() {
  const card = JSON.parse(await readFile(OLN_CARD, "utf8"));
  const endpoint = card?.transport?.url;
  if (!endpoint) throw new Error("OLN card is missing transport.url");

  await mkdir("mcp", { recursive: true });
  await writeFile(OUTPUT, buildMcpPage({ olnEndpoint: endpoint }), "utf8");
  console.log(`Wrote ${OUTPUT}.`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  buildMcpDirectory().catch((error) => {
    console.error(error.message || error);
    process.exitCode = 1;
  });
}
