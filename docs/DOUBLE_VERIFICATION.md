# Double-Verification Validation

## Pass 1: Static verification
- Python modules compile.
- Frontend builds successfully.
- Installer and management scripts pass shell syntax.

## Pass 2: Runtime verification
- Backend smoke test exercises health, routes, stops, cities, route-stops, nearest-stops, departures, and favorites persistence.
- Contract test starts backend on isolated port and validates API baseline.
