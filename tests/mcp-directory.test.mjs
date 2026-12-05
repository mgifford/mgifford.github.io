import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const OLN_CARD = ".well-known/mcp.json";
const DIRECTORY = ".well-known/mcp-servers.json";
const OCC_CARD = "https://mgifford.github.io/occ/.well-known/mcp.json";
const OCC_ENDPOINT = "https://occ-mcp.mike-gifford.workers.dev/mcp";

test("the original OLN single-server card is unchanged in shape", async () => {
  const card = JSON.parse(await readFile(OLN_CARD, "utf8"));
  assert.equal(card.name, "oln-mcp");
  assert.equal(card.transport.url, "https://oln-mcp.mike-gifford.workers.dev/mcp");
  assert.ok(Array.isArray(card.tools));
  assert.ok(!("servers" in card), "the root card must not become a multi-server directory");
});

test("the MCP directory JSON points at both authoritative cards", async () => {
  const directory = JSON.parse(await readFile(DIRECTORY, "utf8"));
  assert.match(directory.note, /not an MCP transport/i);
  assert.equal(directory.servers.length, 2);
  assert.deepEqual(directory.servers[0], {
    name: "OLN",
    card: "https://mgifford.github.io/.well-known/mcp.json",
    endpoint: "https://oln-mcp.mike-gifford.workers.dev/mcp"
  });
  assert.deepEqual(directory.servers[1], {
    name: "OCC Knowledge",
    card: OCC_CARD,
    endpoint: OCC_ENDPOINT
  });
});

test("the static directory page names both servers and their endpoints", async () => {
  const html = await readFile("mcp/index.html", "utf8");
  assert.match(html, /<title>MCP servers on this domain/);
  assert.match(html, /<h1>MCP servers on this domain<\/h1>/);
  assert.match(html, /https:\/\/mgifford\.github\.io\/\.well-known\/mcp\.json/);
  assert.match(html, new RegExp(OCC_CARD.replace(/\./g, "\\.")));
  assert.match(html, /https:\/\/oln-mcp\.mike-gifford\.workers\.dev\/mcp/);
  assert.match(html, new RegExp(OCC_ENDPOINT.replace(/\./g, "\\.")));
  assert.match(html, /claude mcp add --transport http oln /);
  assert.match(html, /claude mcp add --transport http occ-knowledge /);
  assert.match(html, /https:\/\/mgifford\.github\.io\/occ\/llms\.txt/);
  assert.match(html, /independent discussion draft, not an OLN component/);
  assert.match(html, /not an MCP transport/);
  assert.match(html, /does not imply federation, endorsement, shared governance or uptime/);
});

test("the directory page has no analytics, tracking or third-party scripts", async () => {
  const html = await readFile("mcp/index.html", "utf8");
  assert.doesNotMatch(html, /<script\b/i);
  assert.doesNotMatch(html, /google-analytics|googletagmanager|plausible|matomo|segment\.io/i);
  assert.doesNotMatch(html, /https:\/\/[^"']+\.js(?=["'])/i);
});

test("llms.txt and the sitemap advertise the directory and both cards", async () => {
  const llms = await readFile("llms.txt", "utf8");
  const sitemap = await readFile("atlas-sitemap.xml", "utf8");

  assert.match(llms, /## MCP servers/);
  assert.match(llms, /https:\/\/mgifford\.github\.io\/\.well-known\/mcp\.json/);
  assert.match(llms, new RegExp(OCC_CARD.replace(/\./g, "\\.")));
  assert.match(llms, /https:\/\/oln-mcp\.mike-gifford\.workers\.dev\/mcp/);
  assert.match(llms, new RegExp(OCC_ENDPOINT.replace(/\./g, "\\.")));
  assert.match(llms, /independent discussion draft/);
  assert.ok(sitemap.includes("<loc>https://mgifford.github.io/mcp/</loc>"));
});
