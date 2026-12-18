// Isolate the dispatch wrapper from real font/electron machinery: mock
// selectors (only the two functions this module actually calls) and
// brush.ts's findTransformedChar (used only when fidelity='visualMirror').
// mirrorDraw.ts's own coordinate math is exercised for real -- only the
// electron-dependent/font-dependent edges are stubbed.
//
// NOTE: this project's jest config sets `resetMocks: true` (react-scripts
// default), which strips any implementation passed to `jest.fn(impl)`
// inside the factory below before every single test runs (see
// redux/selectors.test.ts's comment on the same gotcha). Implementations
// must instead be (re-)installed in `beforeEach` so they survive the reset.
jest.mock('../../redux/selectors', () => ({
  __esModule: true,
  getFramebufByIndex: jest.fn(),
  getFramebufFont: jest.fn(),
}));

jest.mock('../../redux/brush', () => ({
  __esModule: true,
  findTransformedChar: jest.fn(),
}));

import { createMirrorAwareFramebufferDispatch } from './mirrorDrawDispatch';
import { Framebuffer } from '../../redux/editor';
import * as selectors from '../../redux/selectors';
import { findTransformedChar } from '../../redux/brush';

const mockGetFramebufByIndex = selectors.getFramebufByIndex as jest.Mock;
const mockGetFramebufFont = selectors.getFramebufFont as jest.Mock;
const mockFindTransformedChar = findTransformedChar as jest.Mock;

beforeEach(() => {
  mockGetFramebufByIndex.mockImplementation((state: any, idx: number) => state.framebufList[idx]?.present ?? null);
  mockGetFramebufFont.mockImplementation((_state: any, _fb: any) => ({ charset: 'upper', font: { bits: [], charOrder: [] } }));
  // Distinguishable marker transform so tests can assert the glyph
  // substitution path was actually taken, without needing real font data.
  // Mirrors the real findTransformedChar's identity fast-path (mirror=0,
  // rotate=0 -> unchanged) so the identity position isn't spuriously
  // "transformed" in these tests.
  mockFindTransformedChar.mockImplementation((_font: any, code: number, transform: any) =>
    transform.mirror === 0 && transform.rotate === 0 ? code : code + 1000,
  );
});

function makeDispatchHarness(getState: () => any) {
  const recorded: any[] = [];
  const dispatch: any = (action: any) => {
    if (typeof action === 'function') {
      return action(dispatch, getState);
    }
    recorded.push(action);
    return action;
  };
  return { dispatch, recorded };
}

function makeFramebuf(overrides: Partial<{ width: number; height: number; charset: string }> = {}) {
  return {
    width: overrides.width ?? 40,
    height: overrides.height ?? 25,
    charset: overrides.charset ?? 'upper',
    framebuf: [],
    backgroundColor: 6,
    borderColor: 14,
    borderOn: true,
    zoom: { zoomLevel: 2, alignment: 'left' },
    zoomReady: true,
  };
}

function makeState(mirrorDraw: any, framebuf = makeFramebuf()) {
  return {
    settings: { saved: { mirrorDraw } },
    framebufList: [{ present: framebuf }],
    customFonts: {},
  };
}

const OFF = { mode: 'off', fidelity: 'copy', stampOrientation: 'translate' };

describe('createMirrorAwareFramebufferDispatch: setPixel', () => {
  it('passes through unchanged when mode is off', () => {
    const state = makeState(OFF);
    const { dispatch, recorded } = makeDispatchHarness(() => state);
    const fb = createMirrorAwareFramebufferDispatch(dispatch);
    fb.setPixel({ row: 5, col: 3, screencode: 65, color: 2 }, 7, 0);
    expect(recorded).toEqual([Framebuffer.actions.setPixel({ row: 5, col: 3, screencode: 65, color: 2 }, 7, 0)]);
  });

  it('expands into a single setPixels dispatch with both positions for horizontal mode', () => {
    const state = makeState({ mode: 'horizontal', fidelity: 'copy', stampOrientation: 'translate' });
    const { dispatch, recorded } = makeDispatchHarness(() => state);
    const fb = createMirrorAwareFramebufferDispatch(dispatch);
    fb.setPixel({ row: 5, col: 3, screencode: 65, color: 2 }, 7, 0);
    expect(recorded).toHaveLength(1);
    const action = recorded[0];
    expect(action.type).toBe(Framebuffer.actions.setPixels([], 7, 0).type);
    expect(action.undoId).toBe(7);
    expect(action.framebufIndex).toBe(0);
    expect(action.data).toEqual([
      { row: 5, col: 3, screencode: 65, color: 2 },
      { row: 5, col: 36, screencode: 65, color: 2 }, // width=40 -> mirrored col = 39-3
    ]);
  });

  it('substitutes the glyph via findTransformedChar when fidelity is visualMirror', () => {
    const state = makeState({ mode: 'horizontal', fidelity: 'visualMirror', stampOrientation: 'translate' });
    const { dispatch, recorded } = makeDispatchHarness(() => state);
    const fb = createMirrorAwareFramebufferDispatch(dispatch);
    fb.setPixel({ row: 5, col: 3, screencode: 65, color: 2 }, 7, 0);
    const [cellOrig, cellMirrored] = recorded[0].data;
    expect(cellOrig.screencode).toBe(65); // identity position: unchanged
    expect(cellMirrored.screencode).toBe(1065); // mocked findTransformedChar: code + 1000
    expect(findTransformedChar).toHaveBeenCalled();
  });

  it('does not substitute the glyph for Colorize-only payloads lacking screencode', () => {
    const state = makeState({ mode: 'horizontal', fidelity: 'visualMirror', stampOrientation: 'translate' });
    const { dispatch, recorded } = makeDispatchHarness(() => state);
    const fb = createMirrorAwareFramebufferDispatch(dispatch);
    fb.setPixel({ row: 5, col: 3, color: 2 }, 7, 0);
    for (const cell of recorded[0].data) {
      expect(cell.screencode).toBeUndefined();
    }
  });

  it("kaleidoscope8 + copy fidelity still substitutes the glyph for diagonal (rotate != 0) positions -- a 90/270 rotation of an un-transformed directional glyph (e.g. chunky-line quadrant blocks) is geometrically wrong, not just a fidelity choice", () => {
    const state = makeState({ mode: 'kaleidoscope8', fidelity: 'copy', stampOrientation: 'translate' });
    const { dispatch, recorded } = makeDispatchHarness(() => state);
    const fb = createMirrorAwareFramebufferDispatch(dispatch);
    // (row:3, col:7) on a 40x25 canvas produces 8 distinct mirrored
    // positions with no dedup collisions (see computeMirroredCoords's
    // 'kaleidoscope8 produces a generic point' test in mirrorDraw.test.ts).
    fb.setPixel({ row: 3, col: 7, screencode: 65, color: 2 }, 7, 0);
    const cells = recorded[0].data;
    expect(cells).toHaveLength(8);
    // The 4 pure-mirror (rotate === 0) positions keep the literal code --
    // 'copy' fidelity is honoured for these.
    expect(cells.slice(0, 4).every((c: any) => c.screencode === 65)).toBe(true);
    // The 4 diagonal (rotate !== 0) positions are substituted regardless of
    // 'copy' fidelity (mocked findTransformedChar: code + 1000).
    expect(cells.slice(4).every((c: any) => c.screencode === 1065)).toBe(true);
  });
});

describe('createMirrorAwareFramebufferDispatch: setPixels (bulk)', () => {
  it('expands every source cell independently and preserves undoId', () => {
    const state = makeState({ mode: 'vertical', fidelity: 'copy', stampOrientation: 'translate' });
    const { dispatch, recorded } = makeDispatchHarness(() => state);
    const fb = createMirrorAwareFramebufferDispatch(dispatch);
    fb.setPixels(
      [
        { row: 2, col: 1, screencode: 10 },
        { row: 3, col: 1, screencode: 11 },
      ],
      42,
      0,
    );
    expect(recorded).toHaveLength(1);
    const action = recorded[0];
    expect(action.undoId).toBe(42);
    // height=25 -> evenDim=24 -> vertical mirror: row -> 23-row
    expect(action.data).toEqual([
      { row: 2, col: 1, screencode: 10 },
      { row: 21, col: 1, screencode: 10 },
      { row: 3, col: 1, screencode: 11 },
      { row: 20, col: 1, screencode: 11 },
    ]);
  });
});

describe('createMirrorAwareFramebufferDispatch: toggleVdcAttr', () => {
  it('dedupes on the single excluded edge row (the last row, when height is odd), avoiding a double XOR', () => {
    // height=25 -> evenDim=24 -> row 24 is the one excluded/unpaired edge row.
    const state = makeState({ mode: 'vertical', fidelity: 'copy', stampOrientation: 'translate' });
    const { dispatch, recorded } = makeDispatchHarness(() => state);
    const fb = createMirrorAwareFramebufferDispatch(dispatch);
    fb.toggleVdcAttr({ row: 24, col: 5, mask: 0x40 }, 3, 0);
    expect(recorded).toHaveLength(1);
    expect(recorded[0]).toEqual(Framebuffer.actions.toggleVdcAttr({ row: 24, col: 5, mask: 0x40 }, 3, 0));
  });

  it('toggles both rows straddling the true center independently (no self-pairing there anymore)', () => {
    const state = makeState({ mode: 'vertical', fidelity: 'copy', stampOrientation: 'translate' });
    const { dispatch, recorded } = makeDispatchHarness(() => state);
    const fb = createMirrorAwareFramebufferDispatch(dispatch);
    fb.toggleVdcAttr({ row: 12, col: 5, mask: 0x40 }, 3, 0);
    expect(recorded).toHaveLength(2);
    expect(recorded.map((a: any) => a.data.row).sort((a: number, b: number) => a - b)).toEqual([11, 12]);
  });

  it('dispatches one toggle per distinct mirrored position, same undoId', () => {
    const state = makeState({ mode: 'vertical', fidelity: 'copy', stampOrientation: 'translate' });
    const { dispatch, recorded } = makeDispatchHarness(() => state);
    const fb = createMirrorAwareFramebufferDispatch(dispatch);
    fb.toggleVdcAttr({ row: 5, col: 5, mask: 0x40 }, 3, 0);
    expect(recorded).toHaveLength(2);
    expect(recorded.every((a: any) => a.undoId === 3 && a.framebufIndex === 0)).toBe(true);
    expect(recorded.map((a: any) => a.data.row).sort((a: number, b: number) => a - b)).toEqual([5, 18]); // evenDim=24 -> 23-5=18
  });
});

describe('createMirrorAwareFramebufferDispatch: setBrush', () => {
  function makeBrush() {
    return {
      framebuf: [[{ code: 1, color: 1 }, { code: 2, color: 2 }]],
      brushRegion: { min: { row: 0, col: 0 }, max: { row: 0, col: 1 } },
    };
  }

  it('passes through unchanged when mode is off', () => {
    const state = makeState(OFF);
    const { dispatch, recorded } = makeDispatchHarness(() => state);
    const fb = createMirrorAwareFramebufferDispatch(dispatch);
    const brush = makeBrush();
    fb.setBrush({ row: 5, col: 3, brushType: 0, brush, brushColor: 1 }, 9, 0);
    expect(recorded).toEqual([Framebuffer.actions.setBrush({ row: 5, col: 3, brushType: 0, brush, brushColor: 1 }, 9, 0)]);
  });

  it('stamps at both positions with the unflipped brush when stampOrientation is translate', () => {
    const state = makeState({ mode: 'horizontal', fidelity: 'copy', stampOrientation: 'translate' });
    const { dispatch, recorded } = makeDispatchHarness(() => state);
    const fb = createMirrorAwareFramebufferDispatch(dispatch);
    const brush = makeBrush();
    fb.setBrush({ row: 5, col: 3, brushType: 0, brush, brushColor: 1 }, 9, 0);
    expect(recorded).toHaveLength(2);
    expect(recorded[0].data.row).toBe(5);
    expect(recorded[0].data.col).toBe(3);
    expect(recorded[0].data.brush).toBe(brush); // untouched reference
    // Rectangle spans cols [3,4] (width 2); mirrored on width=40 spans [35,36].
    expect(recorded[1].data.row).toBe(5);
    expect(recorded[1].data.col).toBe(35);
    expect(recorded[1].data.brush).toBe(brush); // still unflipped/untouched
    expect(recorded.every((a: any) => a.undoId === 9 && a.framebufIndex === 0)).toBe(true);
  });

  it('reorders the brush pixels when stampOrientation is flip', () => {
    const state = makeState({ mode: 'horizontal', fidelity: 'copy', stampOrientation: 'flip' });
    const { dispatch, recorded } = makeDispatchHarness(() => state);
    const fb = createMirrorAwareFramebufferDispatch(dispatch);
    const brush = makeBrush();
    fb.setBrush({ row: 5, col: 3, brushType: 0, brush, brushColor: 1 }, 9, 0);
    expect(recorded).toHaveLength(2);
    expect(recorded[0].data.brush).toBe(brush); // identity position: unchanged
    // Mirrored position: columns reversed (flipX), codes preserved as-is
    // since fidelity is 'copy' (no glyph substitution).
    expect(recorded[1].data.brush.framebuf[0][0].code).toBe(2);
    expect(recorded[1].data.brush.framebuf[0][1].code).toBe(1);
  });

  it('skips diagonal positions under kaleidoscope8 when stampOrientation is translate', () => {
    const state = makeState({ mode: 'kaleidoscope8', fidelity: 'copy', stampOrientation: 'translate' });
    const { dispatch, recorded } = makeDispatchHarness(() => state);
    const fb = createMirrorAwareFramebufferDispatch(dispatch);
    const brush = makeBrush();
    fb.setBrush({ row: 5, col: 3, brushType: 0, brush, brushColor: 1 }, 9, 0);
    // Only the 4 quadrant (non-diagonal) positions should stamp; the 4
    // diagonal positions have no coherent un-reoriented rectangle mapping.
    expect(recorded).toHaveLength(4);
  });

  it('kaleidoscope8 + flip + copy fidelity still substitutes glyphs for diagonal positions (rotation is a geometric requirement, not a fidelity choice)', () => {
    const state = makeState({ mode: 'kaleidoscope8', fidelity: 'copy', stampOrientation: 'flip' });
    const { dispatch, recorded } = makeDispatchHarness(() => state);
    const fb = createMirrorAwareFramebufferDispatch(dispatch);
    const brush = makeBrush();
    fb.setBrush({ row: 5, col: 3, brushType: 0, brush, brushColor: 1 }, 9, 0);
    expect(recorded).toHaveLength(8);
    expect(recorded[0].data.brush).toBe(brush); // identity position: unchanged
    // Pure-mirror (rotate === 0) positions reorder pixel positions only --
    // codes are preserved as-is since fidelity is 'copy'.
    const flipXOnly = recorded[1].data.brush;
    expect(flipXOnly.framebuf[0][0].code).toBe(2);
    expect(flipXOnly.framebuf[0][1].code).toBe(1);
    // Diagonal (rotate !== 0) positions must substitute the glyph via
    // findTransformedChar regardless of 'copy' fidelity (mocked: code + 1000).
    const diagonalPositions = recorded.slice(4);
    for (const action of diagonalPositions) {
      for (const row of action.data.brush.framebuf) {
        for (const pix of row) {
          expect(pix.code).toBeGreaterThanOrEqual(1000);
        }
      }
    }
  });
});
