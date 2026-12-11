# VeloCY_V4_5 Readable Routes + Optional Ride Guidance Patch

## Added

### 1. Readable Route Names System
Routes now have passenger-facing names such as:

```text
30 — Marina → My Mall
16 — Old Hospital → Kolossi
Intercity — Limassol → Pafos
```

The readable name helper is used in route search, route list rows, route detail headers, favourites, locked-route display, route sharing, follow sharing, and planner step text where enough route data exists.

Saved favourites now store `route_readable_name` so renamed favourites can still show the official readable route name underneath the custom nickname.

### 2. Optional Stop-by-stop Timeline
A new Settings toggle controls whether the full vertical route stop list appears in Route Details.

Default: **off**.

When disabled, the app shows a compact card telling the user the timeline is available but hidden. This keeps the app calmer for simple use.

### 3. Optional Get Off Soon Mode
A new Settings toggle enables a ride guidance panel in Route Details.

Default: **off**.

When enabled, the user can select:

- current / nearest stop
- destination stop

The app then shows:

- how many stops remain
- whether to stay on the bus
- whether to get ready
- when to press the stop button

This is currently a manual stop-sequence helper. Later it can be connected to live user GPS / vehicle progress to auto-advance stops.

## Settings keys added

```text
velocy45:show_stop_timeline
velocy45:get_off_soon_mode
```

## Validation

```text
Frontend production build: passed
Backend contract tests: 2 passed
```

## Honest limitation

Readable names depend on the available GTFS `route_short_name`, `route_long_name`, and route pattern data. If the source feed has weak route descriptions, the app still falls back safely to the route number and pattern ID.
