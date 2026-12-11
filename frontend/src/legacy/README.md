# VeloCY V4.5 Legacy UI Archive

This folder preserves inactive UI files that were left behind by earlier VeloCY V4.5/BusCy iterations.

## Current active render path

The current active app is rendered from:

- `frontend/src/main.jsx`
- `frontend/src/App.jsx`
- `frontend/src/styles.css`
- `frontend/src/ui/icons.jsx`

The older page-router modules were not imported by the active Vite entry path, so Phase 7 moved them here rather than deleting them:

- `frontend/src/legacy/pages/Home.jsx`
- `frontend/src/legacy/pages/Itinerary.jsx`
- `frontend/src/legacy/pages/Live.jsx`
- `frontend/src/legacy/pages/Now.jsx`
- `frontend/src/legacy/pages/Plan.jsx`
- `frontend/src/legacy/pages/Report.jsx`
- `frontend/src/legacy/pages/Settings.jsx`

The saved map copy remains archived here too:

- `frontend/src/legacy/MapView.jsx.save`

## Cleanup rule

Do not restore or delete these files blindly. They are retained only for historical comparison and feature-parity review. If a future router split is introduced, recreate clean page modules from the active `App.jsx` behavior rather than reviving these files as-is.
