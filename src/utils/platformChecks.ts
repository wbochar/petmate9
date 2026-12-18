// Shared platform / export-eligibility helpers.
//
// These helpers are intentionally dependency-free (just take a framebuf-like
// object) so they can be imported from the menu handler, redux thunks, and
// exporter modules without introducing circular imports.

export interface FrameLike {
  charset: string;
  width: number;
  height: number;
  columnMode?: 40 | 80;
}

/** Resolve effective 40/80 display mode for a frame.
 *  Rules:
 *  - c128vdc is always 80-column.
 *  - PET uses explicit `columnMode` when present, otherwise legacy width>=80.
 *  - Legacy c128Upper/c128Lower keep width>=80 behavior for back-compat.
 *  - Everything else defaults to 40-column.
 */
export function resolveColumnMode(
  fb: Pick<FrameLike, 'charset' | 'width' | 'columnMode'> | null | undefined,
): 40 | 80 {
  if (!fb) return 40;
  if (fb.charset === 'c128vdc') return 80;
  if (fb.charset.startsWith('pet')) {
    if (fb.columnMode === 80) return 80;
    if (fb.columnMode === 40) return 40;
    return fb.width >= 80 ? 80 : 40;
  }
  if (fb.charset.startsWith('c128')) return fb.width >= 80 ? 80 : 40;
  return 40;
}

/** Resolve horizontal pixel stretch for display/export aspect correction.
 *  - VIC-20 pixels are wider (2x).
 *  - 80-column modes (PET-80, C128 VDC, legacy 80-col C128) are narrower (0.5x).
 *  - All other modes use square pixels (1x). */
export function getPixelStretchX(
  fb: Pick<FrameLike, 'charset' | 'width' | 'columnMode'> | null | undefined,
): number {
  if (!fb) return 1;
  if (fb.charset.startsWith('vic')) return 2;
  return resolveColumnMode(fb) === 80 ? 0.5 : 1;
}

export function canToggleColumnMode(charset: string): boolean {
  return charset.startsWith('pet');
}

export interface ScreenColorMemoryLayout {
  screenBase: number;
  colorBase: number | null;
}

/** Resolve platform-specific screen/color memory base addresses. */
export function getScreenColorMemoryLayout(
  fb: Pick<FrameLike, 'charset' | 'width'> | null | undefined,
): ScreenColorMemoryLayout {
  if (!fb) return { screenBase: 0x0400, colorBase: 0xD800 };
  const { charset, width } = fb;

  if (charset.startsWith('vic20')) {
    return { screenBase: 0x1E00, colorBase: 0x9600 };
  }
  if (charset.startsWith('pet')) {
    return { screenBase: 0x8000, colorBase: null };
  }
  if (charset.startsWith('c16')) {
    return { screenBase: 0x0C00, colorBase: 0x0800 };
  }
  if (charset === 'c128vdc' || (charset.startsWith('c128') && width >= 80)) {
    return { screenBase: 0x0000, colorBase: 0x0800 };
  }
  return { screenBase: 0x0400, colorBase: 0xD800 };
}

// C64 family charsets.  All of these render on a real C64 and are therefore
// candidates for Ultimate features.  Note that the actual PRG/push routines
// currently only support `upper` / `lower`; those routines still enforce the
// stricter requirement themselves.
const C64_CHARSETS = new Set<string>([
  'upper',
  'lower',
  'dirart',
  'cbaseUpper',
  'cbaseLower',
]);
const C128_SEND_CHARSETS = new Set<string>([
  'c128Upper',
  'c128Lower',
  'c128vdc',
]);
const ULTIMATE_PUSH_CHARSETS = new Set<string>([
  'upper',
  'lower',
  'c128Upper',
  'c128Lower',
]);

export function isC64Frame(fb: FrameLike | null | undefined): boolean {
  if (!fb) return false;
  return C64_CHARSETS.has(fb.charset);
}

export function isUltimateSendFrame(fb: FrameLike | null | undefined): boolean {
  if (!fb) return false;
  return isC64Frame(fb) || C128_SEND_CHARSETS.has(fb.charset);
}

export function isUltimatePushFrame(fb: FrameLike | null | undefined): boolean {
  if (!fb) return false;
  return ULTIMATE_PUSH_CHARSETS.has(fb.charset);
}

// Pretty-print the platform/charset for user-facing messages.
export function describeFramePlatform(fb: FrameLike | null | undefined): string {
  if (!fb) return 'none';
  const c = fb.charset;
  if (c === 'upper' || c === 'lower' || c === 'dirart') return `C64 (${c})`;
  if (c === 'cbaseUpper' || c === 'cbaseLower') return `C64 CBASE (${c})`;
  if (c === 'c128vdc') return 'C128 VDC';
  if (c.startsWith('c128')) return `C128 (${c})`;
  if (c.startsWith('c16')) return `C16/Plus4 (${c})`;
  if (c.startsWith('vic20')) return `VIC-20 (${c})`;
  if (c.startsWith('pet')) return `PET (${c})`;
  return c;
}

// Short, filename-safe {computer, frameType} tokens for the "Rename All
// Frames..." dialog (see redux/screens.ts's renameFrames thunk). Distinct
// from describeFramePlatform above, which produces a longer human-readable
// label (e.g. "C64 (upper)") not meant to be embedded in a generated name.
const FRAME_NAMING_TOKENS: Record<string, { computer: string; frameType: string }> = {
  upper: { computer: 'C64', frameType: 'Upper' },
  lower: { computer: 'C64', frameType: 'Lower' },
  dirart: { computer: 'C64', frameType: 'DirArt' },
  cbaseUpper: { computer: 'C64', frameType: 'CbaseUpper' },
  cbaseLower: { computer: 'C64', frameType: 'CbaseLower' },
  c128Upper: { computer: 'C128', frameType: 'Upper' },
  c128Lower: { computer: 'C128', frameType: 'Lower' },
  c128vdc: { computer: 'C128VDC', frameType: 'VDC' },
  c16Upper: { computer: 'C16', frameType: 'Upper' },
  c16Lower: { computer: 'C16', frameType: 'Lower' },
  vic20Upper: { computer: 'VIC20', frameType: 'Upper' },
  vic20Lower: { computer: 'VIC20', frameType: 'Lower' },
  petGfx: { computer: 'PET', frameType: 'Graphics' },
  petBiz: { computer: 'PET', frameType: 'Business' },
};

export function frameNamingTokens(fb: FrameLike | null | undefined): { computer: string; frameType: string } {
  if (!fb) return { computer: 'Unknown', frameType: 'Unknown' };
  return FRAME_NAMING_TOKENS[fb.charset] ?? { computer: fb.charset, frameType: fb.charset };
}

// D64 export (DirArt directory art) criteria:
//   - charset must be 'dirart'
//   - width must be 16 chars
//   - height must be between 1 and 144 rows inclusive
export const D64_MAX_HEIGHT = 144;
export const D64_REQUIRED_WIDTH = 16;

export function validateD64Framebuf(fb: FrameLike | null | undefined): string | null {
  if (!fb) return 'No frame selected.';
  const problems: string[] = [];
  if (fb.charset !== 'dirart') problems.push(`charset must be DirArt (current: ${fb.charset})`);
  if (fb.width !== D64_REQUIRED_WIDTH) problems.push(`width must be ${D64_REQUIRED_WIDTH} characters (current: ${fb.width})`);
  if (fb.height < 1 || fb.height > D64_MAX_HEIGHT) {
    problems.push(`height must be between 1 and ${D64_MAX_HEIGHT} lines (current: ${fb.height})`);
  }
  if (problems.length === 0) return null;
  return (
    `Export to D64 is only available for DirArt frames.\n` +
    `Requirements:\n` +
    `  • Character set: DirArt\n` +
    `  • Width: ${D64_REQUIRED_WIDTH} characters\n` +
    `  • Height: up to ${D64_MAX_HEIGHT} lines\n\n` +
    `This frame does not match:\n  - ${problems.join('\n  - ')}`
  );
}

export function ultimateOnlyC64Message(fb: FrameLike | null | undefined): string {
  return (
    `Ultimate features are available for C64 frames only.\n` +
    `Current frame platform: ${describeFramePlatform(fb)}.\n\n` +
    `Create or switch to a C64 frame (upper/lower/DirArt charset) and try again.`
  );
}

export function ultimatePushUnsupportedFrameMessage(fb: FrameLike | null | undefined): string {
  return (
    `Push to Ultimate currently supports standard C64/C128 40-column frames only.\n` +
    `Current frame platform: ${describeFramePlatform(fb)}.\n\n` +
    `Supported charsets: upper, lower, c128Upper, c128Lower (40x25).`
  );
}

export function ultimateSendUnsupportedFrameMessage(fb: FrameLike | null | undefined): string {
  return (
    `Send to Ultimate currently supports C64 and C128 frames only.\n` +
    `Current frame platform: ${describeFramePlatform(fb)}.\n\n` +
    `Supported: C64 (upper/lower/DirArt/CBASE), C128 40-column, and C128 VDC 80-column frames.`
  );
}

// Ultimate send target used by PRG send routines:
// - c128vdc mode must stay in c128vdc mode
// - c128 machine in 40-col mode stays c128
// - everything else defaults to c64
export type UltimateSendComputer = 'c64' | 'c128' | 'c128vdc';

// `machineType` additionally accepts 'unknown' (redux/types.ts's
// UltimateMachineType also allows that value, for when the Ultimate's probe
// hasn't identified the connected machine yet) -- previously this was typed
// without it, a gap invisible until `store.getState()` was properly typed
// (see store/configureStore.ts) since every caller's argument was flowing
// through an untyped `store`. At runtime 'unknown' already fell through to
// the same 'c64' default as null/undefined below; this only makes that
// behavior match its declared type. Duplicated inline (not imported from
// redux/types.ts) to keep this module dependency-free, per the file header.
export function selectUltimateSendComputer(
  machineType: 'c64' | 'c128' | 'unknown' | null | undefined,
  mode: 'c64' | 'c128' | 'c128vdc' | 'cpm' | null | undefined,
): UltimateSendComputer {
  if (mode === 'c128vdc') return 'c128vdc';
  if (machineType === 'c128') return 'c128';
  return 'c64';
}

export function selectUltimateSendComputerForFrame(
  fb: FrameLike | null | undefined,
  machineType: 'c64' | 'c128' | 'unknown' | null | undefined,
  mode: 'c64' | 'c128' | 'c128vdc' | 'cpm' | null | undefined,
): UltimateSendComputer {
  // C64-family frame sends should always target C64 so Ultimate can switch
  // into C64 mode via run_prg.
  if (isC64Frame(fb)) return 'c64';
  if (fb?.charset === 'c128vdc') return 'c128vdc';
  if (fb?.charset === 'c128Upper' || fb?.charset === 'c128Lower') {
    return fb.width >= 80 ? 'c128vdc' : 'c128';
  }
  return selectUltimateSendComputer(machineType, mode);
}

// Player export target options (see ExportModal PrgPlayerExportForm radio set).
export type PlayerComputer =
  | 'c64' | 'c128' | 'c128vdc'
  | 'c16' | 'vic20'
  | 'pet4032' | 'pet8032';

// Map the current frame's charset (and dimensions where relevant) to the
// Petmate Player "Computer" radio value.  Called when the PRG Player export
// dialog opens so the default target matches the frame being exported.
export function charsetToPlayerComputer(fb: FrameLike | null | undefined): PlayerComputer {
  if (!fb) return 'c64';
  const c = fb.charset;
  if (c === 'upper' || c === 'lower' || c === 'dirart' ||
      c === 'cbaseUpper' || c === 'cbaseLower') {
    return 'c64';
  }
  // The dedicated 80-col VDC charset always exports through the VDC
  // player.  Legacy `c128Upper`/`c128Lower` frames still pick the VDC
  // target when their width hits 80 cols, for back-compat with files
  // saved before the c128vdc charset existed.
  if (c === 'c128vdc') return 'c128vdc';
  if (c === 'c128Upper' || c === 'c128Lower') {
    return fb.width >= 80 ? 'c128vdc' : 'c128';
  }
  if (c === 'c16Upper' || c === 'c16Lower') return 'c16';
  if (c === 'vic20Upper' || c === 'vic20Lower') return 'vic20';
  if (c === 'petGfx' || c === 'petBiz') {
    return fb.width >= 80 ? 'pet8032' : 'pet4032';
  }
  // Unknown charset (e.g. custom font) — assume C64.
  return 'c64';
}
