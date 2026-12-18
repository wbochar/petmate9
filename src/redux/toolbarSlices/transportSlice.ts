// Transport Control bar domain slice (Animation Tools feature), following
// the same extraction pattern as lineDrawSlice.ts/findReplaceSlice.ts.
//
// All of this is session-only UI/playback state -- NOT persisted to
// Settings or workspace (.petmate) files, same as canvasGrid/
// lineDrawChunkyMode and other ephemeral per-session toolbar booleans. See
// containers/TransportControlBar.tsx for the component that owns the
// interval-driven playback engine, and utils/transportPlayback.ts for the
// pure index-advancement math.

import { TransportPlaybackMode, TransportRangeMode } from '../types';
import { createAction, updateField } from '../typeUtils';

/** Allowed FPS presets shown in the Transport Control bar's dropdown. */
export const TRANSPORT_FPS_PRESETS: readonly number[] = [1, 2, 4, 8, 12, 16, 24];
export const DEFAULT_TRANSPORT_FPS = 8;

export const transportActionCreators = {
  setTransportOpen: (flag: boolean) => createAction('Toolbar/SET_TRANSPORT_OPEN', flag),
  setTransportPlaying: (flag: boolean) => createAction('Toolbar/SET_TRANSPORT_PLAYING', flag),
  setTransportMode: (mode: TransportPlaybackMode) => createAction('Toolbar/SET_TRANSPORT_MODE', mode),
  setTransportReverse: (flag: boolean) => createAction('Toolbar/SET_TRANSPORT_REVERSE', flag),
  setTransportFps: (fps: number) => createAction('Toolbar/SET_TRANSPORT_FPS', fps),
  setTransportRangeMode: (mode: TransportRangeMode) => createAction('Toolbar/SET_TRANSPORT_RANGE_MODE', mode),
  setTransportRangeStart: (index: number) => createAction('Toolbar/SET_TRANSPORT_RANGE_START', index),
  setTransportRangeEnd: (index: number) => createAction('Toolbar/SET_TRANSPORT_RANGE_END', index),
};

/** Handles only the Transport Control action types, returning `state`
 *  unchanged for everything else -- composed into Toolbar.reducer's
 *  pipeline in toolbar.ts. See findReplaceReducer's doc comment for why
 *  `action` is loosely typed here. */
export function transportReducer<State extends {
  transportOpen: boolean;
  transportPlaying: boolean;
  transportMode: TransportPlaybackMode;
  transportReverse: boolean;
  transportFps: number;
  transportRangeMode: TransportRangeMode;
  transportRangeStart: number;
  transportRangeEnd: number;
}>(state: State, action: { type: string; data?: any }): State {
  switch (action.type) {
    case 'Toolbar/SET_TRANSPORT_OPEN':
      return updateField(state, 'transportOpen', action.data);
    case 'Toolbar/SET_TRANSPORT_PLAYING':
      return updateField(state, 'transportPlaying', action.data);
    case 'Toolbar/SET_TRANSPORT_MODE':
      return updateField(state, 'transportMode', action.data);
    case 'Toolbar/SET_TRANSPORT_REVERSE':
      return updateField(state, 'transportReverse', action.data);
    case 'Toolbar/SET_TRANSPORT_FPS':
      return updateField(state, 'transportFps', action.data);
    case 'Toolbar/SET_TRANSPORT_RANGE_MODE':
      return updateField(state, 'transportRangeMode', action.data);
    case 'Toolbar/SET_TRANSPORT_RANGE_START':
      return updateField(state, 'transportRangeStart', action.data);
    case 'Toolbar/SET_TRANSPORT_RANGE_END':
      return updateField(state, 'transportRangeEnd', action.data);
    default:
      return state;
  }
}
