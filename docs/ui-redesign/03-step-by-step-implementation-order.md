# VeloCY V4.5 Step-by-Step Implementation Order

Date: 2026-06-24

## Purpose

This document lays out the safest implementation order for redesigning VeloCY V4.5. The goal is to replace the UI without breaking the backend contracts or losing existing behavior.

## Implementation Strategy

The right approach is incremental replacement:

- preserve the backend
- preserve data contracts
- build the new shell first
- migrate one screen at a time
- keep the old behavior available until parity is reached

Do not attempt a full rewrite in one pass.

## Phase 0: Freeze and Verify

Before any UI work:

1. Inventory all routes and components.
2. Confirm which screens are active and which are legacy.
3. Record the backend endpoints used by each screen.
4. Verify local persistence keys.
5. Confirm responsive breakpoints and map behavior.

Deliverables:

- screen inventory
- API usage matrix
- local storage key list
- list of high-risk states

## Phase 1: Build the New Shell

Start with the app frame, not the content.

Tasks:

1. Create a new global layout.
2. Define the top bar structure.
3. Define the bottom navigation structure.
4. Establish content width and safe-area rules.
5. Add route transition scaffolding.
6. Wire theme variables into the shell.

Why first:

- every page depends on this
- this establishes the visual language
- it prevents later duplication

Acceptance criteria:

- every route can render inside the shell
- navigation is consistent on mobile and desktop
- shell does not fight with map screens or sheets

## Phase 2: Introduce the Design System Primitives

Build the reusable parts before page content.

Tasks:

1. Finalize tokens.
2. Build buttons.
3. Build inputs.
4. Build badges and pills.
5. Build cards and surfaces.
6. Build loading, error, and empty states.
7. Build row/list primitives.
8. Build map overlay primitives.

Why now:

- the shell needs these components
- page migration becomes faster once primitives exist

Acceptance criteria:

- components are reusable across at least two screens
- visual states are consistent
- focus, disabled, and loading states are standardized

## Phase 3: Rebuild the Home Screen

Home is the primary experience and should be implemented early.

Tasks:

1. Rebuild the hero/planning area.
2. Rebuild stop selectors with improved search or selection patterns.
3. Rebuild date/time inputs.
4. Rebuild accessible routing controls.
5. Rebuild geolocation handling UI.
6. Rebuild nearest-stops visualization.
7. Rebuild the map and route line presentation.
8. Rebuild the primary plan action.

Why here:

- it is the main conversion screen
- it immediately exercises backend and map integration

Acceptance criteria:

- user can plan a trip end-to-end
- map updates with selected stops
- loading and error states are clear
- local storage still records the plan

## Phase 4: Rebuild the Itinerary / Plan Result Experience

There are two route-result-like views now. Decide whether to merge or differentiate them.

Tasks:

1. Choose whether `Itinerary` and `Plan` remain separate.
2. If separate, define distinct roles.
3. Rebuild the itinerary summary.
4. Rebuild the leg timeline.
5. Rebuild warnings and status banners.
6. Add strong next-step actions:
   - plan another trip
   - view live
   - save favorite route

Why now:

- this is the confirmation state after the planner
- it closes the loop for the most important flow

Acceptance criteria:

- result data is readable and trustworthy
- warnings are visible
- route steps are easy to scan

## Phase 5: Rebuild Live Tracking

Tasks:

1. Rebuild the live vehicle map view.
2. Rebuild the live list.
3. Rebuild refresh state and freshness indicator.
4. Rebuild the empty/no-feed state.
5. Make polling behavior visible.

Why now:

- real-time data needs a strong status language
- live tracking is a distinct UX from planning

Acceptance criteria:

- the user can tell whether data is live
- the list and map agree on the same vehicle set
- refresh feedback is obvious

## Phase 6: Rebuild Favorites

Tasks:

1. Build favorite route cards and favorite stop rows.
2. Add empty state guidance.
3. Add undo/remove affordance if needed.
4. Make favorites visually distinct from normal browse items.

Why now:

- favorites are a personal persistence layer
- they benefit from the same row/card patterns used elsewhere

Acceptance criteria:

- saved items are easy to identify
- favorites persist correctly
- the screen is not empty-looking when data exists

## Phase 7: Rebuild Settings

Tasks:

1. Expand settings into a more coherent preference panel.
2. Move theme, units, and app behavior into clearly grouped sections.
3. Add explanatory text for each preference.
4. Ensure settings apply globally and persist correctly.

Why now:

- settings should use the same design system, but they do not need to lead the migration

Acceptance criteria:

- all preferences are discoverable
- persistence remains reliable
- theme changes are reflected everywhere

## Phase 8: Rebuild Report / Support Flow

Tasks:

1. Decide whether reporting is local-only or backend-backed.
2. If backend-backed, define API submission and confirmation.
3. Add issue-type selection, note entry, and validation.
4. Add success and failure states.

Why now:

- reporting is less core than route planning and live view

Acceptance criteria:

- the user knows what will happen after submission
- the flow is clearly labeled as local or remote

## Phase 9: Reconcile or Archive Legacy Screens

This is where the cleanup happens.

Tasks:

1. Compare the old and new versions of each screen.
2. Delete stale duplicates only after parity.
3. Remove obsolete components that are no longer referenced.
4. Archive transitional screens such as `Now` if they are not needed.
5. Remove outdated styles and unreferenced assets.

Why last:

- removing legacy too early is the easiest way to lose functionality

Acceptance criteria:

- one current version of each screen remains
- stale pathways are removed
- there are no dead routes or orphaned components

## Suggested Screen Order

If you need a strict build order, use this:

1. Shell
2. Tokens and primitives
3. Home
4. Itinerary / Plan
5. Live
6. Favorites
7. Settings
8. Report
9. Cleanup and deprecation

## Suggested Component Order

Build these before the pages:

1. Button
2. InputField
3. Badge / Tag
4. CardSurface
5. Loading / Empty / Error
6. SearchPanel
7. RouteListRow
8. StopListRow
9. DepartureRow
10. Map overlay components

## Suggested Risk Order

Tackle the highest-risk areas first:

1. Home planning flow
2. Map view integration
3. Result/itinerary presentation
4. Live tracking freshness
5. Persistence and local storage
6. Settings propagation
7. Legacy cleanup

## Migration Rules

1. Keep old code until the new screen is proven.
2. Do not change backend payloads unless necessary.
3. Prefer adapter components if data shapes differ.
4. Build visual parity before improving behavior.
5. Verify loading, error, and empty states on every screen.
6. Test on narrow mobile widths early.
7. Remove stale resources only after the replacement is deployed.

## Exit Criteria

The redesign is complete when:

- every active screen uses the new design system
- the app shell is consistent
- the main planner flow is preserved
- live tracking looks and behaves live
- settings apply globally
- stale duplicate UI has been removed

