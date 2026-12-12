# Contributing to `mgifford/mgifford.github.io`

Welcome! Thank you for taking the time to contribute to **`mgifford/mgifford.github.io`**, the GitHub Pages site and repository catalog/hub maintained by Mike Gifford. Whether you are fixing a typo, improving documentation, enhancing accessibility, refining frontend styling, or suggesting a new feature, your contributions are genuinely valued.

This guide is structured to be clear, welcoming, and practical for first-time and returning contributors, drawing inspiration from collaborative documentation practices like [The Good Docs Project](https://thegooddocsproject.dev/) and accessibility-first open source workflows.

---

## Welcoming Contributors with Disabilities

People with disabilities are essential voices and valuable contributors in open source—especially in projects focused on web accessibility, digital public infrastructure, and open standards. We actively welcome contributors who use assistive technologies, screen readers, voice input, switch devices, keyboard-only navigation, custom stylesheets, or high-contrast/low-motion settings.

* **Accessible Workflows:** You do not have to use a specific IDE or command-line setup if another workflow works better for you—editing directly via the GitHub web interface, using accessible text editors, or pairing with an assistive coding workflow is completely fine.
* **Clear Communication:** If any step in this guide, an issue, or a pull request creates a barrier for you, please let us know in a GitHub Issue or discussion so we can make it more accessible and support your contribution.
* **Accessibility Standards:** We aim to keep this repository and its published pages aligned with **WCAG 2.2 AA** (and strive for practical **Level AAA** improvements where appropriate), alongside `ACCESSIBILITY.md` and `SUSTAINABILITY.md` conventions where applicable.

---

## Table of Contents

1. [How to Set Up the Development Environment](#how-to-set-up-the-development-environment)
2. [Coding Standards and Style Guidelines](#coding-standards-and-style-guidelines)
3. [How to Report Bugs and Request Features](#how-to-report-bugs-and-request-features)
4. [How to Submit Changes (Pull Request Process)](#how-to-submit-changes-pull-request-process)
5. [Testing Requirements](#testing-requirements)
6. [Code Review Process](#code-review-process)
7. [Community Guidelines and Communication Channels](#community-guidelines-and-communication-channels)

---

## How to Set Up the Development Environment

Because `mgifford/mgifford.github.io` is a **GitHub Pages** site built around static web technologies (such as HTML, CSS, JavaScript, Markdown, and/or static site/build scripts depending on the active branch/layout), getting started locally is straightforward.

### Prerequisites

* A [GitHub](https://github.com/) account.
* [Git](https://git-scm.com/) installed on your machine.
* A modern web browser (such as Firefox, Chrome, Edge, or Safari) for local previewing and testing.
* *(Optional)* [Node.js](https://nodejs.org/) and `npm` if the repository includes linting, formatting, link-checking, or build/test scripts in `package.json`.

### Step-by-Step Local Setup

1. **Fork the repository** on GitHub to your own account (`https://github.com/mgifford/mgifford.github.io`).
2. **Clone your fork** locally:
   ```bash
   git clone https://github.com/<your-username>/mgifford.github.io.git
   cd mgifford.github.io
   ```
3. **Add the upstream remote** so you can stay synced with `mgifford/mgifford.github.io`:
   ```bash
   git remote add upstream https://github.com/mgifford/mgifford.github.io.git
   git fetch upstream
   ```
4. **Create a feature or fix branch** from the default branch (usually `main`):
   ```bash
   git checkout -b fix/improve-catalog-accessibility
   ```
5. **Install dependencies (if applicable):** If a `package.json` file is present in the branch you are working on, install dependencies:
   ```bash
   npm install
   ```
6. **Preview the site locally:**
   * For static HTML/CSS/JS files, serve the directory locally using a simple HTTP server (avoid relying solely on `file://` URLs if scripts or relative paths expect a server), for example:
     ```bash
     npx --yes serve .
     ```
     or:
     ```bash
     python3 -m http.server 8080
     ```
   * Open `http://localhost:8080` (or the port shown in your terminal) in your browser.

---

## Coding Standards and Style Guidelines

Consistent, clean, and accessible code makes maintenance easier for everyone.

### General & Semantic Web Principles

* **Semantic HTML First:** Use native HTML elements (`<header>`, `<nav>`, `<main>`, `<section>`, `<article>`, `<footer>`, `<button>`, `<a>`, `<label>`) for their intended purpose rather than building interactive controls out of `<div>` or `<span>` elements.
* **Progressive Enhancement & Sustainability:** Keep pages lightweight, resilient, and fast-loading. Avoid unnecessary bloat, heavy external dependencies, or auto-playing media.
* **Explicit Data & Transparency:** When displaying repository metadata, counts, dates, or status indicators, ensure the underlying data is accurate, clearly labeled, and does not expose private tokens or secrets in client-side code.

### Accessibility (a11y) Standards

* **Keyboard Navigation:** Every interactive element must be reachable and operable via keyboard (`Tab`, `Shift+Tab`, `Enter`, `Space`, and arrow keys where appropriate) with clear, visible focus indicators.
* **Color Contrast & Themes:** Ensure text and UI components meet WCAG 2.2 AA contrast ratios across light, dark, or user-customized modes. Respect `prefers-reduced-motion` and `prefers-color-scheme`.
* **Images, Icons & Headings:** Provide meaningful alternative text (`alt`) for informative images, mark purely decorative icons/images with `aria-hidden="true"`, and maintain a logical heading hierarchy (`<h1>` through `<h6>`) without skipping levels for visual styling.

### CSS, JavaScript & Markdown

* **CSS:** Prefer clean, modular CSS with custom properties (variables) and responsive layouts that work without horizontal overflow across viewports and zoom levels (including up to 200%–400% zoom).
* **JavaScript:** Write clear, readable JavaScript without console errors. Handle empty, loading, and error states gracefully so assistive technologies and users receive clear feedback (including live regions where helpful).
* **Markdown & Documentation:** Use clear headings, concise paragraphs, descriptive link text (avoiding vague links like "click here" or "read more"), fenced code blocks with language identifiers, and valid Markdown syntax.
* **AI & Automated Assistance:** If you use AI tools or coding assistants to help draft code or documentation, review every line carefully for accuracy, security, and accessibility—you are responsible for everything in your pull request.

---

## How to Report Bugs and Request Features

Your feedback helps shape the project even if you never write a line of code.

### Before Opening an Issue

* **Search existing issues** first to see if the bug or idea has already been reported or discussed.
* **Check repository context** (such as `README.md`, `ACCESSIBILITY.md`, or `SUSTAINABILITY.md`) to see if a behavior is intentional or part of an ongoing plan.

### Reporting a Bug

Open a new issue on GitHub and include as much of the following context as practical:

* **Clear summary:** A concise title describing what went wrong.
* **Steps to reproduce:** Exact steps to trigger the issue.
* **Expected vs. actual behavior:** What you expected to happen versus what actually happened.
* **Environment & assistive tech details:** Browser name/version, operating system, screen size/zoom level, and any assistive technology (e.g., NVDA, JAWS, VoiceOver, Dragon, keyboard-only) used.
* **Evidence:** Console errors, screenshots with alt text/descriptions, or relevant URLs/repository entries.

### Requesting a Feature or Improvement

Open a new issue describing:

* **The problem or use case:** Who benefits and what need or barrier this addresses.
* **Proposed solution:** How you envision the feature or improvement working.
* **Accessibility & sustainability considerations:** How it affects keyboard users, screen reader users, mobile/low-bandwidth users, or data freshness.

---

## How to Submit Changes (Pull Request Process)

1. **Keep changes focused:** Group related changes into a single pull request rather than mixing unrelated refactors, formatting sweeps, and feature work.
2. **Commit with clear messages:** Write descriptive commit messages in the imperative mood (for example, `Add keyboard support for category filter buttons` or `Fix broken link in documentation`).
3. **Sync with `upstream`:** Before opening or finalizing your PR, pull recent changes from `upstream/main` into your branch and resolve any conflicts:
   ```bash
   git fetch upstream
   git rebase upstream/main
   ```
   *(If you prefer merge commits over rebasing, `git merge upstream/main` is also fine—just make sure the branch history is clean and easy to review.)*
4. **Open a Pull Request** against `mgifford/mgifford.github.io`:
   * Provide a clear title and summary explaining **what** changed and **why**.
   * Link any related issue numbers (for example, `Closes #123` or `Related to #45`).
   * Note any manual or automated accessibility and browser checks you performed.
   * Keep the PR open for discussion and be ready to iterate if feedback is shared.

---

## Testing Requirements

Before marking a pull request ready for review, please verify your changes locally:

* **Visual & Layout Check:** Inspect the rendered site in a browser across desktop and narrow/mobile viewports, and test browser text/page zoom (such as 200%).
* **Keyboard & Assistive Tech Check:** Tab through interactive controls, verify focus visibility, and—if possible—spot-check with a screen reader (such as NVDA, VoiceOver, or Orca).
* **Accessibility & Quality Checks:** Run any automated linters, formatters, link checkers, or accessibility audit tools configured in the repository (or available in your workflow):
  ```bash
  # Run project scripts if defined in package.json, for example:
  npm test
  npm run lint
  ```
* **No Broken Links or Console Errors:** Confirm there are no uncaught JavaScript errors, broken relative paths, or broken external links introduced by your changes.

---

## Code Review Process

Code review is a collaborative conversation aimed at quality, clarity, and inclusion—not a gatekeeping hurdle.

* **What reviewers look for:**
  * Accuracy, clarity, and alignment with the issue or goal.
  * Accessibility conformance, semantic structure, and keyboard/screen-reader usability.
  * Code maintainability, simplicity, and absence of unintended side effects or security/privacy issues.
* **Timelines & expectations:** Because this is an open source project maintained alongside other work, reviews may take a few days or longer. Feel free to add a friendly note if a PR has been waiting a while.
* **Responding to feedback:** Address review comments thoughtfully. Ask questions if a suggestion is unclear, and push follow-up commits to your branch as you refine the change. Once approved and checks pass, a maintainer will merge the pull request.

---

## Community Guidelines and Communication Channels

* **Code of Conduct:** We expect all participants—contributors, commenters, and maintainers—to treat one another with respect, empathy, and good faith. Harassment, discrimination, or ableism of any kind is not acceptable. Please follow the repository's Code of Conduct (or standard open source codes of conduct such as the [Contributor Covenant](https://www.contributor-covenant.org/)) in all interactions.
* **Where to communicate:**
  * **GitHub Issues:** Best for bug reports, feature requests, accessibility feedback, and questions tied to a specific change or page.
  * **GitHub Pull Requests:** Best for technical discussion, implementation details, and code review on proposed changes.
  * **Repository Discussions / Profiles:** Check the `mgifford/mgifford.github.io` repository and linked project pages on GitHub for any active discussion threads or related projects.

Thank you again for helping keep `mgifford/mgifford.github.io` welcoming, accurate, and accessible to everyone!
