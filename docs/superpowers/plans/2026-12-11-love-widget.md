# Love Widget Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a customizable, mobile-friendly relationship timer with links that preserve the shared widget and keep counting in real time.

**Architecture:** Browser modules separate calendar arithmetic, widget data, image preparation, link encoding, rendering and editor behavior. The editor keeps its draft locally; share links embed immutable versioned snapshots and relative asset paths work from a GitHub Pages project URL.

**Tech Stack:** HTML, CSS, native JavaScript modules, Canvas, localStorage, Node's built-in test runner for development.

**Spec:** `docs/superpowers/specs/2026-12-11-love-widget-design.md`

## Global Constraints

- Static HTML, CSS and JavaScript without a required build, accounts or external runtime dependencies.
- Russian UI. Mobile opens on the widget; the editor gives an immediate preview.
- Shared links retain the original styling and start counting from the author's saved instant. Reading them does not overwrite a local draft.
- Preserve the deploying repository path; links work as long as GitHub Pages stays at that URL.
- Use inline execution in the dedicated `love-widget` directory. This workspace has no Git repository, so track each delivered stage below rather than creating commits.

## Review Focus

1. Feb 29 anniversaries and short months clamp calendar dates without counting an extra month or skipping a year (Task 1).
2. A DST gap is invalid date input; one calendar day can be shorter than 24 elapsed hours (Task 1).
3. A recipient already has a local widget, or storage is blocked: simply reading a link never replaces that draft (Tasks 2, 3).
4. Truncated or oversized links recover to the site; the repo path and Cyrillic survive round trips (Task 2).
5. Three camera photos and very long names do not make mobile overflow or silently drop pictures from links (Task 3).

---

### Task 1: Relationship time and anniversaries

**Files:** `src/time.mjs`, `tests/time.test.mjs`.

**Produces:** `startFromDate(date: string, time: string, zone: string, now: number): number`, `startFromDuration({days, hours, minutes}, now: number): number`, `dateFields(start: number, zone: string): {date, time}`, `elapsed(start: number, now: number, zone: string): {years, months, days, hours, minutes, calendarSeconds, seconds, totalDays, dayHours, dayMinutes}`, and `anniversary(start: number, now: number, zone: string): {next, progress, daysUntil, today}`. Numeric results are milliseconds or integer counts except progress (`0–1`); invalid input throws a Russian `RangeError`.

- [x] **Write tests** with explicit UTC and DST cases:
  ```js
  const now = Date.UTC(2025, 2, 1, 12);
  assert.equal(startFromDuration({days: 5, hours: 3, minutes: 2}, now), now - 442_920_000);
  assert.throws(() => startFromDate('2025-02-29', '', 'UTC', now), RangeError);
  assert.throws(() => startFromDate('2024-03-10', '02:10', 'America/New_York', now), RangeError);
  assert.equal(elapsed(Date.UTC(2024, 0, 31, 12), Date.UTC(2024, 2, 1, 12), 'UTC').days, 1);
  assert.equal(anniversary(Date.UTC(2024, 1, 29), Date.UTC(2025, 0, 1), 'UTC').next, Date.UTC(2025, 1, 28));
  ```
  Pin future dates, negative duration, a spring DST calendar day and rendering from another time zone in the same suite.
- [x] **Run red:** `node --test tests/time.test.mjs` reports the missing module.
- [x] **Implement the exports** using numeric timestamps for elapsed time and `Intl.DateTimeFormat` in the author's IANA zone for calendar math. Clamp the original day when shifting months; advance calendar days across DST and choose the first instant for repeated wall times.
- [x] **Run green:** `node --test tests/time.test.mjs` exits 0 with all assertions passing.

### Task 2: Drafts and permanent links

**Files:** `src/widget.mjs`, `src/share.mjs`, `tests/widget.test.mjs`, `tests/share.test.mjs`.

**Consumes:** `dateFields` is used by the editor in Task 3; widget data retains the instant and zone for all time functions.

**Produces:** `createWidget(): Widget`, `normalizeWidget(input): Widget`, `loadWidget(storage): Widget | null`, `saveWidget(storage, widget): boolean`, `THEMES`, `PHOTO_KEYS`, `buildShareUrl(widget, href: string): string`, `readShare(hash: string): Widget | null`, and `MAX_SHARE_LENGTH = 4000`.

`Widget` fields are `start: number | null`, `zone`, `names: [string, string]`, `title`, `note`, `photos: {first, second, cover}`, `theme`, `colors: {background, surface, ink, accent}`, `font`, `shape`, `density`, `format: 'calendar' | 'days'`, `clock: 'none' | 'minutes' | 'seconds'`, and `blocks: {avatars, anniversary, cover, note}`. A photo is empty, an HTTPS URL, a bounded JPEG/WebP data URL, or `@demo` for the bundled cover.

- [x] **Write tests** with a memory storage and fixed sample widgets:
  ```js
  assert.equal(saveWidget({setItem() { throw Error('quota'); }}, widget), false);
  assert.equal(loadWidget({getItem() { throw Error('blocked'); }}), null);
  const url = new URL(buildShareUrl(widget, 'https://example.github.io/love-widget/?a=1'));
  assert.equal(url.pathname, '/love-widget/');
  assert.deepEqual(readShare(url.hash), widget);
  assert.throws(() => readShare(url.hash.slice(0, -1)));
  assert.throws(() => readShare('#v1.' + 'a'.repeat(5000)));
  ```
  Pin norm limits, HTTPS-only remote photos, invalid saved JSON, invalid share versions, and an old link retaining Cyrillic names after writing a new draft.
- [x] **Run red:** `node --test tests/widget.test.mjs tests/share.test.mjs` reports the missing modules.
- [x] **Implement widget data** with allowlisted presets, bounds on text/colors/photos, non-throwing local read/write, and fresh nested settings from `createWidget()`.
- [x] **Implement share data** with UTF-8 base64url metadata, separate photo payloads, a checksum and `#v1.`. Validate bounds and version before decoding; use the same URL path without query or previous hash.
- [x] **Run green:** `node --test` passes all suites.

### Task 3: Editor, viewer and sending actual photos

**Files:** `index.html`, `styles.css`, `src/view.mjs`, `src/app.mjs`, `src/photos.mjs`, `assets/` (bundled demo illustration or photo and icon), `README.md`.

**Consumes:** Settings and share APIs from Task 2 and calendar exports from Task 1.

**Produces:** `optimizeUpload(file: File, kind: 'first' | 'second' | 'cover'): Promise<string>`, `prepareShare(widget: Widget, href: string, included: string[]): Promise<string>`, `renderWidget(widget: Widget): void` and `updateClock(widget: Widget, now: number): void`, called by `src/app.mjs` on the main `index.html` entry.

- [x] **Record browser checks** for the entry point: 360 px layout has no horizontal scroll; a preset and both start modes update preview; a configured seconds clock advances; after real photo upload use `await img.decode()` in the shared view; open a generated link with a different local draft; edit the original and reopen the old link. Use a GitHub Pages-like `/love-widget/` path and test a deliberately truncated link.
- [x] **Run red** by opening the entry point before adding the page; verify the layout and controls are absent.
- [x] **Implement preview and editor markup** with mobile-first CSS, native labelled controls, editor tabs for «Мы», «Стиль», «Блоки», two avatar slots, an optional cover, decor and a share dialog. Use a demo card until the user supplies a start; choose the rose theme and offer a turquoise preset.
- [x] **Implement photos** with bounded local Canvas exports, a ≤4000-character shared URL, and a clear failure message when the chosen pictures cannot fit. The creator can deselect pictures in the share dialog. Keep the original draft separate.
- [x] **Implement rendering** with safe text, Russian declension, image error fallbacks, conditional blocks and isolated live text/progress updates. Drive the clock from `Date.now()` and refresh immediately when a tab returns.
- [x] **Wire the editor** for autosave, exact duration, date validation, local/shared navigation, immediate theme preview, read-only shared view plus explicit editing of a copy, and share/copy/manual fallback.
- [x] **Write the README** with a local preview command, verification command, GitHub Pages `Settings → Pages → Deploy from a branch → / (root)`, and what an immutable photo link contains.
- [x] **Run green** in the browser and repeat the unit suite. Confirm keyboard control, image fallback, long labels, and the original shared link after editing.
- [x] **Review** the complete deliverable against the spec before delivery. Reproduced and corrected partial time input, uneven image budgets, and calendar jumps; confirmed the fix pass with Chromium and 20 unit tests.
