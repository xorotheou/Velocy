# VeloCY_V4_5 Passenger Safety Patch

This patch adds the selected passenger-confidence features from the suggestion list:

1. **I’m at the Stop mode**
   - Stop detail sheet now has an **I’m at this stop** action.
   - Opens a focused boarding overlay with next bus, direction, catchability, and live-map action.

2. **Wrong-side-of-road warning**
   - Boarding mode checks the user’s detected position against the selected stop and the nearest loaded stop.
   - If the nearest detected stop is different and materially closer, the app warns that the user may be at the wrong side/direction stop.

3. **Don’t Let Me Miss It panic mode**
   - Home and Planner now expose a panic-safe mode.
   - It reduces the screen to: walk now / route / stop / bus-leaves-in / walk estimate / safety margin.

4. **Missed bus recovery**
   - Planner result cards detect past or very tight first departures.
   - A recovery card appears with **Find next option** to re-plan for the next available window.

5. **Family / friend follow mode**
   - Planner, route detail, and locked route mode now support **Share follow**.
   - The shared text is app-independent: route, city, stop/trip, times, and warning that live GPS may change.

6. **Explain this route**
   - Planner results now include a **Why this route?** details box.
   - It explains the preference match, total time, transfer count, walking estimate, and confidence reason.

7. **Accessibility mode**
   - Settings now includes accessibility controls:
     - Accessibility mode
     - Large touch targets
     - Voice-style hints
   - UI classes are applied globally so larger tap targets and clearer instruction hints can be styled and expanded later.

## Validation

- Frontend production build passed with Vite.
- Backend contract tests passed: `2 passed`.

## Known limitations

- Wrong-side-of-road detection is a heuristic based on nearest loaded stops and user geolocation. It should later be improved with route direction, road crossing geometry, and stop-pair metadata.
- Friend follow mode currently shares a lightweight text card using the device share sheet. A later backend can turn this into a temporary public web link with expiry.
- Panic mode uses the current plan or nearest stop board. Native mobile notifications and lock-screen behaviour should be implemented in the mobile wrapper.
- Route confidence currently uses live vehicle visibility, transfers, walking, and departure margin. Historical reliability can be added later.
