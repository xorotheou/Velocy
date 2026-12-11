# VeloCY V4.5 Motion Spec (Apple-Light)

Principles:
- Subtle, calm, and functional (Apple-like)
- Avoid continuous heavy animations
- Respect `prefers-reduced-motion`

## Global Tokens
- Durations: `src/motion/motionTokens.js`
- Easing: `EASE.standard` preferred

## Interactions

### Bus marker (map)
- Trigger: render + select
- Default: gentle float (±2px) every ~2.8s
- Select: scale to 1.05 + stronger shadow/glow
- Reduced motion: disable float animation

### Route highlight (selected filter)
- Trigger: routeFilter != ALL and equals vehicle route
- Effect: green glow + stronger elevation on matching bus markers
- Duration: 260ms (CSS transition)

### Glass bottom sheet
- Trigger: always visible in map view (collapsed style)
- Effect: glass blur (backdrop-filter) + soft shadow
- Reduced motion: no special handling required

### ETA countdown (planned)
- Trigger: countdown under 3 minutes
- Effect: subtle pulse (opacity 0.85→1)
- Frequency: every 1.5s
- Reduced motion: disable pulse
