// Mock modules that screens.ts transitively imports via toolbar/utils
jest.mock('../utils/electronImports', () => ({
  electron: { remote: { app: { getAppPath: () => '/mock' }, getCurrentWindow: jest.fn() }, ipcRenderer: { send: jest.fn() } },
  fs: { readFileSync: () => Buffer.alloc(2048), writeFileSync: jest.fn(), existsSync: () => false },
  path: { resolve: (...a: string[]) => a.join('/'), join: (...a: string[]) => a.join('/'), extname: (f: string) => '' },
  buffer: {},
  app: {},
}));

// Break the toolbar ↔ brush circular dependency
jest.mock('./brush', () => ({
  findTransformedChar: jest.fn((font: any, code: number) => code),
  findInverseChar: jest.fn((font: any, code: number) => code),
  mirrorBrush: jest.fn(),
}));

import { reducer, actions, resolveFrameName, RENAME_FRAME_TEMPLATES } from './screens';
import { Screens } from './types';

function defaultState(): Screens {
  return reducer(undefined, { type: '@@INIT' } as any);
}

describe('screens reducer default state', () => {
  it('starts with an empty list and current=0', () => {
    const state = defaultState();
    expect(state.current).toBe(0);
    expect(state.list).toEqual([]);
  });

  it('starts with an empty selectedFrames', () => {
    expect(defaultState().selectedFrames).toEqual([]);
  });

  it('starts with an empty deletedFrames stack', () => {
    expect(defaultState().deletedFrames).toEqual([]);
  });
});

describe('PUSH_DELETED_FRAME / POP_DELETED_FRAME', () => {
  const fb = { width: 40, height: 25, backgroundColor: 6, borderColor: 14, borderOn: true, charset: 'upper', zoom: { zoomLevel: 2, alignment: 'left' }, zoomReady: false, framebuf: [] } as any;

  it('pushes a snapshot onto an empty stack', () => {
    const state: Screens = { current: 0, list: [0], selectedFrames: [], deletedFrames: [] };
    const next = reducer(state, actions.pushDeletedFrame({ screenIndex: 0, framebuf: fb }));
    expect(next.deletedFrames.length).toBe(1);
    expect(next.deletedFrames[0].screenIndex).toBe(0);
  });

  it('caps the stack at MAX_DELETED_FRAMES, dropping the oldest entries', () => {
    let state: Screens = { current: 0, list: [0], selectedFrames: [], deletedFrames: [] };
    for (let i = 0; i < 25; i++) {
      state = reducer(state, actions.pushDeletedFrame({ screenIndex: i, framebuf: fb }));
    }
    expect(state.deletedFrames.length).toBe(20);
    // Oldest (screenIndex 0-4) dropped; newest (screenIndex 24) retained.
    expect(state.deletedFrames[0].screenIndex).toBe(5);
    expect(state.deletedFrames[state.deletedFrames.length - 1].screenIndex).toBe(24);
  });

  it('pops the most recently pushed snapshot', () => {
    let state: Screens = { current: 0, list: [0], selectedFrames: [], deletedFrames: [] };
    state = reducer(state, actions.pushDeletedFrame({ screenIndex: 0, framebuf: fb }));
    state = reducer(state, actions.pushDeletedFrame({ screenIndex: 1, framebuf: fb }));
    const next = reducer(state, actions.popDeletedFrame());
    expect(next.deletedFrames.length).toBe(1);
    expect(next.deletedFrames[0].screenIndex).toBe(0);
  });

  it('is a no-op when popping an empty stack', () => {
    const state: Screens = { current: 0, list: [0], selectedFrames: [], deletedFrames: [] };
    const next = reducer(state, actions.popDeletedFrame());
    expect(next).toBe(state);
  });
});

describe('resolveFrameName', () => {
  it('substitutes every token and zero-pads the counter', () => {
    const name = resolveFrameName('{computer}_{dimensions}_{frametype}_{text}_{n}', {
      computer: 'C64',
      dimensions: '40x25',
      frameType: 'Upper',
      customText: 'Hello',
      n: 7,
      padWidth: 3,
    });
    expect(name).toBe('C64_40x25_Upper_Hello_007');
  });

  it('matches the system default template against makeScreenName-style output', () => {
    const name = resolveFrameName(RENAME_FRAME_TEMPLATES[0].template, {
      computer: 'C64', dimensions: '40x25', frameType: 'Upper', customText: '', n: 1, padWidth: 3,
    });
    expect(name).toBe('screen_001');
  });
});

describe('TOGGLE_FRAME_SELECTION', () => {
  it('appends a framebuf id to an empty selection', () => {
    const state: Screens = { current: 0, list: [0, 1, 2], selectedFrames: [] };
    const next = reducer(state, actions.toggleFrameSelection(1));
    expect(next.selectedFrames).toEqual([1]);
  });

  it('appends to the end, preserving selection order', () => {
    const state: Screens = { current: 0, list: [0, 1, 2], selectedFrames: [1] };
    const next = reducer(state, actions.toggleFrameSelection(0));
    expect(next.selectedFrames).toEqual([1, 0]);
  });

  it('removes an already-selected id (toggle off)', () => {
    const state: Screens = { current: 0, list: [0, 1, 2], selectedFrames: [1, 0] };
    const next = reducer(state, actions.toggleFrameSelection(1));
    expect(next.selectedFrames).toEqual([0]);
  });
});

describe('CLEAR_FRAME_SELECTION', () => {
  it('empties the selection', () => {
    const state: Screens = { current: 0, list: [0, 1, 2], selectedFrames: [1, 0] };
    const next = reducer(state, actions.clearFrameSelection());
    expect(next.selectedFrames).toEqual([]);
  });

  it('returns the same state reference when already empty', () => {
    const state: Screens = { current: 0, list: [0, 1, 2], selectedFrames: [] };
    const next = reducer(state, actions.clearFrameSelection());
    expect(next).toBe(state);
  });
});

describe('ADD_SCREEN', () => {
  it('inserts a framebuf id after the given index', () => {
    const state: Screens = { current: 0, list: [0, 1, 2], selectedFrames: [] };
    const next = reducer(state, actions.addScreen(99, 1));
    expect(next.list).toEqual([0, 1, 99, 2]);
  });

  it('inserts at the beginning when insertAfterIndex is -1', () => {
    const state: Screens = { current: 0, list: [0, 1], selectedFrames: [] };
    const next = reducer(state, actions.addScreen(99, -1));
    expect(next.list).toEqual([99, 0, 1]);
  });

  it('appends when insertAfterIndex is last index', () => {
    const state: Screens = { current: 0, list: [0, 1], selectedFrames: [] };
    const next = reducer(state, actions.addScreen(99, 1));
    expect(next.list).toEqual([0, 1, 99]);
  });
});

describe('REMOVE_SCREEN', () => {
  it('removes the screen at the given index', () => {
    const state: Screens = { current: 0, list: [0, 1, 2], selectedFrames: [] };
    const next = reducer(state, actions.removeScreenAction(1));
    expect(next.list).toEqual([0, 2]);
  });

  it('removes the first screen', () => {
    const state: Screens = { current: 0, list: [0, 1, 2], selectedFrames: [] };
    const next = reducer(state, actions.removeScreenAction(0));
    expect(next.list).toEqual([1, 2]);
  });

  it('removes the last screen', () => {
    const state: Screens = { current: 0, list: [0, 1, 2], selectedFrames: [] };
    const next = reducer(state, actions.removeScreenAction(2));
    expect(next.list).toEqual([0, 1]);
  });
});

describe('SET_CURRENT_SCREEN_INDEX', () => {
  it('updates the current screen index', () => {
    const state: Screens = { current: 0, list: [0, 1, 2], selectedFrames: [] };
    const next = reducer(state, actions.setCurrentScreenIndex(2));
    expect(next.current).toBe(2);
  });
});

describe('NEXT_SCREEN', () => {
  it('advances to the next screen', () => {
    const state: Screens = { current: 0, list: [0, 1, 2], selectedFrames: [] };
    const next = reducer(state, actions.nextScreen(1));
    expect(next.current).toBe(1);
  });

  it('goes back to the previous screen', () => {
    const state: Screens = { current: 2, list: [0, 1, 2], selectedFrames: [] };
    const next = reducer(state, actions.nextScreen(-1));
    expect(next.current).toBe(1);
  });

  it('clamps at the last screen', () => {
    const state: Screens = { current: 2, list: [0, 1, 2], selectedFrames: [] };
    const next = reducer(state, actions.nextScreen(1));
    expect(next.current).toBe(2);
  });

  it('clamps at the first screen', () => {
    const state: Screens = { current: 0, list: [0, 1, 2], selectedFrames: [] };
    const next = reducer(state, actions.nextScreen(-1));
    expect(next.current).toBe(0);
  });
});

describe('SET_SCREEN_ORDER', () => {
  it('reorders screens and updates current to follow the same framebuf', () => {
    // current=1 points to framebuf id 1. After reorder [2,1,0], framebuf 1 is at index 1.
    const state: Screens = { current: 1, list: [0, 1, 2], selectedFrames: [] };
    const next = reducer(state, actions.setScreenOrder([2, 1, 0]));
    expect(next.list).toEqual([2, 1, 0]);
    expect(next.current).toBe(1); // framebuf 1 is still at index 1
  });

  it('tracks the current framebuf across a swap', () => {
    // current=0 points to framebuf 0. After reorder [2,0,1], framebuf 0 is at index 1.
    const state: Screens = { current: 0, list: [0, 1, 2], selectedFrames: [] };
    const next = reducer(state, actions.setScreenOrder([2, 0, 1]));
    expect(next.list).toEqual([2, 0, 1]);
    expect(next.current).toBe(1);
  });
});
