import React, { useCallback, useRef, useEffect, useState } from 'react';
import { connect } from 'react-redux';

import { Toolbar } from '../redux/toolbar';
import { Framebuffer, CHARSET_UPPER } from '../redux/editor';
import * as Screens from '../redux/screens';
import * as selectors from '../redux/selectors';
import * as screensSelectors from '../redux/screensSelectors';
import {
  getSettingsCurrentColorPalette,
  getSettingsCurrentVic20ColorPalette,
  getSettingsCurrentPetColorPalette,
  getSettingsCurrentTedColorPalette,
} from '../redux/settingsSelectors';
import { getActiveTexturePresets, getActivePresetGroup } from '../redux/selectors';
import {
  RootState,
  Font,
  Rgb,
  Pixel,
  Brush,
  TexturePreset,
  Framebuf as FramebufType,
  TRANSPARENT_SCREENCODE,
  DEFAULT_TEXTURE_OPTIONS,
  TextureDrawMode,
} from '../redux/types';
import { vdcPalette } from '../utils/palette';
import { rowColFromScreencode } from '../utils';
import {
  buildTexturesExportPixels,
  getExportFrameSpec,
  normalizeTexturePresetName,
  TEXTURE_PRESET_NAME_MAX_CHARS,
} from '../utils/presetExport';
import { importTexturePresetsFromFramebuf } from '../utils/presetImport';
import { buildTexturePattern, seededRandom01 } from '../utils/texturePattern';
import { buttonA11yProps } from '../utils/a11y';
import { btnStyle, activeBtnStyle } from './panelButtonStyles';
import { registerUndoHandlers, unregisterUndoHandlers, TEXTURE_UNDO_SCOPE } from '../services/scopedUndoRegistry';

// ---- Style constants (matching dark UI theme) ----

const CELL = 8;
const STRIP_W = 16;
const STRIP_COLS = 8;
const STRIP_ROWS = 2;
const CANVAS_W = STRIP_COLS * CELL; // 64
const CANVAS_H = STRIP_ROWS * CELL; // 16
const PREVIEW_SIZE = 16;

// ---- Helpers ----

/** Fallback black used when a palette lookup returns undefined (can happen
 *  when a preset's colour index points outside the active platform's
 *  palette size, e.g. a C64 preset referenced by a PET screen). */
const RGB_BLACK: Rgb = { r: 0, g: 0, b: 0 };

/** Safe palette lookup — clamp out-of-range color indices to 0, and fall
 *  back to black if even palette[0] is missing. */
function safePalette(palette: Rgb[] | undefined, idx: number | undefined): Rgb {
  if (!palette) return RGB_BLACK;
  const i = idx ?? 0;
  return palette[i] ?? palette[0] ?? RGB_BLACK;
}

function drawCell(
  ctx: CanvasRenderingContext2D, code: number, x: number, y: number,
  font: Font, fg: Rgb | undefined, bg: Rgb | undefined,
) {
  const safeFg = fg ?? RGB_BLACK;
  const safeBg = bg ?? RGB_BLACK;
  const boffs = code * 8;
  const img = ctx.createImageData(CELL, CELL);
  const d = img.data;
  let di = 0;
  for (let row = 0; row < 8; row++) {
    const p = font?.bits?.[boffs + row] ?? 0;
    for (let i = 0; i < 8; i++) {
      const on = (128 >> i) & p;
      d[di] = on ? safeFg.r : safeBg.r;
      d[di + 1] = on ? safeFg.g : safeBg.g;
      d[di + 2] = on ? safeFg.b : safeBg.b;
      d[di + 3] = 255;
      di += 4;
    }
  }
  ctx.putImageData(img, x * CELL, y * CELL);
}

/** Draw a character strip with per-cell colours. */
function drawCharStripWithColors(
  ctx: CanvasRenderingContext2D,
  chars: number[],
  colors: number[],
  font: Font,
  colorPalette: Rgb[],
  backgroundColor: number,
) {
  const bg = safePalette(colorPalette, backgroundColor);
  ctx.fillStyle = `rgb(${bg.r},${bg.g},${bg.b})`;
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

  for (let idx = 0; idx < STRIP_W; idx++) {
    const col = idx % STRIP_COLS;
    const row = Math.floor(idx / STRIP_COLS);
    const code = chars[idx] ?? 0x20;
    const fg = safePalette(colorPalette, colors[idx] ?? 14);
    drawCell(ctx, code, col, row, font, fg, bg);
  }
}

function isTexturePresetFrameName(name: string | undefined): boolean {
  if (!name) return false;
  const normalized = name.toLowerCase();
  return normalized.startsWith('textures_') || normalized.includes('_textures_');
}

function normalizeTextureNameEntry(name: string): string {
  return normalizeTexturePresetName(name);
}

// ---- Small toggle button ----

function SmallToggle({ label, active, onClick, title, width }: {
  label: string; active: boolean; onClick: () => void; title?: string; width?: number;
}) {
  return (
    <div onClick={onClick} title={title} style={{
      width: width ?? 18, height: 16, fontSize: '9px', fontWeight: 'bold',
      display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
      border: '1px solid var(--panel-btn-border)', cursor: 'pointer', userSelect: 'none', flexShrink: 0,
      background: active ? 'var(--panel-toggle-on-bg)' : 'var(--panel-toggle-off-bg)', color: active ? 'var(--panel-toggle-on-color)' : 'var(--panel-label-color)',
    }} {...buttonA11yProps(onClick, { label: title ?? label, pressed: active })}>{label}</div>
  );
}

function SmallBtn({ label, onClick, title, width }: {
  label: string; onClick: () => void; title?: string; width?: number;
}) {
  return (
    <div onClick={onClick} title={title} style={{
      width: width ?? 18, height: 16, fontSize: '9px', fontWeight: 'bold',
      display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
      border: '1px solid var(--panel-btn-border)', cursor: 'pointer', userSelect: 'none', flexShrink: 0,
      background: 'var(--panel-btn-bg)', color: 'var(--panel-label-color)',
    }} {...buttonA11yProps(onClick, { label: title ?? label })}>{label}</div>
  );
}

// ---- Read-only thumbnail for preset list rows ----

const THUMB_SCALE = 1.5;

function TextureThumb({ chars, colors, font, colorPalette, backgroundColor, selected = false, forceForeground = false, textColor = 14 }: {
  chars: number[]; colors: number[]; font: Font; colorPalette: Rgb[];
  backgroundColor: number; selected?: boolean; forceForeground?: boolean; textColor?: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d')!;
    const effectiveColors = forceForeground ? colors.map(() => textColor) : colors;
    drawCharStripWithColors(ctx, chars, effectiveColors, font, colorPalette, backgroundColor);
  }, [chars, colors, font, colorPalette, backgroundColor, forceForeground, textColor]);

  return (
    <canvas
      ref={canvasRef}
      width={CANVAS_W}
      height={CANVAS_H}
      style={{
        width: CANVAS_W * THUMB_SCALE,
        height: CANVAS_H * THUMB_SCALE,
        imageRendering: 'pixelated',
        display: 'block',
        border: selected ? '1px solid #fff' : '1px solid transparent',
        boxSizing: 'border-box',
      }}
    />
  );
}

// ---- Cell click info for modifier key support ----

interface CellClickInfo {
  cell: number;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  button: number; // 0=left, 2=right
}

// ---- Editable 16x1 canvas with hover preview (for edit mode) ----

function TextureMiniCanvas({ chars, colors, font, colorPalette, textColor, backgroundColor, selectedCell, curScreencode, onCellClick, charCount, forceForeground = false }: {
  chars: number[]; colors: number[]; font: Font; colorPalette: Rgb[];
  textColor: number; backgroundColor: number; selectedCell: number | null;
  curScreencode: number; onCellClick: (info: CellClickInfo) => void; charCount: number; forceForeground?: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const [hoverCol, setHoverCol] = useState<number | null>(null);

  // Draw the base strip (selection + unused overlays handled by DOM)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d')!;
    const effectiveColors = forceForeground ? colors.map(() => textColor) : colors;
    drawCharStripWithColors(ctx, chars, effectiveColors, font, colorPalette, backgroundColor);
  }, [chars, colors, font, colorPalette, backgroundColor, forceForeground, textColor]);

  // Draw hover character preview on canvas overlay (pixel art compositing)
  useEffect(() => {
    const overlay = overlayRef.current;
    if (!overlay) return;
    const ctx = overlay.getContext('2d')!;
    ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);
    if (hoverCol === null || hoverCol < 0 || hoverCol >= STRIP_W) return;

    const bg = safePalette(colorPalette, backgroundColor);
    const fg = safePalette(colorPalette, textColor);
    const boffs = curScreencode * 8;
    const img = ctx.createImageData(CELL, CELL);
    const d = img.data;
    let di = 0;
    for (let y = 0; y < 8; y++) {
      const p = font?.bits?.[boffs + y] ?? 0;
      for (let i = 0; i < 8; i++) {
        const on = (128 >> i) & p;
        d[di + 0] = on ? fg.r : bg.r;
        d[di + 1] = on ? fg.g : bg.g;
        d[di + 2] = on ? fg.b : bg.b;
        d[di + 3] = 180;
        di += 4;
      }
    }
    const hoverX = (hoverCol % STRIP_COLS) * CELL;
    const hoverY = Math.floor(hoverCol / STRIP_COLS) * CELL;
    ctx.putImageData(img, hoverX, hoverY);
    // Border indicator is now a DOM overlay (see below)
  }, [hoverCol, curScreencode, font, colorPalette, textColor, backgroundColor]);

  const colFromEvent = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      const el = canvasRef.current;
      if (!el) return null;
      const rect = el.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      const col = Math.floor((x / rect.width) * STRIP_COLS);
      const row = Math.floor((y / rect.height) * STRIP_ROWS);
      const idx = row * STRIP_COLS + col;
      return idx >= 0 && idx < STRIP_W ? idx : null;
    },
    []
  );

  const fireClick = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    const cell = colFromEvent(e);
    if (cell !== null) onCellClick({ cell, altKey: e.altKey, ctrlKey: e.ctrlKey || e.metaKey, metaKey: e.metaKey, button: e.button });
  }, [colFromEvent, onCellClick]);

  // DOM-based selection overlay (avoids pixelated canvas scaling artifacts)
  const selCol = selectedCell != null && selectedCell >= 0 && selectedCell < STRIP_W
    ? selectedCell % STRIP_COLS : null;
  const selRow = selectedCell != null && selectedCell >= 0 && selectedCell < STRIP_W
    ? Math.floor(selectedCell / STRIP_COLS) : null;

  // Hover cell position for DOM border
  const hovCol = hoverCol != null && hoverCol >= 0 && hoverCol < STRIP_W
    ? hoverCol % STRIP_COLS : null;
  const hovRow = hoverCol != null && hoverCol >= 0 && hoverCol < STRIP_W
    ? Math.floor(hoverCol / STRIP_COLS) : null;

  return (
    <div
      style={{ position: 'relative', width: '100%', cursor: 'pointer', border: '2px solid #555' }}
      onMouseMove={(e) => setHoverCol(colFromEvent(e))}
      onMouseLeave={() => setHoverCol(null)}
      onClick={fireClick}
      onContextMenu={(e) => { e.preventDefault(); fireClick(e); }}
    >
      <canvas ref={canvasRef} width={CANVAS_W} height={CANVAS_H}
        style={{ width: '100%', imageRendering: 'pixelated', display: 'block' }}
      />
      <canvas ref={overlayRef} width={CANVAS_W} height={CANVAS_H}
        style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', imageRendering: 'pixelated', pointerEvents: 'none' }}
      />
      {/* DOM-based hover border */}
      {hovCol !== null && hovRow !== null && (
        <div style={{
          position: 'absolute',
          left: `${(hovCol / STRIP_COLS) * 100}%`,
          top: `${(hovRow / STRIP_ROWS) * 100}%`,
          width: `${(1 / STRIP_COLS) * 100}%`,
          height: `${(1 / STRIP_ROWS) * 100}%`,
          boxSizing: 'border-box',
          border: '1px solid rgba(255,255,255,0.7)',
          borderRadius: '1px',
          pointerEvents: 'none',
        }} />
      )}
      {/* DOM-based selected cell highlight */}
      {selCol !== null && selRow !== null && (
        <div style={{
          position: 'absolute',
          left: `${(selCol / STRIP_COLS) * 100}%`,
          top: `${(selRow / STRIP_ROWS) * 100}%`,
          width: `${(1 / STRIP_COLS) * 100}%`,
          height: `${(1 / STRIP_ROWS) * 100}%`,
          boxSizing: 'border-box',
          border: '1.5px solid rgba(128,255,128,0.9)',
          borderRadius: '1px',
          pointerEvents: 'none',
        }} />
      )}
      {/* DOM-based unused cell overlays (dim + dashed border) */}
      {Array.from({ length: Math.max(0, STRIP_W - charCount) }, (_, i) => {
        const idx = charCount + i;
        const col = idx % STRIP_COLS;
        const row = Math.floor(idx / STRIP_COLS);
        return (
          <div key={`empty-${idx}`} style={{
            position: 'absolute',
            left: `${(col / STRIP_COLS) * 100}%`,
            top: `${(row / STRIP_ROWS) * 100}%`,
            width: `${(1 / STRIP_COLS) * 100}%`,
            height: `${(1 / STRIP_ROWS) * 100}%`,
            boxSizing: 'border-box',
            background: 'rgba(0,0,0,0.35)',
            border: '1px dashed rgba(128,128,128,0.6)',
            pointerEvents: 'none',
          }} />
        );
      })}
    </div>
  );
}

// ---- 16x16 Preview Canvas ----

function TexturePreviewCanvas({ grid, font, colorPalette, backgroundColor, forceForeground = false, textColor = 14, onClick }: {
  grid?: Pixel[][]; font: Font; colorPalette: Rgb[]; backgroundColor: number; forceForeground?: boolean; textColor?: number;
  onClick?: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const PX = PREVIEW_SIZE * CELL;

  useEffect(() => {
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    const bg = safePalette(colorPalette, backgroundColor);
    for (let row = 0; row < PREVIEW_SIZE; row++) {
      for (let col = 0; col < PREVIEW_SIZE; col++) {
        const px = grid?.[row]?.[col] ?? { code: 0x20, color: 14 };
        const cellFg = forceForeground ? safePalette(colorPalette, textColor) : (safePalette(colorPalette, px.color));
        drawCell(ctx, px.code, col, row, font, cellFg, bg);
      }
    }
  }, [grid, font, colorPalette, backgroundColor, forceForeground, textColor]);

  return (
    <canvas ref={canvasRef} width={PX} height={PX} onClick={onClick} style={{
      width: PX, height: PX, imageRendering: 'pixelated', display: 'block',
      cursor: onClick ? 'pointer' : undefined,
    }} />
  );
}

// ---- Scrollable preset list ----

const ROW_H = 34;
const VISIBLE_SLOTS = 4;

function TexturePresetList({ presets, selectedIndex, font, colorPalette, backgroundColor, onSelect, onMove, onDuplicate, onDelete, onFocusName, listRef: externalListRef, forceForeground = false, textColor = 14 }: {
  presets: TexturePreset[]; selectedIndex: number; font: Font; colorPalette: Rgb[];
  backgroundColor: number; onSelect: (i: number) => void; onMove?: (from: number, to: number) => void;
  onDuplicate?: (index: number) => void; onDelete?: (index: number) => void;
  onFocusName?: () => void; listRef?: React.RefObject<HTMLDivElement>; forceForeground?: boolean; textColor?: number;
}) {
  const internalRef = useRef<HTMLDivElement>(null);
  const listRef = externalListRef ?? internalRef;

  useEffect(() => {
    if (!listRef.current) return;
    const el = listRef.current.children[selectedIndex] as HTMLElement | undefined;
    if (el) el.scrollIntoView({ block: 'nearest' });
  }, [selectedIndex]);

  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const dir = e.key === 'ArrowDown' ? 1 : -1;
      if (e.ctrlKey && onMove) {
        const target = selectedIndex + dir;
        if (target >= 0 && target < presets.length) {
          onMove(selectedIndex, target);
        }
      } else {
        const next = Math.max(0, Math.min(presets.length - 1, selectedIndex + dir));
        onSelect(next);
      }
    } else if (e.key === 'Insert' && onDuplicate) {
      e.preventDefault();
      onDuplicate(selectedIndex);
    } else if (e.key === 'Delete' && onDelete) {
      e.preventDefault();
      onDelete(selectedIndex);
    } else if (e.key === 'n' && onFocusName) {
      e.preventDefault();
      onFocusName();
    }
  }, [selectedIndex, presets.length, onSelect, onMove, onDuplicate, onDelete, onFocusName]);

  return (
    <div
      ref={listRef}
      tabIndex={0}
      onKeyDown={handleKeyDown}
      role="listbox"
      aria-label="Texture presets"
      style={{
        maxHeight: ROW_H * VISIBLE_SLOTS,
        overflowY: 'auto',
        border: '1px solid var(--panel-btn-border)',
        background: 'var(--panel-list-bg)',
      }}
    >
      {presets.map((p, i) => {
        const isSelected = i === selectedIndex;
        const padChars = [...p.chars.slice(0, STRIP_W), ...Array(Math.max(0, STRIP_W - p.chars.length)).fill(0x20)];
        const padColors = [...p.colors.slice(0, STRIP_W), ...Array(Math.max(0, STRIP_W - p.colors.length)).fill(14)];
        return (
          <div
            key={i}
            onClick={() => onSelect(i)}
            title={p.name}
            role="option"
            aria-selected={isSelected}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
              padding: '2px 2px',
              minHeight: ROW_H,
              boxSizing: 'border-box',
              cursor: 'pointer',
              background: isSelected ? 'var(--panel-list-item-selected)' : 'transparent',
              borderBottom: '1px solid var(--panel-list-border)',
            }}
            onMouseEnter={(e) => {
              if (!isSelected) (e.currentTarget as HTMLDivElement).style.background = 'var(--panel-list-item-hover)';
            }}
            onMouseLeave={(e) => {
              (e.currentTarget as HTMLDivElement).style.background = isSelected ? 'var(--panel-list-item-selected)' : 'transparent';
            }}
          >
            <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '1px' }}>
              <div style={{
                fontSize: '9px', color: 'var(--panel-label-color)',
                whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
              }}>
                {p.name}
              </div>
              <TextureThumb
                chars={padChars}
                colors={padColors}
                font={font}
                colorPalette={colorPalette}
                backgroundColor={backgroundColor}
                selected={isSelected}
                forceForeground={forceForeground}
                textColor={textColor}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ---- Option labels / tips (manual mode) ----

const OP_LABELS = ['V/H', 'Inv', 'Col', 'Diag'];
const OP_INDICES = [0, 1, 2, 4]; // indices into textureOptions
const OP_TIPS = [
  'Vertical (off=Horizontal)',
  'Reverse strip order',
  'Alternate fg/bg colors per cell',
  'Diagonal offset per row',
];

// ========== Main TexturePanel ==========

interface TexturePanelStateProps {
  texturePresets: TexturePreset[];
  selectedTexturePresetIndex: number;
  textureScale: number;
  textureOutputMode: 'brush' | 'fill' | 'none';
  textureForceForeground: boolean;
  font: Font;
  colorPalette: Rgb[];
  textColor: number;
  backgroundColor: number;
  // Identity of the currently active screen's framebuf. Unlike
  // backgroundColor (which two different screens can coincidentally
  // share), this always changes when the user switches screen tabs, so
  // it's the reliable signal for "the active screen just changed" used to
  // suppress Fill mode's auto-apply effect (see the effect below).
  framebufIndex: number | null;
  curScreencode: number;
  currentBrush: Brush | null;
  undoId: number;
}

interface TexturePanelDispatchProps {
  Toolbar: ReturnType<typeof Toolbar.bindDispatch>;
}

type TexturePanelProps = TexturePanelStateProps & TexturePanelDispatchProps;

function TexturePanel({
  texturePresets, selectedTexturePresetIndex,
  textureScale, textureOutputMode, textureForceForeground,
  font, colorPalette, textColor, backgroundColor, framebufIndex,
  curScreencode, currentBrush, undoId,
  Toolbar: tb,
}: TexturePanelProps) {
  const preset = texturePresets[selectedTexturePresetIndex];

  // Local editing state - working copy of the selected preset
  const [editName, setEditName] = useState<string>(normalizeTextureNameEntry(preset?.name ?? ''));
  const [editChars, setEditChars] = useState<number[]>(preset ? [...preset.chars] : [0x20]);
  const [editColors, setEditColors] = useState<number[]>(preset ? [...preset.colors] : [14]);
  const [editOptions, setEditOptions] = useState<boolean[]>(preset?.options ? [...preset.options] : [...DEFAULT_TEXTURE_OPTIONS]);
  const [editRandom, setEditRandom] = useState<boolean>(preset?.random ?? false);
  const [editMirror, setEditMirror] = useState<boolean>(preset?.mirror ?? false);
  const [editBrushWidth, setEditBrushWidth] = useState<number>(Math.max(1, Math.min(255, preset?.brushWidth ?? 8)));
  const [editBrushHeight, setEditBrushHeight] = useState<number>(Math.max(1, Math.min(255, preset?.brushHeight ?? 8)));
  const [editScale, setEditScale] = useState<number>(Math.max(1, Math.min(8, preset?.scale ?? 1)));
  const [selectedCell, setSelectedCell] = useState<number | null>(null);
  const [dirty, setDirty] = useState(false);
  const [generatedGrid, setGeneratedGrid] = useState<Pixel[][] | null>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const presetListRef = useRef<HTMLDivElement>(null);

  // Stable seed for Random-mode tiling. Intentionally NOT bumped by every
  // buildGrid() call (unlike the old plain-Math.random() behavior) -- only
  // on an explicit reroll (clicking the preview canvas), enabling RND from
  // off, or switching presets (see the resets below). Without this, any
  // edit that merely re-renders the grid (most notably changing a stripe's
  // *color* via click/Ctrl+click or a global color-slot shortcut) picked an
  // entirely new random arrangement on every keystroke/click, which looked
  // like the whole texture "regenerating" instead of just recoloring.
  const randomSeedRef = useRef<number>(Math.floor(Math.random() * 0xffffffff));
  const rerollRandomSeed = useCallback(() => {
    randomSeedRef.current = Math.floor(Math.random() * 0xffffffff);
  }, []);

  // Local undo/redo stack for strip edits (shared via ref so global keyDown can access)
  type EditSnapshot = { chars: number[]; colors: number[] };
  const undoStackRef = useRef<EditSnapshot[]>([]);
  const redoStackRef = useRef<EditSnapshot[]>([]);
  const pushUndo = useCallback(() => {
    undoStackRef.current.push({ chars: [...editChars], colors: [...editColors] });
    if (undoStackRef.current.length > 50) undoStackRef.current.shift();
    redoStackRef.current = []; // clear redo on new edit
  }, [editChars, editColors]);
  // We need refs to current chars/colors so the undo/redo callbacks
  // can read fresh values without re-creating on every edit.
  const editCharsRef = useRef(editChars);
  const editColorsRef = useRef(editColors);
  editCharsRef.current = editChars;
  editColorsRef.current = editColors;

  const popUndo = useCallback(() => {
    if (undoStackRef.current.length === 0) return false;
    const snap = undoStackRef.current.pop()!;
    redoStackRef.current.push({ chars: [...editCharsRef.current], colors: [...editColorsRef.current] });
    setEditChars(snap.chars);
    setEditColors(snap.colors);
    setDirty(true);
    return true;
  }, []);
  const popRedo = useCallback(() => {
    if (redoStackRef.current.length === 0) return false;
    const snap = redoStackRef.current.pop()!;
    undoStackRef.current.push({ chars: [...editCharsRef.current], colors: [...editColorsRef.current] });
    setEditChars(snap.chars);
    setEditColors(snap.colors);
    setDirty(true);
    return true;
  }, []);

  const clearUndoStack = useCallback(() => { undoStackRef.current = []; }, []);
  const clearRedoStack = useCallback(() => { redoStackRef.current = []; }, []);

  // Expose undo/redo via the scoped undo registry so the menu handler
  // (src/index.ts) can call them without resorting to untyped window
  // globals -- see services/scopedUndoRegistry.ts.
  useEffect(() => {
    registerUndoHandlers(TEXTURE_UNDO_SCOPE, {
      undo: popUndo,
      redo: popRedo,
      clearUndo: clearUndoStack,
      clearRedo: clearRedoStack,
    });
    return () => {
      unregisterUndoHandlers(TEXTURE_UNDO_SCOPE);
    };
  }, [popUndo, popRedo, clearUndoStack, clearRedoStack]);

  // Sync local state when selected preset changes
  useEffect(() => {
    if (preset) {
      setEditName(normalizeTextureNameEntry(preset.name));
      setEditChars([...preset.chars]);
      setEditColors([...preset.colors]);
      setEditOptions(preset.options ? [...preset.options] : [...DEFAULT_TEXTURE_OPTIONS]);
      setEditRandom(preset.random ?? false);
      setEditMirror(preset.mirror ?? false);
      setEditBrushWidth(Math.max(1, Math.min(255, preset.brushWidth ?? 8)));
      setEditBrushHeight(Math.max(1, Math.min(255, preset.brushHeight ?? 8)));
      setEditScale(Math.max(1, Math.min(8, preset.scale ?? 1)));
      setSelectedCell(null);
      setDirty(false);
      undoStackRef.current = [];
      redoStackRef.current = [];
      rerollRandomSeed();
    }
  }, [selectedTexturePresetIndex, preset, rerollRandomSeed]);

  // Turn off fill mode when switching screen tabs, and make sure the
  // in-flight switch never auto-fills the newly-active screen first.
  //
  // `framebufIndex` (not backgroundColor) is the reliable "did the active
  // screen change" signal: two different screens can coincidentally share
  // the same background color, which previously meant switching between
  // them left Fill mode on and silently armed to fire on the next edit.
  //
  // Turning Fill off here is still not enough by itself: this effect and
  // the auto-apply effect below both run within the SAME commit (React
  // batches passive effects per-commit, in declaration order), so the
  // `setTextureOutputMode('none')` dispatched here hasn't been reflected in
  // `textureOutputMode` yet by the time the auto-apply effect's closure
  // runs immediately after -- it still sees the stale 'fill' value and
  // would fill the already-switched-to screen before the mode change
  // takes effect on the next render. `suppressNextFillRef` flags that one
  // stale fill so the auto-apply effect can skip it.
  const prevFramebufIndexRef = useRef(framebufIndex);
  const suppressNextFillRef = useRef(false);
  useEffect(() => {
    if (prevFramebufIndexRef.current !== framebufIndex) {
      prevFramebufIndexRef.current = framebufIndex;
      if (textureOutputMode === 'fill') {
        suppressNextFillRef.current = true;
        tb.setTextureOutputMode('none');
      }
    }
  }, [framebufIndex, textureOutputMode, tb]);

  // Fill mode re-applies on every option/scale/color tweak (see the
  // auto-apply effect below), which would otherwise push a brand-new,
  // ungrouped undo-history entry on each tiny change. Instead, capture a
  // single undoId for the whole "fill session" (from the moment Fill mode
  // is turned on until it's turned off) and pass it to every fillTexture()
  // call during that session so they group into one history entry --
  // mirroring the drag-gesture grouping pattern used elsewhere (e.g.
  // Editor.tsx's dragEnd -> incUndoId). Bumping undoId on both ends of the
  // session also ensures the fill doesn't merge with whatever undoable
  // action happened just before it, nor with the next one after it.
  const fillSessionUndoIdRef = useRef<number | null>(null);
  const prevOutputModeRef = useRef(textureOutputMode);
  useEffect(() => {
    const prevMode = prevOutputModeRef.current;
    prevOutputModeRef.current = textureOutputMode;
    if (textureOutputMode === 'fill' && prevMode !== 'fill') {
      tb.incUndoId();
      fillSessionUndoIdRef.current = undoId + 1;
    } else if (textureOutputMode !== 'fill' && prevMode === 'fill') {
      tb.incUndoId();
      fillSessionUndoIdRef.current = null;
    }
  }, [textureOutputMode, undoId, tb]);

  // The effect above only closes a fill session on the 'fill' -> other
  // transition, which requires a re-render. Switching away from the
  // Textures tool entirely (e.g. selecting Pencil) unmounts this panel
  // directly -- textureOutputMode stays 'fill' in Redux and that effect
  // never gets a chance to run again, so fillSessionUndoIdRef stays "open"
  // and undoId is never bumped. The next undoable action on ANY tool would
  // then reuse the fill session's undo group and get merged into it on
  // Undo. Finalize any still-open session here on unmount as a backstop.
  //
  // This is also where Fill mode itself gets turned off whenever the user
  // leaves the Texture panel for any other tool: this component only
  // renders while Tool.Textures is selected (see Editor.tsx), so switching
  // to ANY other tool unmounts it, which is exactly the signal we want --
  // Fill mode should only ever be "on" while the Texture panel is in use,
  // not persist silently in the background after the user moves on.
  const textureOutputModeRef = useRef(textureOutputMode);
  textureOutputModeRef.current = textureOutputMode;
  useEffect(() => {
    return () => {
      if (fillSessionUndoIdRef.current !== null) {
        tb.incUndoId();
        fillSessionUndoIdRef.current = null;
      }
      if (textureOutputModeRef.current === 'fill') {
        tb.setTextureOutputMode('none');
      }
    };
  }, [tb]);

  // Build a grid from a char/color strip + current options, via the shared
  // texture-pattern generator (src/utils/texturePattern.ts) -- the same
  // module Editor.tsx's box/bucket/replace texture tiler now uses (see K2),
  // so a preset's mirror/scale/max-transparency options behave identically
  // across the panel's live preview/Brush/Fill output and every canvas
  // texture draw mode instead of two independently-reimplemented tilers
  // silently disagreeing (see review-0926.md, cross-cutting theme #1).
  // w/h default to PREVIEW_SIZE (16) for the preview; brush/fill output uses preset brush dimensions.
  const buildGrid = useCallback((chars: number[], colors: number[], w: number = PREVIEW_SIZE, h: number = PREVIEW_SIZE): Pixel[][] => {
    return buildTexturePattern(chars, colors, w, h, {
      options: editOptions,
      random: editRandom,
      mirror: editMirror,
      scale: editScale,
      textColor,
      backgroundColor,
    }, editRandom ? (row, col) => seededRandom01(randomSeedRef.current, row, col) : undefined);
  }, [editOptions, editRandom, editMirror, editScale, textColor, backgroundColor]);

  // Regenerate grid whenever editing state or options change
  useEffect(() => {
    setGeneratedGrid(buildGrid(editChars, editColors));
  }, [editChars, editColors, buildGrid]);

  // Apply force-foreground override if enabled
  const applyForceFg = useCallback((grid: Pixel[][]): Pixel[][] => {
    if (!textureForceForeground) return grid;
    return grid.map(row => row.map(p => ({ ...p, color: textColor })));
  }, [textureForceForeground, textColor]);

  // Compute effective pattern length after mirror + scale so brush/fill
  // output is always at least one full cycle of the pattern.
  const effectiveStripLen = (() => {
    let len = editChars.length;
    if (editMirror && len > 1) len = len * 2 - 1;
    return len * editScale;
  })();

  // Auto-apply output whenever grid, output mode, brush dims, or force-fg changes.
  // The brush/fill output uses the user's W×H dimensions, but ensures at least
  // one full cycle of the scaled pattern fits so tiling doesn't truncate it.
  useEffect(() => {
    if (!generatedGrid) return;
    const outW = Math.max(editBrushWidth, effectiveStripLen);
    const outH = Math.max(editBrushHeight, effectiveStripLen);
    if (textureOutputMode === 'brush') {
      const brushGrid = buildGrid(editChars, editColors, outW, outH);
      const output = applyForceFg(brushGrid);
      tb.setBrush({
        framebuf: output,
        brushRegion: { min: { row: 0, col: 0 }, max: { row: outH - 1, col: outW - 1 } },
      });
    } else if (textureOutputMode === 'fill') {
      if (suppressNextFillRef.current) {
        // Stale 'fill' from the same commit that just turned Fill off due to
        // a screen switch (see the effect above) -- skip this one fill so
        // the newly-active screen isn't touched.
        suppressNextFillRef.current = false;
      } else {
        const fillGrid = buildGrid(editChars, editColors, outW, outH);
        tb.fillTexture(applyForceFg(fillGrid), fillSessionUndoIdRef.current);
      }
    }
  }, [generatedGrid, textureOutputMode, textureForceForeground, editBrushWidth, editBrushHeight, effectiveStripLen, textColor, tb, applyForceFg, buildGrid, editChars, editColors]);

  // ---- Cell editing ----

  const handleCellClick = useCallback((info: CellClickInfo) => {
    const { cell: col, altKey, ctrlKey, button } = info;
    const isRight = button === 2;

    // Alt+click: eyedropper — pick char + color from cell
    if (altKey && !isRight) {
      if (col < editChars.length) {
        setSelectedCell(col);
        const code = editChars[col] ?? 0x20;
        const color = editColors[col] ?? 14;
        // Reverse-lookup the charset grid position via charOrder
        tb.setSelectedChar(rowColFromScreencode(font, code));
        tb.setTextColor(color);
      }
      return;
    }

    pushUndo();

    // Ctrl+Right-click: set transparent
    if (ctrlKey && isRight) {
      if (col < editChars.length) {
        setSelectedCell(col);
        setEditChars(prev => { const n = [...prev]; n[col] = TRANSPARENT_SCREENCODE; return n; });
        setDirty(true);
      }
      return;
    }

    // Right-click: erase (space character)
    if (isRight) {
      if (col < editChars.length) {
        setSelectedCell(col);
        setEditChars(prev => { const n = [...prev]; n[col] = 0x20; return n; });
        setEditColors(prev => { const n = [...prev]; n[col] = textColor; return n; });
        setDirty(true);
      }
      return;
    }

    // Ctrl+click: color only (keep char, change color)
    if (ctrlKey) {
      if (col < editChars.length) {
        setSelectedCell(col);
        setEditColors(prev => { const n = [...prev]; n[col] = textColor; return n; });
        setDirty(true);
      }
      return;
    }

    // Normal click: draw char + color
    if (col >= editChars.length) {
      // Click in unused space: add a new slot with the currently selected character
      if (editChars.length < STRIP_W) {
        setEditChars(prev => [...prev, curScreencode]);
        setEditColors(prev => [...prev, textColor]);
        setSelectedCell(editChars.length);
        setDirty(true);
      }
      return;
    }
    setSelectedCell(col);
    setEditChars(prev => { const n = [...prev]; n[col] = curScreencode; return n; });
    setEditColors(prev => { const n = [...prev]; n[col] = textColor; return n; });
    setDirty(true);
  }, [curScreencode, textColor, editChars.length, pushUndo, editChars, editColors, tb, font]);

  const handleAdd = useCallback(() => {
    if (editChars.length >= STRIP_W) return;
    pushUndo();
    setEditChars(prev => [...prev, 0x20]);
    setEditColors(prev => [...prev, 14]);
    setDirty(true);
  }, [editChars.length, pushUndo]);

  const handleRemove = useCallback(() => {
    if (editChars.length <= 1) return;
    pushUndo();
    setEditChars(prev => prev.slice(0, -1));
    setEditColors(prev => prev.slice(0, -1));
    setSelectedCell(prev => prev !== null && prev >= editChars.length - 1 ? null : prev);
    setDirty(true);
  }, [editChars.length, pushUndo]);

  // ---- Preset selection ----

  const handlePresetSelect = useCallback((index: number) => {
    tb.setSelectedTexturePresetIndex(index);
  }, [tb]);

  const handlePresetMove = useCallback((from: number, to: number) => {
    const moved = [...texturePresets];
    const [item] = moved.splice(from, 1);
    moved.splice(to, 0, item);
    tb.setTexturePresets(moved);
    tb.setSelectedTexturePresetIndex(to);
  }, [tb, texturePresets]);

  const handlePresetDuplicate = useCallback((index: number) => {
    const src = texturePresets[index];
    if (!src) return;
    const dupe: TexturePreset = {
      name: normalizeTextureNameEntry(`${src.name} COPY`),
      chars: [...src.chars],
      colors: [...src.colors],
      options: src.options ? [...src.options] : [...DEFAULT_TEXTURE_OPTIONS],
      random: src.random ?? false,
      mirror: src.mirror ?? false,
      brushWidth: Math.max(1, Math.min(255, src.brushWidth ?? 8)),
      brushHeight: Math.max(1, Math.min(255, src.brushHeight ?? 8)),
      scale: Math.max(1, Math.min(8, src.scale ?? 1)),
    };
    const updated = [...texturePresets];
    updated.splice(index + 1, 0, dupe);
    tb.setTexturePresets(updated);
    tb.setSelectedTexturePresetIndex(index + 1);
  }, [tb, texturePresets]);

  const handlePresetDelete = useCallback((index: number) => {
    if (texturePresets.length <= 1) return;
    tb.removeTexturePreset(index);
  }, [tb, texturePresets.length]);

  // ---- Save ----

  const focusPresetList = useCallback(() => {
    presetListRef.current?.focus();
  }, []);

  const handleSave = useCallback(() => {
    if (!preset) return;
    const normalizedName = normalizeTextureNameEntry(editName);
    tb.updateTexturePreset(selectedTexturePresetIndex, {
      ...preset, name: normalizedName, chars: [...editChars], colors: [...editColors], options: [...editOptions], random: editRandom,
      mirror: editMirror, brushWidth: editBrushWidth, brushHeight: editBrushHeight, scale: editScale,
    });
    if (normalizedName !== editName) {
      setEditName(normalizedName);
    }
    setDirty(false);
    // Refocus the preset list after saving
    setTimeout(focusPresetList, 0);
  }, [tb, selectedTexturePresetIndex, preset, editName, editChars, editColors, editOptions, editRandom, editMirror, editBrushWidth, editBrushHeight, editScale, focusPresetList]);

  // I2: switching away from the Textures tool entirely unmounts this panel
  // directly (see the effect above), which previously silently discarded
  // any unsaved preset edit (dirty === true) -- by the time a cleanup
  // effect runs, the component is already gone, so there's no reachable UI
  // left to show a Save/Discard prompt. Auto-save the pending draft
  // instead of losing it. `dirtyRef`/`handleSaveRef` are kept current every
  // render so this cleanup (registered once, deps []) always reads the
  // latest values instead of whatever was captured on mount.
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  const handleSaveRef = useRef(handleSave);
  handleSaveRef.current = handleSave;
  useEffect(() => {
    return () => {
      if (dirtyRef.current) {
        handleSaveRef.current();
      }
    };
  }, []);

  // Save the current (possibly edited) working state as a brand-new preset,
  // inserted right after the one being edited, leaving the original preset
  // untouched. The new entry is selected/highlighted immediately.
  const handleSaveAs = useCallback(() => {
    const normalizedName = normalizeTextureNameEntry(editName);
    const newPreset: TexturePreset = {
      name: normalizedName,
      chars: [...editChars],
      colors: [...editColors],
      options: [...editOptions],
      random: editRandom,
      mirror: editMirror,
      brushWidth: editBrushWidth,
      brushHeight: editBrushHeight,
      scale: editScale,
    };
    const insertIndex = selectedTexturePresetIndex + 1;
    const updated = [...texturePresets];
    updated.splice(insertIndex, 0, newPreset);
    tb.setTexturePresets(updated);
    tb.setSelectedTexturePresetIndex(insertIndex);
    if (normalizedName !== editName) {
      setEditName(normalizedName);
    }
    setDirty(false);
    // Refocus the preset list after saving
    setTimeout(focusPresetList, 0);
  }, [tb, selectedTexturePresetIndex, texturePresets, editName, editChars, editColors, editOptions, editRandom, editMirror, editBrushWidth, editBrushHeight, editScale, focusPresetList]);

  // ---- Options / output toggles ----

  const handleToggleOption = useCallback((idx: number) => {
    setEditOptions(prev => {
      const n = [...prev]; n[idx] = !n[idx];
      return n;
    });
    setDirty(true);
  }, []);

  const handleToggleRandom = useCallback(() => {
    setEditRandom(prev => {
      const next = !prev;
      // Give a fresh arrangement the moment Random is turned on, rather
      // than reusing whatever seed happened to be sitting around (e.g.
      // from before it was last turned off).
      if (next) rerollRandomSeed();
      return next;
    });
    setDirty(true);
  }, [rerollRandomSeed]);

  const handleSetOutputMode = useCallback((mode: 'brush' | 'fill') => {
    tb.setTextureOutputMode(textureOutputMode === mode ? 'none' : mode);
  }, [tb, textureOutputMode]);

  const inputFocus = useCallback(() => tb.setShortcutsActive(false), [tb]);
  const inputBlur = useCallback(() => {
    tb.setShortcutsActive(true);
    // Refocus the preset list when leaving the name input
    setTimeout(focusPresetList, 0);
  }, [tb, focusPresetList]);

  const handleFocusName = useCallback(() => {
    nameInputRef.current?.focus();
    nameInputRef.current?.select();
  }, []);

  if (!preset && texturePresets.length === 0) return null;

  return (
    <div style={{ padding: '2px', display: 'flex', flexDirection: 'column', gap: '2px' }}>
      {/* Editor: name + strip (always visible) */}
      <div style={{ display: 'flex', gap: '2px', alignItems: 'center' }}>
        <input
          ref={nameInputRef}
          type="text"
          value={editName}
          maxLength={TEXTURE_PRESET_NAME_MAX_CHARS}
          onChange={(e) => { setEditName(normalizeTextureNameEntry(e.target.value)); setDirty(true); }}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.currentTarget.blur(); handleSave(); } }}
          onFocus={inputFocus}
          onBlur={inputBlur}
          style={{
            fontSize: '10px', background: 'var(--panel-btn-bg)', color: 'var(--panel-btn-color)',
            border: '1px solid var(--panel-btn-border)', padding: '2px 4px', flex: 1, minWidth: 0,
            boxSizing: 'border-box',
          }}
        />
        <div
          style={dirty ? activeBtnStyle : { ...btnStyle, opacity: 0.4, cursor: 'default' }}
          onClick={dirty ? handleSave : undefined}
          title="Save edits to preset"
          {...buttonA11yProps(dirty ? handleSave : undefined, { label: 'Save edits to preset', disabled: !dirty })}
        >
          Save
        </div>
        <div
          style={btnStyle}
          onClick={handleSaveAs}
          title="Save the current edits as a new preset, inserted after this one"
          {...buttonA11yProps(handleSaveAs, { label: 'Save the current edits as a new preset, inserted after this one' })}
        >
          Save As
        </div>
      </div>
      <div style={{ display: 'flex', gap: '2px', alignItems: 'center' }}>
        <SmallBtn label={'\u2212'} onClick={handleRemove} title="Remove last character" width={16} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <TextureMiniCanvas
            chars={[...editChars, ...Array(Math.max(0, STRIP_W - editChars.length)).fill(0x20)]}
            colors={[...editColors, ...Array(Math.max(0, STRIP_W - editColors.length)).fill(14)]}
            font={font}
            colorPalette={colorPalette}
            textColor={textColor}
            backgroundColor={backgroundColor}
            selectedCell={selectedCell}
            curScreencode={curScreencode}
            onCellClick={handleCellClick}
            charCount={editChars.length}
            forceForeground={textureForceForeground}
          />
        </div>
        <span style={{ marginLeft: '2px' }}><SmallBtn label="+" onClick={handleAdd} title="Add a character" width={16} /></span>
        <span style={{ fontSize: '8px', color: 'var(--panel-label-color)', width: '16px', textAlign: 'center', flexShrink: 0 }}>{editChars.length}</span>
      </div>

      {/* Scale slider */}
      <div style={{ display: 'flex', gap: '4px', alignItems: 'center', padding: '1px 0' }}>
        <span style={{ fontSize: '9px', color: 'var(--panel-label-color)', flexShrink: 0 }}>Scale</span>
        <input type="range" min={1} max={8} value={editScale}
          onChange={(e) => { setEditScale(Number(e.target.value)); setDirty(true); }}
          style={{ flex: 1, minWidth: 0, cursor: 'pointer', height: '10px' }}
        />
        <span style={{ fontSize: '9px', color: 'var(--panel-btn-color)', width: '10px', textAlign: 'right', flexShrink: 0 }}>{editScale}</span>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: '3px', fontSize: '9px', color: 'var(--panel-label-color)' }}>
        <span>H:</span>
        <SmallBtn label="-" onClick={() => { setEditBrushHeight(h => { const n = Math.max(1, h - 1); setDirty(true); return n; }); }} title="Decrease texture brush height" width={16} />
        <div style={{ minWidth: '20px', textAlign: 'center', border: '1px solid var(--panel-btn-border)', background: 'var(--panel-btn-bg)', color: 'var(--panel-btn-color)', lineHeight: '14px', height: '16px' }}>{editBrushHeight}</div>
        <SmallBtn label="+" onClick={() => { setEditBrushHeight(h => { const n = Math.min(255, h + 1); setDirty(true); return n; }); }} title="Increase texture brush height" width={16} />
        <span style={{ marginLeft: '6px' }}>W:</span>
        <SmallBtn label="-" onClick={() => { setEditBrushWidth(w => { const n = Math.max(1, w - 1); setDirty(true); return n; }); }} title="Decrease texture brush width" width={16} />
        <div style={{ minWidth: '20px', textAlign: 'center', border: '1px solid var(--panel-btn-border)', background: 'var(--panel-btn-bg)', color: 'var(--panel-btn-color)', lineHeight: '14px', height: '16px' }}>{editBrushWidth}</div>
        <SmallBtn label="+" onClick={() => { setEditBrushWidth(w => { const n = Math.min(255, w + 1); setDirty(true); return n; }); }} title="Increase texture brush width" width={16} />
        <SmallBtn label="Sync" onClick={() => {
          const count = Math.max(1, Math.min(255, editChars.length));
          setEditBrushWidth(count);
          setEditBrushHeight(count);
          setDirty(true);
        }} title={`Sync H×W to texture char count (${editChars.length})`} width={28} />
        <div style={{ marginLeft: 'auto', display: 'flex', gap: '2px' }}>
          <SmallToggle label="Brush" active={textureOutputMode === 'brush'}
            onClick={() => handleSetOutputMode('brush')} title={`Auto-set as ${editBrushWidth}×${editBrushHeight} brush`} width={36} />
          <SmallToggle label="Fill" active={textureOutputMode === 'fill'}
            onClick={() => handleSetOutputMode('fill')} title="Auto-fill entire canvas with tiled pattern" width={28} />
        </div>
      </div>
      {/* Toggles */}
      <div style={{ display: 'flex', gap: '2px', flexWrap: 'wrap' }}>
        {OP_LABELS.map((label, i) => (
          <SmallToggle key={i} label={label} active={editOptions[OP_INDICES[i]] ?? false}
            onClick={() => handleToggleOption(OP_INDICES[i])} title={OP_TIPS[i]} width={28} />
        ))}
        <SmallToggle label="RND" active={editRandom}
          onClick={handleToggleRandom} title="Random: randomly pick chars when tiling" width={28} />
        <SmallToggle label="Mirror" active={editMirror}
          onClick={() => { setEditMirror(prev => !prev); setDirty(true); }} title="Mirror: palindrome pattern (1234→1234321)" width={38} />
        <SmallBtn label="Paste" onClick={() => {
          if (!currentBrush) return;
          const row = currentBrush.framebuf[0];
          if (!row || row.length === 0) return;
          pushUndo();
          const count = Math.min(row.length, STRIP_W);
          setEditChars(row.slice(0, count).map(p => p.code));
          setEditColors(row.slice(0, count).map(p => p.color));
          setSelectedCell(null);
          setDirty(true);
        }} title="Paste first row of current brush into texture charset (max 16)" width={34} />
      </div>

      {/* Bottom: preset list (left) + preview (right) */}
      <div style={{ display: 'flex', gap: '4px' }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <TexturePresetList
            presets={texturePresets}
            selectedIndex={selectedTexturePresetIndex}
            font={font}
            colorPalette={colorPalette}
            backgroundColor={backgroundColor}
            onSelect={handlePresetSelect}
            onMove={handlePresetMove}
            onDuplicate={handlePresetDuplicate}
            onDelete={handlePresetDelete}
            onFocusName={handleFocusName}
            listRef={presetListRef}
            forceForeground={textureForceForeground}
            textColor={textColor}
          />
        </div>
        {/* 16x16 preview */}
        <div style={{
          flexShrink: 0, alignSelf: 'flex-start',
          border: '1px solid var(--panel-preview-border)', background: 'var(--panel-preview-bg)', borderRadius: '2px',
          padding: '2px', overflow: 'hidden',
        }}>
          <TexturePreviewCanvas
            grid={generatedGrid ?? undefined}
            font={font} colorPalette={colorPalette} backgroundColor={backgroundColor}
            forceForeground={textureForceForeground} textColor={textColor}
            // Explicit reroll: clicking the preview is the user's way of
            // asking for a fresh Random arrangement (a no-op when RND is
            // off, since buildGrid only consults the seed when editRandom
            // is true).
            onClick={() => { rerollRandomSeed(); setGeneratedGrid(buildGrid(editChars, editColors)); }}
          />
        </div>
      </div>
    </div>
  );
}

// ========== Header controls (for CollapsiblePanel header) ==========

function TextureHeaderControlsInner({
  texturePresets, selectedTexturePresetIndex, textColor, backgroundColor,
  textureForceForeground, textureDrawMode, textureOutputMode,
  framebuf: currentFramebuf, framebufIndex, activeGroup,
  Toolbar: toolbarActions, dispatch,
}: {
  texturePresets: TexturePreset[]; selectedTexturePresetIndex: number;
  textColor: number; backgroundColor: number;
  textureForceForeground: boolean;
  textureDrawMode: TextureDrawMode;
  textureOutputMode: 'brush' | 'fill' | 'none';
  framebuf: FramebufType | null;
  framebufIndex: number | null;
  activeGroup: string;
  Toolbar: ReturnType<typeof Toolbar.bindDispatch>;
  dispatch: any;
}) {
  const preset = texturePresets[selectedTexturePresetIndex];

  const handleAdd = useCallback(() => {
    const name = normalizeTextureNameEntry(`TEXTURE ${texturePresets.length + 1}`);
    const chars = preset ? [...preset.chars].slice(0, STRIP_W) : Array(STRIP_W).fill(0x20);
    const colors = preset ? [...preset.colors].slice(0, STRIP_W) : Array(STRIP_W).fill(14);
    const options = preset?.options ? [...preset.options] : [...DEFAULT_TEXTURE_OPTIONS];
    const random = preset?.random ?? false;
    const mirror = preset?.mirror ?? false;
    const brushWidth = Math.max(1, Math.min(255, preset?.brushWidth ?? 8));
    const brushHeight = Math.max(1, Math.min(255, preset?.brushHeight ?? 8));
    const scale = Math.max(1, Math.min(8, preset?.scale ?? 1));
    toolbarActions.addTexturePreset({ name, chars, colors, options, random, mirror, brushWidth, brushHeight, scale });
  }, [toolbarActions, texturePresets.length, preset]);

  const handleAddBlank = useCallback(() => {
    const name = normalizeTextureNameEntry(`TEXTURE ${texturePresets.length + 1}`);
    // Blank strip (single space) but copy options/scale/dimensions from current preset
    const options = preset?.options ? [...preset.options] : [...DEFAULT_TEXTURE_OPTIONS];
    const random = preset?.random ?? false;
    const mirror = preset?.mirror ?? false;
    const brushWidth = Math.max(1, Math.min(255, preset?.brushWidth ?? 8));
    const brushHeight = Math.max(1, Math.min(255, preset?.brushHeight ?? 8));
    const scale = Math.max(1, Math.min(8, preset?.scale ?? 1));
    toolbarActions.addTexturePreset({ name, chars: [0x20], colors: [14], options, random, mirror, brushWidth, brushHeight, scale });
  }, [toolbarActions, texturePresets.length, preset]);

  const handleDelete = useCallback(() => {
    if (texturePresets.length <= 1) return;
    toolbarActions.removeTexturePreset(selectedTexturePresetIndex);
  }, [toolbarActions, selectedTexturePresetIndex, texturePresets.length]);

  const handleExport = useCallback(() => {
    // Disable fill mode before creating the export screen so the
    // auto-apply effect doesn't overwrite the exported data.
    if (textureOutputMode === 'fill') {
      toolbarActions.setTextureOutputMode('none');
    }
    // Platform-matched host frame so the exported screen renders with the
    // correct ROM font + palette for the preset group.  Always use
    // platform-default foreground/background/border colours.
    const spec = getExportFrameSpec(activeGroup);
    const exportFg = spec.textColor;
    // Pad pixel rows out to spec.width so wide host frames (80-col VDC)
    // don't leave undefined cells past the canonical 24 export columns.
    // forceForeground is always false: Export doubles as the serialized
    // round-trip format Import reads colors back from, so clamping colors
    // for display readability here would permanently destroy the preset's
    // real stored colors on import (previously done for every group except
    // exactly 'c64'). Preview-only readability is handled separately by
    // this panel's own forceForeground toggle.
    const fbPixels = buildTexturesExportPixels(texturePresets, activeGroup, exportFg, spec.width, false);
    dispatch(Screens.actions.addScreenAndFramebuf());
    dispatch((innerDispatch: any, getState: any) => {
      const state = getState();
      const newIdx = screensSelectors.getCurrentScreenFramebufIndex(state);
      if (newIdx === null) return;
      innerDispatch(Framebuffer.actions.setCharset(spec.charset, newIdx));
      innerDispatch(Framebuffer.actions.setDims({ width: spec.width, height: fbPixels.length }, newIdx));
      innerDispatch(Framebuffer.actions.setFields({
        backgroundColor: spec.backgroundColor,
        borderColor: spec.borderColor,
        borderOn: false,
        name: `${activeGroup}_textures_${newIdx}`,
        framebuf: fbPixels,
      }, newIdx));
      innerDispatch(Toolbar.actions.setZoom(102, 'left'));
    });
  }, [texturePresets, textureOutputMode, toolbarActions, activeGroup, dispatch]);

  const handleImport = useCallback(() => {
    if (!currentFramebuf) return;
    if (!isTexturePresetFrameName(currentFramebuf.name)) return;
    const imported = importTexturePresetsFromFramebuf(currentFramebuf);
    if (!imported || imported.presets.length === 0) return;
    toolbarActions.setPresetDialog({
      show: true,
      type: 'import-panel',
      importKind: 'textures',
      sourceFramebufIndex: framebufIndex ?? undefined,
    });
  }, [currentFramebuf, framebufIndex, toolbarActions]);


  // Pencil button cycles none -> box -> bucket -> replace -> none on each
  // click. Same physical button; icon/tooltip/highlight change per mode.
  const DRAW_MODE_DISPLAY: Record<TextureDrawMode, { icon: string; title: string }> = {
    none: { icon: '\u270E', title: 'Select mode: drag to capture a region as a brush' },
    box: { icon: '\u270E', title: 'Box-fill mode: drag to fill a region with the texture' },
    bucket: { icon: '\uD83E\uDEA3', title: 'Bucket-fill mode: click to fill a connected area with the texture' },
    replace: { icon: 'R', title: 'Replace-all mode: click to replace every matching character on the canvas with the texture' },
  };
  const drawModeDisplay = DRAW_MODE_DISPLAY[textureDrawMode];
  const handleCycleDrawMode = useCallback(() => {
    toolbarActions.cycleTextureDrawMode();
    if (textureDrawMode === 'none') {
      // Entering an "on" mode: clear any in-progress select-mode brush
      // capture, matching the previous on/off toggle's behavior.
      toolbarActions.resetBrush();
    }
  }, [toolbarActions, textureDrawMode]);

  return (
    <>
      <div style={{...btnStyle, background: textureDrawMode !== 'none' ? '#454' : 'var(--panel-btn-bg)', color: textureDrawMode !== 'none' ? '#fff' : 'var(--panel-btn-color)'}}
        onClick={handleCycleDrawMode}
        title={drawModeDisplay.title}
        {...buttonA11yProps(handleCycleDrawMode, { label: drawModeDisplay.title, pressed: textureDrawMode !== 'none' })}
      >{drawModeDisplay.icon}</div>
      <div style={{...btnStyle,
        background: textureForceForeground ? 'var(--panel-toggle-on-bg)' : 'var(--panel-btn-bg)',
        color: textureForceForeground ? 'var(--panel-toggle-on-color)' : 'var(--panel-btn-color)',
      }} onClick={() => toolbarActions.setTextureForceForeground(!textureForceForeground)}
        title={textureForceForeground ? 'Force foreground ON: all colors use current foreground' : 'Force foreground OFF: use preset colors'}
        {...buttonA11yProps(() => toolbarActions.setTextureForceForeground(!textureForceForeground), { label: 'Force foreground', pressed: textureForceForeground })}
      >F</div>
      <div style={btnStyle} onClick={handleAdd} title="Duplicate preset" {...buttonA11yProps(handleAdd, { label: 'Duplicate preset' })}>{'\u29C9'}</div>
      <div style={btnStyle} onClick={handleAddBlank} title="Add new blank preset" {...buttonA11yProps(handleAddBlank, { label: 'Add new blank preset' })}>+</div>
      <div style={btnStyle} onClick={handleExport} title="Export presets to new screen" {...buttonA11yProps(handleExport, { label: 'Export presets to new screen' })}>{'\u2B61'}</div>
      <div style={btnStyle} onClick={handleImport} title="Import presets from current screen" {...buttonA11yProps(handleImport, { label: 'Import presets from current screen' })}>{'\u2B63'}</div>
      <div
        style={texturePresets.length > 1 ? btnStyle : { ...btnStyle, opacity: 0.3, cursor: 'default' }}
        onClick={handleDelete}
        title="Delete preset"
        {...buttonA11yProps(handleDelete, { label: 'Delete preset', disabled: texturePresets.length <= 1 })}
      >
        {'\uD83D\uDDD1'}
      </div>
    </>
  );
}

export const TextureHeaderControls = connect(
  (state: RootState) => {
    const framebuf = selectors.getCurrentFramebuf(state);
    return {
      texturePresets: getActiveTexturePresets(state),
      selectedTexturePresetIndex: state.toolbar.selectedTexturePresetIndex,
      textColor: state.toolbar.textColor,
      backgroundColor: framebuf?.backgroundColor ?? 0,
      textureForceForeground: state.toolbar.textureForceForeground,
      textureDrawMode: state.toolbar.textureDrawMode,
      textureOutputMode: state.toolbar.textureOutputMode,
      framebuf,
      framebufIndex: screensSelectors.getCurrentScreenFramebufIndex(state),
      activeGroup: getActivePresetGroup(state),
    };
  },
  (dispatch: any) => ({
    Toolbar: Toolbar.bindDispatch(dispatch),
    dispatch,
  })
)(TextureHeaderControlsInner);

// ========== Connect main panel ==========

export default connect(
  (state: RootState) => {
    const framebuf = selectors.getCurrentFramebuf(state);
    const { font, charset } = selectors.getCurrentFramebufFont(state);
    const prefix = charset.substring(0, 3);
    const width = framebuf?.width ?? 40;
    let colorPalette: Rgb[];
    if (prefix === 'c16') colorPalette = getSettingsCurrentTedColorPalette(state);
    else if (prefix === 'vic') colorPalette = getSettingsCurrentVic20ColorPalette(state);
    else if (prefix === 'pet') colorPalette = getSettingsCurrentPetColorPalette(state);
    else if (prefix === 'c12' && width >= 80) colorPalette = vdcPalette;
    else colorPalette = getSettingsCurrentColorPalette(state);
    const selected = state.toolbar.selectedChar;
    const charTransform = state.toolbar.charTransform;
    return {
      texturePresets: getActiveTexturePresets(state),
      selectedTexturePresetIndex: state.toolbar.selectedTexturePresetIndex,
      textureScale: state.toolbar.textureScale,
      textureOutputMode: state.toolbar.textureOutputMode,
      textureForceForeground: state.toolbar.textureForceForeground,
      font, colorPalette,
      textColor: state.toolbar.textColor,
      backgroundColor: framebuf?.backgroundColor ?? 0,
      framebufIndex: screensSelectors.getCurrentScreenFramebufIndex(state),
      curScreencode: selectors.getScreencodeWithTransform(selected, font, charTransform),
      currentBrush: state.toolbar.brush,
      undoId: state.toolbar.undoId,
    };
  },
  (dispatch: any) => ({
    Toolbar: Toolbar.bindDispatch(dispatch),
  })
)(TexturePanel);
