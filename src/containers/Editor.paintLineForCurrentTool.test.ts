// Regression tests for paintLineForCurrentTool (the Link-Line shift-click
// chained-drawing commit) under Mirror Draw's kaleidoscope8 mode -- the
// same class of dashed/gapped-line bug fixed for the LinesDraw/Circles
// tools in editorTools/lineCircleTools.ts (see its module doc comment):
// transforming each already-computed path cell independently through a
// diagonal (proportional-transpose) mirror position is not a bijection,
// so it can skip destination cells entirely. paintLineForCurrentTool now
// regenerates the connecting line fresh at each mirror position's
// transformed endpoints instead.

jest.mock('../utils/electronImports', () => ({
  electron: {
    remote: {
      app: { getAppPath: () => '/mock', getPath: () => '/tmp', getVersion: () => '0.0.0', addRecentDocument: jest.fn() },
      getCurrentWindow: jest.fn(),
      process: { platform: 'darwin' },
      require: jest.fn(() => ({ extname: () => '', resolve: (...a: string[]) => a.join('/'), join: (...a: string[]) => a.join('/') })),
      dialog: {},
    },
    ipcRenderer: { send: jest.fn() },
    clipboard: { writeBuffer: jest.fn(), readBuffer: jest.fn(), readText: jest.fn(), has: jest.fn(), availableFormats: jest.fn() },
  },
  fs: { readFileSync: () => Buffer.alloc(2048), writeFileSync: jest.fn(), existsSync: () => false },
  path: { resolve: (...a: string[]) => a.join('/'), join: (...a: string[]) => a.join('/'), extname: (_f: string) => '' },
  buffer: {},
  app: {},
}));

jest.mock('../redux/brush', () => ({
  findTransformedChar: jest.fn((_font: any, code: number) => code),
  findInverseChar: jest.fn((_font: any, code: number) => code),
  mirrorBrush: jest.fn(),
}));

import { FramebufferView } from './Editor';
import { Tool, MirrorDrawSettings } from '../redux/types';

function makeFramebuf(width: number, height: number) {
  return Array.from({ length: height }, () =>
    Array.from({ length: width }, () => ({ code: 32, color: 14 })));
}

function makeInstance(mirrorDraw: MirrorDrawSettings, propOverrides: any = {}) {
  const width = 40, height = 25;
  const setPixelCalls: any[] = [];
  const rawSetPixelCalls: any[] = [];
  const props: any = {
    undoId: 1,
    framebufIndex: 0,
    altKey: false, ctrlKey: false, rawCtrlKey: false, shiftKey: true,
    shiftDrawingMode: 'linkLine', spacebarKey: false,
    textCursorPos: { row: 0, col: 0 },
    framebuf: makeFramebuf(width, height),
    framebufWidth: width,
    framebufHeight: height,
    selectedTool: Tool.Draw,
    brush: null,
    brushRegion: null,
    framebufUIState: { canvasTransform: { v: [[1, 0, 0], [0, 1, 0], [0, 0, 1]] }, canvasFit: 'nofit' },
    backgroundColor: 6,
    borderColor: 14,
    borderOn: false,
    textColor: 14,
    curScreencode: 65,
    colorPalette: [],
    zoom: { zoomLevel: 1, alignment: 'left' },
    font: { bits: [], charOrder: [] },
    zoomReady: true,
    canvasGrid: false,
    isDirart: false,
    guideLayerVisible: false,
    isVic20: false,
    isVDC80: false,
    fadeMode: 'lighten', fadeStrength: 1, fadeSource: 'AllCharacters',
    fadeStepStart: 'first', fadeStepCount: 1, fadeStepChoice: 'pingpong', fadeStepSort: 'default',
    fadeLinearCounter: 0, fadeDrawMode: false,
    charset: 'upper',
    vdcPaintFlags: 0, c16PaintBlink: false, vdcBlinkIntervalMs: 400,
    boxDrawMode: false, boxForceForeground: false, boxPresets: [], selectedBoxPresetIndex: 0,
    textureDrawMode: 'none',
    textureForceForeground: false,
    texturePresets: [],
    selectedTexturePresetIndex: 0,
    scrollZoomSensitivity: 5, pinchZoomSensitivity: 5,
    lineDrawActive: false, lineDrawChunkyMode: false, lineDrawPoints: [],
    guideLayerDragOffset: null,
    showTransparency: false,
    onCharPosChanged: jest.fn(),
    framebufLayout: { width, height, pixelScale: 1 },
    mirrorDraw,
    Framebuffer: { setPixel: jest.fn((data: any) => setPixelCalls.push(data)) } as any,
    RawFramebuffer: { setPixel: jest.fn((data: any) => rawSetPixelCalls.push(data)) } as any,
    Toolbar: { resetBrush: jest.fn(), incUndoId: jest.fn(), setBrushRegion: jest.fn(), captureBrush: jest.fn() } as any,
    ...propOverrides,
  };
  const instance: any = new (FramebufferView as any)(props);
  return { instance, setPixelCalls, rawSetPixelCalls };
}

describe('paintLineForCurrentTool (Link-Line commit)', () => {
  it('mode off: paints a single straight vertical line via RawFramebuffer only (never the auto-mirroring Framebuffer)', () => {
    const { instance, setPixelCalls, rawSetPixelCalls } = makeInstance(
      { mode: 'off', fidelity: 'copy', stampOrientation: 'translate' },
    );
    instance.paintLineForCurrentTool({ row: 0, col: 0 }, { row: 12, col: 0 }, 'paint');
    expect(setPixelCalls).toHaveLength(0);
    expect(rawSetPixelCalls.length).toBeGreaterThan(0);
    expect(rawSetPixelCalls.every((p) => p.col === 0)).toBe(true);
  });

  it('kaleidoscope8: mirroring a vertical edge line produces a dense, gap-free top edge (regression for the dashed/broken Link-Line bug)', () => {
    const { instance, setPixelCalls, rawSetPixelCalls } = makeInstance(
      { mode: 'kaleidoscope8', fidelity: 'copy', stampOrientation: 'translate' },
    );
    instance.paintLineForCurrentTool({ row: 0, col: 0 }, { row: 12, col: 0 }, 'paint');
    // Never routes through the auto-mirroring Framebuffer -- this method
    // has already expanded to every mirror position itself.
    expect(setPixelCalls).toHaveLength(0);
    const topRowCols = new Set(rawSetPixelCalls.filter((p) => p.row === 0).map((p) => p.col));
    const missing: number[] = [];
    for (let c = 0; c < 40; c++) {
      if (!topRowCols.has(c)) missing.push(c);
    }
    expect(missing).toEqual([]);
    expect(topRowCols.size).toBe(40);
  });

  it('RvsPen: kaleidoscope8 toggles every mirrored cell exactly once via RawFramebuffer', () => {
    const { instance, setPixelCalls, rawSetPixelCalls } = makeInstance(
      { mode: 'kaleidoscope8', fidelity: 'copy', stampOrientation: 'translate' },
      { selectedTool: Tool.RvsPen },
    );
    instance.paintLineForCurrentTool({ row: 0, col: 0 }, { row: 12, col: 0 }, 'paint');
    expect(setPixelCalls).toHaveLength(0);
    expect(rawSetPixelCalls.length).toBeGreaterThan(0);
    const keys = rawSetPixelCalls.map((p) => `${p.row},${p.col}`);
    expect(new Set(keys).size).toBe(keys.length); // no cell toggled twice
  });
});
