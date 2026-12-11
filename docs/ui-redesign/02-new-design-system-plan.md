# VeloCY V4.5 New Design System Plan

Date: 2026-06-24

## Purpose

This document defines the design system foundation for the new VeloCY V4.5 UI. The goal is not just visual consistency. It is to create a durable interface language that can support:

- route browsing
- stop lookup
- live vehicle tracking
- trip planning
- itinerary presentation
- favourites
- alerts
- settings and preferences
- empty/error/loading states

The current app already contains many reusable components. The redesign should formalize them into a coherent system rather than inventing unrelated screen styles.

## Design Principles

### 1. Transit-first clarity

Transit apps are time-sensitive. Users want:

- immediate route identification
- readable stop and departure information
- high contrast for key actions
- fast recognition of status and timing

The design system should optimize for operational clarity before decoration.

### 2. Mobile-native, desktop-capable

The app should feel designed for phones first, but not degrade on larger screens.

This means:

- large touch targets
- bottom-dominant navigation
- stacked information cards
- map panels that collapse gracefully
- table-like data that turns into cards on narrow screens

### 3. Visual hierarchy from data importance

Not all transit data is equal.

Hierarchy should emphasize:

- route number / line identity
- stop name
- departure time
- arrival time
- live status / freshness
- warnings
- accessibility info

Less important details should be visually quieter.

### 4. Systemic status language

The app needs a common language for:

- loading
- live
- delayed
- warning
- unavailable
- favourite
- selected
- disabled
- offline

This should be encoded in tokens and component variants, not hand-built per page.

### 5. Calm motion

Motion should support orientation, not distraction.

Examples:

- subtle card entrance
- tab transitions
- map recentering
- live refresh indicator
- expandable sections

Avoid ornamental motion that slows down a transit task.

## Design Foundations

### Color System

Create semantic tokens instead of only raw colors.

Core roles:

- `bg` - app background
- `surface` - cards, sheets, panels
- `surfaceElevated` - overlays and dialogs
- `textPrimary`
- `textSecondary`
- `textMuted`
- `border`
- `borderStrong`
- `primary`
- `primaryHover`
- `accent`
- `success`
- `warning`
- `danger`
- `live`
- `info`

Recommended application:

- `primary` should be reserved for the main brand action
- `live` should be reserved for real-time state
- `warning` should be reserved for delays, constraints, and catches
- `danger` should be reserved for errors, service failures, and destructive actions

Important rule:

- do not use multiple unrelated blue/teal/green systems for the same purpose

### Surface System

Define a consistent set of elevation levels:

- `surface-0` - plain background
- `surface-1` - cards
- `surface-2` - sheets and overlays
- `surface-3` - modals and drawers

Each surface should have:

- background token
- border token
- shadow token
- corner radius token

This lets route cards, planner sheets, and live panels feel like parts of the same app.

### Typography

Create a hierarchy with limited steps.

Suggested scale:

- display / hero
- page title
- section title
- card title
- body
- secondary body
- micro-label
- metadata

Transit content should prioritize:

- route name and stop name at large readable size
- timings in tabular or semibold style
- supporting text at lower contrast

Rules:

- use one primary sans family
- use numerals that are easy to scan
- keep line height generous for list-heavy screens
- avoid making everything bold

### Spacing and Layout

Use a strict spacing scale, for example:

- 4
- 8
- 12
- 16
- 20
- 24
- 32
- 40
- 48
- 64

Layout guidance:

- mobile screens should favor vertical stacking
- key actions should be anchored near the thumb zone
- content sections should be separated by meaningful whitespace, not random borders
- avoid nesting too many card containers inside each other

### Radius System

Use a small, intentional set:

- small radius for pills and tags
- medium radius for cards
- large radius for sheets and major panels
- extra-large radius for hero surfaces and route panels

Avoid mixing sharp and ultra-rounded styles unless the contrast is intentional.

### Iconography

Rules:

- use the same icon family throughout
- keep icon sizes consistent by context
- pair icons with text when the action is important
- do not rely on icons alone for core transit actions

Icon use cases:

- search
- routes
- map
- favourites
- settings
- live
- warnings
- location
- refresh
- favorite toggle
- share
- plan

## Core Component Library

### 1. App Shell

Needed pieces:

- top bar
- bottom tab bar
- content frame
- safe-area padding
- page transition container

Shell rules:

- top bar should keep title + action zone
- bottom nav should remain thumb-friendly
- the shell must handle pages with maps, sheets, and long lists

### 2. Buttons

Button variants:

- primary
- secondary
- tertiary
- icon
- destructive
- live action

Button sizes:

- compact
- regular
- large

Button states:

- default
- hover
- pressed
- disabled
- loading

Transit-specific button recommendations:

- primary: “Plan trip”, “Refresh”, “Save”
- secondary: “Filter”, “Share”, “Retry”
- live action: “Live vehicles”, “Locate me”, “Refresh feed”

### 3. Inputs

Input variants:

- text
- search
- select
- date
- time
- toggle
- segmented control
- textarea

Input system needs:

- labels
- helper text
- error text
- clear affordance
- disabled state
- icon prefix where useful

### 4. Cards and Surfaces

Card variants:

- route card
- stop card
- itinerary card
- live vehicle card
- favorite card
- info card
- warning card
- empty state card

Card structure:

- leading identity area
- main content
- metadata row
- action row if needed

### 5. Badges and Pills

Badge types:

- route badge
- status badge
- live badge
- time badge
- accessibility badge
- warning badge
- favorite badge

Badges should be semantic, not decorative.

### 6. Lists and Rows

List row patterns:

- route row
- stop row
- departure row
- favorite row
- alert row

Each row should support:

- title
- subtitle
- metadata
- trailing action
- selected state
- disabled state

### 7. Map Overlays

Map components should include:

- marker style
- selected marker style
- route line style
- live vehicle marker style
- popover card style
- map legend

Map overlay rules:

- overlays must not hide critical map content
- controls should remain reachable
- route and live states should be color-coded consistently

### 8. State Components

State components must be standardized:

- loading
- empty
- error
- offline
- no permission
- no results
- no live feed
- stale feed

Each state should include:

- a title
- a description
- an action if possible
- an icon or visual cue

## Component Taxonomy

### Atoms

Atoms are the smallest reusable visual units.

Likely atoms in VeloCY V4.5:

- Button
- Badge
- Tag
- InputField
- StatusDot
- IconWrap
- AppLogo

### Molecules

Molecules are simple combinations of atoms.

Likely molecules:

- RouteListRow
- StopListRow
- DepartureRow
- FavoriteRow
- FilterBar
- SearchPanel
- KeyValueRow
- KpiCard

### Organisms

Organisms are large composite regions:

- RoutesPanel
- PlannerPanel
- LiveMapPanel
- DashboardHero
- SettingsPanel
- SidebarShell
- StatusOverview

## Motion System

Motion should be used for:

- screen transitions
- sheet expansion
- map recentering
- refresh feedback
- tab switching
- content reveal

Motion should not be used for:

- constant decorative movement
- excessive bouncing
- attention hijacking

Recommended motion rules:

- small duration for micro-interactions
- moderate duration for sheet expansions
- subtle easing curves
- no motion where it slows task completion

## Responsive Rules

### Mobile

- bottom nav is primary
- content is stacked
- map and lists should collapse cleanly
- buttons must be large enough for one-handed use

### Tablet

- allow side-by-side composition
- show map + list concurrently where useful
- preserve card spacing

### Desktop

- increase content width
- use split panels carefully
- avoid over-expanding simple forms

## Accessibility Rules

The design system must support:

- sufficient color contrast
- keyboard navigation
- visible focus states
- readable touch targets
- screen-reader labels for icon buttons
- motion reduction when requested by the OS

Special attention:

- route badges and status dots should never rely on color alone
- the dark mode toggle must remain clear in both states
- loading and refresh indicators must have text equivalents

## Theming Strategy

The app already has light/dark preferences.

The redesign should:

- centralize theme tokens
- avoid duplicating theme logic in individual pages
- ensure map overlays and cards look correct in both themes

Theme should affect:

- background
- surfaces
- borders
- text
- icon contrast
- shadow strength

## Recommended Brand Direction

This app should feel:

- precise
- transit-aware
- modern
- slightly energetic
- highly readable

It should not feel:

- generic corporate dashboard
- dense admin system
- flashy consumer social feed

The UI language should say:

- this is a transport utility
- it is trustworthy
- it is quick to scan
- it is comfortable to use on the move

## Build Order for the Design System

1. Define tokens.
2. Define buttons, inputs, badges, and cards.
3. Define loading, empty, and error states.
4. Define row/list patterns.
5. Define map overlay language.
6. Define page shell.
7. Define page-specific organisms.
8. Apply to the key screens.

## Deliverable Definition

When the design system is complete, you should be able to build any new VeloCY V4.5 screen by combining:

- one shell
- one page title pattern
- one content surface pattern
- one or more row/card primitives
- one standardized state component
- one standard action set

That is the real goal: reduce every future screen to assembly of known parts.

