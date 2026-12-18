
import { Action, Dispatch } from 'redux'
import { ThunkAction } from 'redux-thunk';

import * as selectors from './selectors'
import {
  getScreens,
  getCurrentScreenIndex,
  getCurrentScreenFramebufIndex
} from './screensSelectors'

import {
  Framebuffer,
  DEFAULT_BACKGROUND_COLOR,
  DEFAULT_BORDER_COLOR,
  CHARSET_DIRART,
  CHARSET_C128_UPPER,
  CHARSET_C128_VDC,
  CHARSET_C16_UPPER,
  CHARSET_PET_UPPER,
  CHARSET_VIC20_UPPER,
  CHARSET_UPPER,

} from './editor'

import { Toolbar } from './toolbar';
import * as customFontsRedux from './customFonts';

import {
  RootState,
  Screens,
  DEFAULT_FB_WIDTH,
  Framebuf,
  AppDispatch,
  DeletedFrameSnapshot,
  MAX_DELETED_FRAMES,
} from './types'
import { ActionsUnion, createAction, DispatchPropsFromActions } from './typeUtils'

import { makeScreenName, makeDirArtName } from './utils'
import { arrayMove } from '../external/react-sortable-hoc'
import * as fp from '../utils/fp'
import { promptProceedWithUnsavedChangesInFramebuf, promptProceedWithUnsavedChangesInFramebufs } from '../utils';
import { getColorGroup } from '../utils/palette';
import { frameNamingTokens } from '../utils/platformChecks';
import { electron } from '../utils/electronImports';
import { parseClipboardFramebufferPayload, parseClipboardFramebufferPayloadMulti } from '../utils/clipboardFramebuffer';

/** Switch the global foreground-colour group (and PET's force-foreground
 *  flags) to match a newly created screen's charset/width, and clamp the
 *  selected Box/Texture preset indices for that group. Mirrors the logic
 *  in Editor.tsx's componentDidUpdate, but is dispatched directly here so
 *  the correct default colour (see DEFAULT_COLORS_BY_GROUP) is selected
 *  deterministically as part of screen creation itself -- previously this
 *  only ever happened as an indirect side effect of the Editor component
 *  noticing the new framebuf's charset after the fact, which left the
 *  color picker showing the previous group's (possibly out-of-range)
 *  color selected instead of the new platform's default. */
function switchColorGroupForNewScreen(
  // AppDispatch (not plain Dispatch) -- clampSelectedPresetIndices below is
  // a thunk (it needs to read state.settings.saved.boxPresetsByGroup/
  // texturePresetsByGroup, which a reducer can't do; see redux/toolbar.ts).
  dispatch: AppDispatch,
  prevGroup: string,
  charset: string,
  width: number
) {
  const newGroup = getColorGroup(charset, width);
  if (prevGroup === newGroup) {
    return;
  }
  dispatch(Toolbar.actions.switchForegroundGroup(prevGroup, newGroup));
  dispatch(Toolbar.actions.clampSelectedPresetIndices(newGroup));
  if (newGroup === 'pet') {
    dispatch(Toolbar.actions.setBoxForceForeground(true));
    dispatch(Toolbar.actions.setTextureForceForeground(true));
  }
}

export const ADD_SCREEN_AND_FRAMEBUF = 'ADD_SCREEN_AND_FRAMEBUF'
// Atomically removes a screen tab AND its backing framebuffer (handled at
// the top-level reducer in src/reducers/index.ts, mirroring
// ADD_SCREEN_AND_FRAMEBUF), remapping every other index-based reference
// (screens.list entries, toolbar.framebufUIState keys) that pointed past
// the removed framebuf's slot. Without this, REMOVE_FRAMEBUF was never
// dispatched at all and every deleted screen's framebuffer (and undo
// history) leaked for the rest of the session.
export const REMOVE_SCREEN_AND_FRAMEBUF = 'REMOVE_SCREEN_AND_FRAMEBUF'

const ADD_SCREEN = 'ADD_SCREEN'
const REMOVE_SCREEN = 'REMOVE_SCREEN'
const SET_CURRENT_SCREEN_INDEX = 'SET_CURRENT_SCREEN_INDEX'
const SET_SCREEN_ORDER = 'SET_SCREEN_ORDER'
const NEXT_SCREEN = 'NEXT_SCREEN'
const ADD_DIRART = 'ADD_DIRART'
const MOVE_SCREEN = 'MOVE_SCREEN'
// Ctrl/Cmd+Click multi-selection of frame tabs (see FramebufferTabs.tsx).
// `selectedFrames` holds framebuf ids in selection order -- TOGGLE adds/
// removes one id, CLEAR empties the whole selection (e.g. on a plain click).
const TOGGLE_FRAME_SELECTION = 'TOGGLE_FRAME_SELECTION'
const CLEAR_FRAME_SELECTION = 'CLEAR_FRAME_SELECTION'
// "Restore Deleted Frame" LIFO stack (see DeletedFrameSnapshot in
// redux/types.ts). PUSH is dispatched by removeScreenNoPrompt right before
// the atomic REMOVE_SCREEN_AND_FRAMEBUF action; POP is dispatched by
// restoreLastDeletedFrame once it has read (and is about to reinsert) the
// top-of-stack snapshot.
const PUSH_DELETED_FRAME = 'PUSH_DELETED_FRAME'
const POP_DELETED_FRAME = 'POP_DELETED_FRAME'

interface AddScreenArgs {
  framebufId: number;
  insertAfterIndex: number;
};

const actionCreators = {
  addScreen: (framebufId: number, insertAfterIndex: number) => createAction(ADD_SCREEN, { framebufId, insertAfterIndex } as AddScreenArgs),
  addScreenAndFramebuf: (insertAfterIndex?: number) => createAction(ADD_SCREEN_AND_FRAMEBUF, insertAfterIndex),
  /** Low-level primitive: removes only the screen-list entry at `index`,
   *  with no framebuffer cleanup or `current` adjustment. Kept for unit
   *  testing the screens-slice reducer in isolation -- the real removal
   *  flow (see `removeScreen` thunk below) dispatches the top-level
   *  `removeScreenAndFramebuf` action instead so the framebuffer and any
   *  index-dependent state are kept in sync. */
  removeScreenAction: (index: number) => createAction(REMOVE_SCREEN, index),
  removeScreenAndFramebuf: (screenIndex: number) => createAction(REMOVE_SCREEN_AND_FRAMEBUF, screenIndex),
  moveScreen: (dir: number) => createAction(MOVE_SCREEN, dir),
  setCurrentScreenIndex: (index: number) => createAction(SET_CURRENT_SCREEN_INDEX, index),
  setScreenOrder: (screens: number[]) => createAction(SET_SCREEN_ORDER, screens),
  nextScreen: (dir: number) => createAction(NEXT_SCREEN, dir),
  addDirArt: (framebufId: number, insertAfterIndex: number) => createAction(ADD_DIRART, { framebufId, insertAfterIndex } as AddScreenArgs),
  toggleFrameSelection: (framebufId: number) => createAction(TOGGLE_FRAME_SELECTION, framebufId),
  clearFrameSelection: () => createAction(CLEAR_FRAME_SELECTION),
  pushDeletedFrame: (snapshot: DeletedFrameSnapshot) => createAction(PUSH_DELETED_FRAME, snapshot),
  popDeletedFrame: () => createAction(POP_DELETED_FRAME),
};

/** Core atomic removal, shared by `removeScreen` and `removeScreens`: no
 *  unsaved-changes prompt (callers must confirm first). Snapshots the
 *  target screen's framebuf content + UI state onto the "Restore Deleted
 *  Frame" stack (see DeletedFrameSnapshot in redux/types.ts) before
 *  dispatching the atomic remove action, so the deletion can be undone via
 *  Frames \u2192 Restore Deleted Frame. */
function removeScreenNoPrompt(index: number): ThunkAction<void, RootState, undefined, Action> {
  return (dispatch, getState) => {
    const state = getState();
    const numScreens = getScreens(state).length;
    if (numScreens <= 1) {
      // Don't allow deletion of the last framebuffer
      return;
    }
    if (index === -1) {
      index = getCurrentScreenIndex(state);
    }
    const fbId = state.screens.list[index];
    if (fbId === undefined) {
      return;
    }
    const framebuf = selectors.getFramebufByIndex(state, fbId);
    if (framebuf) {
      dispatch(actionCreators.pushDeletedFrame({
        screenIndex: index,
        framebuf,
        uiState: selectors.getFramebufUIState(state, fbId),
      }));
    }
    // Single atomic action: removes the screen tab, its framebuffer, and
    // remaps every other affected index. `current` is only adjusted when
    // removing the active tab (or a tab before it) -- removing some
    // other tab no longer forcibly switches the user away from what
    // they're currently editing.
    dispatch(actions.removeScreenAndFramebuf(index));
  };
}

function removeScreen(index: number): ThunkAction<void, RootState, undefined, Action>  {
  return (dispatch, getState) => {
    const state = getState()
    const numScreens = getScreens(state).length
    if (numScreens <= 1) {
      // Don't allow deletion of the last framebuffer
      return;
    }
    // Resolve "current screen" BEFORE prompting -- previously this happened
    // after the prompt, so a -1 ("remove current") call looked up
    // state.screens.list[-1] (undefined) for the unsaved-changes check,
    // which always reported "changed" and forced a confirmation dialog
    // even when the current screen had no unsaved changes.
    if (index === -1) {
      index = getCurrentScreenIndex(state)
    }
    if (promptProceedWithUnsavedChangesInFramebuf(state, state.screens.list[index], {
      title: 'Remove',
      detail: 'Removing the screen can be restored afterward via Frames \u2192 Restore Deleted Frame.'
    })) {
      dispatch(removeScreenNoPrompt(index));
    }
  }
}


/** Multi-selection variant of removeScreen: removes every screen whose
 * framebuf id is in `framebufIds` (e.g. FramebufferTabs.tsx's Remove on a
 * 2+ Ctrl/Cmd+Click selection). A single unsaved-changes confirmation
 * covers the whole batch (rather than one dialog per screen) -- previously
 * this looped `removeScreen` per id, which prompted once for every
 * selected screen that had unsaved changes. Each id's *current*
 * screen-list index is re-resolved right before removing it (via
 * `list.indexOf`), so removals are processed highest-index-first -- this
 * way no not-yet-removed id's index is ever invalidated by an earlier
 * removal in the same batch. Clears the selection once done. */
function removeScreens(framebufIds: number[]): ThunkAction<void, RootState, undefined, Action> {
  return (dispatch, getState) => {
    const state = getState();
    if (!promptProceedWithUnsavedChangesInFramebufs(state, framebufIds, {
      title: 'Remove',
      detail: `Removing ${framebufIds.length} screens. Each can be restored afterward via Frames \u2192 Restore Deleted Frame (one at a time).`
    })) {
      dispatch(actionCreators.clearFrameSelection());
      return;
    }
    // Re-resolve indices fresh every iteration -- do NOT precompute indices
    // up front, since each removal shifts every subsequent id's index.
    const remaining = [...framebufIds];
    while (remaining.length > 0) {
      const curState = getState();
      const list = getScreens(curState);
      // Pick whichever remaining id currently sits at the highest index so
      // removing it never shifts any other remaining id's index.
      let bestId: number | null = null;
      let bestIdx = -1;
      for (const id of remaining) {
        const idx = list.indexOf(id);
        if (idx > bestIdx) {
          bestIdx = idx;
          bestId = id;
        }
      }
      if (bestId === null || bestIdx === -1) {
        // Nothing left resolves to a real screen -- stop to avoid looping forever.
        break;
      }
      remaining.splice(remaining.indexOf(bestId), 1);
      // removeScreenNoPrompt itself bails out (no-op) once only one screen
      // remains -- the unsaved-changes prompt was already handled above.
      dispatch(removeScreenNoPrompt(bestIdx));
    }
    dispatch(actionCreators.clearFrameSelection());
  };
}

/** Pops the most recently deleted frame (see DeletedFrameSnapshot in
 *  redux/types.ts) and reinserts it at (approximately) its original
 *  screen-list position. No-op when the stack is empty. Restoring a batch
 *  of several deletions is done one call at a time (LIFO order), not as a
 *  single "undo the whole batch" action -- see redux/types.ts's
 *  DeletedFrameSnapshot doc comment for why this is a separate mechanism
 *  from redux-undo's per-framebuf Ctrl+Z history. */
function restoreLastDeletedFrame(): ThunkAction<void, RootState, undefined, Action> {
  return (dispatch, getState) => {
    const stack = getState().screens.deletedFrames;
    if (stack.length === 0) {
      return;
    }
    const snapshot = stack[stack.length - 1];
    dispatch(actionCreators.popDeletedFrame());
    const insertAfterIndex = snapshot.screenIndex - 1;
    dispatch(actionCreators.addScreenAndFramebuf(insertAfterIndex));
    dispatch((dispatch, getState) => {
      const state = getState();
      const newScreenIdx = getCurrentScreenIndex(state);
      const newFramebufIdx = getScreens(state)[newScreenIdx];
      dispatch(Framebuffer.actions.copyFramebuf({
        ...snapshot.framebuf,
      }, newFramebufIdx));
      if (snapshot.uiState) {
        dispatch(Toolbar.actions.setFramebufUIState(newFramebufIdx, snapshot.uiState));
      }
    });
  };
}

/** Shared by the Frames → Remove menu command (src/index.ts) and any future
 *  keyboard shortcut: removes the whole Ctrl/Cmd+Click multi-selection when
 *  2+ frames are selected (matching the tab context menu's group Remove),
 *  otherwise falls back to removing just the current screen -- previously
 *  these call sites always removed only the current screen regardless of
 *  an active multi-selection, which looked like "nothing happens" when the
 *  user expected the whole selected group to be removed. */
function removeCurrentOrSelectedScreens(): ThunkAction<void, RootState, undefined, Action> {
  return (dispatch, getState) => {
    const selected = getState().screens.selectedFrames;
    if (selected.length >= 2) {
      dispatch(removeScreens(selected));
    } else {
      dispatch(removeScreen(-1));
    }
  };
}

/** Duplicate counterpart to removeCurrentOrSelectedScreens -- see its doc
 *  comment. Used by the Frames → Duplicate menu command. */
function cloneCurrentOrSelectedScreens(): ThunkAction<void, RootState, undefined, Action> {
  return (dispatch, getState) => {
    const selected = getState().screens.selectedFrames;
    if (selected.length >= 2) {
      dispatch(cloneScreens(selected));
    } else {
      dispatch(cloneScreen(-1));
    }
  };
}

/** Naming-scheme templates offered by the "Rename All Frames..." dialog
 *  (RenameFramesModal.tsx). Tokens are substituted by `resolveFrameName`
 *  below: `{computer}`/`{frametype}` come from `frameNamingTokens` (see
 *  utils/platformChecks.ts), `{dimensions}` is the frame's `WxH`, `{text}`
 *  is user-supplied free text, and `{n}` is a zero-padded incrementing
 *  counter. The first entry mirrors the original default naming scheme
 *  (see `makeScreenName` in redux/utils.js). */
export const RENAME_FRAME_TEMPLATES: { label: string; template: string }[] = [
  { label: 'System Default (screen_001)', template: 'screen_{n}' },
  { label: 'Computer + Dimensions + Index', template: '{computer}_{dimensions}_{n}' },
  { label: 'Computer + Frame Type + Index', template: '{computer}_{frametype}_{n}' },
  { label: 'Computer + Dimensions + Frame Type + Index', template: '{computer}_{dimensions}_{frametype}_{n}' },
  { label: 'Dimensions + Index', template: '{dimensions}_{n}' },
  { label: 'Custom Text + Index', template: '{text}_{n}' },
  { label: 'Custom Text + Dimensions + Index', template: '{text}_{dimensions}_{n}' },
];

export interface RenameFrameTokens {
  computer: string;
  dimensions: string;
  frameType: string;
  customText: string;
  n: number;
  padWidth: number;
}

/** Pure template-substitution helper, exported for unit testing. */
export function resolveFrameName(template: string, tokens: RenameFrameTokens): string {
  const nStr = String(Math.max(0, Math.trunc(tokens.n))).padStart(Math.max(1, tokens.padWidth), '0');
  return template
    .replace(/\{computer\}/g, tokens.computer)
    .replace(/\{dimensions\}/g, tokens.dimensions)
    .replace(/\{frametype\}/g, tokens.frameType)
    .replace(/\{text\}/g, tokens.customText)
    .replace(/\{n\}/g, nStr);
}

/** Renames every framebuf in `framebufIds` (screen order) according to
 *  `template`, resolving each frame's own `{computer}`/`{dimensions}`/
 *  `{frametype}` tokens individually while sharing a single incrementing
 *  `{n}` counter (starting at `opts.startIndex`) and `{text}` value across
 *  the whole batch. Used by the "Rename All Frames..." dialog
 *  (RenameFramesModal.tsx). */
export function renameFrames(
  framebufIds: number[],
  template: string,
  opts: { startIndex: number; padWidth: number; customText: string }
): ThunkAction<void, RootState, undefined, Action> {
  return (dispatch, getState) => {
    let n = opts.startIndex;
    for (const fbId of framebufIds) {
      const framebuf = selectors.getFramebufByIndex(getState(), fbId);
      if (!framebuf) {
        n++;
        continue;
      }
      const { computer, frameType } = frameNamingTokens(framebuf);
      const name = resolveFrameName(template, {
        computer,
        frameType,
        dimensions: `${framebuf.width}x${framebuf.height}`,
        customText: opts.customText,
        n,
        padWidth: opts.padWidth,
      });
      dispatch(Framebuffer.actions.setName(name, fbId));
      n++;
    }
  };
}

function moveScreen(dir: number): ThunkAction<void, RootState, undefined, Action>  {
  return (dispatch, getState) => {


    const state = getState()
    const lastIdx = getScreens(state).length-1

    const idx = getCurrentScreenIndex(state)
    var screens = getScreens(state);
    const destIdx =  idx + dir

    if(destIdx>=0 && destIdx<=lastIdx)
     dispatch(actions.setScreenOrder( arrayMove(screens, idx, destIdx)))




  }
}

export function addScreenPlusFramebuf(sourceFramebufIndex: number, fb: Framebuf): ThunkAction<void, RootState, undefined, Action>  {

  return (dispatch, getState) => {
    const state = getState()
    // Always insert the pasted screen right after whichever screen is
    // currently active (consistent whether paste was triggered via
    // keyboard shortcut or a specific tab's context menu). `sourceFramebufIndex`
    // is a *framebuf* id (identifying where the pasted UI state -- zoom/pan --
    // should be copied from), not a screen-list index: it must not be reused
    // as the insertion index below. Previously this function discarded the
    // caller-supplied value entirely and then mistakenly reused the
    // current *screen* index as if it were a framebuf id when looking up
    // the UI state to copy, which only happened to look right before any
    // screen reorder/delete.
    const insertAfterIndex = getCurrentScreenIndex(state)
    dispatch(actionCreators.addScreenAndFramebuf(insertAfterIndex));
    dispatch((dispatch, getState) => {
      const state = getState()
      const newScreenIdx = getCurrentScreenIndex(state)
      const newFramebufIdx = getScreens(state)[newScreenIdx]


      dispatch(Framebuffer.actions.copyFramebuf({
        ...fb,
      }, newFramebufIdx));
      dispatch(Toolbar.actions.setFramebufUIState(newFramebufIdx, selectors.getFramebufUIState(state, sourceFramebufIndex)));
    })
  }
}


/**
 * Shared implementation for both paste entry points (Ctrl+V via
 * `toolbar.ts`'s `pasteFrame`, and the tab context menu's Paste via
 * `FramebufferTabs.tsx`'s `handlePasteTab`).
 *
 * Centralizing this here -- rather than each call site independently
 * JSON.parse-ing and dispatching -- fixes two issues that previously only
 * affected whichever call site happened to be touched: the pasted data's
 * shape was never validated beyond "JSON.parse didn't throw" (a malformed
 * `framebufs` payload could corrupt the new screen or crash downstream
 * rendering), and any custom font embedded alongside the copy (see
 * `charsets` in `utils/exporters/json.ts`'s `getJSON`) was silently
 * discarded instead of being restored -- so pasting a framebuf that uses a
 * custom font (e.g. copied from a different session/window where that
 * font's id no longer resolves) fell back to the default ROM font.
 */
function pasteFramebufferFromClipboard(sourceFramebufIndex: number): ThunkAction<void, RootState, undefined, Action> {
  return (dispatch, getState) => {
    if (!electron.clipboard.has('petmate/framebuffer')) {
      return;
    }
    const raw = Buffer.from(
      electron.clipboard.readBuffer('petmate/framebuffer')
    ).toString();
    const result = parseClipboardFramebufferPayload(raw);
    if (!result.ok) {
      console.error(result.reason);
      alert(`Failed to paste: ${result.reason}`);
      return;
    }
    const { framebuf, charsets } = result.data;
    const existingFonts = getState().customFonts;
    Object.entries(charsets).forEach(([id, cf]) => {
      // Don't clobber a font already registered under this id (e.g. pasting
      // back into the same document the copy came from).
      if (existingFonts[id] || !cf || !Array.isArray(cf.bits)) {
        return;
      }
      // Older copies (made before charOrder was embedded -- see
      // buildCustomFontData in utils/exporters/json.ts) won't have a
      // charOrder; fall back to the identity ordering rather than dropping
      // the font entirely.
      const charOrder = Array.isArray(cf.charOrder)
        ? cf.charOrder
        : Array.from({ length: 256 }, (_, i) => i);
      dispatch(customFontsRedux.actions.addCustomFont(id, cf.name ?? id, { bits: cf.bits, charOrder }));
    });
    dispatch(addScreenPlusFramebuf(sourceFramebufIndex, framebuf));
  };
}

/** Multi-frame variant of pasteFramebufferFromClipboard, used by
 *  FramebufferTabs.tsx's group Paste. Reads the same `petmate/framebuffer`
 *  clipboard slot via parseClipboardFramebufferPayloadMulti (which accepts
 *  both the legacy single-object shape and the new array shape written by
 *  group Copy's `getJSONMulti` -- see utils/clipboardFramebuffer.ts), then
 *  inserts every frame in clipboard order via addScreenPlusFramebuf. Each
 *  call makes its new screen current and the *next* call's insertion point
 *  is "right after current" -- so looping in order naturally chains the
 *  pasted frames together, immediately after the originally-active screen,
 *  in their original copy/selection order. */
function pasteFramebuffersFromClipboard(sourceFramebufIndex: number): ThunkAction<void, RootState, undefined, Action> {
  return (dispatch, getState) => {
    if (!electron.clipboard.has('petmate/framebuffer')) {
      return;
    }
    const raw = Buffer.from(
      electron.clipboard.readBuffer('petmate/framebuffer')
    ).toString();
    const result = parseClipboardFramebufferPayloadMulti(raw);
    if (!result.ok) {
      console.error(result.reason);
      alert(`Failed to paste: ${result.reason}`);
      return;
    }
    const { framebufs, charsets } = result.data;
    const existingFonts = getState().customFonts;
    Object.entries(charsets).forEach(([id, cf]) => {
      if (existingFonts[id] || !cf || !Array.isArray(cf.bits)) {
        return;
      }
      const charOrder = Array.isArray(cf.charOrder)
        ? cf.charOrder
        : Array.from({ length: 256 }, (_, i) => i);
      dispatch(customFontsRedux.actions.addCustomFont(id, cf.name ?? id, { bits: cf.bits, charOrder }));
    });
    for (const framebuf of framebufs) {
      dispatch(addScreenPlusFramebuf(sourceFramebufIndex, framebuf));
    }
  };
}

function cloneScreen(index: number): ThunkAction<void, RootState, undefined, Action>  {
  return (dispatch, getState) => {
    const state = getState()
    if(index===-1)
    {
      index = getCurrentScreenIndex(state)
    }
    const fbidx = getScreens(state)[index]
    const framebuf = selectors.getFramebufByIndex(state, fbidx);
    if (framebuf === null) {
      return;
    }
    dispatch(actionCreators.addScreenAndFramebuf(index));
    dispatch((dispatch, getState) => {
      const state = getState()
      const newScreenIdx = getCurrentScreenIndex(state)
      const newFramebufIdx = getScreens(state)[newScreenIdx]
      dispatch(Framebuffer.actions.copyFramebuf({
        ...framebuf,
        name: makeScreenName(newFramebufIdx)
      }, newFramebufIdx));
      dispatch(Toolbar.actions.setFramebufUIState(newFramebufIdx, selectors.getFramebufUIState(state, fbidx)));
    })
  }
}

/** Multi-selection variant of cloneScreen: clones every screen whose
 *  framebuf id is in `framebufIds`, in that order. Each id's current index
 *  is re-resolved (`list.indexOf`) right before cloning it -- cloneScreen
 *  inserts its copy immediately after the source and only shifts indices
 *  *after* that point, so resolving fresh each iteration keeps every
 *  not-yet-cloned id's lookup correct even as earlier clones are inserted. */
function cloneScreens(framebufIds: number[]): ThunkAction<void, RootState, undefined, Action> {
  return (dispatch, getState) => {
    for (const id of framebufIds) {
      const idx = getScreens(getState()).indexOf(id);
      if (idx === -1) continue;
      dispatch(cloneScreen(idx));
    }
  };
}

function newScreen(): ThunkAction<void, RootState, undefined, Action> {
  return (dispatch, getState) => {
    const state = getState()
    const defaultZoomLevel = Math.max(1, Math.min(8, state.settings.saved.defaultZoomLevel ?? 2));
    const defaultBorderOn = state.settings.saved.defaultBorderOn ?? true;
    let colors = {
      backgroundColor: DEFAULT_BACKGROUND_COLOR,
      borderColor: DEFAULT_BORDER_COLOR
    }
    const framebuf = selectors.getCurrentFramebuf(state);
    if (framebuf !== null) {
      colors = {
        backgroundColor: DEFAULT_BACKGROUND_COLOR,
        borderColor: DEFAULT_BORDER_COLOR
      }
    }
    const zoom = {zoomLevel:0,alignment:'left'}

    switchColorGroupForNewScreen(dispatch, state.toolbar.activeColorGroup, CHARSET_UPPER, DEFAULT_FB_WIDTH);
    dispatch(actions.addScreenAndFramebuf());
    dispatch(Toolbar.actions.setZoom(100 + defaultZoomLevel, 'left'))
    dispatch((dispatch, getState) => {
      const state = getState()
      const newFramebufIdx = getCurrentScreenFramebufIndex(state)
      if (newFramebufIdx === null) {
        return;
      }
      dispatch(Framebuffer.actions.setFields({
        ...colors,
        // `zoom` must be assigned to the Framebuf's nested `zoom` field
        // (see Framebuf.zoom: {zoomLevel, alignment} in redux/types.ts),
        // not spread -- spreading it here wrote stray top-level
        // `zoomLevel`/`alignment` properties onto the Framebuf object
        // instead (properties the type doesn't even declare), leaving the
        // *actual* `zoom` field untouched. This happened to be masked by
        // the Toolbar.actions.setZoom() dispatches immediately before and
        // after this call separately setting the real field correctly, but
        // relying on that is fragile and the stray properties serve no
        // purpose. Compare newDirArt/newScreenX below, which already do
        // this correctly.
        zoom,
        borderOn: defaultBorderOn,
        name: 'c64_'+makeScreenName(newFramebufIdx)
      }, newFramebufIdx))
      dispatch(Toolbar.actions.setZoom(100 + defaultZoomLevel, 'left'))
    })
  }
}

function newDirArt(): ThunkAction<void, RootState, undefined, Action> {
  return (dispatch, getState) => {
    const state = getState()
    let colors = {
      backgroundColor: DEFAULT_BACKGROUND_COLOR,
      borderColor: DEFAULT_BORDER_COLOR
    }
    const framebuf = selectors.getCurrentFramebuf(state);
    if (framebuf !== null) {
      colors = {
        backgroundColor: framebuf.backgroundColor,
        borderColor: framebuf.borderColor
      }
    }
    switchColorGroupForNewScreen(dispatch, state.toolbar.activeColorGroup, CHARSET_DIRART, 16);
    dispatch(actions.addScreenAndFramebuf());
    dispatch((dispatch, getState) => {
      const state = getState()
      const newFramebufIdx = getCurrentScreenFramebufIndex(state)
      if (newFramebufIdx === null) {
        return;
      }
      dispatch(Framebuffer.actions.setFields({
        ...colors,
        zoom: {zoomLevel:8,alignment:'left'},
        name: makeDirArtName(newFramebufIdx)
      }, newFramebufIdx))

      dispatch(Framebuffer.actions.setCharset(CHARSET_DIRART
      , newFramebufIdx))

      dispatch(Framebuffer.actions.setBorderOn(false,newFramebufIdx))



      dispatch(Framebuffer.actions.setDims({
        width:16,height:32,

      }, newFramebufIdx))

      dispatch(Toolbar.actions.setZoom(102, 'left'))

    })
  }
}


function newScreenX(screenType:string,dimensions:string, border:boolean): ThunkAction<void, RootState, undefined, Action> {
  return (dispatch, getState) => {
    const state = getState()
    const defaultZoomLevel = Math.max(1, Math.min(8, state.settings.saved.defaultZoomLevel ?? 2));
    const defaultBorderOn = state.settings.saved.defaultBorderOn ?? border;
    let colors = {
      backgroundColor: DEFAULT_BACKGROUND_COLOR,
      borderColor: DEFAULT_BORDER_COLOR
    }
    let CHARSET = CHARSET_UPPER;
    switch (screenType) {
      case 'pet':
        colors = {
          backgroundColor: 0,
          borderColor: 0
        };
        CHARSET = CHARSET_PET_UPPER;
        break;
      case 'c16':
        // TED color bytes: (lum << 4) | hue
        colors.backgroundColor = 0x71;  // white at lum 7
        colors.borderColor = 0x6B;      // pink at lum 6
        CHARSET = CHARSET_C16_UPPER;
        break;
      case 'vic20':
        colors = {
          backgroundColor: 1,
          borderColor: 3

        };
        CHARSET = CHARSET_VIC20_UPPER;
        break;
      case 'c128':
          colors.backgroundColor = 11;
          colors.borderColor = 13;
          CHARSET = CHARSET_C128_UPPER;
          break;
      case 'c128vdc':
          // VDC RGBI palette: 0=black, 14=light gray, 15=white.
          // The c128vdc charset carries both ROM halves at once and
          // exposes the alt-set / blink / underline / reverse
          // attribute bits per cell — see src/utils/vdcAttr.ts.
          colors.backgroundColor = 0;
          colors.borderColor = 0;   // Locked to black (VDC has no VIC-style border)
          CHARSET = CHARSET_C128_VDC;
          break;

          case 'dirart':
            CHARSET = CHARSET_DIRART;
            break;

      }


    const width=Number(dimensions.split('x')[0]);
    const height=Number(dimensions.split('x')[1]);
    const columnMode: 40 | 80 = (
      screenType === 'c128vdc' ||
      (screenType === 'pet' && width === 80 && height === 25)
    ) ? 80 : 40;
    const borderOnForScreen = (screenType === 'c128vdc' || screenType === 'dirart') ? false : defaultBorderOn;

    switchColorGroupForNewScreen(dispatch, state.toolbar.activeColorGroup, CHARSET, width);
    dispatch(actions.addScreenAndFramebuf());
    dispatch((dispatch, getState) => {
      const state = getState()
      const newFramebufIdx = getCurrentScreenFramebufIndex(state)
      if (newFramebufIdx === null) {
        return;
      }
      dispatch(Framebuffer.actions.setFields({

        charset: CHARSET,
        columnMode,
        backgroundColor:colors.backgroundColor,
        borderColor:colors.borderColor,
        borderOn:borderOnForScreen,
        zoom: {zoomLevel:10,alignment:'left'},
        name: screenType+"_"+ makeScreenName(newFramebufIdx)
      }, newFramebufIdx))

      dispatch(Framebuffer.actions.setDims({width,height}, newFramebufIdx))
      dispatch(Toolbar.actions.setZoom(100 + defaultZoomLevel, 'left'))
      if (screenType === 'vic20' && width === 22 && height === 23) {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            const container = document.getElementById('MainContainer');
            if (!container) return;
            container.scrollLeft = Math.max(0, (container.scrollWidth - container.clientWidth) / 2);
          });
        });
      }
    })
  }
}


export const actions = {
  ...actionCreators,
  removeScreen,
  removeScreenNoPrompt,
  removeScreens,
  removeCurrentOrSelectedScreens,
  restoreLastDeletedFrame,
  moveScreen,
  cloneScreen,
  cloneScreens,
  cloneCurrentOrSelectedScreens,
  newScreen,
  newDirArt,
  newScreenX,
  addScreenPlusFramebuf,
  pasteFramebufferFromClipboard,
  pasteFramebuffersFromClipboard,
  renameFrames,

}



export type Actions = ActionsUnion<typeof actionCreators>;
export type PropsFromDispatch = DispatchPropsFromActions<typeof actions>;

export function reducer(state: Screens = {current: 0, list: [], selectedFrames: [], deletedFrames: []}, action: Actions): Screens {
  switch (action.type) {
    case ADD_SCREEN:
      const insertAfter = action.data.insertAfterIndex
      return {
        ...state,
        list: fp.arrayInsertAt(state.list, insertAfter + 1, action.data.framebufId)
      }
    case REMOVE_SCREEN:
      return {
        ...state,
        list: fp.arrayRemoveAt(state.list, action.data)
      }
    case TOGGLE_FRAME_SELECTION: {
      const framebufId = action.data as number;
      const idx = state.selectedFrames.indexOf(framebufId);
      return {
        ...state,
        selectedFrames: idx === -1
          ? [...state.selectedFrames, framebufId]
          : fp.arrayRemoveAt(state.selectedFrames, idx),
      }
    }
    case CLEAR_FRAME_SELECTION:
      return state.selectedFrames.length === 0 ? state : { ...state, selectedFrames: [] }
    case PUSH_DELETED_FRAME: {
      const snapshot = action.data as DeletedFrameSnapshot;
      const next = [...state.deletedFrames, snapshot];
      return {
        ...state,
        deletedFrames: next.length > MAX_DELETED_FRAMES ? next.slice(next.length - MAX_DELETED_FRAMES) : next,
      }
    }
    case POP_DELETED_FRAME:
      return state.deletedFrames.length === 0 ? state : { ...state, deletedFrames: state.deletedFrames.slice(0, -1) }
    case SET_CURRENT_SCREEN_INDEX:
      return {
        ...state,
        current: action.data
      }
    case SET_SCREEN_ORDER: {
      const newScreenIdx = action.data
      const newCurrentScreen = newScreenIdx.indexOf(state.list[state.current])
      return {
        ...state,
        list: newScreenIdx,
        current: newCurrentScreen
      }
    }
    case NEXT_SCREEN:
      return {
        ...state,
        current: Math.min(state.list.length - 1, Math.max(0, state.current + action.data))
      }

    case ADD_DIRART:
      const insertdAfter = action.data.insertAfterIndex
      return {
        ...state,
        list: fp.arrayInsertAt(state.list, insertdAfter+1, action.data.framebufId)
      }
  default:
    return state
  }
}
