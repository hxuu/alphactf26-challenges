// World map framing. The game is worldwide: every map starts on the whole
// planet and can zoom down to a city.

/** MapLibre lng/lat bounds; the latitude limit keeps Mercator sane. */
export const WORLD_BOUNDS: [[number, number], [number, number]] = [
  [-180, -85],
  [180, 85],
];

/**
 * MapLibre derives a null constrained transform from an exact full-world
 * `maxBounds`, so the camera limit is inset by half a degree. The visible map
 * is still the whole planet.
 */
export const WORLD_MAX_BOUNDS: [[number, number], [number, number]] = [
  [-179.5, -84.5],
  [179.5, 84.5],
];

/** Centre of the first view: Africa/Europe, with the whole world in frame. */
export const WORLD_CENTER: [number, number] = [20, 20];

/** Zoom limits: 1.2 shows the whole planet, 18 reaches street level. */
export const WORLD_MIN_ZOOM = 1.2;
export const WORLD_MAX_ZOOM = 18;
export const WORLD_INITIAL_ZOOM = 2.2;
