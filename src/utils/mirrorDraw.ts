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

import { Coord2, Transform, Brush, Pixel, Font, BrushRegion, MirrorDrawMode, MirrorDrawSettings, MirrorDrawFidelity } from '../redux/types';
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

/** Whether a mirrored copy's glyph should be bitmap-transformed via
 *  `findTransformedChar` rather than left as a literal copy of the source
 *  screencode.
 *
 *  Always true when the user has opted into `fidelity: 'visualMirror'`.
 *  Also *always* true for any position with a non-zero `rotate` (the
 *  diagonal/transpose positions `kaleidoscope8` adds on top of plain
 *  mirroring), regardless of fidelity -- unlike a pure mirror (flip),
 *  which is a legitimate stylistic choice because many glyphs still read
 *  fine uncopied (most PETSCII fills/box-drawing glyphs are left-right or
 *  top-bottom symmetric enough), a 90°/270° rotation is a *geometric*
 *  requirement, not a style preference: copying an unrotated directional
 *  glyph into a transposed position is structurally wrong, not just less
 *  faithful. This is most visible with `utils/chunkyLine.ts`'s chunky
 *  line/circle quadrant-block characters -- e.g. a vertical line's
 *  left-column block character, copied verbatim into a transposed
 *  horizontal run, renders as a row of disconnected vertical slivers
 *  instead of a continuous horizontal line. */
export function shouldSubstituteGlyph(fidelity: MirrorDrawFidelity, transform: Transform): boolean {
  return fidelity === 'visualMirror' || transform.rotate !== 0;
}

/** Expands a single setPixel-style cell write into every Mirror Draw
 *  position, for callers that dispatch `Framebuffer.actions.setPixel`/
 *  `setPixels` *directly* rather than through `FramebufferView`'s
 *  auto-mirroring dispatch wrapper (`containers/editorTools/
 *  mirrorDrawDispatch.ts`'s `createMirrorAwareFramebufferDispatch`) --
 *  e.g. the Text tool's keyboard-typing/Backspace/paste commit paths in
 *  `redux/toolbar.ts`, which dispatch straight from a thunk with no
 *  `FramebufferView` component in between, so that wrapper never sees
 *  them. Returns `[data]` unchanged when mode is 'off' or there's only
 *  one distinct mirrored position, mirroring
 *  `mirrorDrawDispatch.ts`'s `setPixel` handler's own fast paths exactly
 *  (both should be kept in sync). */
export function mirrorSetPixelData<T extends { row: number; col: number; screencode?: number }>(
  data: T,
  width: number,
  height: number,
  mirrorDraw: MirrorDrawSettings,
  font: Font,
): T[] {
  if (mirrorDraw.mode === 'off') return [data];
  const positions = computeMirroredPositions({ row: data.row, col: data.col }, width, height, mirrorDraw.mode);
  if (positions.length <= 1) return [data];
  return positions.map(({ coord, transform }) => {
    const cell: T = { ...data, row: coord.row, col: coord.col };
    if (data.screencode !== undefined && shouldSubstituteGlyph(mirrorDraw.fidelity, transform)) {
      (cell as { screencode?: number }).screencode = findTransformedChar(font, data.screencode, transform);
    }
    return cell;
  });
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
      const code = shouldSubstituteGlyph(mirrorDraw.fidelity, transform)
        ? findTransformedChar(font, px.code, transform)
        : px.code;
      expanded.push({ ...px, row: coord.row, col: coord.col, code });
    }
  }
  return expanded;
}

/** A straight-stroke endpoint pair (e.g. a LinesDraw segment) transformed
 *  through one mirror position, paired with that position's glyph
 *  transform for fidelity-based substitution. */
export interface MirroredCellEndpoints {
  from: Coord2;
  to: Coord2;
  transform: Transform;
}

/** Transforms a cell-resolution line's two endpoints through every mirror
 *  position (identity first). Callers must *regenerate* line/circle
 *  geometry fresh from each returned `{from,to}` pair (e.g. via
 *  `drawCharLine`) rather than transforming an already-rasterized pixel
 *  list cell-by-cell.
 *
 *  This matters specifically for `kaleidoscope8`'s diagonal positions: the
 *  proportional transpose (`applyPositionToGrid`'s `diag` branch) is a
 *  *non-uniform scale*, not a bijection, when width != height. Mapping
 *  each already-rasterized source pixel independently can skip destination
 *  cells entirely -- e.g. a 13-cell vertical line stretched across a wider
 *  destination span lands on only 13 of the ~21 columns it crosses,
 *  leaving real gaps (a visibly dashed/broken line) in between. Hence
 *  regenerating a fresh Bresenham line between the *transformed endpoints*
 *  is required for a dense, gap-free result; for the non-diagonal (pure
 *  flip) positions this produces the exact same pixels either way, since a
 *  flip is a bijection that preserves adjacency. */
export function mirrorCellEndpoints(
  from: Coord2,
  to: Coord2,
  width: number,
  height: number,
  mode: MirrorDrawMode,
): MirroredCellEndpoints[] {
  return getMirrorPositions(mode).map((pos) => ({
    from: applyPositionToGrid(from, width, height, pos),
    to: applyPositionToGrid(to, width, height, pos),
    transform: pos.transform,
  }));
}

export interface MirroredSubPixelEndpoints {
  from: Coord2;
  fromSub: { subCol: number; subRow: number };
  to: Coord2;
  toSub: { subCol: number; subRow: number };
}

/** Same idea as `mirrorCellEndpoints`, but for chunky (sub-pixel) mode
 *  lines, where each endpoint additionally carries a 0/1 sub-column/
 *  sub-row quadrant selecting which half of the cell the line truly
 *  starts/ends at (see `utils/chunkyLine.ts`'s `drawChunkyLine`). Each
 *  whole endpoint (`cell*2 + sub`) is transformed together at the chunky
 *  grid's native 2x-per-axis resolution, reusing the exact same
 *  `applyPositionToGrid` coordinate math (it's dimension-agnostic) so the
 *  derived cell+quadrant stay mutually consistent. Callers must
 *  regenerate the chunky line fresh via `drawChunkyLine` from each
 *  returned endpoint pair, for the same gap-avoidance reason documented on
 *  `mirrorCellEndpoints`. */
export function mirrorSubPixelEndpoints(
  from: Coord2,
  fromSub: { subCol: number; subRow: number },
  to: Coord2,
  toSub: { subCol: number; subRow: number },
  width: number,
  height: number,
  mode: MirrorDrawMode,
): MirroredSubPixelEndpoints[] {
  const fromPt: Coord2 = { row: from.row * 2 + fromSub.subRow, col: from.col * 2 + fromSub.subCol };
  const toPt: Coord2 = { row: to.row * 2 + toSub.subRow, col: to.col * 2 + toSub.subCol };
  return getMirrorPositions(mode).map((pos) => {
    const f = applyPositionToGrid(fromPt, width * 2, height * 2, pos);
    const t = applyPositionToGrid(toPt, width * 2, height * 2, pos);
    return {
      from: { row: Math.floor(f.row / 2), col: Math.floor(f.col / 2) },
      fromSub: { subRow: f.row % 2, subCol: f.col % 2 },
      to: { row: Math.floor(t.row / 2), col: Math.floor(t.col / 2) },
      toSub: { subRow: t.row % 2, subCol: t.col % 2 },
    };
  });
}

export interface MirroredBoundingBox {
  min: Coord2;
  max: Coord2;
  transform: Transform;
}

/** Transforms a rectangular bounding box's 4 corners through every mirror
 *  position and returns the resulting (possibly re-oriented, e.g.
 *  width/height-swapped by a diagonal position's rotation) axis-aligned
 *  box, for regenerating Circles geometry fresh at each position (same
 *  gap-avoidance rationale as `mirrorCellEndpoints` -- `drawChunkyCircle`/
 *  `drawCharCircle` compute their own dense perimeter from a bounding box,
 *  so regenerating from a transformed box is naturally gap-free, unlike
 *  transforming an already-rasterized perimeter pixel-by-pixel). */
export function mirrorBoundingBoxes(
  min: Coord2,
  max: Coord2,
  width: number,
  height: number,
  mode: MirrorDrawMode,
): MirroredBoundingBox[] {
  return getMirrorPositions(mode).map((pos) => {
    const corners: Coord2[] = [
      { row: min.row, col: min.col },
      { row: min.row, col: max.col },
      { row: max.row, col: min.col },
      { row: max.row, col: max.col },
    ].map((c) => applyPositionToGrid(c, width, height, pos));
    return {
      min: { row: Math.min(...corners.map((c) => c.row)), col: Math.min(...corners.map((c) => c.col)) },
      max: { row: Math.max(...corners.map((c) => c.row)), col: Math.max(...corners.map((c) => c.col)) },
      transform: pos.transform,
    };
  });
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

/** Expands a brush-stamp hover preview -- the `BrushOverlay` shown while
 *  placing a captured Brush (Brush tool), or a live-generated preview
 *  brush for Boxes/Textures/FadeLighten box-select modes -- into its
 *  mirrored copies for live preview rendering. Mirrors
 *  `mirrorDrawDispatch.ts`'s `setBrush` handler's anchor-dedup and
 *  translate/flip orientation logic exactly, so the preview always matches
 *  what will actually be committed.
 *
 *  `charPos` uses `BrushOverlay`'s own "center" convention (see
 *  `computeBrushDstPos` in `components/BrushOverlay.tsx`): each returned
 *  entry's `charPos` is pre-adjusted for that position's (possibly
 *  reoriented, e.g. rotated/width-height-swapped) brush so it can be
 *  passed straight back into a `<BrushOverlay charPos=.../>`. */
export function mirrorBrushForPreview(
  charPos: Coord2,
  brush: Brush,
  canvasWidth: number,
  canvasHeight: number,
  mirrorDraw: MirrorDrawSettings,
  font: Font,
): { charPos: Coord2; brush: Brush }[] {
  if (mirrorDraw.mode === 'off') return [{ charPos, brush }];
  const { max } = brush.brushRegion;
  const brushW = max.col + 1;
  const brushH = max.row + 1;
  const destPos: Coord2 = {
    row: charPos.row - Math.floor(brushH / 2),
    col: charPos.col - Math.floor(brushW / 2),
  };
  const positions = getMirrorPositions(mirrorDraw.mode);
  const seenAnchors = new Set<string>();
  const result: { charPos: Coord2; brush: Brush }[] = [];
  for (const pos of positions) {
    // Matches setBrush's handler: 'translate' skips diagonal positions
    // entirely (no coherent un-reoriented rectangle mapping); 'flip'
    // reorders the brush to match every position, diagonal included.
    if (pos.diag && mirrorDraw.stampOrientation === 'translate') continue;
    const mirroredDest = mirrorBrushDestRegion(destPos, brushW, brushH, canvasWidth, canvasHeight, pos);
    const key = `${mirroredDest.row},${mirroredDest.col}`;
    if (seenAnchors.has(key)) continue; // first occurrence wins (identity position is always first)
    seenAnchors.add(key);
    const brushForStamp = (pos.flipX || pos.flipY || pos.diag) && mirrorDraw.stampOrientation === 'flip'
      ? reorderBrushPixels(brush, pos.transform, font, shouldSubstituteGlyph(mirrorDraw.fidelity, pos.transform))
      : brush;
    const { max: fmax } = brushForStamp.brushRegion;
    const fw = fmax.col + 1;
    const fh = fmax.row + 1;
    result.push({
      charPos: {
        row: mirroredDest.row + Math.floor(fh / 2),
        col: mirroredDest.col + Math.floor(fw / 2),
      },
      brush: brushForStamp,
    });
  }
  return result;
}

/** Expands a destination selection rectangle -- the in-progress Boxes/
 *  Textures box-mode drag-select region shown before a brush is generated
 *  for it -- into its mirrored copies, for live `BrushSelectOverlay`
 *  preview rendering. Purely cosmetic/transient like
 *  `mirrorLinePixelsForPreview` -- no undo/changeMap concerns. `region`
 *  must already be sorted (`min <= max`). Diagonal (kaleidoscope8)
 *  positions are skipped when `stampOrientation === 'translate'`, matching
 *  `mirrorBrushForPreview`/the real-paint `setBrush` handler -- once this
 *  region becomes valid and switches to an actual content preview, the
 *  diagonal slot wouldn't be painted into either, so showing a selection
 *  outline there first would be misleading. */
export function mirrorRegionsForPreview(
  region: BrushRegion,
  canvasWidth: number,
  canvasHeight: number,
  mirrorDraw: MirrorDrawSettings,
): BrushRegion[] {
  if (mirrorDraw.mode === 'off') return [region];
  const { min, max } = region;
  const width = max.col - min.col + 1;
  const height = max.row - min.row + 1;
  const positions = getMirrorPositions(mirrorDraw.mode);
  const seen = new Set<string>();
  const result: BrushRegion[] = [];
  for (const pos of positions) {
    if (pos.diag && mirrorDraw.stampOrientation === 'translate') continue;
    const anchor = mirrorBrushDestRegion(min, width, height, canvasWidth, canvasHeight, pos);
    const w = pos.diag ? height : width;
    const h = pos.diag ? width : height;
    const key = `${anchor.row},${anchor.col},${w},${h}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push({ min: anchor, max: { row: anchor.row + h - 1, col: anchor.col + w - 1 } });
  }
  return result;
}
