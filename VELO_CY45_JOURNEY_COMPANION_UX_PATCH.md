# VeloCY V4.5 Journey Companion UX Patch

This fresh-install bundle implements the selected UX/UI improvements from the international transport-app research pass.

Implemented:

1. **Home as passenger intent screen**
   - Adds fast cards for `Where to?`, `Nearby buses`, `Last route`, and `Saved`.
   - Adds a `Near you` utility panel for bus stops, kiosks, pharmacies, ATMs, police, and hospitals without crowding the map.

2. **Start Journey / Journey Companion flow**
   - Trip results now include `Start Journey`.
   - Journey Companion gives a simplified state machine: walk, wait, board, ride, arrive/recover.

3. **Map bottom sheet controls**
   - Live map now includes a collapsible bottom sheet for route selection, freshness, layer toggles, and selected-bus status.
   - This keeps the map itself dominant and avoids the old large information boxes.

4. **Progressive disclosure**
   - Existing compact route rows remain compact while scrolling and expand only when tapped.
   - Planner and map now show default-simple controls first and reveal more details on action.

5. **Journey confidence strip**
   - Route results display a visible confidence strip based on live vehicle availability, transfers, walking, and departure margin.

6. **Boarding confirmation**
   - Boarding mode now clearly states: `Board only if the sign says...` and warns against the opposite direction.

7. **Ride / get-off support**
   - Journey Companion now includes ride-stage guidance.
   - The existing optional `Get off soon` setting remains available in Settings.

8. **Timelines over dense maps**
   - Journey Companion and Planner emphasize vertical step/timeline cards.
   - Route Detail still supports the optional stop-by-stop timeline toggle.

9. **Near You concept**
   - `Near you` is now visible from Home instead of being hidden only inside map layers.

10. **User-impact warnings**
   - Planner results show route-impact warnings when confidence is low, live data is stale, the route is predicted, or traffic advisory is severe.

11. **Traffic advisory hook**
   - New backend endpoint: `POST /api/traffic-advisory`.
   - If `GOOGLE_MAPS_API_KEY` or `GOOGLE_ROUTES_API_KEY` is configured, it checks Google Routes API with traffic-aware routing and warns when road delay appears significant.
   - Without a key, it returns a clearly labelled neutral placeholder. It does not pretend to know live traffic.

Not implemented by request:

- Transfer-risk UI
- Accessibility route filter
- Crowding / comfort reports
- Multimodal bike/scooter/taxi routing
- Fare clarity/payment logic

Traffic setup example:

```bash
export GOOGLE_MAPS_API_KEY="your_google_maps_routes_api_key"
# or
export GOOGLE_ROUTES_API_KEY="your_google_maps_routes_api_key"
```

The traffic advisory is intentionally advisory only. It should not replace live bus positions or official operator disruption data.
