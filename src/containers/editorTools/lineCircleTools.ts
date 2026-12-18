import { Coord2, BrushRegion, Font, MirrorDrawSettings, Pixel } from '../../redux/types';
import { drawCharLine, drawChunkyLine, drawCharCircle, drawChunkyCircle, LinePixel, ChunkyMergeLookup } from '../../utils/chunkyLine';
import { mirrorCellEndpoints, mirrorSubPixelEndpoints, mirrorBoundingBoxes, shouldSubstituteGlyph } from '../../utils/mirrorDraw';
import { findTransformedChar } from '../../redux/brush';
import * as utils from '../../utils';

/** Builds a "Merge Line" lookup (see utils/chunkyLine.ts's
 *  chunkyQuadBitsForCode doc comment) reading the *live* framebuf -- not
 *  anything computed by the current stroke -- so a chunky cell from an
 *  earlier, separate stroke gets its quadrant bits merged with the new
 *  stroke's own bits at any cell they share. Returns `undefined` (no
 *  merging at all) when merge mode is off, matching drawChunkyLine/
 *  drawChunkyCircle's existing behaviour for an absent lookup. */
function makeMergeLookup(
  mergeMode: boolean,
  framebuf: Pixel[][],
  width: number,
  height: number,
): ChunkyMergeLookup | undefined {
  if (!mergeMode) return undefined;
  return (row: number, col: number) => {
    if (row < 0 || row >= height || col < 0 || col >= width) return undefined;
    return framebuf[row]?.[col]?.code;
  };
}

type PixelChange = { row: number; col: number; screencode: number; color: number; attrFlags?: number };
type SubPixel = { subCol: number; subRow: number };

// Extracted from containers/Editor.tsx's FramebufferView (Group L /
// L8-L11b) as plain functions taking an explicit context object.
// FramebufferView's own lineDrawClick method and dragEnd's Circles branch
// forward `this` through to these -- pure code-motion, no behavior change.

/** The subset of FramebufferView's props/instance methods the Line Draw
 *  tool's click handler needs. */
export interface LineDrawContext {
  props: {
    lineDrawActive: boolean;
    lineDrawPoints: Coord2[];
    lineDrawChunkyMode: boolean;
    /** "Merge Line" mode -- see makeMergeLookup/chunkyQuadBitsForCode. */
    lineDrawMergeMode: boolean;
    curScreencode: number;
    framebufWidth: number;
    framebufHeight: number;
    framebuf: Pixel[][];
    undoId: number | null;
    font: Font;
    mirrorDraw: MirrorDrawSettings;
    // Mirror Draw deliberately bypasses the auto-mirroring Framebuffer
    // dispatch wrapper (mirrorDrawDispatch.ts) for Lines/Circles -- see
    // this module's own comment on why -- and instead regenerates geometry
    // fresh per mirror position itself, dispatching the fully-merged pixel
    // set through this *unwrapped* action creator so it isn't mirrored a
    // second time.
    RawFramebuffer: {
      setPixels: (pixelChanges: PixelChange[], undoId: number | null) => void;
    };
    Toolbar: {
      setLineDrawPoints: (points: Coord2[]) => void;
      setLineDrawActive: (flag: boolean) => void;
      incUndoId: () => void;
    };
  };
  currentPaintColor(): number;
  vdcAttrPayload(): { attrFlags?: number };
  /** `lineDrawSubPixels` is a plain mutable instance field on
   *  FramebufferView (not redux state) -- these accessors let this module
   *  read/replace it without reaching into FramebufferView's internals
   *  directly. */
  getLineDrawSubPixels(): SubPixel[];
  setLineDrawSubPixels(subPixels: SubPixel[]): void;
}

/** Line Draw tool: click-based point placement (no dragging). The first
 *  click in a session sets the start point; every subsequent click draws a
 *  line from the last point to the new one using the current screencode,
 *  then extends the point list so the next click continues the chain.
 *
 *  Mirror Draw handling: when `mirrorDraw.mode !== 'off'`, the segment's
 *  own *endpoints* (and, in chunky mode, their sub-pixel quadrants) are
 *  transformed through every mirror position and the line is regenerated
 *  fresh at each position (via `mirrorCellEndpoints`/`mirrorSubPixelEndpoints`
 *  + `drawCharLine`/`drawChunkyLine`), rather than mirroring the single
 *  already-rasterized segment cell-by-cell. The latter leaves gaps for
 *  `kaleidoscope8`'s diagonal positions (a non-uniform proportional-scale
 *  transpose is not a bijection on individual points), producing a visibly
 *  dashed/broken line -- see `mirrorCellEndpoints`'s doc comment for the
 *  full rationale. All positions' pixels are merged into one combined
 *  array and dispatched once via `RawFramebuffer` (bypassing the
 *  auto-mirroring wrapper, which would otherwise mirror this already-
 *  mirrored set a second time). */
export function lineDrawClick(ctx: LineDrawContext, coord: Coord2, sub: SubPixel): void {
  if (!ctx.props.lineDrawActive) {
    // First click: set start point
    ctx.setLineDrawSubPixels([sub]);
    ctx.props.Toolbar.setLineDrawPoints([coord]);
    ctx.props.Toolbar.setLineDrawActive(true);
  } else {
    // Subsequent click: draw line from last point to current
    const points = ctx.props.lineDrawPoints;
    const lastPoint = points[points.length - 1];
    const subPixels = ctx.getLineDrawSubPixels();
    const lastSub = subPixels[subPixels.length - 1] || { subCol: 0, subRow: 0 };
    const { framebufWidth, framebufHeight, framebuf, mirrorDraw, font } = ctx.props;

    const linePixelSets: LinePixel[][] = [];
    if (ctx.props.lineDrawChunkyMode) {
      const mergeLookup = makeMergeLookup(ctx.props.lineDrawMergeMode, framebuf, framebufWidth, framebufHeight);
      const segments = mirrorSubPixelEndpoints(lastPoint, lastSub, coord, sub, framebufWidth, framebufHeight, mirrorDraw.mode);
      for (const seg of segments) {
        // Chunky quadrant-block codes are regenerated directly from the
        // transformed geometry (CHUNKY_QUAD_MAP), so they're already
        // correctly oriented -- no glyph substitution needed or wanted.
        linePixelSets.push(drawChunkyLine(
          seg.from.col, seg.from.row, seg.to.col, seg.to.row,
          seg.fromSub.subCol, seg.fromSub.subRow, seg.toSub.subCol, seg.toSub.subRow,
          mergeLookup,
        ));
      }
    } else {
      const segments = mirrorCellEndpoints(lastPoint, coord, framebufWidth, framebufHeight, mirrorDraw.mode);
      for (const seg of segments) {
        const screencode = shouldSubstituteGlyph(mirrorDraw.fidelity, seg.transform)
          ? findTransformedChar(font, ctx.props.curScreencode, seg.transform)
          : ctx.props.curScreencode;
        linePixelSets.push(drawCharLine(seg.from.col, seg.from.row, seg.to.col, seg.to.row, screencode));
      }
    }

    const paintColor = ctx.currentPaintColor();
    const vdcExtras = ctx.vdcAttrPayload();
    const pixelChanges: PixelChange[] = [];
    for (const linePixels of linePixelSets) {
      for (const p of linePixels) {
        if (p.col >= 0 && p.col < framebufWidth && p.row >= 0 && p.row < framebufHeight) {
          pixelChanges.push({ row: p.row, col: p.col, screencode: p.code, color: paintColor, ...vdcExtras });
        }
      }
    }
    if (pixelChanges.length > 0) {
      ctx.props.RawFramebuffer.setPixels(pixelChanges, ctx.props.undoId);
      ctx.props.Toolbar.incUndoId();
    }
    ctx.setLineDrawSubPixels([...subPixels, sub]);
    ctx.props.Toolbar.setLineDrawPoints([...points, coord]);
  }
}

/** The subset of FramebufferView's props/instance methods the Circles
 *  tool's drag-commit needs. */
export interface CircleDrawContext {
  props: {
    lineDrawChunkyMode: boolean;
    /** "Merge Line" mode -- see makeMergeLookup/chunkyQuadBitsForCode. */
    lineDrawMergeMode: boolean;
    curScreencode: number;
    framebufWidth: number;
    framebufHeight: number;
    framebuf: Pixel[][];
    undoId: number | null;
    font: Font;
    mirrorDraw: MirrorDrawSettings;
    // See LineDrawContext's RawFramebuffer doc comment -- same rationale.
    RawFramebuffer: {
      setPixels: (pixelChanges: PixelChange[], undoId: number | null) => void;
    };
    Toolbar: {
      resetBrush: () => void;
    };
  };
  currentPaintColor(): number;
  vdcAttrPayload(): { attrFlags?: number };
}

/** Circles tool: draw an ellipse fitted to the dragged bounding box
 *  (dragEnd commit).
 *
 *  Mirror Draw handling: the bounding box's corners are transformed
 *  through every mirror position (`mirrorBoundingBoxes`) and the ellipse
 *  is regenerated fresh for each resulting box, rather than mirroring the
 *  already-rasterized perimeter pixel-by-pixel -- see `lineDrawClick`'s
 *  doc comment for why that matters for `kaleidoscope8`'s diagonal
 *  positions. All positions' pixels are merged and dispatched once via
 *  `RawFramebuffer`. */
export function commitCircleDrag(ctx: CircleDrawContext, brushRegion: BrushRegion): void {
  const { min, max } = utils.sortRegion(brushRegion);
  const { framebufWidth, framebufHeight, framebuf, mirrorDraw, font } = ctx.props;
  const boxes = mirrorBoundingBoxes(min, max, framebufWidth, framebufHeight, mirrorDraw.mode);

  const circlePixelSets: LinePixel[][] = [];
  if (ctx.props.lineDrawChunkyMode) {
    // Chunky quadrant-block codes are regenerated directly from the
    // transformed bounding box, so they're already correctly oriented.
    const mergeLookup = makeMergeLookup(ctx.props.lineDrawMergeMode, framebuf, framebufWidth, framebufHeight);
    for (const box of boxes) {
      circlePixelSets.push(drawChunkyCircle(box.min.col, box.min.row, box.max.col, box.max.row, mergeLookup));
    }
  } else {
    for (const box of boxes) {
      const screencode = shouldSubstituteGlyph(mirrorDraw.fidelity, box.transform)
        ? findTransformedChar(font, ctx.props.curScreencode, box.transform)
        : ctx.props.curScreencode;
      circlePixelSets.push(drawCharCircle(box.min.col, box.min.row, box.max.col, box.max.row, screencode));
    }
  }

  const paintColor = ctx.currentPaintColor();
  const vdcExtras = ctx.vdcAttrPayload();
  const pixelChanges: PixelChange[] = [];
  for (const circlePixels of circlePixelSets) {
    for (const p of circlePixels) {
      if (p.col >= 0 && p.col < framebufWidth && p.row >= 0 && p.row < framebufHeight) {
        pixelChanges.push({ row: p.row, col: p.col, screencode: p.code, color: paintColor, ...vdcExtras });
      }
    }
  }
  if (pixelChanges.length > 0) {
    ctx.props.RawFramebuffer.setPixels(pixelChanges, ctx.props.undoId);
  }
  ctx.props.Toolbar.resetBrush();
}
