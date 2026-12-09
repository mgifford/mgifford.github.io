import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { after, before, test } from "node:test";

import AxeBuilder from "@axe-core/playwright";
import { chromium, devices } from "playwright";

const ROOT_DIR = process.cwd();
const HOST = "127.0.0.1";
const MIME_TYPES = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml"
};

const scenarios = [
  {
    name: "desktop light",
    contextOptions: {
      colorScheme: "light",
      viewport: { width: 1440, height: 1100 }
    }
  },
  {
    name: "desktop dark",
    contextOptions: {
      colorScheme: "dark",
      viewport: { width: 1440, height: 1100 }
    }
  },
  {
    name: "mobile light",
    contextOptions: {
      ...devices["iPhone 13"],
      colorScheme: "light"
    }
  },
  {
    name: "mobile dark",
    contextOptions: {
      ...devices["iPhone 13"],
      colorScheme: "dark"
    }
  }
];

function buildSiteData() {
  const result = spawnSync(process.execPath, ["scripts/build-site-data.mjs"], {
    cwd: ROOT_DIR,
    encoding: "utf8"
  });

  if (result.status !== 0) {
    throw new Error(result.stderr || result.stdout || "Failed to build site data.");
  }
}

function safeFilePath(urlPath) {
  const pathname = urlPath === "/" ? "/index.html" : urlPath;
  const cleanPath = normalize(pathname)
    .replace(/^[/\\]+/, "")
    .replace(/^([.][.][/\\])+/, "");
  return join(ROOT_DIR, cleanPath);
}

function createStaticServer() {
  return createServer(async (request, response) => {
    try {
      const filePath = safeFilePath(new URL(request.url || "/", `http://${request.headers.host}`).pathname);
      const fileContents = await readFile(filePath);
      response.writeHead(200, {
        "Content-Type": MIME_TYPES[extname(filePath)] || "application/octet-stream",
        "Cache-Control": "no-store"
      });
      response.end(fileContents);
    } catch {
      response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      response.end("Not found");
    }
  });
}

function formatViolations(violations) {
  return violations
    .map((violation) => {
      const nodes = violation.nodes
        .map((node) => `${node.target.join(", ")}: ${node.failureSummary || "No summary provided."}`)
        .join("\n");

      return `${violation.id} (${violation.impact || "unknown"})\n${violation.help}\n${nodes}`;
    })
    .join("\n\n");
}

buildSiteData();

const server = createStaticServer();
let baseUrl = "";

before(async () => {
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, HOST, () => {
      server.off("error", reject);
      const address = server.address();
      baseUrl = `http://${HOST}:${address.port}`;
      resolve();
    });
  });
});

after(async () => {
  await new Promise((resolve, reject) => {
    server.close((error) => {
      if (error) {
        reject(error);
        return;
      }

      resolve();
    });
  });
});

for (const scenario of scenarios) {
  test(`axe scan passes in ${scenario.name}`, async () => {
    const browser = await chromium.launch();
    const context = await browser.newContext(scenario.contextOptions);
    const page = await context.newPage();

    try {
      await page.goto(baseUrl, { waitUntil: "networkidle" });
      await page.waitForSelector("#repo-grid .card");

      const results = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
        .analyze();

      assert.equal(
        results.violations.length,
        0,
        `Axe violations found for ${scenario.name}:\n\n${formatViolations(results.violations)}`
      );
    } finally {
      await context.close();
      await browser.close();
    }
  });
}

// The activity views are scanned in light and dark mode after the enhancement
// script has run. resultTypes limits axe's work on these larger pages.
const atlasPages = ["activity.html", "contributions.html", "workstreams.html", "reports.html"];

for (const pageName of atlasPages) {
  for (const colorScheme of ["light", "dark"]) {
    test(`axe scan passes for ${pageName} (${colorScheme})`, async () => {
      const browser = await chromium.launch();
      const context = await browser.newContext({
        colorScheme,
        viewport: { width: 1280, height: 900 }
      });
      const page = await context.newPage();

      try {
        await page.goto(`${baseUrl}/${pageName}`, { waitUntil: "domcontentloaded" });
        if (pageName === "activity.html" || pageName === "contributions.html") {
          await page.waitForFunction(() => document.documentElement.classList.contains("atlas-js"));
        }

        const results = await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
          .analyze({ resultTypes: ["violations"] });

        assert.equal(
          results.violations.length,
          0,
          `Axe violations found for ${pageName} (${colorScheme}):\n\n${formatViolations(results.violations)}`
        );
      } finally {
        await context.close();
        await browser.close();
      }
    });
  }
}

// ---------------------------------------------------------------------------
// Reflow and display preferences
// ---------------------------------------------------------------------------

const reflowPages = ["index.html", "activity.html", "contributions.html", "workstreams.html", "reports.html"];

const TEXT_SPACING_OVERRIDE = `* {
  line-height: 1.5 !important;
  letter-spacing: 0.12em !important;
  word-spacing: 0.16em !important;
}
p {
  margin-block-end: 2em !important;
}`;

async function documentWidth(page) {
  return page.evaluate(() => ({
    document: document.documentElement.scrollWidth,
    body: document.body.scrollWidth,
    viewport: window.innerWidth
  }));
}

test("every page reflows at 320 CSS pixels, including with text-spacing overrides", async () => {
  const browser = await chromium.launch();

  try {
    for (const pageName of reflowPages) {
      const context = await browser.newContext({
        colorScheme: "light",
        viewport: { width: 320, height: 800 }
      });
      const page = await context.newPage();

      try {
        await page.goto(`${baseUrl}/${pageName}`, { waitUntil: "networkidle" });
        if (pageName === "index.html") {
          await page.waitForSelector("#repo-grid .card");
        } else {
          await page.waitForTimeout(250);
        }

        const initial = await documentWidth(page);
        assert.ok(
          initial.document <= initial.viewport,
          `${pageName} scrolls horizontally at 320px: ${JSON.stringify(initial)}`
        );

        await page.addStyleTag({ content: TEXT_SPACING_OVERRIDE });
        await page.waitForTimeout(250);

        const spaced = await documentWidth(page);
        assert.ok(
          spaced.document <= spaced.viewport,
          `${pageName} scrolls horizontally at 320px with text-spacing overrides: ${JSON.stringify(spaced)}`
        );
      } finally {
        await context.close();
      }
    }
  } finally {
    await browser.close();
  }
});

function readPreferences(page) {
  return page.evaluate(() => {
    let stored = null;

    try {
      stored = window.localStorage.getItem("mgiffordRepoCatalogTheme");
    } catch {
      stored = "unavailable";
    }

    return {
      theme: document.documentElement.getAttribute("data-theme"),
      colorScheme: getComputedStyle(document.documentElement).colorScheme,
      stored,
      selected: document.querySelector('input[name="theme"]:checked')?.value ?? null
    };
  });
}

test("display preferences default to System and persist an explicit choice on the device", async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({ colorScheme: "light", viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();

  try {
    await page.goto(baseUrl, { waitUntil: "networkidle" });
    await page.waitForSelector("#display-preferences:not([hidden])");

    assert.deepEqual(await readPreferences(page), {
      theme: null,
      colorScheme: "light dark",
      stored: null,
      selected: "system"
    });

    await page.click("#display-preferences summary");
    await page.check('input[name="theme"][value="dark"]');

    assert.deepEqual(await readPreferences(page), {
      theme: "dark",
      colorScheme: "dark",
      stored: "dark",
      selected: "dark"
    });

    await page.reload({ waitUntil: "networkidle" });

    assert.deepEqual(await readPreferences(page), {
      theme: "dark",
      colorScheme: "dark",
      stored: "dark",
      selected: "dark"
    });

    await page.click("#display-preferences summary");
    await page.check('input[name="theme"][value="system"]');

    assert.deepEqual(await readPreferences(page), {
      theme: null,
      colorScheme: "light dark",
      stored: null,
      selected: "system"
    });
  } finally {
    await context.close();
    await browser.close();
  }
});

test("an explicit theme still applies when storage is unavailable", async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({ colorScheme: "light", viewport: { width: 1280, height: 900 } });

  await context.addInitScript(() => {
    Object.defineProperty(window, "localStorage", {
      get() {
        throw new DOMException("Storage is not available.", "SecurityError");
      }
    });
  });

  const page = await context.newPage();
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));

  try {
    await page.goto(baseUrl, { waitUntil: "networkidle" });
    await page.waitForSelector("#display-preferences:not([hidden])");
    await page.click("#display-preferences summary");
    await page.check('input[name="theme"][value="dark"]');

    const state = await page.evaluate(() => ({
      theme: document.documentElement.getAttribute("data-theme"),
      colorScheme: getComputedStyle(document.documentElement).colorScheme,
      status: document.querySelector("[data-display-preferences-status]").textContent
    }));

    assert.equal(state.theme, "dark");
    assert.equal(state.colorScheme, "dark");
    assert.match(state.status, /could not be saved/i);
    assert.deepEqual(pageErrors, []);
  } finally {
    await context.close();
    await browser.close();
  }
});

test("without JavaScript the page follows the OS preference and hides the preference controls", async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({
    colorScheme: "dark",
    javaScriptEnabled: false,
    viewport: { width: 1280, height: 900 }
  });
  const page = await context.newPage();

  try {
    await page.goto(baseUrl, { waitUntil: "domcontentloaded" });

    const state = await page.evaluate(() => {
      const background = getComputedStyle(document.body).backgroundColor;
      const channels = background.match(/\d+/g)?.map(Number) ?? [255, 255, 255];

      return {
        display: getComputedStyle(document.querySelector("[data-display-preferences]")).display,
        theme: document.documentElement.getAttribute("data-theme"),
        backgroundIsDark: channels.slice(0, 3).every((value) => value < 80)
      };
    });

    assert.equal(state.display, "none");
    assert.equal(state.theme, null);
    assert.equal(state.backgroundIsDark, true);
  } finally {
    await context.close();
    await browser.close();
  }
});

test("activity pages follow a live OS colour-scheme change while the theme is System", async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({ colorScheme: "light", viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();

  try {
    await page.goto(`${baseUrl}/activity.html`, { waitUntil: "networkidle" });
    await page.waitForSelector("#display-preferences:not([hidden])");

    const before = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    await page.emulateMedia({ colorScheme: "dark" });
    await page.waitForTimeout(250);
    const after = await page.evaluate(() => ({
      background: getComputedStyle(document.body).backgroundColor,
      theme: document.documentElement.getAttribute("data-theme")
    }));

    assert.equal(after.theme, null);
    assert.notEqual(after.background, before);
  } finally {
    await context.close();
    await browser.close();
  }
});
