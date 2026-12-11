# VeloCY V4.5 UI Audit and Screen Inventory

Date: 2026-06-24

## Purpose

This document inventories the current VeloCY V4.5 frontend as it exists in `frontend/src`. It is intended to separate the active user experience from older, duplicate, or placeholder UI patterns, and to define the complete screen and component surface that a redesign must cover.

The current frontend is a mobile-first transit app with five main tab destinations:

- Home
- Routes
- Map
- Favorites
- Settings

It also contains additional screens and reusable components that are either part of the active app, transitional leftovers, or supporting pieces for the eventual redesign.

## High-Level Architecture

The frontend is organized into:

- a single root application entry (`App.jsx`)
- tab-based navigation via a bottom bar
- reusable UI components under `components/`
- page modules under `pages/`
- map rendering via `react-leaflet`
- local persistence via `localStorage`
- backend data loading through `/api`

The most important architectural fact for the redesign is that the app currently mixes:

- live transit browsing
- trip planning
- favourites management
- settings/personalization
- reporting
- route detail exploration

This means the redesign should not start with isolated visual polish. It must first preserve the interaction model and backend coupling for those core tasks.

## Active Screens and Flows

### 1. Home

File:

- `frontend/src/pages/Home.jsx`

Role:

- This is the main trip-planning landing screen.
- It is the highest-value entry point for the app.
- It combines map context, nearby stops, and a trip planning form.

Primary responsibilities:

- fetch the stop list from `/stops`
- request geolocation
- optionally fetch nearby stops from `/nearest-stops`
- allow the user to select origin and destination stops
- set arrival date and time
- toggle accessible routing
- submit a journey plan request to `/plan`
- store the last plan locally and navigate to itinerary view

Core UI sections:

- top app bar
- map panel
- planning sheet
- from-stop dropdown
- to-stop dropdown
- arrival date input
- arrival time input
- accessible-route toggle
- primary plan button
- geolocation error hint
- nearest stops list

State inventory:

- `stops`
- `geoError`
- `userLoc`
- `nearest`
- `loading`
- `fromStop`
- `toStop`
- `arriveDate`
- `arriveTime`
- `accessible`

Loading states:

- initial stop list loading
- geolocation permission wait
- nearest stops loading after geolocation resolves

Error states:

- geolocation not supported
- location permission denied
- backend stops fetch failure
- plan request failure

UX risks:

- the date/time controls are separate and could be visually confusing
- the stop selectors are generic selects rather than search-first inputs
- the map is decorative unless it strongly reinforces selected trip endpoints
- the plan action is hidden behind multiple form controls and could benefit from clearer progressive disclosure

Redesign priority:

- very high

Why:

- It is the primary conversion screen and the most important state in the application.

### 2. Itinerary

File:

- `frontend/src/pages/Itinerary.jsx`

Role:

- This is a persistence-based itinerary recap view.
- It shows the last plan stored in `localStorage`.

Primary responsibilities:

- load `velocy45:last_plan` from local storage
- display the last itinerary
- show total duration
- show ordered journey steps
- display each step's mode, route, and stop transitions

Core UI sections:

- top app bar
- empty state card
- journey summary
- step list

State inventory:

- `plan`

Loading states:

- none beyond render-time state

Error states:

- malformed `localStorage` data
- absent plan

UX risks:

- there is no explicit “edit this plan” or “re-plan” action
- plan structure appears to be partially backend-driven and partially local-legacy
- the UI looks like a saved result rather than an interactive control surface

Redesign priority:

- high

Why:

- It captures a critical output state after planning and should feel authoritative.

### 3. Live

File:

- `frontend/src/pages/Live.jsx`

Role:

- This is the live vehicle monitoring view.

Primary responsibilities:

- fetch live vehicle positions from `/vehicles`
- refresh periodically
- pass map bounds to the backend so results can be scoped
- list live vehicles in a bottom sheet

Core UI sections:

- top app bar
- map view
- live vehicle sheet
- live vehicle count pill
- live list
- empty state / no feed state

State inventory:

- `buses`
- `loading`
- `bounds`
- `queryString`

Loading states:

- initial feed load
- recurring 5 second refresh

Error states:

- feed unavailable
- empty feed

UX risks:

- the map plus live list needs stronger prioritization of route identity and recency
- the fallback message is informational, but not action-oriented
- periodic polling should be visually reflected to avoid the perception of stale data

Redesign priority:

- high

Why:

- It is the real-time status experience and should look “live” at a glance.

### 4. Now

File:

- `frontend/src/pages/Now.jsx`

Role:

- This is an older lightweight “departing now” view.

Primary responsibilities:

- detect geolocation
- fetch nearest stops
- fetch departures for each stop
- display departures in a simple list

State inventory:

- `loading`
- `error`
- `stops`

Current status:

- This screen appears more transitional / legacy than core.
- It duplicates a subset of the Home experience but with less structure.

UX risks:

- inconsistent visual language compared with the main app shell
- no obvious tab integration visible in the file itself
- likely a legacy or fallback screen rather than the intended flagship flow

Redesign priority:

- medium to low

Recommendation:

- confirm whether this screen is still required.
- If the answer is no, archive it after feature parity is secured elsewhere.

### 5. Plan

File:

- `frontend/src/pages/Plan.jsx`

Role:

- This is a direct itinerary detail screen derived from `velocy45:last_plan`.

Primary responsibilities:

- read last plan from local storage
- present a route summary
- show warnings
- render ordered legs

State inventory:

- `plan`
- `req`

UX risks:

- partially overlaps with `Itinerary`
- may duplicate information already visible in the main flow
- could be merged into a single stronger itinerary experience

Redesign priority:

- medium

Recommendation:

- decide whether `Plan` and `Itinerary` are separate product concepts or two views of the same artifact.
- If not both needed, consolidate them.

### 6. Report

File:

- `frontend/src/pages/Report.jsx`

Role:

- This is a local-only issue reporting form.

Primary responsibilities:

- select issue type
- enter notes
- store reports in local storage

State inventory:

- `selected`
- `notes`

Current status:

- UI-only stub with local persistence
- not wired to backend submission

UX risks:

- false sense of completion if users expect backend submission
- no attachment capture
- no route/stop association

Redesign priority:

- medium

Recommendation:

- either promote this into a proper support flow or explicitly label it as local feedback / debug-only.

### 7. Settings

File:

- `frontend/src/pages/Settings.jsx`

Role:

- This screen stores UI preferences.

Primary responsibilities:

- toggle dark mode
- choose units
- display notification info
- show app/about info

State inventory:

- `dark`
- `units`

Persistence:

- localStorage keys `velocy45:ui_dark` and `velocy45:ui_units`

UX risks:

- currently too small to justify a dedicated page unless it expands
- settings are split between this page and other app-level behavior

Redesign priority:

- medium

Recommendation:

- fold it into a more complete preferences screen if the app grows.

## Global Shell and Navigation

### Top bar

Files:

- `frontend/src/components/TopBar.jsx`

Role:

- app-wide header
- likely used across routes

Audit focus:

- clarity of title hierarchy
- presence of action buttons
- safe-area behavior on mobile
- balance between branding and utility

### Bottom navigation

Files:

- `frontend/src/components/BottomNav.jsx`

Role:

- tab navigation for the five core sections

Audit focus:

- active state clarity
- touch target size
- reachability on small screens
- consistency with current route structure

### Map view

Files:

- `frontend/src/components/MapView.jsx`

Role:

- shared map renderer used by Home and Live

Audit focus:

- marker styles
- route line styles
- popups
- mobile panning and zoom affordances
- performance with many markers

### Loading, error, and empty states

Files:

- `frontend/src/components/Loading.jsx`
- `frontend/src/components/atoms/EmptyState.jsx`
- `frontend/src/components/atoms/ErrorState.jsx`

Role:

- consistent response states across the app

Audit focus:

- whether these states share a visual language
- whether they are calm, actionable, and informative
- whether they work in small and large screens

## Component Inventory

### Atoms

These are the low-level reusable primitives:

- `AppLogo`
- `Badge`
- `Button`
- `CardSurface`
- `EmptyState`
- `ErrorState`
- `IconWrap`
- `InputField`
- `LoadingDots`
- `SectionTitle`
- `StatusDot`
- `Tag`

Audit focus:

- accessibility semantics
- props consistency
- whether variants are token-based or hard-coded
- whether the same pattern is duplicated in multiple components

### Molecules

These are composed building blocks:

- `ActionTile`
- `AlertBanner`
- `DepartureRow`
- `FavoriteRow`
- `FilterBar`
- `InstallStepRow`
- `KeyValueRow`
- `KpiCard`
- `MapLegend`
- `RouteListRow`
- `SearchPanel`
- `StopListRow`
- `ThemeToggle`

Audit focus:

- whether each molecule corresponds to a truly recurring data pattern
- whether labels, secondary text, and metadata are presented consistently
- whether state changes such as active/favorite/disabled/error are covered

### Organisms

These are major grouped sections:

- `CommandPalette`
- `DashboardHero`
- `InstallConsole`
- `InstallerActions`
- `LiveMapPanel`
- `PlannerPanel`
- `RoutesPanel`
- `SettingsPanel`
- `SidebarShell`
- `StatusOverview`

Audit focus:

- whether these organisms represent the actual information architecture
- whether they are reusable enough to support a redesign
- whether they contain too much page-specific logic

## Legacy and Transitional Items

These items should be treated carefully because they may be old, duplicate, or one-off:

- `frontend/src/components/MapView.jsx.save`
- `frontend/src/pages/Now.jsx` if `Home` already covers the same use case
- any component that duplicates a newer organism or atom without a clear role
- any screen that exists only because an earlier design iteration was partially migrated

Important note:

- Do not delete these until feature parity is confirmed.
- The purpose of the audit is to identify them, not to remove them blindly.

## Screen-State Matrix

The redesign must account for the following states on each major screen:

- loading
- empty
- error
- partial data
- stale data
- offline / no backend
- geolocation denied
- route not found
- stop not found
- live feed unavailable
- saved data found
- saved data missing

## Audit Deliverables

The screen inventory should produce:

- a final list of active screens
- a list of duplicate or legacy screens
- a list of shared components to preserve
- a list of components to simplify or merge
- a list of screen-level states that need design treatment
- a route-to-component map
- a dependency map of what data each screen needs

## Recommended Output of This Audit

After auditing, you should be able to answer:

- What are the core user journeys?
- Which screen is the home base?
- Which screens are redundant?
- Which components are reusable versus one-off?
- Which states are currently handled poorly?
- Which pieces need redesign first?

## Practical Recommendation

For VeloCY V4.5, the most important screens are:

1. Home
2. Plan / Itinerary
3. Live
4. Favorites
5. Settings

The most likely redundant or transitional area is:

- `Now`

The most important shared patterns are:

- route cards
- stop rows
- search/filter bars
- info badges
- map overlays
- loading/empty/error states

