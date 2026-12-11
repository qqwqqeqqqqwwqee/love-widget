# Username and Password Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Require only a chosen login and password for registration, sign-in, and accepting a short partner invitation.

**Architecture:** Firebase Auth handles credentials using a deterministic address in a reserved `.invalid` namespace. Firestore continues checking the account UID, recipient identity, and two-member limit. Established accounts keep their UID and can still sign in with their previous identifier.

**Tech Stack:** Firebase Auth, Firestore Rules, native JS modules, GitHub Pages, Node tests and Firebase emulators.

**Spec:** `docs/superpowers/specs/2026-12-11-private-widget-design.md` (username section).

## Global Constraints

- No email entry, delivery or verification for new accounts. Choose a case-insensitive login of 3–24 Latin letters, digits, underscores or hyphens, starting with a letter or digit. Existing Firebase password minimum is 10.
- Keep the existing login-compatible verified accounts, pair and invite records, short URL, and real-time synchronization. Keep the same Firebase Spark project and Pages address.
- No migration that deletes or changes anyone's existing account or widget. Apply backward-compatible rules before publishing the new frontend.

## Review Focus

1. Case, whitespace, forbidden delimiters, and length must not create duplicate accounts.
2. Only password accounts in the exact reserved namespace can use the username exception; other unverified accounts remain denied.
3. Possession of an invite alone cannot disclose the widget. The wrong login cannot consume it.
4. Previous verified account IDs and invitations remain readable to their owners; a third account still cannot join.
5. Live HTML and Firebase rules must be updated together and tested at the existing public URL.

### Task 1: Identity and rules

**Files:** `src/sync.mjs`, `firestore.rules`, `tests/sync.test.mjs`, `tests/firebase.test.mjs`.

- [x] Add RED tests: `loginAddress(' Test_User ') === 'test_user@login.love-widget.invalid'`, raw email cannot register, `loginName()` decodes only a valid alias, `signInAddress()` accepts a previous address. Emulators must accept newly registered username/password accounts without emails and reject unverified lookalikes, wrong invite target, and a third member.
- [x] Run unit and emulator tests and observe the old rule reject a new username account.
- [x] Implement `loginAddress(value)`, `loginName(address)`, `signInAddress(value)` and the matching rules predicate. Keep invite recipient representation compatible.
- [x] Run full tests with Firebase emulators: 34 passed.

### Task 2: App and deployment

**Files:** `index.html`, `src/app.mjs` (redirect for old cached pages), `src/login-app.mjs`, `src/cloud.mjs`, `README.md`, current design.

- [x] Replace public email inputs, confirmation and reset flow with login/password; bind invite to the partner's login. Keep old credentials accepted for sign-in only.
- [x] Verify register, invite, reject unrelated login, join, synchronize, and sign back in with emulator in two browser sessions.
- [ ] Publish rules and touched files to the existing project and repository; verify hosted auth form and production Auth/Firestore with a disposable account that is removed after testing.
