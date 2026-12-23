/** The map and its drawing library load on their own, after the pick is on screen.  Separate so that tests can stand in for it. */
export const loadMapCanvas = () => import('./MapCanvas');
