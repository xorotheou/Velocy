# VeloCY_V4_5 Route Selection Expand Patch

This patch changes the Routes screen behaviour to match the requested two-stage route selection pattern.

## Behaviour

1. Route browsing now starts with compact scroll rows.
   - Each route line is shown with a large route-number badge.
   - The row shows `Route X` plus up to two readable direction lines.
   - This keeps the list fast and easy to scan while the user scrolls.

2. Tapping a compact row expands it in-place.
   - Expanded view shows Schedule and Map actions.
   - It shows a terminal summary card with departure stop, destination stop, first time, and last time.
   - It lists every GTFS pattern under that public route number.
   - Pattern rows keep favourite and open actions.

3. Schedule data is loaded lazily.
   - The app does not load stop/timetable detail for every route while scrolling.
   - Timetable/terminal details are fetched only when a route row is expanded.

4. Map action goes directly to the live map for the selected route.
   - Schedule opens the normal route detail screen.

## Files changed

- `frontend/src/App.jsx`
- `frontend/src/styles.css`

## Validation

- Frontend production build passed.
- Backend contract tests passed.
