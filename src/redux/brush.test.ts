// Mock toolbar to avoid electron imports.
// brush.ts only uses Toolbar.MIRROR_X (1) and Toolbar.MIRROR_Y (2).
jest.mock('./toolbar', () => ({
  Toolbar: {
    MIRROR_X: 1,
    MIRROR_Y: 2,
  },
}));

import { findTransformedChar, findInverseChar, mirrorBrush, markSpaceCellsTransparent } from './brush';
import { Font, Brush, Transform } from './types';

// Build a minimal 256-char font where each character is 8 identical bytes
// of its index value. E.g. char 0 = [0,0,0,0,0,0,0,0], char 1 = [1,1,...],
// char 255 = [255,255,...].
function makeTrivialFont(): Font {
  const bits: number[] = [];
  for (let c = 0; c < 256; c++) {
    for (let row = 0; row < 8; row++) {
      bits.push(c);
    }
  }
  const charOrder = Array.from({ length: 256 }, (_, i) => i);
  return { bits, charOrder };
}

// Build a font where char 0 = all-zeros and char 1 = all-0xFF (inverse of char 0).
// All other chars are unique non-matching patterns.
function makeInversePairFont(): Font {
  const bits: number[] = [];
  // char 0: all zeros
  for (let i = 0; i < 8; i++) bits.push(0x00);
  // char 1: all ones (inverse of char 0)
  for (let i = 0; i < 8; i++) bits.push(0xFF);
  // chars 2-255: unique patterns that won't accidentally match
  for (let c = 2; c < 256; c++) {
    for (let i = 0; i < 8; i++) bits.push(c ^ (i + 1));
  }
  const charOrder = Array.from({ length: 256 }, (_, i) => i);
  return { bits, charOrder };
}

describe('markSpaceCellsTransparent', () => {
  function makeBrush(cells: { code: number; color: number; transparent?: boolean }[][]): Brush {
    return {
      framebuf: cells,
      brushRegion: { min: { row: 0, col: 0 }, max: { row: cells.length - 1, col: cells[0].length - 1 } },
    };
  }

  it('marks literal space ($20) cells transparent, leaving code/color untouched', () => {
    const brush = makeBrush([[{ code: 0x20, color: 5 }]]);
    const result = markSpaceCellsTransparent(brush);
    expect(result.framebuf[0][0]).toEqual({ code: 0x20, color: 5, transparent: true });
  });

  it('leaves non-space cells completely unchanged (same reference)', () => {
    const cell = { code: 65, color: 1 };
    const brush = makeBrush([[cell]]);
    const result = markSpaceCellsTransparent(brush);
    expect(result.framebuf[0][0]).toBe(cell);
  });

  it('also matches an ALT-bank-biased space ($120, masked to the low byte)', () => {
    const brush = makeBrush([[{ code: 0x20 + 256, color: 2 }]]);
    const result = markSpaceCellsTransparent(brush);
    expect(result.framebuf[0][0].transparent).toBe(true);
  });

  it('does not alter an already-transparent cell beyond preserving the flag', () => {
    const brush = makeBrush([[{ code: 65, color: 1, transparent: true }]]);
    const result = markSpaceCellsTransparent(brush);
    expect(result.framebuf[0][0]).toEqual({ code: 65, color: 1, transparent: true });
  });

  it('handles a mixed multi-cell brush, only marking the space cells', () => {
    const brush = makeBrush([
      [{ code: 0x20, color: 1 }, { code: 65, color: 2 }],
      [{ code: 66, color: 3 }, { code: 0x20, color: 4 }],
    ]);
    const result = markSpaceCellsTransparent(brush);
    expect(result.framebuf[0][0].transparent).toBe(true);
    expect(result.framebuf[0][1].transparent).toBeUndefined();
    expect(result.framebuf[1][0].transparent).toBeUndefined();
    expect(result.framebuf[1][1].transparent).toBe(true);
  });

  it('preserves brushRegion and other Brush fields', () => {
    const brush = makeBrush([[{ code: 0x20, color: 1 }]]);
    const result = markSpaceCellsTransparent(brush);
    expect(result.brushRegion).toEqual(brush.brushRegion);
  });
});

describe('findTransformedChar', () => {
  it('returns the same code when no transform is applied', () => {
    const font = makeTrivialFont();
    const xform: Transform = { mirror: 0, rotate: 0 };
    expect(findTransformedChar(font, 65, xform)).toBe(65);
  });

  it('returns the same code for identity transform on any character', () => {
    const font = makeTrivialFont();
    const xform: Transform = { mirror: 0, rotate: 0 };
    for (const code of [0, 1, 127, 128, 255]) {
      expect(findTransformedChar(font, code, xform)).toBe(code);
    }
  });

  it('finds a horizontally mirrored character in the font', () => {
    // Build a font with char 0 = [0b10000000, ...] and char 1 = [0b00000001, ...]
    // Mirroring X on char 0 should yield the bit pattern of char 1.
    const bits: number[] = new Array(256 * 8).fill(0);
    // char 0: top bit set in every row
    for (let i = 0; i < 8; i++) bits[i] = 0b10000000;
    // char 1: bottom bit set in every row (horizontal mirror of char 0)
    for (let i = 0; i < 8; i++) bits[8 + i] = 0b00000001;
    const font: Font = { bits, charOrder: Array.from({ length: 256 }, (_, i) => i) };

    const xform: Transform = { mirror: 1, rotate: 0 }; // MIRROR_X = 1
    expect(findTransformedChar(font, 0, xform)).toBe(1);
  });
});

describe('findTransformedChar rotation families', () => {
  // Build a font whose $5F/$69/$DF/$E9 glyphs match the curated reference
  // bitmaps exactly (the shared diagonal-triangle shape used by the C64,
  // C128, C16, CBASE, and PET/VIC-20 "upper" charsets), with every other
  // character left blank.
  function makeDiagonalFamilyFont(): Font {
    const bits: number[] = new Array(256 * 8).fill(0);
    const place = (code: number, rows: number[]) => {
      for (let i = 0; i < 8; i++) bits[code * 8 + i] = rows[i];
    };
    place(0x5F, [0xFF, 0x7F, 0x3F, 0x1F, 0x0F, 0x07, 0x03, 0x01]);
    place(0x69, [0xFF, 0xFE, 0xFC, 0xF8, 0xF0, 0xE0, 0xC0, 0x80]);
    place(0xDF, [0x00, 0x80, 0xC0, 0xE0, 0xF0, 0xF8, 0xFC, 0xFE]);
    place(0xE9, [0x00, 0x01, 0x03, 0x07, 0x0F, 0x1F, 0x3F, 0x7F]);
    return { bits, charOrder: Array.from({ length: 256 }, (_, i) => i) };
  }

  it('cycles $5F through the full curated 4-way rotation family', () => {
    const font = makeDiagonalFamilyFont();
    expect(findTransformedChar(font, 0x5F, { mirror: 0, rotate: 0 })).toBe(0x5F);
    expect(findTransformedChar(font, 0x5F, { mirror: 0, rotate: 90 })).toBe(0x69);
    expect(findTransformedChar(font, 0x5F, { mirror: 0, rotate: 180 })).toBe(0xDF);
    expect(findTransformedChar(font, 0x5F, { mirror: 0, rotate: 270 })).toBe(0xE9);
  });

  it('cycles starting from any family member, not just $5F', () => {
    const font = makeDiagonalFamilyFont();
    // Starting from $69 (index 1): +90 -> $DF, +180 -> $E9, +270 -> $5F
    expect(findTransformedChar(font, 0x69, { mirror: 0, rotate: 90 })).toBe(0xDF);
    expect(findTransformedChar(font, 0x69, { mirror: 0, rotate: 180 })).toBe(0xE9);
    expect(findTransformedChar(font, 0x69, { mirror: 0, rotate: 270 })).toBe(0x5F);
  });

  it('does not apply the family override when the font glyphs do not match the curated reference bitmaps', () => {
    // A font that happens to reuse $5F for something else entirely (e.g.
    // the PET/VIC-20 "lower" charsets, which draw a dither pattern there)
    // must fall through to the generic bit-exact search instead of being
    // forced into this family. Every other glyph is left blank (all zero)
    // and $5F is given an asymmetric, non-reference pattern, so neither the
    // family override nor the generic bit-exact search can find a match --
    // confirming the override doesn't spuriously fire on an unrelated font.
    const bits: number[] = new Array(256 * 8).fill(0);
    for (let i = 0; i < 8; i++) bits[0x5F * 8 + i] = i + 1;
    const font: Font = { bits, charOrder: Array.from({ length: 256 }, (_, i) => i) };
    expect(findTransformedChar(font, 0x5F, { mirror: 0, rotate: 180 })).toBe(0x5F);
  });

  // Regression (Mirror Draw 'vertical'/'quadrant' modes): a pure mirror
  // (rotate=0) previously bypassed this curated family entirely (the old
  // `findTransformed` only consulted it when `mirror === 0`), so these
  // transforms fell through to the generic bit-exact search -- which fails
  // for this family since only the 0°/90° and 180°/270° pairs are bit-exact
  // matches of each other (see the family's own doc comment). All of the
  // expected targets below were cross-checked against the real C64 upper
  // charset bytes (assets/c64-charset-upper.bin) before being hardcoded.
  it('resolves pure MIRROR_X (quadrant/horizontal mode) via the family: 5F<->69, DF<->E9', () => {
    const font = makeDiagonalFamilyFont();
    const mirrorX: Transform = { mirror: 1, rotate: 0 };
    expect(findTransformedChar(font, 0x5F, mirrorX)).toBe(0x69);
    expect(findTransformedChar(font, 0x69, mirrorX)).toBe(0x5F);
    expect(findTransformedChar(font, 0xDF, mirrorX)).toBe(0xE9);
    expect(findTransformedChar(font, 0xE9, mirrorX)).toBe(0xDF);
  });

  it('resolves pure MIRROR_Y (quadrant/vertical mode) via the family: 5F->E9, 69->DF, DF->69, E9->5F', () => {
    const font = makeDiagonalFamilyFont();
    const mirrorY: Transform = { mirror: 2, rotate: 0 };
    expect(findTransformedChar(font, 0x5F, mirrorY)).toBe(0xE9);
    expect(findTransformedChar(font, 0x69, mirrorY)).toBe(0xDF);
    expect(findTransformedChar(font, 0xDF, mirrorY)).toBe(0x69);
    expect(findTransformedChar(font, 0xE9, mirrorY)).toBe(0x5F);
  });

  it('resolves MIRROR_X|MIRROR_Y (quadrant mode\'s 4th position) via the family: 5F<->DF, 69<->E9', () => {
    const font = makeDiagonalFamilyFont();
    const mirrorXY: Transform = { mirror: 3, rotate: 0 };
    expect(findTransformedChar(font, 0x5F, mirrorXY)).toBe(0xDF);
    expect(findTransformedChar(font, 0x69, mirrorXY)).toBe(0xE9);
    expect(findTransformedChar(font, 0xDF, mirrorXY)).toBe(0x5F);
    expect(findTransformedChar(font, 0xE9, mirrorXY)).toBe(0x69);
  });

  it('resolves kaleidoscope8\'s diagonal mirror+rotate combos via the family', () => {
    const font = makeDiagonalFamilyFont();
    // {rotate:90, mirror:MIRROR_X}: 5F and DF self-map, 69<->E9 swap.
    expect(findTransformedChar(font, 0x5F, { mirror: 1, rotate: 90 })).toBe(0x5F);
    expect(findTransformedChar(font, 0x69, { mirror: 1, rotate: 90 })).toBe(0xE9);
    expect(findTransformedChar(font, 0xDF, { mirror: 1, rotate: 90 })).toBe(0xDF);
    expect(findTransformedChar(font, 0xE9, { mirror: 1, rotate: 90 })).toBe(0x69);
    // {rotate:270, mirror:MIRROR_X}: 69 and E9 self-map, 5F<->DF swap.
    expect(findTransformedChar(font, 0x5F, { mirror: 1, rotate: 270 })).toBe(0xDF);
    expect(findTransformedChar(font, 0x69, { mirror: 1, rotate: 270 })).toBe(0x69);
    expect(findTransformedChar(font, 0xDF, { mirror: 1, rotate: 270 })).toBe(0x5F);
    expect(findTransformedChar(font, 0xE9, { mirror: 1, rotate: 270 })).toBe(0xE9);
  });
});

describe('findTransformedChar edge-piece line pairs ($63/$64 top/bottom, $74/$6A left/right)', () => {
  // These are NOT curated ROTATION_FAMILIES members -- this locks in that
  // they already resolve correctly via the generic bit-exact search alone
  // (verified against the real C64 upper charset: mirrorX($74) === $6A and
  // mirrorY($63) === $64, bit for bit, with no approximation needed).
  function makeEdgePieceFont(): Font {
    const bits: number[] = new Array(256 * 8).fill(0);
    const place = (code: number, rows: number[]) => {
      for (let i = 0; i < 8; i++) bits[code * 8 + i] = rows[i];
    };
    place(0x63, [0xFF, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00]); // top edge
    place(0x64, [0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0xFF]); // bottom edge
    place(0x6A, new Array(8).fill(0x03)); // right edge (2px wide)
    place(0x74, new Array(8).fill(0xC0)); // left edge (2px wide)
    return { bits, charOrder: Array.from({ length: 256 }, (_, i) => i) };
  }

  it('mirrors the left/right edge pair horizontally', () => {
    const font = makeEdgePieceFont();
    const mirrorX: Transform = { mirror: 1, rotate: 0 };
    expect(findTransformedChar(font, 0x74, mirrorX)).toBe(0x6A);
    expect(findTransformedChar(font, 0x6A, mirrorX)).toBe(0x74);
  });

  it('mirrors the top/bottom edge pair vertically', () => {
    const font = makeEdgePieceFont();
    const mirrorY: Transform = { mirror: 2, rotate: 0 };
    expect(findTransformedChar(font, 0x63, mirrorY)).toBe(0x64);
    expect(findTransformedChar(font, 0x64, mirrorY)).toBe(0x63);
  });
});

describe('findInverseChar', () => {
  it('finds the inverse character in the font', () => {
    const font = makeInversePairFont();
    // char 0 inverted = all 0xFF = char 1
    expect(findInverseChar(font, 0)).toBe(1);
    // char 1 inverted = all 0x00 = char 0
    expect(findInverseChar(font, 1)).toBe(0);
  });

  it('returns the original code if no inverse is found', () => {
    const font = makeTrivialFont();
    // In the trivial font, char 0 = all zeros; its inverse = all 0xFF = char 255
    expect(findInverseChar(font, 0)).toBe(255);
  });
});

describe('mirrorBrush', () => {
  const font = makeTrivialFont();

  function make1x1Brush(code: number, color: number): Brush {
    return {
      framebuf: [[{ code, color }]],
      brushRegion: { min: { row: 0, col: 0 }, max: { row: 0, col: 0 } },
    };
  }

  function make2x2Brush(): Brush {
    return {
      framebuf: [
        [{ code: 1, color: 1 }, { code: 2, color: 2 }],
        [{ code: 3, color: 3 }, { code: 4, color: 4 }],
      ],
      brushRegion: { min: { row: 0, col: 0 }, max: { row: 1, col: 1 } },
    };
  }

  it('returns the brush unchanged when no transform is applied', () => {
    const b = make1x1Brush(65, 1);
    const xform: Transform = { mirror: 0, rotate: 0 };
    expect(mirrorBrush(b, xform, font)).toBe(b); // same reference
  });

  it('returns null for a null brush', () => {
    const xform: Transform = { mirror: 1, rotate: 0 };
    expect(mirrorBrush(null as any, xform, font)).toBeNull();
  });

  it('flips a 2x2 brush vertically (MIRROR_Y)', () => {
    const b = make2x2Brush();
    const xform: Transform = { mirror: 2, rotate: 0 }; // MIRROR_Y = 2
    const result = mirrorBrush(b, xform, font);
    expect(result).not.toBeNull();
    // Rows should be reversed: row0 was [1,2], row1 was [3,4] → now row0=[3,4], row1=[1,2]
    expect(result!.framebuf[0][0].color).toBe(3);
    expect(result!.framebuf[0][1].color).toBe(4);
    expect(result!.framebuf[1][0].color).toBe(1);
    expect(result!.framebuf[1][1].color).toBe(2);
  });

  it('flips a 2x2 brush horizontally (MIRROR_X)', () => {
    const b = make2x2Brush();
    const xform: Transform = { mirror: 1, rotate: 0 }; // MIRROR_X = 1
    const result = mirrorBrush(b, xform, font);
    expect(result).not.toBeNull();
    // Columns should be reversed within each row
    expect(result!.framebuf[0][0].color).toBe(2);
    expect(result!.framebuf[0][1].color).toBe(1);
    expect(result!.framebuf[1][0].color).toBe(4);
    expect(result!.framebuf[1][1].color).toBe(3);
  });

  it('rotates a 2x2 brush 90 degrees', () => {
    const b = make2x2Brush();
    const xform: Transform = { mirror: 0, rotate: 90 };
    const result = mirrorBrush(b, xform, font);
    expect(result).not.toBeNull();
    // mirrorBrush 90° maps: result[y][x] = framebuf[x][height-y-1]
    // Original:  [{1},{2}]   After 90°:  [{2},{4}]
    //            [{3},{4}]                [{1},{3}]
    expect(result!.framebuf[0][0].color).toBe(2);
    expect(result!.framebuf[0][1].color).toBe(4);
    expect(result!.framebuf[1][0].color).toBe(1);
    expect(result!.framebuf[1][1].color).toBe(3);
  });

  it('updates brushRegion dimensions on rotation', () => {
    // A 3-wide x 2-tall brush
    const b: Brush = {
      framebuf: [
        [{ code: 1, color: 1 }, { code: 2, color: 2 }, { code: 3, color: 3 }],
        [{ code: 4, color: 4 }, { code: 5, color: 5 }, { code: 6, color: 6 }],
      ],
      brushRegion: { min: { row: 0, col: 0 }, max: { row: 1, col: 2 } },
    };
    const xform: Transform = { mirror: 0, rotate: 90 };
    const result = mirrorBrush(b, xform, font);
    expect(result).not.toBeNull();
    // After 90° rotation, a 3x2 brush becomes 2x3
    expect(result!.brushRegion.max.col).toBe(1);  // width-1 = 2-1
    expect(result!.brushRegion.max.row).toBe(2);   // height-1 = 3-1
  });
});
