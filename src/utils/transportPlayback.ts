// Pure, independently-testable playback math for the Transport Control bar
// (containers/TransportControlBar.tsx). Kept free of Redux/React so the
// mode/reverse/range advancement logic can be unit tested directly.
//
// Mode semantics (Loop/Play Once/Ping-Pong are a single mutually-exclusive
// dropdown choice; Reverse is an independent checkbox that applies to any
// of the three -- see redux/types.ts's TransportPlaybackMode doc comment):
//  - loop: advances in `reverse`'s direction, wrapping around to the other
//    end when it runs off either end. Never stops on its own.
//  - playOnce: advances in `reverse`'s direction once, then stops
//    (`stopped: true`) the instant it reaches the far end -- it does not
//    wrap or bounce.
//  - pingPong: bounces back and forth between the two ends indefinitely.
//    `reverse` only picks the *initial* direction (see
//    computeInitialPlaybackState) -- the bounce direction then persists
//    and flips at each endpoint regardless of `reverse`.

import { TransportPlaybackMode, TransportRangeMode } from '../redux/types';

export type PlaybackDirection = 1 | -1;

export interface PlaybackState {
  /** 0-based index into the *resolved* frame sequence (see
   *  resolveEffectiveFrameIndices below) -- NOT a screen-list index. */
  position: number;
  /** Current direction of travel. Only meaningful for 'pingPong' (loop/
   *  playOnce always travel in `reverse`'s fixed direction every tick). */
  direction: PlaybackDirection;
}

export interface PlaybackStepResult {
  state: PlaybackState;
  /** True once a 'playOnce' pass has reached the far end -- the caller
   *  should stop playback (e.g. dispatch setTransportPlaying(false)) and
   *  not advance any further. Always false for 'loop'/'pingPong'. */
  stopped: boolean;
}

/** The starting position/direction for a freshly-started playback pass. */
export function computeInitialPlaybackState(reverse: boolean, sequenceLength: number): PlaybackState {
  return {
    position: reverse ? Math.max(0, sequenceLength - 1) : 0,
    direction: reverse ? -1 : 1,
  };
}

/** Advance one tick. `sequenceLength` is the number of frames in the
 *  resolved playback range (see resolveEffectiveFrameIndices) -- NOT the
 *  total project frame count. */
export function computeNextPlaybackStep(
  current: PlaybackState,
  sequenceLength: number,
  mode: TransportPlaybackMode,
  reverse: boolean,
): PlaybackStepResult {
  if (sequenceLength <= 1) {
    // Nothing to advance to -- a single-frame (or empty) range "completes"
    // immediately under Play Once, and never moves under Loop/Ping-Pong.
    return { state: current, stopped: mode === 'playOnce' };
  }

  if (mode === 'loop') {
    const dir: PlaybackDirection = reverse ? -1 : 1;
    let next = current.position + dir;
    if (next > sequenceLength - 1) next = 0;
    else if (next < 0) next = sequenceLength - 1;
    return { state: { position: next, direction: dir }, stopped: false };
  }

  if (mode === 'playOnce') {
    const dir: PlaybackDirection = reverse ? -1 : 1;
    const next = current.position + dir;
    // Stop the instant the pass *reaches* the far end -- not only once it
    // would overshoot past it -- since there's nowhere further to advance
    // to in a single, non-wrapping pass.
    if (dir === 1 && next >= sequenceLength - 1) {
      return { state: { position: sequenceLength - 1, direction: dir }, stopped: true };
    }
    if (dir === -1 && next <= 0) {
      return { state: { position: 0, direction: dir }, stopped: true };
    }
    return { state: { position: next, direction: dir }, stopped: false };
  }

  // pingPong: bounce indefinitely. `direction` persists across ticks
  // (flips at each endpoint) rather than being re-derived from `reverse`
  // every tick -- only the initial direction (computeInitialPlaybackState)
  // depends on `reverse`. Bouncing re-enters at one step in from the
  // endpoint (not the endpoint itself again) so the same frame is never
  // shown twice in a row.
  let { position, direction } = current;
  let next = position + direction;
  if (next > sequenceLength - 1) {
    direction = -1;
    next = sequenceLength - 2;
  } else if (next < 0) {
    direction = 1;
    next = 1;
  }
  // Clamp defensively for sequenceLength === 2 (next could compute to -1/2
  // in degenerate cases above); not expected in practice given the
  // sequenceLength <= 1 early-return, but cheap to guard.
  next = Math.max(0, Math.min(sequenceLength - 1, next));
  return { state: { position: next, direction }, stopped: false };
}

/** Resolve which *screen-list indices* (src/redux/screensSelectors.ts's
 *  getScreens order) a playback pass should cover, in playback order,
 *  given the current range-mode settings:
 *   - 'all': every screen, in tab order.
 *   - 'startEnd': the inclusive index range [rangeStart, rangeEnd]
 *     (order-independent -- a reversed start/end is treated the same as
 *     forward, since `reverse` is a separate, orthogonal control).
 *   - 'selected': whatever frames are in `selectedFrames` (framebuf ids,
 *     Ctrl/Cmd+Click selection order from Screens.selectedFrames), mapped
 *     to their current screen-list index. Ids no longer present in
 *     `screensList` are silently dropped.
 *  Returns an empty array when there's nothing to play. */
export function resolveEffectiveFrameIndices(
  rangeMode: TransportRangeMode,
  rangeStart: number,
  rangeEnd: number,
  screensList: readonly number[],
  selectedFrames: readonly number[],
): number[] {
  const n = screensList.length;
  if (rangeMode === 'selected') {
    const out: number[] = [];
    for (const id of selectedFrames) {
      const idx = screensList.indexOf(id);
      if (idx !== -1) out.push(idx);
    }
    return out;
  }
  if (rangeMode === 'startEnd') {
    if (n === 0) return [];
    const start = Math.max(0, Math.min(rangeStart, n - 1));
    const end = Math.max(0, Math.min(rangeEnd, n - 1));
    const lo = Math.min(start, end);
    const hi = Math.max(start, end);
    const out: number[] = [];
    for (let i = lo; i <= hi; i++) out.push(i);
    return out;
  }
  // 'all'
  return Array.from({ length: n }, (_, i) => i);
}
