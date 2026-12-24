/**
 * The player's view from the oche.
 *
 * The eye stands on the oche at a regulation distance and looks at the board centre, so the
 * board sits in the middle of the screen. The field of view is a compromise between three needs:
 *
 * - **Readable board, fine aim.** A natural human view (about 60° vertical) would shrink the
 *   board to a sixth of the screen height. 24° keeps it at about 45%: at 1280×720 one pixel of
 *   mouse movement is about 1.4 mm on the board, so the 8 mm treble and double rings are 5 to 6
 *   pixels deep and easy to aim into. At 1080p a pixel is under 1 mm.
 * - **The throw in view.** The dart leaves the hand about 0.6 m in front of the eye, low and to
 *   the right. At 24° that point sits well inside the frame, so the dart's whole flight is on
 *   screen, and the first-person hand fits below it (`hand/hand-view.ts`). In a narrow window the
 *   release point moves in with the edge of the view (`releasePoint`).
 * - **Any window shape.** The view always shows `FRAME_HALF_WIDTH` either side of the board
 *   centre. In a window narrower than about 5:7 the vertical field of view widens until it does,
 *   so a tall or narrow window never crops the board.
 */

/** The player's eye height, in metres. */
export const EYE_HEIGHT = 1.68;
/** Vertical field of view in a normal window, in degrees. */
export const BASE_FOV_DEG = 24;
/** The widest vertical field of view the fit allows, in degrees, for absurdly narrow windows. */
export const MAX_FOV_DEG = 100;
/**
 * Half the width the view always shows around the board centre, in metres: the board (226 mm
 * radius), its cabinet frame and a margin.
 */
export const FRAME_HALF_WIDTH = 0.36;

/**
 * Where a dart leaves the hand in a landscape window, in the camera's frame (metres: +x right,
 * +y up, -z forward). `releasePoint` moves it in for narrower windows.
 */
export const RELEASE_POINT = Object.freeze({ x: 0.1, y: -0.06, z: -0.6 });
/** The release point stays within this share of the view's half-width and half-height. */
export const RELEASE_INSET = 0.6;
/** Windows of this shape (width / height) and wider are landscape ones: the hand comes from below there. */
export const LANDSCAPE_FROM = 1.32;
/** How far the release point drops, in metres, for each metre a narrow view moves it in. */
const NARROW_DROP = 0.36;
/**
 * How far the release point rises, in metres, by the window's shape (width / height): in one that is nearly
 * square the arm comes in from the side, above the settings' button (`hand/hand-view.ts`), and the board
 * leaves the room for it to do so higher up. From `LANDSCAPE_FROM` on, the arm comes from below.
 */
const SQUARE_RISE: readonly (readonly [aspect: number, rise: number])[] = [
  [0.65, 0],
  [0.8, 0.003],
  [0.9, 0.005],
  [1, 0.009],
  [1.2, 0.013],
  [1.32, 0.013],
];

/**
 * Where a dart leaves the hand in a view of `aspect` (width / height) and vertical field of view
 * `fovDeg`: `RELEASE_POINT`, pulled towards the middle when the view is too narrow or short for
 * it, so the dart always starts on screen. A tall view has its room below the board, so there the
 * point drops as it moves in, which keeps the hand off the board. In a nearly square one it is higher.
 */
export function releasePoint(
  aspect: number,
  fovDeg: number,
): { readonly x: number; readonly y: number; readonly z: number } {
  const depth = -RELEASE_POINT.z;
  const halfHeight = depth * Math.tan((fovDeg * Math.PI) / 360);
  const halfWidth = halfHeight * aspect;
  if (!(halfWidth > 0) || !(halfHeight > 0)) return RELEASE_POINT;
  const x = Math.min(RELEASE_POINT.x, halfWidth * RELEASE_INSET);
  const rise = aspect < LANDSCAPE_FROM ? between(SQUARE_RISE, aspect) : 0;
  const drop = (RELEASE_POINT.x - x) * NARROW_DROP - rise;
  return {
    x,
    y: -Math.min(-RELEASE_POINT.y + drop, halfHeight * RELEASE_INSET),
    z: RELEASE_POINT.z,
  };
}

/** The value at `x` between the nearest two of `points`, which are in order. Past an end, the end's. */
export function between(
  points: readonly (readonly [x: number, value: number])[],
  x: number,
): number {
  const next = points.findIndex(([at]) => at >= x);
  const to = points[next < 0 ? points.length - 1 : next];
  const from = points[Math.max(0, next - 1)];
  if (to === undefined || from === undefined) return 0;
  if (next <= 0) return to[1];
  return from[1] + ((to[1] - from[1]) * (x - from[0])) / (to[0] - from[0]);
}

/**
 * Where an opponent's dart comes from, in the camera's frame: beside the player on the left, just
 * outside the view, at the height the player's own darts leave at. The hand on screen is the
 * player's, so no other dart may leave from it.
 */
export function opponentReleasePoint(
  aspect: number,
  fovDeg: number,
): { readonly x: number; readonly y: number; readonly z: number } {
  const { y, z } = releasePoint(aspect, fovDeg);
  const halfWidth = -z * Math.tan((fovDeg * Math.PI) / 360) * aspect;
  return { x: -(halfWidth > 0 ? halfWidth : RELEASE_POINT.x) * 1.15, y, z };
}

/**
 * The vertical field of view, in degrees, for a window of `aspect` (width / height) and an eye
 * `distance` metres from the board: `BASE_FOV_DEG`, widened when needed so the view is at least
 * `FRAME_HALF_WIDTH` wide on each side of the centre.
 */
export function verticalFovDeg(aspect: number, distance: number): number {
  if (!(aspect > 0) || !(distance > 0) || !Number.isFinite(aspect) || !Number.isFinite(distance)) {
    return BASE_FOV_DEG;
  }
  const fitDeg = (2 * Math.atan(FRAME_HALF_WIDTH / (distance * aspect)) * 180) / Math.PI;
  return Math.min(MAX_FOV_DEG, Math.max(BASE_FOV_DEG, fitDeg));
}
