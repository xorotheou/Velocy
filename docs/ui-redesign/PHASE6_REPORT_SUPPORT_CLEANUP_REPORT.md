# VeloCY V4.5 UI Phase 6 — Report / Support Flow + Legacy Cleanup

Date: 2026-06-24

## Scope

Phase 6 implements the support/reporting flow and performs a conservative cleanup pass without changing backend contracts.

## Main changes

### 1. New support/report screen

A new active `ReportSupportScreen` was added inside `frontend/src/App.jsx`.

It supports:

- issue type selection
- priority selection
- city selection
- optional related route
- optional related stop
- notes validation
- optional contact/reference note
- optional app-context snapshot
- local report queue preview
- shortcuts to live map and routes

### 2. Truthful submission behavior

The previous legacy report page implied a future backend submission but had only local persistence. Phase 6 makes this explicit:

- reports are saved locally only
- the UI clearly labels the mode as `Local only`
- saved reports are stored under `velocy45:reports`
- legacy `reports` storage is migrated and then removed

No backend support endpoint was invented.

### 3. Settings integration

Settings now includes a new `Support and reports` panel with:

- stored report count
- submission mode
- `Report an issue` action
- `Clear report queue` action
- visible `velocy45:reports` storage key

### 4. Legacy cleanup pass

The inactive saved map file was moved from:

```text
frontend/src/components/MapView.jsx.save
```

to:

```text
frontend/src/legacy/MapView.jsx.save
```

A legacy README was added at:

```text
frontend/src/legacy/README.md
```

The older `frontend/src/pages/*` files were not deleted. They are not part of the current active render path, but keeping them for one more pass is safer than removing them blindly.

## Files changed

```text
frontend/src/App.jsx
frontend/src/styles.css
frontend/src/legacy/README.md
frontend/src/legacy/MapView.jsx.save
docs/ui-redesign/PHASE6_REPORT_SUPPORT_CLEANUP_REPORT.md
```

## Validation

Command run:

```bash
cd frontend
npm ci --no-audit --no-fund
npm run build
```

Result:

```text
frontend production build succeeded
```

## Backend impact

None.

No backend files were changed and no API payloads were modified.

## Recommended next phase

Phase 7 should be the final polish and QA pass:

1. import/dead-code scan
2. responsive testing at narrow mobile widths
3. dark-mode visual test
4. geolocation-denied state test
5. localStorage persistence test
6. route planning regression test
7. live tracking regression test
8. final ZIP with changelog and run notes
