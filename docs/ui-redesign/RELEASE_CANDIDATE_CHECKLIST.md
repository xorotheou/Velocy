# VeloCY V4.5 Release Candidate Manual QA Checklist

Use this checklist after unzipping the Phase 7 bundle.

## Start-up

```bash
cd VeloCY V4.5
bash start.sh
```

Expected local URLs:

- Frontend: `http://127.0.0.1:9444`
- Backend: `http://127.0.0.1:9443`

## Core Screens

### Home

- App opens on Home.
- City selector works.
- Network snapshot cards render.
- Mini map appears.
- Nearby stop action handles location permission denial gracefully.
- Quick planner opens the Planner state.

### Planner

- Origin search works.
- Destination search works.
- Swap button is disabled until both stops are selected.
- Leave Now / Arrive By control works.
- Route preference cards select correctly.
- Include walking toggle changes the submitted plan option.
- Plan Trip calls the existing `/api/plan` contract.
- Result card stores the latest plan in `localStorage.velocy45:last_plan`.

### Routes

- Route browser loads.
- Route search filters by route number, destination, or ID.
- Saved-only filter works.
- Route groups expand/collapse.
- Route detail opens.
- Favorite toggle persists under `velocy45:favorites`.

### Route Detail

- Route hero renders.
- Route stop sequence loads.
- Map preview shows the path when route-stop geometry exists.
- Timetable/quick facts card does not crash on missing data.

### Live Map

- Live map renders.
- Vehicle count appears.
- Route filter chips work.
- Vehicle list selection recenters the map.
- Empty, stale, and error states remain readable.

### Favorites

- Empty state offers Browse Routes.
- Saved routes are grouped by city.
- Open Route, View Live, and Remove actions work.

### Settings

- Dark mode persists.
- Reduce motion persists.
- Unit preference persists.
- Feed health panel renders.
- Local storage key list is visible.
- Support and reports panel opens the report screen.

### Report / Support

- Issue type selection works.
- Priority selection works.
- City, route, and stop fields render.
- Notes validation works.
- Optional app-context snapshot works.
- Submission saves into `velocy45:reports`.
- Queue preview shows recent reports.
- The screen clearly states that reports are local-only.

## Responsive Checks

Test at these widths:

- 360px
- 390px
- 430px
- 768px
- 1024px
- desktop width

Key check: the map, cards, bottom nav, planner fields, and report form must not create horizontal scrolling.

## Accessibility Checks

- Bottom nav can be focused by keyboard.
- Active bottom-nav tab exposes `aria-current="page"`.
- Icon-only buttons have titles / labels.
- Important status badges include text, not color alone.
- Reduced-motion setting is respected by CSS motion rules.

## Storage Keys

Expected local storage keys:

```text
velocy45:favorites
velocy45:recent-stops
velocy45:reports
velocy45:last_plan
velocy45:ui_dark
velocy45:ui_units
velocy45:ui_reduce_motion
```

## Deployment Warning

This release candidate preserves the backend API contracts. Do not wire the report queue to a real backend until a proper endpoint, validation, and submission confirmation model are added.
