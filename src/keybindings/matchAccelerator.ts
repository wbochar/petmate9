/**
 * Parses and matches Electron-style accelerator strings (e.g.
 * `CmdOrCtrl+Shift+X`, `Alt+Left`, `H`) against a raw DOM `KeyboardEvent`-ish
 * key + modifier state, as tracked by `src/redux/toolbar.ts`'s `keyDown`
 * thunk (single lower-cased characters for length-1 keys, e.g. `'x'`; the
 * original `KeyboardEvent.key` value otherwise, e.g. `'ArrowLeft'`).
 *
 * This is only used for `kind: 'tool'` actions (see
 * `src/keybindings/registry.ts`) — `kind: 'menu'` actions are matched by
 * Electron itself via `public/menu.js`'s `accelerator` property and never
 * go through this module.
 */

export interface KeyModifiers {
  shiftKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  metaKey: boolean;
  /** Petmate-specific extension, not part of Electron's accelerator model:
   *  `Tab` held as a modifier (e.g. `Tab+1`). This module is only ever used
   *  to match `kind: 'tool'` actions (see the file header comment) -- never
   *  fed to Electron's native accelerator API -- so extending the string
   *  format with a modifier Electron itself doesn't support is safe here. */
  tabKey: boolean;
}

export interface ParsedAccelerator {
  /** Normalized key token: lower-cased for single characters (matching
   *  toolbar.ts's own convention), otherwise the DOM `KeyboardEvent.key`
   *  form (e.g. `ArrowLeft`, `Escape`). */
  key: string;
  shiftKey: boolean;
  /** Exactly one of `ctrlKey`, `metaKey`, `cmdOrCtrl` describes the
   *  "command" modifier requirement; all three are false for accelerators
   *  with no command modifier at all. */
  ctrlKey: boolean;
  metaKey: boolean;
  /** `CmdOrCtrl`/`CommandOrControl`: satisfied by either Ctrl or Cmd alone
   *  (matching Electron's own accelerator semantics), not by neither or both. */
  cmdOrCtrl: boolean;
  altKey: boolean;
  /** See `KeyModifiers.tabKey`. */
  tabKey: boolean;
}

// Electron accepts both the modifier name and a couple of aliases; the key
// token itself also has a handful of names that differ from
// `KeyboardEvent.key` (e.g. 'Left' vs 'ArrowLeft'). See
// https://www.electronjs.org/docs/latest/api/accelerator
const KEY_TOKEN_ALIASES: Record<string, string> = {
  Left: 'ArrowLeft',
  Right: 'ArrowRight',
  Up: 'ArrowUp',
  Down: 'ArrowDown',
  Esc: 'Escape',
  Plus: '+',
};

function normalizeKeyToken(token: string): string {
  const resolved = KEY_TOKEN_ALIASES[token] ?? token;
  return resolved.length === 1 ? resolved.toLowerCase() : resolved;
}

/** Parse an accelerator string into its modifier flags + normalized key
 *  token. Returns `null` for an empty/unparseable string (e.g. an action
 *  with no default binding on the current platform). */
export function parseAccelerator(accelerator: string | undefined | null): ParsedAccelerator | null {
  if (!accelerator) return null;
  const parts = accelerator.split('+').map(p => p.trim()).filter(p => p.length > 0);
  if (parts.length === 0) return null;
  const keyToken = parts[parts.length - 1];
  const modifierTokens = parts.slice(0, -1).map(p => p.toLowerCase());
  const has = (...names: string[]) => modifierTokens.some(m => names.includes(m));
  return {
    key: normalizeKeyToken(keyToken),
    shiftKey: has('shift'),
    ctrlKey: has('ctrl', 'control'),
    metaKey: has('cmd', 'command', 'meta', 'super'),
    cmdOrCtrl: has('cmdorctrl', 'commandorcontrol'),
    altKey: has('alt', 'option'),
    tabKey: has('tab'),
  };
}

/** Exact match of a pressed key + modifier state against an accelerator
 *  string. All modifiers must match precisely (no "extra" modifiers
 *  allowed) — `CmdOrCtrl` is satisfied by exactly one of Ctrl/Cmd being
 *  held, never both or neither. Returns `false` for an empty/unparseable
 *  accelerator, so an unbound action never matches. */
export function matchesAccelerator(
  accelerator: string | undefined | null,
  key: string,
  mods: KeyModifiers
): boolean {
  const parsed = parseAccelerator(accelerator);
  if (!parsed) return false;
  if (parsed.key !== key) return false;
  if (parsed.shiftKey !== mods.shiftKey) return false;
  if (parsed.altKey !== mods.altKey) return false;
  if (parsed.tabKey !== mods.tabKey) return false;
  if (parsed.cmdOrCtrl) {
    // Exactly one of Ctrl/Cmd must be held.
    return mods.ctrlKey !== mods.metaKey;
  }
  return parsed.ctrlKey === mods.ctrlKey && parsed.metaKey === mods.metaKey;
}

// `Tab` added alongside the real DOM modifier keys: Petmate tracks it as a
// held modifier too (see `KeyModifiers.tabKey`), so a lone Tab keydown while
// capturing a new shortcut should be treated the same way -- keep waiting
// for the "real" key instead of capturing "Tab" itself as the binding.
const STANDALONE_MODIFIER_KEYS = new Set(['Shift', 'Control', 'Alt', 'Meta', 'Tab']);

// `KeyboardEvent.code` identifies the physical key position, unaffected by
// modifiers or keyboard layout -- unlike `KeyboardEvent.key`, which reflects
// the character the OS actually produces. On macOS, Option (Alt) acts as a
// dead-key modifier on the US layout for most of the digit/letter/
// punctuation row: Option+1 types '¡', Option+2 types '™', etc., rather than
// '1'/'2'. Capturing shortcuts from `key` alone means "Alt+1" gets recorded
// as the nonsensical "Alt+¡". Mapping these specific keys from `code`
// instead sidesteps the OS's character substitution and captures the key
// the user actually pressed. Keys outside this table (arrows, function
// keys, Escape, Space, etc.) aren't subject to this remapping and fall back
// to `key` as before.
export const CODE_TO_KEY_TOKEN: Record<string, string> = {
  Digit0: '0', Digit1: '1', Digit2: '2', Digit3: '3', Digit4: '4',
  Digit5: '5', Digit6: '6', Digit7: '7', Digit8: '8', Digit9: '9',
  KeyA: 'A', KeyB: 'B', KeyC: 'C', KeyD: 'D', KeyE: 'E', KeyF: 'F',
  KeyG: 'G', KeyH: 'H', KeyI: 'I', KeyJ: 'J', KeyK: 'K', KeyL: 'L',
  KeyM: 'M', KeyN: 'N', KeyO: 'O', KeyP: 'P', KeyQ: 'Q', KeyR: 'R',
  KeyS: 'S', KeyT: 'T', KeyU: 'U', KeyV: 'V', KeyW: 'W', KeyX: 'X',
  KeyY: 'Y', KeyZ: 'Z',
  Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']',
  Semicolon: ';', Quote: "'", Backslash: '\\', Comma: ',', Period: '.',
  Slash: '/', Backquote: '`',
};

export interface CapturedAccelerator {
  /** Canonical accelerator string to persist (e.g. `Ctrl+Shift+X`). */
  accelerator: string;
  /** Normalized key token, same convention as `matchesAccelerator`'s `key`
   *  param — pass straight through for conflict-checking against other
   *  actions' current bindings. */
  key: string;
  mods: KeyModifiers;
}

/** Used by the Shortcuts settings UI's "press a key" capture mode: turns a
 *  raw keydown event into a canonical accelerator string + the same
 *  key/mods shape `matchesAccelerator` expects, or `null` while only a
 *  modifier key is held (the caller should keep waiting for a real key).
 *  `code` (`KeyboardEvent.code`) is optional so callers/tests that only
 *  have a `key` still work -- see `CODE_TO_KEY_TOKEN`'s comment for why
 *  it's preferred when available. `tabKey` is also optional/defaults to
 *  false: unlike Shift/Ctrl/Alt/Meta, the DOM's native `KeyboardEvent` has
 *  no built-in "is Tab currently held" flag, so callers that want Tab
 *  treated as a modifier must track it themselves (see Settings.tsx's
 *  capture effect) and pass it through explicitly. */
export function acceleratorFromKeyEvent(e: {
  key: string;
  code?: string;
  shiftKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  metaKey: boolean;
  tabKey?: boolean;
}): CapturedAccelerator | null {
  if (STANDALONE_MODIFIER_KEYS.has(e.key)) return null;
  const codeToken = e.code ? CODE_TO_KEY_TOKEN[e.code] : undefined;
  const keyToken = codeToken ?? (e.key.length === 1 ? e.key.toUpperCase() : e.key);
  const tabKey = e.tabKey ?? false;
  const modParts: string[] = [];
  if (e.ctrlKey) modParts.push('Ctrl');
  if (e.altKey) modParts.push('Alt');
  if (e.shiftKey) modParts.push('Shift');
  if (tabKey) modParts.push('Tab');
  if (e.metaKey) modParts.push('Cmd');
  return {
    accelerator: [...modParts, keyToken].join('+'),
    key: normalizeKeyToken(keyToken),
    mods: { shiftKey: e.shiftKey, ctrlKey: e.ctrlKey, altKey: e.altKey, metaKey: e.metaKey, tabKey },
  };
}
