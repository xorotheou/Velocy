# VeloCY V4.5 feature status

## Implemented
- FastAPI backend with `/health`, `/api/health`, routes, stops, nearest stops, departures, cities, feed status, and city-specific route-stop endpoints.
- React/Vite mobile-style frontend with home, routes, live map, favourites, and settings flows.
- GTFS static feed loading for multiple Cyprus operators and route-stop derivation.
- SQLite-backed favourites and alert persistence.
- Local super-installer and lifecycle manager.
- Production deployment bundle with Nginx, systemd service, healthcheck timer, rollback script, and release-based deploy flow.
- Smoke tests, backend contract tests, and CI workflow.
- Architecture, dependency, lineage, and vulnerability documentation.

## Developing
- Push notification delivery and richer alert rules. Current alert data is stored, but outbound delivery is not implemented.
- Passenger reporting workflow beyond local/on-device capture. The report UI is scaffolded, but server-side evidence submission is not present.
- Deeper real-time reliability features such as polling strategy controls, stale-vehicle heuristics, and historical playback.
- Operational hardening such as auth, admin roles, rate limiting, and observability dashboards.

## Planned / placeholders
- Native mobile packaging for Android/iOS.
- Account system, saved trips sync, and multi-device state.
- Predictive ETA modelling beyond current timetable/live hybrid logic.
- Multi-tenant SaaS administration, billing, and analytics workspace.
- Offline-first map cache and downloadable city bundles.

