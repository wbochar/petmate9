// Dispatch-layer interception for the Mirror Draw (kaleidoscope) global
// drawing mode.
//
// Every paint tool (Draw/Colorize/CharDraw/RvsPen/FadeLighten/FloodFill/
// Lines/Boxes/Circles/Textures/Brush/Text) ultimately calls through exactly
// four `Framebuffer` action creators: setPixel, setPixels (bulk), setBrush
// (stamp), and toggleVdcAttr (XOR, VDC RvsPen only) -- see editorTools/
// {lineCircleTools,floodFillTools,fadeTools}.ts and Editor.tsx's own
// setChar/setBlankChar/setTransparentChar/setRvsChar/brushDraw. Wrapping
// just these four here, once, at the same place `Framebuffer.bindDispatch`
// is normally plugged into `FramebufferCont`'s `mapDispatchToProps`, covers
// every one of those tools automatically -- no changes needed to any
// individual tool's own code.
//
// Each wrapped method dispatches a thunk so it can read live `mirrorDraw`
// settings + the target framebuf's width/height/font from state at call
// time (rather than a stale snapshot). Every mirrored write reuses the
// caller's own `undoId`, so redux-undo's `groupBy` (framebufList.ts) still
// collapses an entire mirrored stroke into a single undo step.
import { Framebuffer, SetCharParams, SetBrushParams } from '../../redux/editor';
import * as selectors from '../../redux/selectors';
import { RootState, AppDispatch } from '../../redux/types';
import { findTransformedChar } from '../../redux/brush';
import {
  computeMirroredPositions,
  getMirrorPositions,
  mirrorBrushDestRegion,
  reorderBrushPixels,
  shouldSubstituteGlyph,
} from '../../utils/mirrorDraw';

export function createMirrorAwareFramebufferDispatch(dispatch: any) {
  const base = Framebuffer.bindDispatch(dispatch);

  return {
    ...base,

    setPixel: (data: SetCharParams, undoId: number | null, framebufIndex: number) => {
      dispatch((innerDispatch: AppDispatch, getState: () => RootState) => {
        const state = getState();
        const mirrorDraw = state.settings.saved.mirrorDraw;
        const fb = selectors.getFramebufByIndex(state, framebufIndex);
        if (mirrorDraw.mode === 'off' || !fb) {
          innerDispatch(Framebuffer.actions.setPixel(data, undoId, framebufIndex));
          return;
        }
        const positions = computeMirroredPositions({ row: data.row, col: data.col }, fb.width, fb.height, mirrorDraw.mode);
        if (positions.length <= 1) {
          innerDispatch(Framebuffer.actions.setPixel(data, undoId, framebufIndex));
          return;
        }
        const { font } = selectors.getFramebufFont(state, fb);
        const cells: SetCharParams[] = positions.map(({ coord, transform }) => {
          const cell: SetCharParams = { ...data, row: coord.row, col: coord.col };
          if (data.screencode !== undefined && shouldSubstituteGlyph(mirrorDraw.fidelity, transform)) {
            cell.screencode = findTransformedChar(font, data.screencode, transform);
          }
          return cell;
        });
        innerDispatch(Framebuffer.actions.setPixels(cells, undoId, framebufIndex));
      });
    },

    setPixels: (dataArray: SetCharParams[], undoId: number | null, framebufIndex: number) => {
      dispatch((innerDispatch: AppDispatch, getState: () => RootState) => {
        const state = getState();
        const mirrorDraw = state.settings.saved.mirrorDraw;
        const fb = selectors.getFramebufByIndex(state, framebufIndex);
        if (mirrorDraw.mode === 'off' || !fb) {
          innerDispatch(Framebuffer.actions.setPixels(dataArray, undoId, framebufIndex));
          return;
        }
        const { font } = selectors.getFramebufFont(state, fb);
        // Expand every source cell into its mirrored positions. Duplicate
        // coordinates across different source cells are intentionally left
        // in (not cross-deduplicated) -- setChars' reducer builds its
        // change-map by iterating this array in order, so later entries
        // naturally win, matching how overlapping normal strokes already
        // behave.
        const expanded: SetCharParams[] = [];
        for (const data of dataArray) {
          const positions = computeMirroredPositions({ row: data.row, col: data.col }, fb.width, fb.height, mirrorDraw.mode);
          for (const { coord, transform } of positions) {
            const cell: SetCharParams = { ...data, row: coord.row, col: coord.col };
            if (data.screencode !== undefined && shouldSubstituteGlyph(mirrorDraw.fidelity, transform)) {
              cell.screencode = findTransformedChar(font, data.screencode, transform);
            }
            expanded.push(cell);
          }
        }
        innerDispatch(Framebuffer.actions.setPixels(expanded, undoId, framebufIndex));
      });
    },

    toggleVdcAttr: (
      data: { row: number; col: number; mask: number },
      undoId: number | null,
      framebufIndex: number,
    ) => {
      dispatch((innerDispatch: AppDispatch, getState: () => RootState) => {
        const state = getState();
        const mirrorDraw = state.settings.saved.mirrorDraw;
        const fb = selectors.getFramebufByIndex(state, framebufIndex);
        if (mirrorDraw.mode === 'off' || !fb) {
          innerDispatch(Framebuffer.actions.toggleVdcAttr(data, undoId, framebufIndex));
          return;
        }
        // XOR semantics: computeMirroredPositions already deduplicates
        // coordinates that land on a mirror line, which is essential here
        // -- toggling the same cell twice would cancel itself out.
        const positions = computeMirroredPositions({ row: data.row, col: data.col }, fb.width, fb.height, mirrorDraw.mode);
        for (const { coord } of positions) {
          innerDispatch(Framebuffer.actions.toggleVdcAttr({ ...data, row: coord.row, col: coord.col }, undoId, framebufIndex));
        }
      });
    },

    setBrush: (data: SetBrushParams, undoId: number | null, framebufIndex: number) => {
      dispatch((innerDispatch: AppDispatch, getState: () => RootState) => {
        const state = getState();
        const mirrorDraw = state.settings.saved.mirrorDraw;
        const fb = selectors.getFramebufByIndex(state, framebufIndex);
        if (mirrorDraw.mode === 'off' || !fb) {
          innerDispatch(Framebuffer.actions.setBrush(data, undoId, framebufIndex));
          return;
        }
        const { font } = selectors.getFramebufFont(state, fb);
        const { brush } = data;
        const { max } = brush.brushRegion;
        const brushW = max.col + 1;
        const brushH = max.row + 1;
        const positions = getMirrorPositions(mirrorDraw.mode);
        const seenAnchors = new Set<string>();
        for (const pos of positions) {
          // 'translate' preserves the stamp's original orientation -- a
          // diagonal (rotate 90/270) position has no coherent meaning for
          // an un-reoriented rectangle (its width/height don't match the
          // mirrored slot), so it's skipped in that mode. 'flip' reorders
          // the brush to match every position, diagonal included.
          if (pos.diag && mirrorDraw.stampOrientation === 'translate') continue;
          const destPos = mirrorBrushDestRegion({ row: data.row, col: data.col }, brushW, brushH, fb.width, fb.height, pos);
          const key = `${destPos.row},${destPos.col}`;
          if (seenAnchors.has(key)) continue; // first occurrence wins (identity position is always first)
          seenAnchors.add(key);
          const brushForStamp = (pos.flipX || pos.flipY || pos.diag) && mirrorDraw.stampOrientation === 'flip'
            ? reorderBrushPixels(brush, pos.transform, font, shouldSubstituteGlyph(mirrorDraw.fidelity, pos.transform))
            : brush;
          innerDispatch(Framebuffer.actions.setBrush({ ...data, row: destPos.row, col: destPos.col, brush: brushForStamp }, undoId, framebufIndex));
        }
      });
    },
  };
}
