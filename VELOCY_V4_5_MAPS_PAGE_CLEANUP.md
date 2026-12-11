# VeloCY V4.5 Maps Page Cleanup

This patch removes the two bulky map-page blocks shown in the user screenshots:

1. the large **Real-time network** hero/stat cards block;
2. the large **Map route legend** card with route chips.

The live map page now keeps the route-selection functionality in a compact control row above the map:

- live/feed status;
- visible vehicle count;
- loaded route count;
- freshest update age;
- refresh button;
- route selector dropdown;
- back to last + favourites action when a specific route is selected.

The map itself remains the main focus. The server-filtered lazy route loading behaviour is unchanged.

Validation:

- frontend production build passed;
- backend contract tests passed.
