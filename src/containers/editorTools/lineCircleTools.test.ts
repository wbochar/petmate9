// lineCircleTools.ts imports `../../utils`, which transitively pulls in
// electron (via utils/exporters/*, redux/toolbar.ts, etc.) -- mock the same
// way redux/toolbar.keyDown.test.ts does to keep this a pure unit test.
jest.mock('../../utils/electronImports', () => ({
  electron: {
    remote: {
      app: { getAppPath: () => '/mock', getPath: () => '/tmp', getVersion: () => '0.0.0', addRecentDocument: jest.fn() },
      getCurrentWindow: jest.fn(),
      process: { platform: 'darwin' },
      dialog: {},
    },
    ipcRenderer: { send: jest.fn() },
    clipboard: { writeBuffer: jest.fn(), readBuffer: jest.fn(), readText: jest.fn(), has: jest.fn(), availableFormats: jest.fn() },
  },
  fs: { readFileSync: () => Buffer.alloc(2048), writeFileSync: jest.fn(), existsSync: () => false },
  path: { resolve: (...a: string[]) => a.join('/'), join: (...a: string[]) => a.join('/'), extname: (_f: string) => '' },
  buffer: {},
  app: {},
}));

// Isolate from font machinery: brush.ts's findTransformedChar is only
// exercised by char-mode (non-chunky) fidelity substitution, which these
// tests don't hit for chunky mode (chunky quadrant-block codes never call
// it -- see lineCircleTools.ts's own comment on why), so a pass-through
// mock is fine.
jest.mock('../../redux/brush', () => ({
  __esModule: true,
  findTransformedChar: jest.fn((_font: any, code: number) => code),
}));

import { lineDrawClick, commitCircleDrag, LineDrawContext, CircleDrawContext } from './lineCircleTools';
import { Coord2, Font, MirrorDrawSettings, Pixel } from '../../redux/types';
import { CHUNKY_QUAD_MAP, chunkyQuadBitsForCode } from '../../utils/chunkyLine';

type SubPixel = { subCol: number; subRow: number };
type PixelChange = { row: number; col: number; screencode: number; color: number };

const FONT: Font = { bits: [], charOrder: [] } as any;

function makeFramebuf(width: number, height: number): Pixel[][] {
  return Array.from({ length: height }, () =>
    Array.from({ length: width }, () => ({ code: 0x20, color: 14 })));
}

function makeLineDrawContext(propOverrides: Partial<LineDrawContext['props']> = {}) {
  const recorded: { pixelChanges: PixelChange[]; undoId: number | null }[] = [];
  const toolbar = { setLineDrawPoints: jest.fn(), setLineDrawActive: jest.fn(), incUndoId: jest.fn() };
  let subPixels: SubPixel[] = [{ subCol: 0, subRow: 0 }];
  const ctx: LineDrawContext = {
    props: {
      lineDrawActive: true,
      lineDrawPoints: [{ row: 0, col: 0 }],
      lineDrawChunkyMode: true,
      lineDrawMergeMode: false,
      curScreencode: 65,
      framebufWidth: 40,
      framebufHeight: 25,
      framebuf: makeFramebuf(40, 25),
      undoId: 7,
      font: FONT,
      mirrorDraw: { mode: 'off', fidelity: 'copy', stampOrientation: 'translate' },
      RawFramebuffer: {
        setPixels: (pixelChanges: PixelChange[], undoId: number | null) => recorded.push({ pixelChanges, undoId }),
      },
      Toolbar: toolbar,
      ...propOverrides,
    },
    currentPaintColor: () => 2,
    vdcAttrPayload: () => ({}),
    getLineDrawSubPixels: () => subPixels,
    setLineDrawSubPixels: (sp: SubPixel[]) => { subPixels = sp; },
  };
  return { ctx, recorded, toolbar };
}

function makeCircleDrawContext(propOverrides: Partial<CircleDrawContext['props']> = {}) {
  const recorded: { pixelChanges: PixelChange[]; undoId: number | null }[] = [];
  const toolbar = { resetBrush: jest.fn() };
  const ctx: CircleDrawContext = {
    props: {
      lineDrawChunkyMode: true,
      lineDrawMergeMode: false,
      curScreencode: 65,
      framebufWidth: 40,
      framebufHeight: 25,
      framebuf: makeFramebuf(40, 25),
      undoId: 7,
      font: FONT,
      mirrorDraw: { mode: 'off', fidelity: 'copy', stampOrientation: 'translate' },
      RawFramebuffer: {
        setPixels: (pixelChanges: PixelChange[], undoId: number | null) => recorded.push({ pixelChanges, undoId }),
      },
      Toolbar: toolbar,
      ...propOverrides,
    },
    currentPaintColor: () => 2,
    vdcAttrPayload: () => ({}),
  };
  return { ctx, recorded, toolbar };
}

describe('lineDrawClick', () => {
  it('passes through a single undoId-grouped dispatch, unaffected, when mode is off', () => {
    const { ctx, recorded } = makeLineDrawContext();
    lineDrawClick(ctx, { row: 12, col: 0 }, { subCol: 0, subRow: 0 });
    expect(recorded).toHaveLength(1);
    expect(recorded[0].undoId).toBe(7);
    // A vertical line from (0,0) to (12,0) should only touch column 0.
    expect(recorded[0].pixelChanges.every((p) => p.col === 0)).toBe(true);
    expect(recorded[0].pixelChanges.length).toBeGreaterThan(0);
  });

  it('kaleidoscope8 chunky mode: mirroring a vertical edge line produces a dense, gap-free top edge (regression for the dashed/broken-box bug)', () => {
    // Drawing a vertical chunky line down the left edge (col 0, rows 0-12)
    // under kaleidoscope8 should mirror into a complete top edge (row 0,
    // all 40 columns) via the two diagonal positions -- previously,
    // transforming each already-rasterized source pixel independently left
    // real gaps (e.g. columns 1, 4, 6, 9... missing) because the
    // proportional-transpose diagonal mapping is a non-uniform scale, not
    // a bijection on individual points. Regenerating the chunky line fresh
    // from the transformed sub-pixel endpoints (mirrorSubPixelEndpoints +
    // drawChunkyLine) must cover every intermediate column densely.
    const { ctx, recorded } = makeLineDrawContext({
      mirrorDraw: { mode: 'kaleidoscope8', fidelity: 'copy', stampOrientation: 'translate' },
    });
    lineDrawClick(ctx, { row: 12, col: 0 }, { subCol: 0, subRow: 0 });
    expect(recorded).toHaveLength(1);
    const topRowCols = new Set(
      recorded[0].pixelChanges.filter((p) => p.row === 0).map((p) => p.col),
    );
    // Every column 0..39 must be present on row 0 -- no gaps.
    const missing: number[] = [];
    for (let c = 0; c < 40; c++) {
      if (!topRowCols.has(c)) missing.push(c);
    }
    expect(missing).toEqual([]);
    expect(topRowCols.size).toBe(40);
  });

  it('kaleidoscope8 chunky mode groups every mirrored segment under the same undoId (single undo step)', () => {
    const { ctx, recorded, toolbar } = makeLineDrawContext({
      mirrorDraw: { mode: 'kaleidoscope8', fidelity: 'copy', stampOrientation: 'translate' },
    });
    lineDrawClick(ctx, { row: 12, col: 0 }, { subCol: 0, subRow: 0 });
    expect(recorded).toHaveLength(1);
    expect(recorded[0].undoId).toBe(7);
    expect(toolbar.incUndoId).toHaveBeenCalledTimes(1);
  });

  it('char (non-chunky) mode regenerates a dense diagonal-mirrored line too', () => {
    const { ctx, recorded } = makeLineDrawContext({
      lineDrawChunkyMode: false,
      mirrorDraw: { mode: 'kaleidoscope8', fidelity: 'copy', stampOrientation: 'translate' },
      lineDrawPoints: [{ row: 0, col: 0 }],
    });
    lineDrawClick(ctx, { row: 12, col: 0 }, { subCol: 0, subRow: 0 });
    expect(recorded).toHaveLength(1);
    const topRowCols = new Set(recorded[0].pixelChanges.filter((p) => p.row === 0).map((p) => p.col));
    const missing: number[] = [];
    for (let c = 0; c < 40; c++) {
      if (!topRowCols.has(c)) missing.push(c);
    }
    expect(missing).toEqual([]);
  });

  describe('Merge Line mode', () => {
    // A single-cell "\" diagonal drawn over cell (5,5): lastPoint ==
    // clicked coord, with sub-pixel corners (0,0) -> (1,1), produces plain
    // quadrant bits TL+BR=9 -> 0x7F with no merging.
    function makeBackslashOverCell(framebuf: Pixel[][], mergeMode: boolean) {
      return makeLineDrawContext({
        lineDrawPoints: [{ row: 5, col: 5 }],
        lineDrawMergeMode: mergeMode,
        framebuf,
      });
    }

    it('merges with an existing "/" diagonal cell to commit a full block', () => {
      const framebuf = makeFramebuf(40, 25);
      framebuf[5][5] = { code: 0xFF, color: 14 }; // pre-existing "/" diagonal
      const { ctx, recorded } = makeBackslashOverCell(framebuf, true);
      // sub pixels: first click's sub defaults to {0,0} via getLineDrawSubPixels
      lineDrawClick(ctx, { row: 5, col: 5 }, { subCol: 1, subRow: 1 });
      expect(recorded).toHaveLength(1);
      const cell = recorded[0].pixelChanges.find((p) => p.row === 5 && p.col === 5);
      expect(cell?.screencode).toBe(0xA0); // full block
    });

    it('does not merge (plain overwrite) when Merge Line mode is off', () => {
      const framebuf = makeFramebuf(40, 25);
      framebuf[5][5] = { code: 0xFF, color: 14 };
      const { ctx, recorded } = makeBackslashOverCell(framebuf, false);
      lineDrawClick(ctx, { row: 5, col: 5 }, { subCol: 1, subRow: 1 });
      expect(recorded).toHaveLength(1);
      const cell = recorded[0].pixelChanges.find((p) => p.row === 5 && p.col === 5);
      expect(cell?.screencode).toBe(0x7F); // plain "\\" diagonal, unmerged
    });

    it('does not merge with a non-chunky existing character', () => {
      const framebuf = makeFramebuf(40, 25);
      framebuf[5][5] = { code: 0x41, color: 14 }; // 'A', not a chunky code
      const { ctx, recorded } = makeBackslashOverCell(framebuf, true);
      lineDrawClick(ctx, { row: 5, col: 5 }, { subCol: 1, subRow: 1 });
      const cell = recorded[0].pixelChanges.find((p) => p.row === 5 && p.col === 5);
      expect(cell?.screencode).toBe(0x7F);
    });

    it('has no effect in char (non-chunky) mode', () => {
      const framebuf = makeFramebuf(40, 25);
      framebuf[5][5] = { code: 0xFF, color: 14 };
      const { ctx, recorded } = makeLineDrawContext({
        lineDrawPoints: [{ row: 5, col: 5 }],
        lineDrawChunkyMode: false,
        lineDrawMergeMode: true,
        curScreencode: 0x41,
        framebuf,
      });
      lineDrawClick(ctx, { row: 5, col: 5 }, { subCol: 0, subRow: 0 });
      const cell = recorded[0].pixelChanges.find((p) => p.row === 5 && p.col === 5);
      expect(cell?.screencode).toBe(0x41); // curScreencode, untouched by merge logic
    });
  });
});

describe('commitCircleDrag', () => {
  it('passes through a single dispatch, unaffected, when mode is off', () => {
    const { ctx, recorded } = makeCircleDrawContext();
    commitCircleDrag(ctx, { min: { row: 2, col: 2 }, max: { row: 8, col: 10 } });
    expect(recorded).toHaveLength(1);
    expect(recorded[0].pixelChanges.length).toBeGreaterThan(0);
  });

  it('kaleidoscope8 mode regenerates a mirrored ellipse per position without crashing and produces more pixels than the unmirrored circle', () => {
    const offResult = makeCircleDrawContext();
    commitCircleDrag(offResult.ctx, { min: { row: 2, col: 2 }, max: { row: 8, col: 10 } });
    const mirroredResult = makeCircleDrawContext({
      mirrorDraw: { mode: 'kaleidoscope8', fidelity: 'copy', stampOrientation: 'translate' },
    });
    commitCircleDrag(mirroredResult.ctx, { min: { row: 2, col: 2 }, max: { row: 8, col: 10 } });
    expect(mirroredResult.recorded).toHaveLength(1);
    expect(mirroredResult.recorded[0].pixelChanges.length).toBeGreaterThan(offResult.recorded[0].pixelChanges.length);
  });

  describe('Merge Line mode', () => {
    it('merges a touched cell with its pre-existing "/" diagonal into a full block', () => {
      const region = { min: { row: 2, col: 2 }, max: { row: 8, col: 10 } };
      // First, find a cell the circle actually touches (without merging).
      const baseline = makeCircleDrawContext();
      commitCircleDrag(baseline.ctx, region);
      const target = baseline.recorded[0].pixelChanges[0];

      const framebuf = makeFramebuf(40, 25);
      framebuf[target.row][target.col] = { code: 0xFF, color: 14 }; // "/" diagonal
      const { ctx, recorded } = makeCircleDrawContext({ lineDrawMergeMode: true, framebuf });
      commitCircleDrag(ctx, region);
      const mergedCell = recorded[0].pixelChanges.find((p) => p.row === target.row && p.col === target.col);
      const expectedBits = (chunkyQuadBitsForCode(target.screencode) ?? 0) | (chunkyQuadBitsForCode(0xFF) ?? 0);
      expect(mergedCell?.screencode).toBe(CHUNKY_QUAD_MAP[expectedBits]);
    });

    it('does not merge when Merge Line mode is off', () => {
      const region = { min: { row: 2, col: 2 }, max: { row: 8, col: 10 } };
      const baseline = makeCircleDrawContext();
      commitCircleDrag(baseline.ctx, region);
      const target = baseline.recorded[0].pixelChanges[0];

      const framebuf = makeFramebuf(40, 25);
      framebuf[target.row][target.col] = { code: 0xFF, color: 14 };
      const { ctx, recorded } = makeCircleDrawContext({ lineDrawMergeMode: false, framebuf });
      commitCircleDrag(ctx, region);
      const cell = recorded[0].pixelChanges.find((p) => p.row === target.row && p.col === target.col);
      expect(cell?.screencode).toBe(target.screencode);
    });
  });
});
