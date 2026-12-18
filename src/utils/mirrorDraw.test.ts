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
  mirrorLinePixelsForPreview,
  mirrorBrushForPreview,
  mirrorRegionsForPreview,
  shouldSubstituteGlyph,
} from './mirrorDraw';
import { Coord2, Font, Brush, MirrorDrawSettings } from '../redux/types';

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
  it('flipY reflects the row only (using the evened sub-range, not a literal height-1-row)', () => {
    const [, flipY] = getMirrorPositions('vertical');
    // height=25 is odd -> evenDim=24, mirror = 23-row, not 24-row.
    expect(applyPositionToGrid({ row: 5, col: 3 }, W, H, flipY)).toEqual({ row: 18, col: 3 });
  });
  it('flipY leaves the single excluded edge row (the last row, when height is odd) unchanged', () => {
    const [, flipY] = getMirrorPositions('vertical');
    expect(applyPositionToGrid({ row: 24, col: 3 }, W, H, flipY)).toEqual({ row: 24, col: 3 });
  });
  it('flipY pairs the two rows straddling the true center, instead of self-mapping the center row', () => {
    const [, flipY] = getMirrorPositions('vertical');
    expect(applyPositionToGrid({ row: 11, col: 3 }, W, H, flipY)).toEqual({ row: 12, col: 3 });
    expect(applyPositionToGrid({ row: 12, col: 3 }, W, H, flipY)).toEqual({ row: 11, col: 3 });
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

  it('vertical pairs the two rows straddling the true center (no self-pairing)', () => {
    // height=25 -> evenDim=24 -> rows 11 and 12 straddle the center and
    // pair with each other, rather than row 12 mapping to itself.
    expect(computeMirroredCoords({ row: 11, col: 3 }, W, H, 'vertical')).toEqual([
      { row: 11, col: 3 },
      { row: 12, col: 3 },
    ]);
    expect(computeMirroredCoords({ row: 12, col: 3 }, W, H, 'vertical')).toEqual([
      { row: 12, col: 3 },
      { row: 11, col: 3 },
    ]);
  });

  it('vertical dedupes only on the single excluded edge row (the last row, when height is odd)', () => {
    expect(computeMirroredCoords({ row: 24, col: 3 }, W, H, 'vertical')).toEqual([
      { row: 24, col: 3 },
    ]);
  });

  it('quadrant produces 4 distinct positions at the former "center row" (no dedup there anymore)', () => {
    const result = computeMirroredCoords({ row: 12, col: 3 }, W, H, 'quadrant');
    expect(result).toEqual([
      { row: 12, col: 3 },
      { row: 12, col: 36 },
      { row: 11, col: 3 },
      { row: 11, col: 36 },
    ]);
  });

  it('quadrant dedupes only at the single excluded edge row', () => {
    const result = computeMirroredCoords({ row: 24, col: 3 }, W, H, 'quadrant');
    expect(result).toEqual([
      { row: 24, col: 3 },
      { row: 24, col: 36 },
    ]);
  });

  it('kaleidoscope8 produces a generic point with 8 distinct coordinates', () => {
    const result = computeMirroredCoords({ row: 3, col: 7 }, W, H, 'kaleidoscope8');
    expect(result).toEqual([
      { row: 3, col: 7 },
      { row: 3, col: 32 },
      { row: 20, col: 7 },
      { row: 20, col: 32 },
      { row: 4, col: 5 },
      { row: 4, col: 34 },
      { row: 19, col: 5 },
      { row: 19, col: 34 },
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
      { row: 23, col: 0 },
      { row: 23, col: 39 },
    ]);
  });
});

describe('shouldSubstituteGlyph', () => {
  it('is true for visualMirror fidelity, regardless of rotation', () => {
    expect(shouldSubstituteGlyph('visualMirror', { mirror: 0, rotate: 0 })).toBe(true);
    expect(shouldSubstituteGlyph('visualMirror', { mirror: 1, rotate: 90 })).toBe(true);
  });

  it('is false for copy fidelity on pure mirror positions (rotate === 0)', () => {
    expect(shouldSubstituteGlyph('copy', { mirror: 0, rotate: 0 })).toBe(false);
    expect(shouldSubstituteGlyph('copy', { mirror: 3, rotate: 0 })).toBe(false);
  });

  it('is true for copy fidelity whenever rotate is non-zero (kaleidoscope8 diagonal positions) -- a 90/270 rotation is a geometric requirement, not a style choice', () => {
    expect(shouldSubstituteGlyph('copy', { mirror: 0, rotate: 90 })).toBe(true);
    expect(shouldSubstituteGlyph('copy', { mirror: 1, rotate: 270 })).toBe(true);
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

describe('mirrorLinePixelsForPreview', () => {
  const W = 40, H = 25;
  const font = makeTrivialFont();
  const OFF: MirrorDrawSettings = { mode: 'off', fidelity: 'copy', stampOrientation: 'translate' };

  it('returns the input array unchanged (same reference) when mode is off', () => {
    const pixels = [{ row: 5, col: 3, code: 65 }];
    expect(mirrorLinePixelsForPreview(pixels, W, H, OFF, font)).toBe(pixels);
  });

  it('expands every pixel into its mirrored copies, preserving the code when fidelity is copy', () => {
    const mirrorDraw: MirrorDrawSettings = { mode: 'horizontal', fidelity: 'copy', stampOrientation: 'translate' };
    const pixels = [
      { row: 5, col: 3, code: 65, color: 2 },
      { row: 6, col: 4, code: 66, color: 3 },
    ];
    const result = mirrorLinePixelsForPreview(pixels, W, H, mirrorDraw, font);
    expect(result).toEqual([
      { row: 5, col: 3, code: 65, color: 2 },
      { row: 5, col: 36, code: 65, color: 2 },
      { row: 6, col: 4, code: 66, color: 3 },
      { row: 6, col: 35, code: 66, color: 3 },
    ]);
  });

  it('returns the empty array unchanged', () => {
    const mirrorDraw: MirrorDrawSettings = { mode: 'quadrant', fidelity: 'copy', stampOrientation: 'translate' };
    expect(mirrorLinePixelsForPreview([], W, H, mirrorDraw, font)).toEqual([]);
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
    // Rectangle spans rows [2..4] (height 3) on a height=25 canvas
    // (evenDim=24); mirrored it must span [19..21].
    const dest = mirrorBrushDestRegion({ row: 2, col: 3 }, 4, 3, W, H, flipY);
    expect(dest).toEqual({ row: 19, col: 3 });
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

describe('mirrorBrushForPreview', () => {
  const W = 40, H = 25;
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

  it('returns the brush/charPos unchanged (same reference) when mode is off', () => {
    const brush = make2x2Brush();
    const charPos: Coord2 = { row: 3, col: 5 };
    const OFF: MirrorDrawSettings = { mode: 'off', fidelity: 'copy', stampOrientation: 'translate' };
    const entries = mirrorBrushForPreview(charPos, brush, W, H, OFF, font);
    expect(entries).toEqual([{ charPos, brush }]);
    expect(entries[0].brush).toBe(brush);
  });

  it("'translate' orientation repositions the brush without reordering its pixels", () => {
    // 4x3 brush, centered so its top-left anchor is (row:2, col:3) --
    // matches the mirrorBrushDestRegion 'pure horizontal flip' test above
    // (dest mirrors to col 33).
    const brush: Brush = {
      framebuf: Array.from({ length: 3 }, () => Array.from({ length: 4 }, () => ({ code: 7, color: 1 }))),
      brushRegion: { min: { row: 0, col: 0 }, max: { row: 2, col: 3 } },
    };
    const charPos: Coord2 = { row: 3, col: 5 }; // -> destPos {row:2, col:3}
    const mirrorDraw: MirrorDrawSettings = { mode: 'horizontal', fidelity: 'copy', stampOrientation: 'translate' };
    const entries = mirrorBrushForPreview(charPos, brush, W, H, mirrorDraw, font);
    expect(entries).toHaveLength(2);
    expect(entries[0]).toEqual({ charPos, brush });
    expect(entries[1].charPos).toEqual({ row: 3, col: 35 }); // destPos col 33 + floor(4/2)
    expect(entries[1].brush).toBe(brush); // translate never reorders pixels
  });

  it("'flip' orientation reorders the mirrored brush's pixels to match its position", () => {
    const brush = make2x2Brush();
    const charPos: Coord2 = { row: 3, col: 4 }; // -> destPos {row:2, col:3}
    const mirrorDraw: MirrorDrawSettings = { mode: 'horizontal', fidelity: 'copy', stampOrientation: 'flip' };
    const entries = mirrorBrushForPreview(charPos, brush, W, H, mirrorDraw, font);
    expect(entries).toHaveLength(2);
    expect(entries[0]).toEqual({ charPos, brush });
    // destPos {row:2,col:3} mirrored (flipX, mirrorIndex(3,40)=36, mirrorIndex(4,40)=35)
    // -> anchor {row:2, col:35} -> center charPos {row:3, col:36}.
    expect(entries[1].charPos).toEqual({ row: 3, col: 36 });
    // Columns reversed within each row (mirror=1, rotate=0), same mapping
    // as the reorderBrushPixels 'horizontal flip' test above.
    expect(entries[1].brush.framebuf[0][0].code).toBe(2);
    expect(entries[1].brush.framebuf[0][1].code).toBe(1);
    expect(entries[1].brush.framebuf[1][0].code).toBe(4);
    expect(entries[1].brush.framebuf[1][1].code).toBe(3);
  });

  it("kaleidoscope8 skips diagonal positions when stampOrientation is 'translate'", () => {
    const brush = make2x2Brush();
    const charPos: Coord2 = { row: 3, col: 4 };
    const mirrorDraw: MirrorDrawSettings = { mode: 'kaleidoscope8', fidelity: 'copy', stampOrientation: 'translate' };
    const entries = mirrorBrushForPreview(charPos, brush, W, H, mirrorDraw, font);
    // Only the 4 non-diagonal (quadrant) positions survive.
    expect(entries).toHaveLength(4);
  });

  it("kaleidoscope8 includes diagonal positions when stampOrientation is 'flip'", () => {
    const brush = make2x2Brush();
    // A near-corner charPos (used by the other kaleidoscope8 cases above)
    // happens to make the proportional-transpose diag anchor coincide with
    // the identity anchor, which is a legitimate same-position dedup, not a
    // bug -- use a more central charPos here so all 8 mirrored anchors are
    // genuinely distinct, to assert the full fan-out count.
    const charPos: Coord2 = { row: 11, col: 16 };
    const mirrorDraw: MirrorDrawSettings = { mode: 'kaleidoscope8', fidelity: 'copy', stampOrientation: 'flip' };
    const entries = mirrorBrushForPreview(charPos, brush, W, H, mirrorDraw, font);
    expect(entries).toHaveLength(8);
  });
});

describe('mirrorRegionsForPreview', () => {
  const W = 40, H = 25;

  it('returns the region unchanged when mode is off', () => {
    const region = { min: { row: 2, col: 3 }, max: { row: 4, col: 6 } };
    const OFF: MirrorDrawSettings = { mode: 'off', fidelity: 'copy', stampOrientation: 'translate' };
    expect(mirrorRegionsForPreview(region, W, H, OFF)).toEqual([region]);
  });

  it('mirrors a selection rectangle under a pure horizontal flip, preserving its dimensions', () => {
    const region = { min: { row: 2, col: 3 }, max: { row: 4, col: 6 } }; // width 4, height 3
    const mirrorDraw: MirrorDrawSettings = { mode: 'horizontal', fidelity: 'copy', stampOrientation: 'translate' };
    const result = mirrorRegionsForPreview(region, W, H, mirrorDraw);
    expect(result).toEqual([
      region,
      { min: { row: 2, col: 33 }, max: { row: 4, col: 36 } },
    ]);
  });

  it("kaleidoscope8 skips diagonal positions when stampOrientation is 'translate'", () => {
    const region = { min: { row: 2, col: 3 }, max: { row: 3, col: 4 } };
    const mirrorDraw: MirrorDrawSettings = { mode: 'kaleidoscope8', fidelity: 'copy', stampOrientation: 'translate' };
    expect(mirrorRegionsForPreview(region, W, H, mirrorDraw)).toHaveLength(4);
  });

  it("kaleidoscope8 includes diagonal positions (with width/height swapped) when stampOrientation is 'flip'", () => {
    const region = { min: { row: 2, col: 3 }, max: { row: 3, col: 6 } }; // width 4, height 2
    const mirrorDraw: MirrorDrawSettings = { mode: 'kaleidoscope8', fidelity: 'copy', stampOrientation: 'flip' };
    const result = mirrorRegionsForPreview(region, W, H, mirrorDraw);
    expect(result).toHaveLength(8);
    const diagEntry = result.find((r) => (r.max.col - r.min.col + 1) === 2 && (r.max.row - r.min.row + 1) === 4);
    expect(diagEntry).toBeDefined();
  });
});
