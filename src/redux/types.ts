
import { StateWithHistory } from 'redux-undo'
import { Action, Store } from 'redux'
import { ThunkAction, ThunkDispatch } from 'redux-thunk'
import { FileFormat } from './typesExport';
import { Matrix3x3 } from '../utils/matrix';

export const DEFAULT_FB_WIDTH = 40;
export const DEFAULT_FB_HEIGHT = 25;
export type ColumnMode = 40 | 80;

export interface Coord2 {
  row: number;
  col: number;
};

export interface Pixel {
  code: number;
  color: number;
  /**
   * Full VDC attribute byte (bits 0–3 = colour, 4 = blink, 5 = underline,
   * 6 = reverse, 7 = alternate-charset).  Only used by C128 VDC 80-column
   * frames; left undefined on every other platform.  When undefined the
   * renderer/exporter falls back to `(color & 0x0f)`.
   */
  attr?: number;
  /**
   * Explicit transparency flag.  Independent from the legacy sentinel
   * `code === TRANSPARENT_SCREENCODE` so VDC frames – whose effective
   * screencode space includes 256–511 via the ALT attribute – can address
   * "glyph 256" without conflicting with the transparency marker.
   */
  transparent?: boolean;
};

export interface Font {
  bits: number[];
  charOrder: number[];
};

export interface GuideLayer {
  enabled: boolean;
  imageData: string | null;  // base64-encoded data URL
  x: number;                 // pixel offset X
  y: number;                 // pixel offset Y
  opacity: number;           // 0.0 – 1.0
  scale: number;             // multiplier, 1.0 = native size
  cropToCanvas: boolean;     // clip image to canvas bounds
  locked: boolean;           // prevent accidental repositioning
  grayscale: boolean;        // non-destructive grayscale toggle
  brightness: number;        // 0–200, 100 = normal
  contrast: number;          // 0–200, 100 = normal
  hue: number;               // −180–180, 0 = no shift
  saturation: number;        // 0–200, 100 = normal
  convertSettings?: ConvertSettings;  // per-frame override; absent = use global default
};

export const DEFAULT_GUIDE_LAYER: GuideLayer = {
  enabled: true,
  imageData: null,
  x: 0,
  y: 0,
  opacity: 0.5,
  scale: 1.0,
  cropToCanvas: true,
  locked: false,
  grayscale: false,
  brightness: 100,
  contrast: 100,
  hue: 0,
  saturation: 100,
};

export interface Framebuf {
  readonly framebuf: Pixel[][];
  readonly width: number;
  readonly height: number;
  /** Display column mode for aspect-ratio/picker behavior.
   *  `c128vdc` frames are always treated as 80-column regardless of this
   *  field; PET frames may toggle between 40/80 independently of dimensions.
   *  Legacy workspaces may omit this field. */
  readonly columnMode?: ColumnMode;
  readonly backgroundColor: number;
  readonly borderColor: number;
  readonly borderOn: boolean;
  readonly charset: string;
  readonly name?: string;
  readonly zoom: {zoomLevel:number,alignment:string};
  readonly zoomReady: boolean;
  readonly guideLayer?: GuideLayer;
};

// This is the basically the same as the redux Framebuf except
// that it's been amended with some extra fields with selectors
// when an export is initiated.
export interface FramebufWithFont extends Framebuf {
  font: Font;
}

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

export type Zoom = {zoomLevel:number,alignment:string};

export type RgbPalette = Rgb[];

export type Angle360 = 0 | 90 | 180 | 270;

export interface Transform {
  mirror: number; // TODO ts
  rotate: Angle360;
}

export interface BrushRegion {
  min: Coord2;
  max: Coord2;
}

export interface Brush {
  framebuf: Pixel[][];
  brushRegion: BrushRegion;
}

// Sentinel screencode value used to represent a transparent (empty) pixel
// for legacy/non-VDC charsets.
export const TRANSPARENT_SCREENCODE = 256;
// C128 VDC has a real glyph at 256 (ALT bank code 0), so it uses a separate
// transparent picker screencode in the VDC-only addon row.
export const VDC_TRANSPARENT_SCREENCODE = 512;

export type PaletteName = 'petmate' | 'colodore' | 'pepto' | 'vice' ;
export type vic20PaletteName = 'vic20ntsc' | 'vic20pal';
export type petPaletteName = 'petwhite' | 'petgreen' | 'petamber';
export type tedPaletteName = 'tedPAL' | 'tedNTSC';

export type EditBranch = 'saved' | 'editing';

export type ResizeBranch = 'width' | 'height' | 'dir';


export type EditSaved<T> = {
  [k in EditBranch]: T;
};

export type ResizeSaved<T> = {
  [k in ResizeBranch]: T;
};
export const DEFAULT_TEXTURE_OPTIONS: boolean[] = [false, false, false, false, false, false];

export interface TexturePreset {
  name: string;
  chars: number[];   // array of screencodes
  colors: number[];  // array of color indices
  options?: boolean[];  // [V/H, Inv, Col, (unused), Diag, (unused)]
  random?: boolean;     // randomly shuffle chars when tiling
  mirror?: boolean;     // palindrome the pattern before tiling (1234 → 1234321)
  brushWidth?: number;  // preset-scoped output width, default 8
  brushHeight?: number; // preset-scoped output height, default 8
  scale?: number;       // char repeat scale 1-8, default 1
}

export interface LinePreset {
  name: string;
  chars: number[];  // array of 16 screencodes
}

export interface BoxSide {
  chars: number[];   // 1-4 screencodes
  colors: number[];  // 1-4 color indices (parallel to chars)
  mirror: boolean;
  stretch: boolean;
  repeat: boolean;
  startEnd: 'start' | 'end' | 'all' | 'none';
}

export interface BoxPreset {
  name: string;
  corners: number[];       // [TL, TR, BL, BR] screencodes
  cornerColors: number[];  // [TL, TR, BL, BR] color indices
  top: BoxSide;
  bottom: BoxSide;
  left: BoxSide;
  right: BoxSide;
  fill: number;       // interior fill screencode (256 = transparent)
  fillColor: number;  // fill color index
}

export enum  BrushType {
  CharsColors = 0,
  CharsOnly = 1,
  ColorsOnly = 2,
  ColorStamp = 3,
  Raw = 4

}

export type ColorSortMode = 'default' | 'luma-light-dark' | 'luma-dark-light';
export type ThemeMode = 'system' | 'dark' | 'light';
export type UltimateMachineType = 'c64' | 'c128' | 'unknown' | null;
export type UltimateDetectedMode = 'c64' | 'c128' | 'c128vdc' | 'cpm' | null;
/** Behavior of SHIFT+click/drag while a paint tool is active:
 *  - axisLock:  current behavior; shift constrains drag to a single axis
 *  - linkLine:  LineDraw-style; shift+click sets an anchor and subsequent
 *               shift+clicks paint straight lines between consecutive clicks
 *               until SHIFT is released. */
export type ShiftDrawingMode = 'axisLock' | 'linkLine';

export type ConversionToolName = 'petsciiator' | 'img2petscii' | 'petmate9';
export type Img2PetsciiMatcherMode = 'slow' | 'fast';
export type Petmate9DitherMode = 'floyd-steinberg' | 'bayer4x4' | 'bayer2x2' | 'none';

export interface PetsciiatorSettings {
  dithering: boolean;
}

export interface Img2PetsciiSettings {
  matcherMode: Img2PetsciiMatcherMode;
  monoMode: boolean;
  monoThreshold: number; // 0–255
}

export interface Petmate9Settings {
  ditherMode: Petmate9DitherMode;
  ssimWeight: number; // 0–100, blends SSIM vs Lab color distance
  useLuminance?: boolean; // match by luminance only instead of full Lab color
}

export interface ConvertSettings {
  selectedTool: ConversionToolName;
  forceBackgroundColor: boolean;
  colorMask?: boolean[]; // per-color-index toggle; absent/undefined = all enabled
  petsciiator: PetsciiatorSettings;
  img2petscii: Img2PetsciiSettings;
  petmate9: Petmate9Settings;
}

export interface EmulatorPaths {
  c64: string;
  c128: string;
  pet4032: string;
  pet8032: string;
  vic20: string;
  c16: string;
}

export interface Settings {
  palettes: number[][];
  vic20palettes: number[][];
  petpalettes: number[][];
  selectedColorPalette: PaletteName;
  selectedVic20ColorPalette: vic20PaletteName;
  selectedPetColorPalette: petPaletteName;
  selectedTedColorPalette: tedPaletteName;
  ultimateAddress: string;
  ultimatePresets: string[];
  integerScale: boolean;
  colorSortMode: ColorSortMode;
  showColorNumbers: boolean;
  showTransparency: boolean;
  /** Show the WxH dimensions label on each frame tab's thumbnail. */
  showFrameDimensions: boolean;
  /** Show the 1-based frame number label on each frame tab's thumbnail. */
  showFrameNumbers: boolean;
  themeMode: ThemeMode;
  /** SHIFT+click behavior while a paint tool is active. Defaults to 'axisLock'. */
  shiftDrawingMode: ShiftDrawingMode;
  emulatorPaths: EmulatorPaths;
  linePresets: LinePreset[];
  /** Box presets grouped by platform colour group (c64/vic20/pet/c128vdc/c16). */
  boxPresetsByGroup: Record<string, BoxPreset[]>;
  scrollZoomSensitivity: number;  // 1–10, default 5
  pinchZoomSensitivity: number;   // 1–10, default 5
  defaultZoomLevel: number;       // 1–8, default 2
  defaultBorderOn: boolean;       // default border for newly created screens
  vdcBlinkIntervalMs: number;     // 80–1200, default 400
  convertSettings: ConvertSettings;
  charPanelBgMode: 'document' | 'global';
  /** Custom fade sources grouped by platform colour group. */
  customFadeSourcesByGroup: Record<string, CustomFadeSource[]>;
  /** Fade source toggle settings grouped by platform colour group. */
  fadeSourceTogglesByGroup: Record<string, Record<string, FadePresetToggles>>;
  /** Texture presets grouped by platform colour group (c64/vic20/pet/c128vdc/c16). */
  texturePresetsByGroup: Record<string, TexturePreset[]>;
  /** User keyboard shortcut overrides, keyed by the stable action ids defined
   *  in `src/keybindings/registry.ts`. Always fully populated (every known
   *  action id has an entry) — see `normalizeKeybindings`. */
  keybindings: Record<string, string>;
  /** Mirror Draw (kaleidoscope) global drawing mode. A session preference,
   *  persisted globally like showTransparency -- NOT saved into .petmate
   *  workspace files. */
  mirrorDraw: MirrorDrawSettings;
};


/** Snapshot of a removed screen's framebuf content + UI state, pushed onto
 *  Screens.deletedFrames so it can be restored (see redux/screens.ts's
 *  restoreLastDeletedFrame). This is a session-only, LIFO "last deleted
 *  frame" stack -- NOT the same mechanism as redux-undo's per-framebuf
 *  Ctrl+Z history (see redux/framebufList.ts), which never tracks
 *  whole-screen add/remove at all. */
export interface DeletedFrameSnapshot {
  /** The screen-list index the frame occupied at the moment it was
   *  removed. Used to reinsert it back at (approximately) the same
   *  position -- see restoreLastDeletedFrame's insertAfterIndex math. */
  screenIndex: number;
  framebuf: Framebuf;
  uiState?: FramebufUIState;
}

/** Caps the number of recently-deleted frames retained for "Restore Deleted
 *  Frame" (see redux/screens.ts). Each entry holds a full Framebuf pixel
 *  snapshot, so this is bounded to avoid unbounded memory growth over a
 *  long session of repeated deletes. */
export const MAX_DELETED_FRAMES = 20;

export interface Screens {
  current: number;
  list: number[];
  /** Ordered (selection-order, not list-order) array of framebuf ids
   *  multi-selected via Ctrl/Cmd+Click on their tab. Empty or
   *  single-element arrays are treated as "no multi-selection" --
   *  consumers should gate group behavior on `selectedFrames.length >= 2`.
   *  Pruned/remapped whenever a screen is removed (see
   *  reducers/index.ts's REMOVE_SCREEN_AND_FRAMEBUF handling). */
  selectedFrames: number[];
  /** LIFO stack of recently-deleted frame snapshots -- see
   *  DeletedFrameSnapshot's doc comment above. Capped at
   *  MAX_DELETED_FRAMES, oldest entries dropped first. */
  deletedFrames: DeletedFrameSnapshot[];
};


export enum Tool {
  Draw = 0,
  Colorize = 1,
  CharDraw = 2,
  Brush = 3,
  Text = 4,
  PanZoom = 5,
  FloodFill = 6,
  Textures = 7,
  Lines = 8,
  Boxes = 9,
  FadeLighten = 10,
  RvsPen = 11,
  LinesDraw = 12,
  Circles = 13,
  FindReplace = 14
};

// Per screen UI state
export interface FramebufUIState {
  canvasTransform: Matrix3x3;
  canvasFit: 'fitWidth' | 'fitWidthHeight' | 'fitHeight' | 'nofit';
  scrollX?: number;  // horizontal scroll offset, persisted in workspace
  scrollY?: number;  // vertical scroll offset, persisted in workspace
};

export interface CustomFadeSource {
  id: string;
  name: string;
  screencodes: number[];
}

export type FadeMode = 'lighten' | 'darken';
export type FadeSource = 'AllCharacters' | 'AlphaNumeric' | 'AlphaNumExtended' | 'PETSCII' | 'Blocks'
  | 'HorizontalLines' | 'VerticalLines' | 'DiagonalLines' | 'BoxesBlocks' | 'Symbols'
  | string; // custom source IDs use 'Custom:<id>' format
export type FadeStepStart = 'first' | 'last' | 'middle';
export type FadeStepChoice = 'pingpong' | 'rampUp' | 'rampDown' | 'random' | 'direction';
export type FadeStepSort = 'default' | 'random';

/** Fade/Lighten settings saved and restored per charset. */
export interface FadeCharsetSettings {
  fadeMode: FadeMode;
  fadeStrength: number;
  fadeSource: FadeSource;
  fadeStepStart: FadeStepStart;
  fadeStepCount: number;
  fadeStepChoice: FadeStepChoice;
  fadeStepSort: FadeStepSort;
}

/** Fade/Lighten toggle settings persisted per source preset. */
export interface FadePresetToggles {
  fadeShowSource: boolean;
  fadeStepStart: FadeStepStart;
  fadeStepCount: number;
  fadeStepChoice: FadeStepChoice;
  fadeStepSort: FadeStepSort;
}
export type PresetDialogType = 'import-all' | 'clear-presets' | 'import-panel';

/** Mirror Draw (kaleidoscope) global drawing mode -- see src/utils/mirrorDraw.ts
 *  for the coordinate/glyph transform math and src/redux/toolbar.ts's
 *  dispatch-layer interception for how every paint tool picks this up.
 *  - off: disabled (default), every tool behaves exactly as before.
 *  - horizontal: mirror across a vertical centerline (left/right halves).
 *  - vertical: mirror across a horizontal centerline (top/bottom halves).
 *  - quadrant: both axes combined (4-way symmetry).
 *  - kaleidoscope8: quadrant's 4 positions plus 4 more diagonal-swapped
 *    positions (8-way symmetry). The diagonal positions use a proportional
 *    transpose for non-square canvases -- exact only when width===height. */
export type MirrorDrawMode = 'off' | 'horizontal' | 'vertical' | 'quadrant' | 'kaleidoscope8';
/** 'copy': mirrored cells get the exact same glyph+color as the source cell.
 *  'visualMirror': mirrored cells use a visually-flipped glyph where one
 *  exists (via the same findTransformedChar lookup the Brush tool's own
 *  mirror/rotate actions already use), falling back to the same glyph
 *  otherwise. */
export type MirrorDrawFidelity = 'copy' | 'visualMirror';
/** Only affects stamp-shaped tools (Brush/Lines/Boxes/Circles/Textures).
 *  'translate': the stamped shape keeps its original orientation, just
 *  moved to the mirrored location. 'flip': the stamped shape's pixel
 *  content is itself reoriented (reflected/rotated) to match each
 *  mirrored position, for a true kaleidoscope look. */
export type MirrorDrawStampOrientation = 'translate' | 'flip';

export interface MirrorDrawSettings {
  mode: MirrorDrawMode;
  fidelity: MirrorDrawFidelity;
  stampOrientation: MirrorDrawStampOrientation;
}

/** Transport Control playback mode (see containers/TransportControlBar.tsx
 *  and utils/transportPlayback.ts):
 *  - loop: wraps/bounces back to the start indefinitely until Stop.
 *  - playOnce: stops automatically after completing a single pass.
 *  - pingPong: bounces back and forth between the range endpoints instead
 *    of wrapping; combines with both loop and playOnce. */
export type TransportPlaybackMode = 'loop' | 'playOnce' | 'pingPong';
/** Which frames a Transport Control playback pass covers:
 *  - all: every screen in the project, in tab order.
 *  - startEnd: an inclusive index range [transportRangeStart, transportRangeEnd].
 *  - selected: whatever frames are currently Ctrl/Cmd+Click multi-selected
 *    (Screens.selectedFrames), in selection order. Only meaningful when
 *    2+ frames are selected. */
export type TransportRangeMode = 'all' | 'startEnd' | 'selected';

/** Texture canvas pen modes, cycled by the Texture panel's pencil button:
 *  - none:    drag draws a selection box (captures existing canvas content as a brush)
 *  - box:     drag draws a box that gets filled with the current texture
 *  - bucket:  click fills the contiguous same-char/color area with the texture
 *  - replace: click replaces every matching char/color cell on the whole canvas with the texture
 *  All three non-'none' modes sample from a single canvas-anchored tiling
 *  (see Editor.tsx's buildCanvasTexture) so separate fills tile seamlessly
 *  against each other instead of each restarting the pattern at its own origin. */
export type TextureDrawMode = 'none' | 'box' | 'bucket' | 'replace';

export interface PresetDialogState {
  show: boolean;
  type?: PresetDialogType;
  clearKind?: 'boxes' | 'textures' | 'lines' | 'fade';
  importKind?: 'boxes' | 'textures' | 'lines' | 'fade';
  sourceFramebufIndex?: number | null;
}

export interface Toolbar {
  brush: Brush | null;
  brushRegion: BrushRegion | null;
  brushTransform: Transform;
  selectedChar: Coord2;
  charTransform: Transform;
  undoId: number;
  textColor: number;
  textCursorPos: Coord2|null;
  selectedTool: Tool;
  fadeMode: FadeMode;
  fadeStrength: number;
  fadeSource: FadeSource;
  fadeStepStart: FadeStepStart;
  fadeStepCount: number; // 1 | 2 | 4
  fadeStepChoice: FadeStepChoice;
  fadeStepSort: FadeStepSort;
  fadeShowSource: boolean;
  fadeEditMode: boolean;
  fadeLinearCounter: number;
  fadeSettingsByCharset: Record<string, FadeCharsetSettings>;
  textColorByGroup: Record<string, number>;
  activeColorGroup: string;
  /** Active VDC paint-attribute flag bits (BLINK 0x10, UNDERLINE 0x20,
   *  REVERSE 0x40).  ORed into the attr byte every time a VDC frame
   *  cell is painted.  Always 0 for non-VDC frames — those reducers
   *  ignore this field entirely. */
  vdcPaintFlags: number;
  /** C16/TED paint blink toggle. When true, draw/colorize operations set
   *  bit 7 on the painted TED colour byte. */
  c16PaintBlink: boolean;
  workspaceFilename: string|null;
  altKey: boolean;
  ctrlKey: boolean;
  tabKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  capslockKey: boolean;
  spacebarKey: boolean;
  showSettings: boolean;
  showResizeSettings: boolean;
  showRenameFrames: boolean;
  resizeWidth: number;
  resizeHeight: number;
  resizeCrop: boolean;
  showProgressModal: boolean;
  progressTitle: string;
  progressValue: number;
  textCapsLock: boolean;
  /** VDC-only Text-tool toggle: when true, typed characters are placed in
   *  the alternate ROM bank (screencodes 256–511 via the ALT attribute bit).
   *  Toggled by the backtick key.  Ignored on non-VDC frames. */
  textVdcAltCharset: boolean;
  showCustomFonts: boolean;
  showExport: { show: boolean, fmt?: FileFormat}; // fmt undefined only when show=false
  showImport: { show: boolean, fmt?: FileFormat}; // fmt undefined only when show=false
  showImportSeqAdv: { show: boolean };
  presetDialog: PresetDialogState;
  selectedPaletteRemap: number;
  canvasGrid: boolean;
  shortcutsActive: boolean;
  guideLayerVisible: boolean;
  /** Guide panel auto-convert toggle: when true, the guide image is
   *  re-converted to PETSCII (debounced) whenever a guide/conversion setting
   *  changes. Session-only UI state, lives alongside guideLayerVisible. */
  guideAutoConvert: boolean;
  ultimateOnline: boolean;
  ultimateMachineType: UltimateMachineType;
  ultimateMode: UltimateDetectedMode;
  ultimateLastContactedAt: string | null;

  // L13: linePresets/boxPresetsByGroup/texturePresetsByGroup moved to
  // state.settings.saved/editing.* (see the `Settings` interface below) --
  // this is the single source of truth now, no toolbar-side copy.
  selectedLinePresetIndex: number;

  /** Selected preset index within the currently-active group's list. */
  selectedBoxPresetIndex: number;

  /** Selected preset index within the currently-active group's list. */
  selectedTexturePresetIndex: number;
  textureRandomColor: boolean;
  textureOptions: boolean[];
  texturePatternType: string;
  textureSeed: number;
  textureScale: number;
  textureOutputMode: 'brush' | 'fill' | 'none';
  textureForceForeground: boolean;
  textureBrushWidth: number;
  textureBrushHeight: number;
  textureDrawMode: TextureDrawMode;
  fadeDrawMode: boolean;
  boxDrawMode: boolean;
  boxForceForeground: boolean;
  guideLayerDragOffset: { dx: number; dy: number } | null;

  lineDrawChunkyMode: boolean;
  /** "Merge Line" mode -- see toolbarSlices/lineDrawSlice.ts's
   *  setLineDrawMergeMode doc comment. */
  lineDrawMergeMode: boolean;
  lineDrawPoints: Coord2[];
  lineDrawActive: boolean;

  /** Find and Replace tool state */
  findReplaceWidth: number;
  findReplaceHeight: number;
  findReplaceReplaceWidth: number;
  findReplaceReplaceHeight: number;
  findReplaceFind: Pixel[][] | null;
  findReplaceReplace: Pixel[][] | null;
  findReplaceReplaceWhat: 'both' | 'chars' | 'color';
  findReplaceAllFrames: boolean;
  findReplaceMode: 'first' | 'all';

  newScreenSize: { width: number, height: number };

  framebufUIState: {[framebufIndex: number]: FramebufUIState};

  /** Transport Control bar (Play/Stop/Loop) -- session-only UI/playback
   *  state, not persisted to Settings or workspace files. See
   *  containers/TransportControlBar.tsx and utils/transportPlayback.ts. */
  transportOpen: boolean;
  transportPlaying: boolean;
  transportMode: TransportPlaybackMode;
  transportReverse: boolean;
  transportFps: number;
  transportRangeMode: TransportRangeMode;
  transportRangeStart: number;
  transportRangeEnd: number;
}

export type UndoableFramebuf = StateWithHistory<Framebuf>;

export type LastSavedState = {
  screenList: Screens['list'];
  framebufs: Framebuf[];
  customFonts: { [name: string]: {font: Font, name: string} };
};



export interface RootState {
  settings: {
    saved: Settings;
    editing: Settings;
  };

  toolbar: Toolbar;
  screens: Screens;
  customFonts: { [name: string]: {font: Font, name: string} };
  framebufList: UndoableFramebuf[];
  lastSavedSnapshot: LastSavedState;
};

export type RootStateThunk = ThunkAction<void, RootState, undefined, Action>;

// The store's real `dispatch` (see store/configureStore.ts) accepts plain
// actions AND RootStateThunk-shaped thunks, courtesy of the thunk
// middleware -- redux's own `Store<S, A>['dispatch']` only types the former.
// Components/utilities that need to dispatch a thunk through a `dispatch`
// prop/param (rather than inside another thunk, where `dispatch` is already
// correctly typed) should use this instead of `(action: any) => any`.
export type AppDispatch = ThunkDispatch<RootState, undefined, Action>;

// The store returned by store/configureStore.ts, with `dispatch` overridden
// to the thunk-capable AppDispatch above (plain `Store<RootState>`'s
// `dispatch` field doesn't know about the thunk middleware applied there).
export type AppStore = Store<RootState, Action> & { dispatch: AppDispatch };

export interface SettingsJson {
  version?: number;
  palettes?: number[][];
  vic20palettes?: number[][];
  petpalettes?: number[][];
  selectedColorPalette?: PaletteName;
  selectedVic20ColorPalette?: vic20PaletteName;
  selectedPetColorPalette?: petPaletteName;
  selectedTedColorPalette?: tedPaletteName;
  ultimateAddress?: string;
  ultimatePresets?: string[];
  integerScale?: boolean;
  colorSortMode?: ColorSortMode;
  showColorNumbers?: boolean;
  showTransparency?: boolean;
  showFrameDimensions?: boolean;
  showFrameNumbers?: boolean;
  themeMode?: ThemeMode;
  shiftDrawingMode?: ShiftDrawingMode;
  emulatorPaths?: Partial<EmulatorPaths>;
  linePresets?: LinePreset[];
  /** Legacy (pre-grouped) flat list of box presets — migrated on load. */
  boxPresets?: BoxPreset[];
  /** Box presets grouped by platform colour group. */
  boxPresetsByGroup?: Record<string, BoxPreset[]>;
  scrollZoomSensitivity?: number;
  pinchZoomSensitivity?: number;
  defaultZoomLevel?: number;
  defaultBorderOn?: boolean;
  vdcBlinkIntervalMs?: number;
  convertSettings?: ConvertSettings;
  charPanelBgMode?: 'document' | 'global';
  /** Legacy (pre-grouped) flat list of custom fade sources — migrated on load. */
  customFadeSources?: CustomFadeSource[];
  /** Legacy (pre-grouped) flat map of fade source toggles — migrated on load. */
  fadeSourceToggles?: Record<string, FadePresetToggles>;
  /** Custom fade sources grouped by platform colour group. */
  customFadeSourcesByGroup?: Record<string, CustomFadeSource[]>;
  /** Fade source toggle settings grouped by platform colour group. */
  fadeSourceTogglesByGroup?: Record<string, Record<string, FadePresetToggles>>;
  /** Legacy (pre-grouped) flat list of texture presets — migrated on load. */
  texturePresets?: TexturePreset[];
  /** Texture presets grouped by platform colour group. */
  texturePresetsByGroup?: Record<string, TexturePreset[]>;
  /** User keyboard shortcut overrides, keyed by action id. May be partial or
   *  missing entirely on older Settings files — see `normalizeKeybindings`. */
  keybindings?: Record<string, string>;
  /** Mirror Draw (kaleidoscope) global drawing mode. May be partial or
   *  missing entirely on older Settings files. */
  mirrorDraw?: Partial<MirrorDrawSettings>;
}

// Interface describing the custom fonts chunks in
// .petmate workspace version === 2
export type WsCustomFontsV2 = {
  [id: string]: {
    name: string,
    font: {
      bits: number[],
      charOrder: number[]
    }
  }
};

export * from './typesExport'
