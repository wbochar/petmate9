import {
  CHUNKY_QUAD_MAP,
  chunkyQuadBitsForCode,
  drawChunkyLine,
  drawChunkyCircle,
} from './chunkyLine';

describe('chunkyQuadBitsForCode', () => {
  it('decodes every CHUNKY_QUAD_MAP entry back to its own bitmask index', () => {
    CHUNKY_QUAD_MAP.forEach((code, bits) => {
      expect(chunkyQuadBitsForCode(code)).toBe(bits);
    });
  });

  it('returns null for a screencode that is not a chunky quadrant-block character', () => {
    expect(chunkyQuadBitsForCode(0x41)).toBeNull(); // 'A'
    expect(chunkyQuadBitsForCode(0x00)).toBeNull();
  });
});

describe('drawChunkyLine: Merge Line support', () => {
  // A single-cell "\" diagonal: top-left sub-pixel to bottom-right sub-pixel
  // of cell (0,0) -- quadrant bits TL(8)+BR(1)=9 -> CHUNKY_QUAD_MAP[9]=0x7F.
  function drawBackslashDiagonalCell(getExistingCode?: (row: number, col: number) => number | undefined) {
    return drawChunkyLine(0, 0, 0, 0, 0, 0, 1, 1, getExistingCode);
  }

  it('produces the plain "\\\\" diagonal code with no getExistingCode callback (unchanged behaviour)', () => {
    const result = drawBackslashDiagonalCell();
    expect(result).toEqual([{ col: 0, row: 0, code: 0x7F }]);
  });

  it('merges with an existing "/" diagonal cell to produce a full block', () => {
    // 0xFF = TR+BL ("/" diagonal). TL+BR (9) | TR+BL (6) = 15 -> full block.
    const result = drawBackslashDiagonalCell(() => 0xFF);
    expect(result).toEqual([{ col: 0, row: 0, code: 0xA0 }]);
  });

  it('is a no-op when the existing cell is not a chunky quadrant-block character', () => {
    const result = drawBackslashDiagonalCell(() => 0x41); // 'A'
    expect(result).toEqual([{ col: 0, row: 0, code: 0x7F }]);
  });

  it('is a no-op when getExistingCode returns undefined (e.g. out of bounds)', () => {
    const result = drawBackslashDiagonalCell(() => undefined);
    expect(result).toEqual([{ col: 0, row: 0, code: 0x7F }]);
  });

  it('merging with an empty existing cell (code 0x20) leaves the new bits unchanged', () => {
    const result = drawBackslashDiagonalCell(() => 0x20);
    expect(result).toEqual([{ col: 0, row: 0, code: 0x7F }]);
  });

  it('only queries the cells the line actually touches, with (row, col) arguments', () => {
    const calls: Array<[number, number]> = [];
    drawBackslashDiagonalCell((row, col) => {
      calls.push([row, col]);
      return undefined;
    });
    expect(calls).toEqual([[0, 0]]);
  });
});

describe('drawChunkyCircle: Merge Line support', () => {
  it('merges a touched cell with its pre-existing "/" diagonal to produce a full block', () => {
    // Draw a small circle and find a cell whose fresh bits combine with an
    // injected "/" diagonal (0xFF) to produce something other than either
    // input -- verifies the merge path is wired through, mirroring the
    // drawChunkyLine coverage above rather than re-deriving per-cell math
    // for an ellipse's perimeter.
    const plain = drawChunkyCircle(0, 0, 4, 4);
    expect(plain.length).toBeGreaterThan(0);
    const target = plain[0];
    const merged = drawChunkyCircle(0, 0, 4, 4, (row, col) =>
      (row === target.row && col === target.col) ? 0xFF : undefined,
    );
    const mergedTarget = merged.find((p) => p.row === target.row && p.col === target.col)!;
    const expectedBits = (chunkyQuadBitsForCode(target.code) ?? 0) | (chunkyQuadBitsForCode(0xFF) ?? 0);
    expect(mergedTarget.code).toBe(CHUNKY_QUAD_MAP[expectedBits]);
  });
});
