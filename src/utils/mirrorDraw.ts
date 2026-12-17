// Core symmetry math for the Mirror Draw (kaleidoscope) global drawing mode.
//
// This module deliberately separates two independent concerns that must not
// be conflated:
//   1. Grid-coordinate mapping: where on the framebuf grid a mirrored copy
//      of a painted cell lands. Driven by the framebuf's actual width/height.
//   2. Glyph-level mapping: for `fidelity: 'visualMirror'`, which character
//      bitmap transform to apply so the mirrored glyph actually *looks*
//      reflected. Always operates on the fixed 8x8 character bitmap space,
//      independent of the framebuf's grid dimensions, via the same
//      `Transform{mirror, rotate}` shape and `findTransformedChar`/
//      `mirrorBrush` machinery `src/redux/brush.ts`'s Brush tool already
//      uses for its own manual mirror/rotate actions.
//
// Dihedral-group bookkeeping (MIRROR_X=left/right flip, MIRROR_Y=top/bottom
// flip, matching `Toolbar.MIRROR_X`/`MIRROR_Y` in `src/redux/toolbar.ts` --
// duplicated here as plain numbers rather than imported, to avoid a
// dependency from this low-level utility module on toolbar.ts):
const MIRROR_X = 1;
const MIRROR_Y = 2;

import { Coord2, Transform, Brush, Pixel, Font, MirrorDrawMode, MirrorDrawSettings } from '../redux/types';
import { findTransformedChar } from '../redux/brush';

/** One of up to 8 "positions" a mirror mode replicates a paint action to.
 *  `flipX`/`flipY`/`diag` describe the grid-coordinate transform (see
 *  `applyPositionToGrid`); `transform` is the matching glyph-bitmap
 *  transform for `fidelity: 'visualMirror'`, verified by explicit
 *  composition (see the table in `KALEIDOSCOPE8_EXTRA_POSITIONS`'s comment
 *  below) rather than guessed. */
export interface MirrorPosition {
  flipX: boolean;
  flipY: boolean;
  diag: boolean;
  transform: Transform;
}

// The 4 positions shared by 'horizontal'/'vertical'/'quadrant'/'kaleidoscope8':
// pure left/right and/or top/bottom flips, no rotation involved.
const QUADRANT_POSITIONS: MirrorPosition[] = [
  { flipX: false, flipY: false, diag: false, transform: { rotate: 0, mirror: 0 } },
  { flipX: true,  flipY: false, diag: false, transform: { rotate: 0, mirror: MIRROR_X } },
  { flipX: false, flipY: true,  diag: false, transform: { rotate: 0, mirror: MIRROR_Y } },
  { flipX: true,  flipY: true,  diag: false, transform: { rotate: 0, mirror: MIRROR_X | MIRROR_Y } },
];

// The 4 extra positions 'kaleidoscope8' adds on top of the above: diagonal
// (transpose-based) reflections. Using (r,c) in the glyph's local 8x8 space
// (0..7) and composing diag-then-flipX-then-flipY (matching
// `applyPositionToGrid`'s order), these were derived and verified by
// explicit function composition against `rotateChar`/`mirrorChar`'s actual
// bit-shifting semantics in `src/redux/brush.ts` (rotate is applied first,
// then mirror):
//   diag only          -> (c,r)     == rotate(90)  then mirror(MIRROR_X)
//   diag + flipX        -> (c,7-r)   == rotate(90)  alone
//   diag + flipY        -> (7-c,r)   == rotate(270) alone
//   diag + flipX + flipY -> (7-c,7-r) == rotate(270) then mirror(MIRROR_X)
const KALEIDOSCOPE8_EXTRA_POSITIONS: MirrorPosition[] = [
  { flipX: false, flipY: false, diag: true, transform: { rotate: 90,  mirror: MIRROR_X } },
  { flipX: true,  flipY: false, diag: true, transform: { rotate: 90,  mirror: 0 } },
  { flipX: false, flipY: true,  diag: true, transform: { rotate: 270, mirror: 0 } },
  { flipX: true,  flipY: true,  diag: true, transform: { rotate: 270, mirror: MIRROR_X } },
];

/** Raw (un-mapped) list of positions for a mode, in a stable order with the
 *  identity position always first. */
export function getMirrorPositions(mode: MirrorDrawMode): MirrorPosition[] {
  switch (mode) {
    case 'off':
      return [QUADRANT_POSITIONS[0]];
    case 'horizontal':
      return [QUADRANT_POSITIONS[0], QUADRANT_POSITIONS[1]];
    case 'vertical':
      return [QUADRANT_POSITIONS[0], QUADRANT_POSITIONS[2]];
    case 'quadrant':
      return QUADRANT_POSITIONS;
    case 'kaleidoscope8':
      return [...QUADRANT_POSITIONS, ...KALEIDOSCOPE8_EXTRA_POSITIONS];
  }
}

/** Mirrors `index` within `[0, dim)`. Most C64/PET/VIC-20/C16/C128 charsets
 *  have an *odd* height (25 or 23) -- a naive `dim-1-index` reflection
 *  makes the exact center index map to itself, so 'vertical'/'quadrant'
 *  modes degenerate to weaker (horizontal-only, or no-op) mirroring right
 *  at the visually prominent center row, which reads as a "blank"/
 *  inconsistent seam compared to every other row.
 *
 *  Instead, treat only the largest *even* sub-range `[0, evenDim)` as
 *  mirrorable (every index there gets a genuinely distinct partner -- no
 *  self-pairing is possible since `evenDim-1` is always odd, so
 *  `2*index === evenDim-1` has no integer solution). When `dim` is odd,
 *  the single leftover index (`dim-1`, the last row/col) is excluded from
 *  mirroring entirely and left unchanged -- pushing the one unavoidable
 *  "odd one out" to the far edge of the canvas instead of straddling the
 *  center. */
function mirrorIndex(index: number, dim: number): number {
  const evenDim = dim - (dim % 2);
  if (index >= evenDim) return index;
  return evenDim - 1 - index;
}

/** Maps a single grid coordinate through one position's coordinate
 *  transform. `diag` uses a *proportional* transpose (`col`'s fraction of
 *  `width` becomes `row`'s fraction of `height`, and vice versa) rather
 *  than a literal `(row,col) -> (col,row)` swap, since the overwhelming
 *  majority of charsets here are non-square (40x25, 80x25, 22x23, etc.) --
 *  a literal transpose would go out of bounds. This is exact only when
 *  `width === height`; otherwise it's a visually-reasonable approximation
 *  (flagged in the MirrorDrawMode doc comment in redux/types.ts). The diag
 *  formula intentionally still uses the raw `width`/`height` (not
 *  `mirrorIndex`'s evened dimension) -- it's a proportional scale, not a
 *  strict pairing, so it has no analogous self-mapping issue. */
export function applyPositionToGrid(
  coord: Coord2,
  width: number,
  height: number,
  pos: MirrorPosition,
): Coord2 {
  let { row, col } = coord;
  if (pos.diag) {
    const newRow = width > 1 ? Math.round((col / (width - 1)) * (height - 1)) : row;
    const newCol = height > 1 ? Math.round((row / (height - 1)) * (width - 1)) : col;
    row = newRow;
    col = newCol;
  }
  if (pos.flipX) col = mirrorIndex(col, width);
  if (pos.flipY) row = mirrorIndex(row, height);
  return { row, col };
}

/** For a single source coordinate, returns every distinct mirrored
 *  coordinate + the glyph transform that produced it (for `fidelity:
 *  'visualMirror'` glyph substitution), deduplicated -- cells that land on
 *  a mirror line (e.g. a screen's odd-height center row under `vertical`)
 *  must only appear once, since XOR-style operations (VDC RvsPen's
 *  toggleVdcAttr) would otherwise cancel themselves out. The original
 *  coordinate is always first. */
export function computeMirroredPositions(
  coord: Coord2,
  width: number,
  height: number,
  mode: MirrorDrawMode,
): { coord: Coord2; transform: Transform }[] {
  const positions = getMirrorPositions(mode);
  const seen = new Set<string>();
  const result: { coord: Coord2; transform: Transform }[] = [];
  for (const pos of positions) {
    const c = applyPositionToGrid(coord, width, height, pos);
    const key = `${c.row},${c.col}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push({ coord: c, transform: pos.transform });
  }
  return result;
}

/** Same as `computeMirroredPositions` but coordinates only -- for callers
 *  that don't need glyph substitution (e.g. RvsPen's VDC attribute toggle,
 *  which only cares about *where*, not glyph orientation). */
export function computeMirroredCoords(
  coord: Coord2,
  width: number,
  height: number,
  mode: MirrorDrawMode,
): Coord2[] {
  return computeMirroredPositions(coord, width, height, mode).map((p) => p.coord);
}

/** Expands a list of preview pixels (anything with `row`/`col`/`code`, e.g.
 *  `LinePixel` from `utils/chunkyLine.ts`) to include their mirrored
 *  copies, for live *preview* overlays (e.g. the Lines/LinesDraw in-
 *  progress drag preview, and the Link-Line shift-mode preview) -- so the
 *  kaleidoscope effect is visible before the stroke is actually committed,
 *  matching what the dispatch wrapper (mirrorDrawDispatch.ts) will paint.
 *  Returns `pixels` unchanged when mode is 'off'. Unlike the real paint
 *  path, this doesn't need undo-grouping or changeMap-style conflict
 *  resolution -- it's purely transient, redrawn every frame -- so it just
 *  concatenates every mirrored copy alongside the originals. */
export function mirrorLinePixelsForPreview<T extends { row: number; col: number; code: number }>(
  pixels: T[],
  width: number,
  height: number,
  mirrorDraw: MirrorDrawSettings,
  font: Font,
): T[] {
  if (mirrorDraw.mode === 'off' || pixels.length === 0) return pixels;
  const expanded: T[] = [];
  for (const px of pixels) {
    const positions = computeMirroredPositions({ row: px.row, col: px.col }, width, height, mirrorDraw.mode);
    for (const { coord, transform } of positions) {
      const code = mirrorDraw.fidelity === 'visualMirror'
        ? findTransformedChar(font, px.code, transform)
        : px.code;
      expanded.push({ ...px, row: coord.row, col: coord.col, code });
    }
  }
  return expanded;
}

/** Computes the mirrored top-left anchor of a stamped brush rectangle for
 *  one position, by mapping all 4 corners of the rectangle through the
 *  position's coordinate transform and taking the resulting top-left. This
 *  is fully general (handles flips and the diag/rotate positions, including
 *  width/height swapping on rotate) without needing to special-case each
 *  position kind. */
export function mirrorBrushDestRegion(
  destPos: Coord2,
  brushWidth: number,
  brushHeight: number,
  canvasWidth: number,
  canvasHeight: number,
  pos: MirrorPosition,
): Coord2 {
  const corners: Coord2[] = [
    { row: destPos.row, col: destPos.col },
    { row: destPos.row, col: destPos.col + brushWidth - 1 },
    { row: destPos.row + brushHeight - 1, col: destPos.col },
    { row: destPos.row + brushHeight - 1, col: destPos.col + brushWidth - 1 },
  ].map((c) => applyPositionToGrid(c, canvasWidth, canvasHeight, pos));
  return {
    row: Math.min(...corners.map((c) => c.row)),
    col: Math.min(...corners.map((c) => c.col)),
  };
}

/** Reorders a brush's pixel grid to match a position's transform (row/col
 *  reorder for flips, plus width/height swap + reorder for the diag/rotate
 *  positions), optionally also substituting each cell's glyph via
 *  `findTransformedChar` (only when `fidelity: 'visualMirror'`).
 *
 *  This is intentionally a near-identical copy of `src/redux/brush.ts`'s
 *  exported `mirrorBrush` -- which *always* substitutes glyphs -- rather
 *  than a modification of it, since `mirrorBrush` is also used by the Brush
 *  tool's own manual mirror/rotate actions, where glyph substitution is
 *  always wanted. */
export function reorderBrushPixels(
  brush: Brush,
  transform: Transform,
  font: Font,
  substituteGlyph: boolean,
): Brush {
  const { mirror, rotate } = transform;
  if (rotate === 0 && mirror === 0) {
    return brush;
  }
  const { framebuf } = brush;
  const { max } = brush.brushRegion;
  let width = max.col + 1;
  let height = max.row + 1;
  if (rotate === 90 || rotate === 270) {
    width = max.row + 1;
    height = max.col + 1;
  }

  const nullpix: Pixel = { code: 0, color: 0 };
  const fb: Pixel[][] = Array.from({ length: height }, () => Array.from({ length: width }, () => nullpix));
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let pix: Pixel = nullpix;
      if (rotate === 0) {
        pix = framebuf[y][x];
      } else if (rotate === 90) {
        pix = framebuf[x][height - y - 1];
      } else if (rotate === 180) {
        pix = framebuf[height - y - 1][width - x - 1];
      } else if (rotate === 270) {
        pix = framebuf[width - x - 1][y];
      }
      fb[y][x] = pix;
    }
  }
  const rowsYFlipped = (mirror & MIRROR_Y) !== 0 ? [...fb].reverse() : fb;
  const fbRows: Pixel[][] = (mirror & MIRROR_X) !== 0 ? rowsYFlipped.map((row) => [...row].reverse()) : rowsYFlipped;

  return {
    ...brush,
    brushRegion: {
      min: { row: 0, col: 0 },
      max: { row: height - 1, col: width - 1 },
    },
    framebuf: fbRows.map((row) =>
      row.map((pix) =>
        substituteGlyph
          ? { ...pix, code: findTransformedChar(font, pix.code, { mirror, rotate }) }
          : pix,
      ),
    ),
  };
}
