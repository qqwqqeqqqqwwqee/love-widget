# Private Widget Synchronization Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship an account-bound, shared relationship widget with a short per-partner invitation and no promotional shell.

**Architecture:** GitHub Pages serves existing static modules. Firebase Authentication provides verified email/password identity; Firestore transactions and rules enforce single pair membership, one partner and private live widget snapshots. The editor keeps a preview until its optimistic revision is saved.

**Tech Stack:** HTML/CSS, native JS modules, pinned Firebase Web SDK, Firestore Rules, Node test runner, Firebase Local Emulator Suite.

**Spec:** `docs/superpowers/specs/2026-12-11-private-widget-design.md`

## Global Constraints

- Russian UI; no “Вместе” brand, promotional intro or default cover illustration.
- Two verified accounts per widget; author writes, partner reads. An invitation alone must not expose photos, start time or settings.
- Site remains deployable without a frontend build. Firebase Spark, no chargeable backend services or Cloud Storage. No secrets in repo.
- Preserve existing date/duration arithmetic, and import existing settings by explicit action. Whole UTF-8 widget payload ≤720,000 bytes.
- Work inline in the standalone, non-Git `love-widget` directory; record verification evidence instead of commits.

## Review Focus

1. Logged-out, unverified and unrelated users cannot fetch data (Task 1 rules tests).
2. Used or rotated invitations and simultaneous joins cannot add a third account (Task 1 emulator tests).
3. Concurrent edits preserve the latest committed revision and the author's unsaved preview (Tasks 1, 2).
4. Bad/old links and stored photos do not leak private data or silently lose settings (Tasks 1, 2).
5. Sign-out, refresh, and a 320 px wide mobile viewport work along the normal entry path (Task 2).

### Task 1: Account and pair state with server-enforced access

**Files:** `src/firebase-config.mjs`, `src/sync.mjs`, `src/cloud.mjs`, `firestore.rules`, `firebase.json`, `tests/sync.test.mjs`, `tests/firebase.test.mjs`.

**Contract:** `/members/{uid}` `{pairId}`; `/pairs/{ownerUid}` `{owner,partner,invite}`; `/pairs/{ownerUid}/data/widget` `{payload,revision}`; `/invites/{token}` `{pairId,email}`. `{partner,invite}` are null when empty. `cloud.mjs` exposes auth observer/actions, own membership lookup, `createPair(uid,widget)`, `issueInvite(pairId,email)`, `revokeInvite(pairId)`, `getInvite(code)`, `joinPair(uid,code)`, `watchPair(pairId,next,error)`, `watchWidget(pairId,next,error)`, `saveWidget(pairId,widget,expectedRevision)`.

- [x] **Write red tests:** `inviteHref('https://x.github.io/widget/?unused=1#v1.data', code)` retains the repo path and exposes only `i`; `email` trims and normalizes; oversized/malformed backups fail; `backendSettings()` ignores `emulator=1` on public domains. Emulator tests require denials for outsider reads/writes, a wrong email, an unverified user, and an attempted second member; assert a correctly verified pair can create, accept exactly once, observe, and save without bypassing rules.
- [x] **Run red:** `node --test tests/sync.test.mjs`; run the emulator-backed suite against default-deny rules to see the first legitimate transaction denied.
- [x] **Implement rules and cloud APIs:** atomic membership+pair+first widget; active invite rotation and consumption via transactions and `getAfter` checks; verified email comparison; separate reader and owner write permissions; optimistic version comparison. Use `onSnapshot` only for the active pair; use a versioned JSON backup.
- [x] **Run green:** unit and Auth/Firestore emulator tests exercise denied and allowed storage paths, including simultaneous accept and owner-only save.

### Task 2: Private flow, mobile screen and GitHub Pages setup

**Files:** `index.html`, `styles.css`, `src/app.mjs`, `src/editor.mjs`, `src/view.mjs`, `src/widget.mjs`, `src/photos.mjs`, `README.md`.

**Consumes:** `cloud.mjs`, helper contracts and versioned payload from Task 1; the existing time, styling, photo and legacy decoder modules.

- [x] **Record red in browser:** baseline public entry has its brand and no email registration; new entry should start with `#auth-form` and hide the widget until a verified account opens or joins a pair.
- [x] **Implement UI:** sign-in, registration, email verification, reset; create or import; invitation dialog and consent screen; owner editor with explicit save and preview, backed by watches. Clear private rendered state on sign-out. Backup controls belong in the editor. No runtime share-URL compression for photos.
- [x] **Refine visuals:** a single widget, small control bar, no promotional header, mobile settings screen and visible preview return. Use actual selected images and persist cover position. Check 320/360 px and dark theme.
- [x] **Document production setup and emulator test:** Firebase web config and authorized domains, email/password, Firestore production rules, unchanged Pages repo path; public project setup and emulator are clearly distinct.
- [x] **Run green:** two real emulator Auth browser sessions with different accounts; verify sign-up/login/email validation, short invite, no signed-out data, live update and image, reopening/reload, rejection of third account.
- [x] **Review** the entire change and rerun the complete suite. The fix pass covered guarded and staged legacy import, strict backup validation, and consistent UTF-8 limits. All 32 tests passed with the emulator.
