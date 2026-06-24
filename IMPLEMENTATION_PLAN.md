# Implementation Plan

## Audit Summary

- Framework: static PWA with plain JavaScript and local Framework7 assets.
- Package manager: npm, with an existing `package-lock.json`.
- Styling: `src/css/app.css` with CSS variables/design tokens.
- Component approach: custom DOM rendering, Framework7 base CSS available.
- Icons: no dedicated icon package is installed; the app uses compact local
  icon glyph containers and accessible labels.
- PWA: `manifest.webmanifest`, `sw.js`, local app-shell caching.
- Routes: single-page state navigation, mobile bottom nav and desktop sidebar.
- Tests/checks: existing syntax check, expanded with Node tests.
- Legal: project license is preserved in `LICENSE`; Framework7 MIT license is
  preserved in `vendor/framework7/LICENSE`.

## Implementation Stages

1. Replace the old task UI with the Personal Financial Curator app shell while
   keeping the static PWA stack, manifest, service worker, and license files.
2. Add locale JSON dictionaries and a small i18n runtime for Ukrainian,
   English, and Russian with fallback and key validation tests.
3. Add an IndexedDB repository layer with versioned schema, default workspaces,
   category seeding, cascade deletion, backup import/export helpers, and storage
   availability helpers.
4. Add pure financial and recurring-payment modules for money parsing,
   formatting, balance calculation, multi-currency summaries, savings movement
   handling, and calendar edge cases.
5. Implement onboarding, workspace switching, accounts, transactions with quick
   expense entry, receipt attachments, goals, recurring payments, reports,
   backup/restore, settings, privacy, about, and license surfaces.
6. Update PWA metadata and update flow, then run syntax checks, tests, and the
   static build gate.

## Intentional MVP Boundaries

- No backend, accounts, analytics, advertising, bank integrations, or external
  API calls.
- Family workspace is a shared local budget on one device, not synchronization.
- Browser notifications are optional and not treated as guaranteed background
  reminders.
- Backup encryption is not included in the first pass; backup integrity checks
  are included.
