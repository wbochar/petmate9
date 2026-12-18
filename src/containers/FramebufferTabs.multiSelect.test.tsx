// Tests for the frame-tab Ctrl/Cmd+Click multi-selection feature in
// FramebufferTabs.tsx: toggling selection, clearing it on a plain click,
// routing Remove/Duplicate/Copy/Paste to the group vs single-item path, and
// group drag-reorder. Follows the direct-instantiation pattern established
// in FramebufferTabs.dragHandlers.test.tsx (bypasses react-redux/ReactDOM).

jest.mock('../utils/electronImports', () => ({
  electron: {
    remote: { app: { getAppPath: () => '/mock' }, getCurrentWindow: jest.fn() },
    ipcRenderer: { send: jest.fn() },
    clipboard: { has: jest.fn(() => false), readBuffer: jest.fn(), writeBuffer: jest.fn() },
  },
  fs: { readFileSync: () => Buffer.alloc(2048), writeFileSync: jest.fn(), existsSync: () => false },
  path: { resolve: (...a: string[]) => a.join('/'), join: (...a: string[]) => a.join('/'), extname: () => '' },
  buffer: {},
  app: {},
}));

jest.mock('../redux/brush', () => ({
  findTransformedChar: jest.fn((font: any, code: number) => code),
  findInverseChar: jest.fn((font: any, code: number) => code),
  mirrorBrush: jest.fn(),
}));

import { FramebufferTabs_ } from './FramebufferTabs';
import { Framebuf } from '../redux/types';

function makeFramebuf(): Framebuf {
  return {
    width: 4,
    height: 2,
    backgroundColor: 6,
    borderColor: 14,
    borderOn: false,
    charset: 'upper',
    name: 'test',
    framebuf: [
      [{ code: 32, color: 14 }, { code: 32, color: 14 }, { code: 32, color: 14 }, { code: 32, color: 14 }],
      [{ code: 32, color: 14 }, { code: 32, color: 14 }, { code: 32, color: 14 }, { code: 32, color: 14 }],
    ],
    zoom: { zoomLevel: 1, alignment: 'left' },
    zoomReady: false,
  };
}

function makeInstance(screens: number[], selectedFrames: number[] = []): { instance: FramebufferTabs_, props: any } {
  const props: any = {
    screens,
    activeScreen: 0,
    selectedFrames,
    colorPalette: [],
    vic20colorPalette: [],
    petcolorPalette: [],
    tedcolorPalette: [],
    newScreenSize: { width: 40, height: 25 },
    customFonts: {},
    getFramebufByIndex: (_id: number) => makeFramebuf(),
    getFont: (fb: any) => ({ charset: fb.charset, font: { bits: [], charOrder: [] } }),
    setFramebufName: jest.fn(),
    Screens: {
      toggleFrameSelection: jest.fn(),
      clearFrameSelection: jest.fn(),
      setScreenOrder: jest.fn(),
      removeScreen: jest.fn(),
      removeScreens: jest.fn(),
      cloneScreen: jest.fn(),
      cloneScreens: jest.fn(),
      pasteFramebufferFromClipboard: jest.fn(),
      pasteFramebuffersFromClipboard: jest.fn(),
    } as any,
    Toolbar: {
      setCtrlKey: jest.fn(),
      setCurrentScreenIndexWithColor: jest.fn(),
    } as any,
  };
  return { instance: new FramebufferTabs_(props), props };
}

describe('isPartOfMultiSelection', () => {
  it('is false when selectedFrames has fewer than 2 entries', () => {
    const { instance } = makeInstance([10, 20, 30], [10]);
    expect(instance.isPartOfMultiSelection(10)).toBe(false);
  });

  it('is true for ids in a 2+ selection, false otherwise', () => {
    const { instance } = makeInstance([10, 20, 30], [10, 30]);
    expect(instance.isPartOfMultiSelection(10)).toBe(true);
    expect(instance.isPartOfMultiSelection(30)).toBe(true);
    expect(instance.isPartOfMultiSelection(20)).toBe(false);
  });
});

// Regression test: Ctrl/Cmd+Click on a single frame previously only showed
// the dashed multi-selection outline once a SECOND frame was also selected
// (isMultiSelected was gated on selectedFrames.length >= 2). isSelected is
// plain membership, with no minimum count, so the very first Ctrl/Cmd+Click
// shows feedback immediately.
describe('isSelected (dashed-outline visual indicator)', () => {
  it('is true for a single Ctrl/Cmd+Click-selected tab, unlike isPartOfMultiSelection', () => {
    const { instance } = makeInstance([10, 20, 30], [10]);
    expect(instance.isSelected(10)).toBe(true);
    expect(instance.isPartOfMultiSelection(10)).toBe(false);
  });

  it('is false for ids not in the selection', () => {
    const { instance } = makeInstance([10, 20, 30], [10]);
    expect(instance.isSelected(20)).toBe(false);
  });
});

describe('handleActiveClick (plain click)', () => {
  it('clears the multi-selection and activates via setCurrentScreenIndexWithColor', () => {
    const { instance, props } = makeInstance([10, 20, 30], [10, 30]);
    instance.handleActiveClick(1);
    expect(props.Screens.clearFrameSelection).toHaveBeenCalled();
    expect(props.Toolbar.setCurrentScreenIndexWithColor).toHaveBeenCalledWith(1);
  });
});

describe('handleToggleSelectTab (Ctrl/Cmd+Click)', () => {
  it('dispatches toggleFrameSelection with the framebuf id', () => {
    const { instance, props } = makeInstance([10, 20, 30], []);
    instance.handleToggleSelectTab(20);
    expect(props.Screens.toggleFrameSelection).toHaveBeenCalledWith(20);
    // Must NOT also activate/clear selection -- toggling is independent of activation.
    expect(props.Screens.clearFrameSelection).not.toHaveBeenCalled();
  });
});

describe('Group vs single-item routing', () => {
  it('handleRemoveTab acts on the whole selection when the tab is part of a 2+ selection', () => {
    const { instance, props } = makeInstance([10, 20, 30], [10, 30]);
    instance.handleRemoveTab(0); // tab at index 0 -> framebuf id 10, part of selection
    expect(props.Screens.removeScreens).toHaveBeenCalledWith([10, 30]);
    expect(props.Screens.removeScreen).not.toHaveBeenCalled();
  });

  it('handleRemoveTab acts on just the clicked tab when not part of a multi-selection', () => {
    const { instance, props } = makeInstance([10, 20, 30], []);
    instance.handleRemoveTab(1);
    expect(props.Screens.removeScreen).toHaveBeenCalledWith(1);
    expect(props.Screens.removeScreens).not.toHaveBeenCalled();
  });

  it('handleDuplicateTab acts on the whole selection when applicable', () => {
    const { instance, props } = makeInstance([10, 20, 30], [20, 30]);
    instance.handleDuplicateTab(1); // id 20, part of selection
    expect(props.Screens.cloneScreens).toHaveBeenCalledWith([20, 30]);
    expect(props.Screens.cloneScreen).not.toHaveBeenCalled();
  });

  // Regression test: handlePasteTab used to route to the singular
  // (single-frame-only) parser whenever the *paste target* tab wasn't
  // currently part of an active multi-selection -- but that selection is
  // frequently already gone by the time the user pastes (e.g. they clicked
  // away to an unselected tab first), which silently rejected a multi-frame
  // clipboard payload copied moments earlier. Paste must always use the
  // plural, shape-agnostic thunk regardless of the target tab's selection.
  it('handlePasteTab always uses the plural thunk, whether or not the target tab is part of a multi-selection', () => {
    const selected = makeInstance([10, 20, 30], [10, 20]);
    selected.instance.handlePasteTab(0);
    expect(selected.props.Screens.pasteFramebuffersFromClipboard).toHaveBeenCalledWith(10);
    expect(selected.props.Screens.pasteFramebufferFromClipboard).not.toHaveBeenCalled();

    const unselected = makeInstance([10, 20, 30], []);
    unselected.instance.handlePasteTab(2);
    expect(unselected.props.Screens.pasteFramebuffersFromClipboard).toHaveBeenCalledWith(30);
    expect(unselected.props.Screens.pasteFramebufferFromClipboard).not.toHaveBeenCalled();
  });
});

describe('Group drag-reorder', () => {
  it('drags the whole selected group together, preserving relative order', () => {
    const { instance, props } = makeInstance([10, 20, 30, 40], [20, 40]);
    const dragEvent: any = { stopPropagation: jest.fn(), dataTransfer: { effectAllowed: '', setData: jest.fn() } };
    // Start dragging tab at index 1 (id 20), which is part of the selection.
    instance.handleTabDragStart(1, dragEvent);
    expect((instance as any).dragGroupIds).toEqual([20, 40]);

    const dropEvent: any = { preventDefault: jest.fn(), stopPropagation: jest.fn() };
    // Drop onto index 0 (id 10) -- group should land immediately before id 10.
    instance.handleTabDrop(0, dropEvent);

    expect(props.Screens.setScreenOrder).toHaveBeenCalledWith([20, 40, 10, 30]);
  });

  it('falls back to single-tab drag when the dragged tab is not part of a multi-selection', () => {
    const { instance, props } = makeInstance([10, 20, 30], []);
    const dragEvent: any = { stopPropagation: jest.fn(), dataTransfer: { effectAllowed: '', setData: jest.fn() } };
    instance.handleTabDragStart(0, dragEvent);
    expect((instance as any).dragGroupIds).toBe(null);

    const dropEvent: any = { preventDefault: jest.fn(), stopPropagation: jest.fn() };
    instance.handleTabDrop(2, dropEvent);

    // Single-tab path still uses plain arrayMove via setScreenOrder.
    expect(props.Screens.setScreenOrder).toHaveBeenCalled();
    expect(props.Screens.setScreenOrder.mock.calls[0][0]).toEqual([20, 30, 10]);
  });

  it('is a no-op when dropping inside the dragged group itself', () => {
    const { instance, props } = makeInstance([10, 20, 30, 40], [10, 30]);
    const dragEvent: any = { stopPropagation: jest.fn(), dataTransfer: { effectAllowed: '', setData: jest.fn() } };
    instance.handleTabDragStart(0, dragEvent); // id 10, part of selection

    const dropEvent: any = { preventDefault: jest.fn(), stopPropagation: jest.fn() };
    instance.handleTabDrop(2, dropEvent); // index 2 -> id 30, also part of the dragged group

    expect(props.Screens.setScreenOrder).not.toHaveBeenCalled();
  });

  // Regression test: dragging a multi-selected group and dropping it onto
  // the LAST tab in the stack previously always reinserted the group
  // immediately BEFORE that last tab, with no way to move it past the end
  // -- unlike single-tab dragging, where dropping on the last tab moves the
  // dragged item to the very end (see arrayMove's splice-based semantics).
  it('moves the group past the last frame when dragging forward and dropping on the last tab', () => {
    const { instance, props } = makeInstance([10, 20, 30, 40], [10, 20]);
    const dragEvent: any = { stopPropagation: jest.fn(), dataTransfer: { effectAllowed: '', setData: jest.fn() } };
    // Grab the first selected tab (id 10, index 0) and drop it on the last tab (id 40, index 3).
    instance.handleTabDragStart(0, dragEvent);

    const dropEvent: any = { preventDefault: jest.fn(), stopPropagation: jest.fn() };
    instance.handleTabDrop(3, dropEvent);

    expect(props.Screens.setScreenOrder).toHaveBeenCalledWith([30, 40, 10, 20]);
  });

  it('moves the group past a non-adjacent later tab, inserting right after it', () => {
    const { instance, props } = makeInstance([10, 20, 30, 40, 50], [10, 50]);
    const dragEvent: any = { stopPropagation: jest.fn(), dataTransfer: { effectAllowed: '', setData: jest.fn() } };
    // Grab id 10 (index 0) and drop on id 30 (index 2, not part of the group).
    instance.handleTabDragStart(0, dragEvent);

    const dropEvent: any = { preventDefault: jest.fn(), stopPropagation: jest.fn() };
    instance.handleTabDrop(2, dropEvent);

    // Group [10, 50] should land immediately after 30 (and before 40, the
    // next non-group id following the drop target).
    expect(props.Screens.setScreenOrder).toHaveBeenCalledWith([20, 30, 10, 50, 40]);
  });
});
