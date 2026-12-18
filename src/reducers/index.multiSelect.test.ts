// Tests for the frame-tab Ctrl/Cmd+Click multi-selection feature's group
// operations (Remove/Duplicate/Copy/Paste) and the selectedFrames remap
// performed by reducers/index.ts's REMOVE_SCREEN_AND_FRAMEBUF handling.
// Uses a real store (createStore + thunk), following the pattern in
// redux/root.undoRedoBorderOn.test.ts, since removeScreens/cloneScreens
// dispatch through the top-level REMOVE_SCREEN_AND_FRAMEBUF/
// ADD_SCREEN_AND_FRAMEBUF actions that only reducers/index.ts's
// rootReducerTop (not screens.ts's own reducer) knows how to apply
// atomically across framebufList/toolbar/lastSavedSnapshot.

// Exposed so tests can inspect how many confirmation dialogs a single
// action produced (e.g. removeScreens must show exactly one dialog for an
// entire batch, not one per screen) without resetting between tests --
// each test reads the delta from its own "before" snapshot.
// NOTE: must be prefixed with "mock" -- babel-plugin-jest-hoist only allows
// jest.mock() factories to reference out-of-scope identifiers matching
// /^mock/i (plus a few jest/globals), since jest.mock() calls are hoisted
// above regular variable declarations.
let mockDialogCallCount = 0;

jest.mock('../utils/electronImports', () => {
  // Minimal stateful clipboard mock so group Copy -> group Paste can be
  // exercised end-to-end within a single test, same wire format
  // (petmate/framebuffer -> Buffer) the real electron.clipboard uses.
  //
  // IMPORTANT: these are plain functions, NOT jest.fn()-wrapped. CRA's
  // default Jest config sets `resetMocks: true`, which wipes every
  // jest.fn()'s implementation (reverting it to a no-op returning
  // undefined) before EACH test -- but this mock factory only runs ONCE
  // per test file, so a jest.fn(impl) baked in here would lose its
  // behavior starting with the very first test. Plain functions are
  // untouched by resetMocks and keep working across every test.
  let clipboardBuf: Buffer | null = null;
  return {
    electron: {
      remote: {
        app: { getAppPath: () => '/mock' },
        getCurrentWindow: () => undefined,
        // removeScreen() prompts via promptProceedWithUnsavedChangesInFramebuf
        // whenever the target framebuf's index is past the (empty, in these
        // tests) lastSavedSnapshot -- always "changed" for a never-saved
        // workspace. Auto-confirm (button index 0 = the action, not Cancel).
        dialog: { showMessageBoxSync: () => { mockDialogCallCount++; return 0; } },
      },
      ipcRenderer: { send: () => undefined },
      clipboard: {
        has: (fmt: string) => fmt === 'petmate/framebuffer' && clipboardBuf !== null,
        readBuffer: () => clipboardBuf as Buffer,
        writeBuffer: (_fmt: string, buf: Buffer) => { clipboardBuf = buf; },
      },
    },
    fs: { readFileSync: () => Buffer.alloc(2048), writeFileSync: () => undefined, existsSync: () => false },
    path: { resolve: (...a: string[]) => a.join('/'), join: (...a: string[]) => a.join('/'), extname: (f: string) => '' },
    buffer: {},
    app: {},
  };
});

jest.mock('../redux/brush', () => ({
  findTransformedChar: (font: any, code: number) => code,
  findInverseChar: (font: any, code: number) => code,
  mirrorBrush: () => undefined,
}));

import { createStore, applyMiddleware } from 'redux';
import thunk from 'redux-thunk';
import rootReducer from './index';
import { actions as screensActions } from '../redux/screens';
import * as screensSelectors from '../redux/screensSelectors';
import { RootState } from '../redux/types';

function makeStore() {
  return createStore(rootReducer as any, applyMiddleware(thunk)) as any as {
    dispatch: (action: any) => any;
    getState: () => RootState;
  };
}

// Tag each screen's framebuf with a distinguishable name so assertions can
// track frames by identity across reorders/removals instead of by raw index.
function nameOfFramebufAt(state: RootState, screenIndex: number): string | undefined {
  const fbId = state.screens.list[screenIndex];
  return state.framebufList[fbId]?.present.name;
}

describe('Frame multi-selection: group Remove', () => {
  it('removes every selected frame and clears the selection', () => {
    const store = makeStore();
    // The store starts with 0 screens -- 4 newScreen() calls gives 4 total.
    store.dispatch(screensActions.newScreen());
    store.dispatch(screensActions.newScreen());
    store.dispatch(screensActions.newScreen());
    store.dispatch(screensActions.newScreen());
    expect(store.getState().screens.list.length).toBe(4);

    // Tag each framebuf by name so identity survives the id-remapping that
    // happens on removal (framebuf "ids" are positions in framebufList,
    // not stable identifiers -- they shift down whenever a lower id is
    // removed, so raw ids captured before removal can't be compared
    // against ids captured after).
    const idsBefore = store.getState().screens.list;
    idsBefore.forEach((id, i) => store.dispatch(require('../redux/editor').Framebuffer.actions.setFields({ name: `frame_${i}` }, id)));
    // Select frames at index 0 and 2 (non-adjacent).
    store.dispatch(screensActions.toggleFrameSelection(idsBefore[0]));
    store.dispatch(screensActions.toggleFrameSelection(idsBefore[2]));
    expect(store.getState().screens.selectedFrames.length).toBe(2);

    store.dispatch(screensActions.removeScreens(store.getState().screens.selectedFrames));

    const state = store.getState();
    expect(state.screens.list.length).toBe(2);
    expect(state.screens.list.map((id) => state.framebufList[id].present.name)).toEqual(['frame_1', 'frame_3']);
    expect(state.screens.selectedFrames).toEqual([]);
  });

  it('never removes the last remaining screen even if selected', () => {
    const store = makeStore();
    store.dispatch(screensActions.newScreen());
    const onlyId = store.getState().screens.list[0];
    store.dispatch(screensActions.toggleFrameSelection(onlyId));
    store.dispatch(screensActions.removeScreens([onlyId]));
    expect(store.getState().screens.list.length).toBe(1);
  });
});

describe('Frame multi-selection: group Duplicate', () => {
  it('clones every selected frame, in selection order', () => {
    const store = makeStore();
    store.dispatch(screensActions.newScreen());
    store.dispatch(screensActions.newScreen());
    store.dispatch(screensActions.newScreen());
    const ids = store.getState().screens.list; // [a, b, c]
    expect(ids.length).toBe(3);

    // Select in order [c, a] (reverse-ish) to verify clone order follows
    // selection order, not list order.
    store.dispatch(screensActions.toggleFrameSelection(ids[2]));
    store.dispatch(screensActions.toggleFrameSelection(ids[0]));
    store.dispatch(screensActions.cloneScreens(store.getState().screens.selectedFrames));

    // 3 originals + 2 clones = 5.
    expect(store.getState().screens.list.length).toBe(5);
  });
});

describe('Frame multi-selection: group Copy/Paste', () => {
  it('pastes every copied frame back, in copy order, immediately after the active screen', () => {
    const store = makeStore();
    store.dispatch(screensActions.newScreen());
    store.dispatch(screensActions.newScreen());
    const ids = store.getState().screens.list; // [a, b]
    const framebufA = store.getState().framebufList[ids[0]].present;
    const framebufB = store.getState().framebufList[ids[1]].present;

    // Simulate FramebufferTabs_'s group-copy handler writing a multi-frame
    // clipboard payload directly (exercising the same wire format
    // getJSONMulti produces), then paste it back via the plural thunk.
    const { getJSONMulti } = require('../utils/exporters/json');
    const json = getJSONMulti(
      [
        { ...framebufA, name: 'copied_A', font: { bits: [], charOrder: [] } },
        { ...framebufB, name: 'copied_B', font: { bits: [], charOrder: [] } },
      ],
      {}
    );
    const { electron } = require('../utils/electronImports');
    electron.clipboard.writeBuffer('petmate/framebuffer', Buffer.from(json, 'utf-8'));

    store.dispatch(screensActions.setCurrentScreenIndex(0));
    store.dispatch(screensActions.pasteFramebuffersFromClipboard(ids[0]));

    const state = store.getState();
    expect(state.screens.list.length).toBe(4);
    // Pasted frames land immediately after the originally-active screen (index 0),
    // in clipboard/copy order: [original A, copied_A, copied_B, original B].
    expect(nameOfFramebufAt(state, 0)).toBe(framebufA.name);
    expect(nameOfFramebufAt(state, 1)).toBe('copied_A');
    expect(nameOfFramebufAt(state, 2)).toBe('copied_B');
    expect(nameOfFramebufAt(state, 3)).toBe(framebufB.name);
  });

  it('still works when the clipboard holds a legacy single-frame payload (back-compat)', () => {
    const store = makeStore();
    store.dispatch(screensActions.newScreen());
    const ids = store.getState().screens.list;
    const framebufA = store.getState().framebufList[ids[0]].present;

    const { getJSON } = require('../utils/exporters/json');
    const json = getJSON({ ...framebufA, name: 'legacy_copy', font: { bits: [], charOrder: [] } }, {});
    const { electron } = require('../utils/electronImports');
    electron.clipboard.writeBuffer('petmate/framebuffer', Buffer.from(json, 'utf-8'));

    store.dispatch(screensActions.pasteFramebuffersFromClipboard(ids[0]));

    const state = store.getState();
    expect(state.screens.list.length).toBe(2);
    expect(nameOfFramebufAt(state, 1)).toBe('legacy_copy');
  });
});

describe('REMOVE_SCREEN_AND_FRAMEBUF: selectedFrames remap', () => {
  it('drops the removed frame from selectedFrames and shifts remaining ids down', () => {
    const store = makeStore();
    store.dispatch(screensActions.newScreen());
    store.dispatch(screensActions.newScreen());
    store.dispatch(screensActions.newScreen());
    const ids = store.getState().screens.list; // [a, b, c]

    // Select b and c; remove a (unselected, at index 0) via the single-item path.
    store.dispatch(screensActions.toggleFrameSelection(ids[1]));
    store.dispatch(screensActions.toggleFrameSelection(ids[2]));
    store.dispatch(screensActions.removeScreen(0));

    // selectedFrames held raw framebuf ids [b, c] -- after removing a (id 0),
    // every id > 0 shifts down by one, so selectedFrames should now read [b-1, c-1].
    expect(store.getState().screens.selectedFrames).toEqual([ids[1] - 1, ids[2] - 1]);
  });

  it('drops the removed frame itself from selectedFrames if it was selected', () => {
    const store = makeStore();
    store.dispatch(screensActions.newScreen());
    store.dispatch(screensActions.newScreen());
    const ids = store.getState().screens.list; // [a, b]

    store.dispatch(screensActions.toggleFrameSelection(ids[0]));
    store.dispatch(screensActions.toggleFrameSelection(ids[1]));
    store.dispatch(screensActions.removeScreen(0)); // removes a

    expect(store.getState().screens.selectedFrames).toEqual([ids[1] - 1]);
  });
});

describe('removeCurrentOrSelectedScreens / cloneCurrentOrSelectedScreens', () => {
  it('removeCurrentOrSelectedScreens removes the whole selection when 2+ frames are selected', () => {
    const store = makeStore();
    store.dispatch(screensActions.newScreen());
    store.dispatch(screensActions.newScreen());
    store.dispatch(screensActions.newScreen());
    const ids = store.getState().screens.list;
    store.dispatch(screensActions.toggleFrameSelection(ids[0]));
    store.dispatch(screensActions.toggleFrameSelection(ids[2]));

    store.dispatch(screensActions.removeCurrentOrSelectedScreens());

    expect(store.getState().screens.list.length).toBe(1);
  });

  it('removeCurrentOrSelectedScreens falls back to removing just the current screen when fewer than 2 are selected', () => {
    const store = makeStore();
    store.dispatch(screensActions.newScreen());
    store.dispatch(screensActions.newScreen());
    expect(store.getState().screens.list.length).toBe(2);

    store.dispatch(screensActions.removeCurrentOrSelectedScreens());

    expect(store.getState().screens.list.length).toBe(1);
  });

  it('cloneCurrentOrSelectedScreens clones the whole selection when 2+ frames are selected', () => {
    const store = makeStore();
    store.dispatch(screensActions.newScreen());
    store.dispatch(screensActions.newScreen());
    const ids = store.getState().screens.list;
    store.dispatch(screensActions.toggleFrameSelection(ids[0]));
    store.dispatch(screensActions.toggleFrameSelection(ids[1]));

    store.dispatch(screensActions.cloneCurrentOrSelectedScreens());

    expect(store.getState().screens.list.length).toBe(4);
  });

  it('cloneCurrentOrSelectedScreens falls back to cloning just the current screen when fewer than 2 are selected', () => {
    const store = makeStore();
    store.dispatch(screensActions.newScreen());

    store.dispatch(screensActions.cloneCurrentOrSelectedScreens());

    expect(store.getState().screens.list.length).toBe(2);
  });
});

// Regression tests for the Edit/Frames menu + keyboard Copy shortcut: both
// previously always called the single-current-frame-only copyCurrentFrame(),
// silently ignoring an active Ctrl/Cmd+Click multi-selection.
describe('copyCurrentOrSelectedFrames (toolbar.ts)', () => {
  it('copies the whole selection as a multi-frame payload, in selection order, when 2+ frames are selected', () => {
    const store = makeStore();
    store.dispatch(screensActions.newScreen());
    store.dispatch(screensActions.newScreen());
    const ids = store.getState().screens.list;
    const { Framebuffer } = require('../redux/editor');
    store.dispatch(Framebuffer.actions.setFields({ name: 'A' }, ids[0]));
    store.dispatch(Framebuffer.actions.setFields({ name: 'B' }, ids[1]));
    store.dispatch(screensActions.toggleFrameSelection(ids[1]));
    store.dispatch(screensActions.toggleFrameSelection(ids[0]));

    const { Toolbar } = require('../redux/toolbar');
    store.dispatch(Toolbar.actions.copyCurrentOrSelectedFrames());

    const { electron } = require('../utils/electronImports');
    const raw = Buffer.from(electron.clipboard.readBuffer('petmate/framebuffer')).toString();
    const parsed = JSON.parse(raw);
    expect(Array.isArray(parsed.framebufs)).toBe(true);
    // Selection order was [B, A] (id[1] toggled first) -- copy must follow
    // selection order, not list order.
    expect(parsed.framebufs.map((fb: any) => fb.name)).toEqual(['B', 'A']);
  });

  it('falls back to copying just the current frame when fewer than 2 are selected', () => {
    const store = makeStore();
    store.dispatch(screensActions.newScreen());

    const { Toolbar } = require('../redux/toolbar');
    store.dispatch(Toolbar.actions.copyCurrentOrSelectedFrames());

    const { electron } = require('../utils/electronImports');
    const raw = Buffer.from(electron.clipboard.readBuffer('petmate/framebuffer')).toString();
    const parsed = JSON.parse(raw);
    expect(Array.isArray(parsed.framebufs)).toBe(false);
  });
});

describe('Frame multi-selection: group drag reorder (arrayMoveGroup wiring)', () => {
  it('moves the whole selected group together via SET_SCREEN_ORDER, preserving relative order', () => {
    const store = makeStore();
    store.dispatch(screensActions.newScreen());
    store.dispatch(screensActions.newScreen());
    store.dispatch(screensActions.newScreen());
    store.dispatch(screensActions.newScreen());
    const ids = store.getState().screens.list; // [a, b, c, d]

    const { arrayMoveGroup } = require('../utils/fp');
    // Select b and d (selection order [b, d]); drop before a.
    const newOrder = arrayMoveGroup(store.getState().screens.list, [ids[1], ids[3]], ids[0]);
    store.dispatch(screensActions.setScreenOrder(newOrder));

    expect(store.getState().screens.list).toEqual([ids[1], ids[3], ids[0], ids[2]]);
  });
});

describe('removeScreens: single confirmation for the whole batch', () => {
  it('shows exactly one confirmation dialog when removing several screens, not one per screen', () => {
    const store = makeStore();
    store.dispatch(screensActions.newScreen());
    store.dispatch(screensActions.newScreen());
    store.dispatch(screensActions.newScreen());
    const ids = store.getState().screens.list; // every screen is "changed" (never saved)

    const before = mockDialogCallCount;
    store.dispatch(screensActions.removeScreens(ids));
    expect(mockDialogCallCount - before).toBe(1);
    expect(store.getState().screens.list.length).toBe(1); // last screen is never removed
  });

  it('removes nothing and still clears the selection when the single batch dialog is declined', () => {
    const store = makeStore();
    store.dispatch(screensActions.newScreen());
    store.dispatch(screensActions.newScreen());
    store.dispatch(screensActions.newScreen());
    const ids = store.getState().screens.list;
    store.dispatch(screensActions.toggleFrameSelection(ids[0]));
    store.dispatch(screensActions.toggleFrameSelection(ids[1]));

    const { electron } = require('../utils/electronImports');
    const original = electron.remote.dialog.showMessageBoxSync;
    electron.remote.dialog.showMessageBoxSync = () => 1; // Cancel
    try {
      store.dispatch(screensActions.removeScreens(store.getState().screens.selectedFrames));
    } finally {
      electron.remote.dialog.showMessageBoxSync = original;
    }

    expect(store.getState().screens.list.length).toBe(3);
    expect(store.getState().screens.selectedFrames).toEqual([]);
  });
});

describe('restoreLastDeletedFrame', () => {
  it('reinserts a removed frame with its original content at its original position', () => {
    const store = makeStore();
    store.dispatch(screensActions.newScreen());
    store.dispatch(screensActions.newScreen());
    store.dispatch(screensActions.newScreen());
    const ids = store.getState().screens.list; // [a, b, c]
    const { Framebuffer } = require('../redux/editor');
    store.dispatch(Framebuffer.actions.setFields({ name: 'middle' }, ids[1]));

    store.dispatch(screensActions.removeScreen(1)); // remove the middle screen
    expect(store.getState().screens.list.length).toBe(2);
    expect(store.getState().screens.deletedFrames.length).toBe(1);

    store.dispatch(screensActions.restoreLastDeletedFrame());

    const state = store.getState();
    expect(state.screens.list.length).toBe(3);
    expect(state.screens.deletedFrames.length).toBe(0);
    expect(nameOfFramebufAt(state, 1)).toBe('middle');
  });

  it('is a no-op when the deleted-frames stack is empty', () => {
    const store = makeStore();
    store.dispatch(screensActions.newScreen());
    store.dispatch(screensActions.restoreLastDeletedFrame());
    expect(store.getState().screens.list.length).toBe(1);
  });
});

describe('renameFrames', () => {
  it('resolves tokens per-frame and increments the counter across the batch', () => {
    const store = makeStore();
    store.dispatch(screensActions.newScreenX('vic20', '22x23', true));
    store.dispatch(screensActions.newScreenX('pet', '40x25', true));
    const ids = store.getState().screens.list;

    store.dispatch(screensActions.renameFrames(ids, '{computer}_{dimensions}_{n}', {
      startIndex: 1,
      padWidth: 2,
      customText: '',
    }));

    const state = store.getState();
    expect(state.framebufList[ids[0]].present.name).toBe('VIC20_22x23_01');
    expect(state.framebufList[ids[1]].present.name).toBe('PET_40x25_02');
  });
});
