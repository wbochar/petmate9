// Mock toolbar to avoid electron imports (mirrorDraw.ts -> redux/brush.ts ->
// redux/toolbar.ts). Mirrors the same pattern used in redux/brush.test.ts.
jest.mock('../redux/toolbar', () => ({
  Toolbar: {
    MIRROR_X: 1,
    MIRROR_Y: 2,
  },
}));

import {
  getMirrorPositions,
  applyPositionToGrid,
  computeMirroredCoords,
  computeMirroredPositions,
  mirrorBrushDestRegion,
  reorderBrushPixels,
} from './mirrorDraw';
import { Coord2, Font, Brush } from '../redux/types';

function makeTrivialFont(): Font {
  const bits: number[] = [];
  for (let c = 0; c < 256; c++) {
    for (let row = 0; row < 8; row++) {
      bits.push(c);
    }
  }
  return { bits, charOrder: Array.from({ length: 256 }, (_, i) => i) };
}

describe('getMirrorPositions', () => {
  it('returns 1 position for off', () => {
    expect(getMirrorPositions('off')).toHaveLength(1);
  });
  it('returns 2 positions for horizontal and vertical', () => {
    expect(getMirrorPositions('horizontal')).toHaveLength(2);
    expect(getMirrorPositions('vertical')).toHaveLength(2);
  });
  it('returns 4 positions for quadrant', () => {
    expect(getMirrorPositions('quadrant')).toHaveLength(4);
  });
  it('returns 8 positions for kaleidoscope8', () => {
    expect(getMirrorPositions('kaleidoscope8')).toHaveLength(8);
  });
  it('always has the identity position first', () => {
    for (const mode of ['off', 'horizontal', 'vertical', 'quadrant', 'kaleidoscope8'] as const) {
      const first = getMirrorPositions(mode)[0];
      expect(first.flipX).toBe(false);
      expect(first.flipY).toBe(false);
      expect(first.diag).toBe(false);
    }
  });
});

describe('applyPositionToGrid', () => {
  const W = 40, H = 25;
  it('identity leaves the coordinate unchanged', () => {
    const [identity] = getMirrorPositions('quadrant');
    expect(applyPositionToGrid({ row: 5, col: 3 }, W, H, identity)).toEqual({ row: 5, col: 3 });
  });
  it('flipX reflects the column only', () => {
    const [, flipX] = getMirrorPositions('horizontal');
    expect(applyPositionToGrid({ row: 5, col: 3 }, W, H, flipX)).toEqual({ row: 5, col: 36 });
  });
  it('flipY reflects the row only', () => {
    const [, flipY] = getMirrorPositions('vertical');
    expect(applyPositionToGrid({ row: 5, col: 3 }, W, H, flipY)).toEqual({ row: 19, col: 3 });
  });
  it('diag performs an exact transpose on a square grid', () => {
    const diagPos = getMirrorPositions('kaleidoscope8').find((p) => p.diag && !p.flipX && !p.flipY)!;
    // 8x8 square: proportional transpose degenerates to an exact (row,col) -> (col,row) swap.
    expect(applyPositionToGrid({ row: 2, col: 5 }, 8, 8, diagPos)).toEqual({ row: 5, col: 2 });
  });
  it('diag performs a proportional transpose on a non-square grid', () => {
    const diagPos = getMirrorPositions('kaleidoscope8').find((p) => p.diag && !p.flipX && !p.flipY)!;
    // row=3,col=7 on 40x25: newRow = round((7/39)*24) = 4, newCol = round((3/24)*39) = 5
    expect(applyPositionToGrid({ row: 3, col: 7 }, W, H, diagPos)).toEqual({ row: 4, col: 5 });
  });
});

describe('computeMirroredCoords', () => {
  const W = 40, H = 25;

  it('off returns just the original coordinate', () => {
    expect(computeMirroredCoords({ row: 5, col: 3 }, W, H, 'off')).toEqual([{ row: 5, col: 3 }]);
  });

  it('horizontal returns the original plus its left-right mirror', () => {
    expect(computeMirroredCoords({ row: 5, col: 3 }, W, H, 'horizontal')).toEqual([
      { row: 5, col: 3 },
      { row: 5, col: 36 },
    ]);
  });

  it('vertical dedupes when the coordinate sits exactly on the (odd-height) center row', () => {
    // height=25 -> center row is 12 (flipY(12) = 24-12 = 12).
    expect(computeMirroredCoords({ row: 12, col: 3 }, W, H, 'vertical')).toEqual([
      { row: 12, col: 3 },
    ]);
  });

  it('quadrant dedupes the two positions that land on the center row', () => {
    const result = computeMirroredCoords({ row: 12, col: 3 }, W, H, 'quadrant');
    expect(result).toEqual([
      { row: 12, col: 3 },
      { row: 12, col: 36 },
    ]);
  });

  it('kaleidoscope8 produces a generic point with 8 distinct coordinates', () => {
    const result = computeMirroredCoords({ row: 3, col: 7 }, W, H, 'kaleidoscope8');
    expect(result).toEqual([
      { row: 3, col: 7 },
      { row: 3, col: 32 },
      { row: 21, col: 7 },
      { row: 21, col: 32 },
      { row: 4, col: 5 },
      { row: 4, col: 34 },
      { row: 20, col: 5 },
      { row: 20, col: 34 },
    ]);
    // All 8 must be unique.
    const keys = new Set(result.map((c) => `${c.row},${c.col}`));
    expect(keys.size).toBe(8);
  });

  it('kaleidoscope8 dedupes at a canvas corner, where all 4 diagonal positions coincide with the 4 quadrant positions', () => {
    const result = computeMirroredCoords({ row: 0, col: 0 }, W, H, 'kaleidoscope8');
    expect(result).toEqual([
      { row: 0, col: 0 },
      { row: 0, col: 39 },
      { row: 24, col: 0 },
      { row: 24, col: 39 },
    ]);
  });
});

describe('computeMirroredPositions', () => {
  it('pairs each coordinate with its originating transform', () => {
    const result = computeMirroredPositions({ row: 5, col: 3 }, 40, 25, 'horizontal');
    expect(result).toEqual([
      { coord: { row: 5, col: 3 }, transform: { rotate: 0, mirror: 0 } },
      { coord: { row: 5, col: 36 }, transform: { rotate: 0, mirror: 1 } }, // MIRROR_X
    ]);
  });
});

describe('mirrorBrushDestRegion', () => {
  const W = 40, H = 25;

  it('mirrors a rectangle anchor under a pure horizontal flip', () => {
    const [, flipX] = getMirrorPositions('horizontal');
    // Rectangle spans cols [3..6] (width 4); mirrored it must span [33..36].
    const dest = mirrorBrushDestRegion({ row: 2, col: 3 }, 4, 3, W, H, flipX);
    expect(dest).toEqual({ row: 2, col: 33 });
  });

  it('mirrors a rectangle anchor under a pure vertical flip', () => {
    const [, flipY] = getMirrorPositions('vertical');
    // Rectangle spans rows [2..4] (height 3); mirrored it must span [20..22].
    const dest = mirrorBrushDestRegion({ row: 2, col: 3 }, 4, 3, W, H, flipY);
    expect(dest).toEqual({ row: 20, col: 3 });
  });

  it('identity leaves the anchor unchanged', () => {
    const [identity] = getMirrorPositions('quadrant');
    const dest = mirrorBrushDestRegion({ row: 2, col: 3 }, 4, 3, W, H, identity);
    expect(dest).toEqual({ row: 2, col: 3 });
  });
});

describe('reorderBrushPixels', () => {
  const font = makeTrivialFont();

  function make2x2Brush(): Brush {
    return {
      framebuf: [
        [{ code: 1, color: 1 }, { code: 2, color: 2 }],
        [{ code: 3, color: 3 }, { code: 4, color: 4 }],
      ],
      brushRegion: { min: { row: 0, col: 0 }, max: { row: 1, col: 1 } },
    };
  }

  it('returns the brush unchanged for the identity transform', () => {
    const b = make2x2Brush();
    expect(reorderBrushPixels(b, { mirror: 0, rotate: 0 }, font, true)).toBe(b);
  });

  it('reorders pixels for a horizontal flip without touching glyph codes when substituteGlyph is false', () => {
    const b = make2x2Brush();
    const result = reorderBrushPixels(b, { mirror: 1, rotate: 0 }, font, false);
    // Columns reversed within each row, codes preserved as-is (trivial font
    // means findTransformedChar would be a no-op here anyway, but this
    // confirms the substituteGlyph=false path doesn't even attempt it).
    expect(result.framebuf[0][0].code).toBe(2);
    expect(result.framebuf[0][1].code).toBe(1);
    expect(result.framebuf[1][0].code).toBe(4);
    expect(result.framebuf[1][1].code).toBe(3);
  });

  it('swaps width/height for a 90-degree rotation (diag positions)', () => {
    const b = make2x2Brush();
    const result = reorderBrushPixels(b, { mirror: 0, rotate: 90 }, font, false);
    expect(result.brushRegion.max).toEqual({ row: 1, col: 1 }); // still 2x2 here since square
    // Same corner-mapping as redux/brush.ts's mirrorBrush (see its own test
    // for this exact case): result[y][x] = framebuf[x][height-y-1].
    // Original:  [{1},{2}]   After 90°:  [{2},{4}]
    //            [{3},{4}]                [{1},{3}]
    expect(result.framebuf[0][0].code).toBe(2);
    expect(result.framebuf[0][1].code).toBe(4);
    expect(result.framebuf[1][0].code).toBe(1);
    expect(result.framebuf[1][1].code).toBe(3);
  });
});
