import { parseAccelerator, matchesAccelerator, acceleratorFromKeyEvent, KeyModifiers } from './matchAccelerator';

const noMods: KeyModifiers = { shiftKey: false, ctrlKey: false, altKey: false, metaKey: false, tabKey: false };

describe('parseAccelerator', () => {
  it('returns null for empty/undefined/null input', () => {
    expect(parseAccelerator('')).toBeNull();
    expect(parseAccelerator(undefined)).toBeNull();
    expect(parseAccelerator(null)).toBeNull();
  });

  it('parses a bare single-character key with no modifiers', () => {
    expect(parseAccelerator('X')).toEqual({
      key: 'x', shiftKey: false, ctrlKey: false, metaKey: false, cmdOrCtrl: false, altKey: false, tabKey: false,
    });
  });

  it('parses Tab as a modifier, distinct from a bare "Tab" key binding', () => {
    expect(parseAccelerator('Tab+1')).toMatchObject({ key: '1', tabKey: true, altKey: false });
    // A bare "Tab" accelerator (no modifiers) still means the literal Tab key.
    expect(parseAccelerator('Tab')).toMatchObject({ key: 'Tab', tabKey: false });
  });

  it('parses modifier + single-character key', () => {
    expect(parseAccelerator('Alt+1')).toMatchObject({ key: '1', altKey: true, ctrlKey: false });
  });

  it('parses CmdOrCtrl as its own flag, distinct from Ctrl/Cmd', () => {
    const parsed = parseAccelerator('CmdOrCtrl+Shift+X');
    expect(parsed).toMatchObject({ key: 'x', shiftKey: true, cmdOrCtrl: true, ctrlKey: false, metaKey: false });
  });

  it('maps Left/Right/Up/Down aliases to Arrow* key names', () => {
    expect(parseAccelerator('Alt+Left')).toMatchObject({ key: 'ArrowLeft' });
    expect(parseAccelerator('Alt+Right')).toMatchObject({ key: 'ArrowRight' });
    expect(parseAccelerator('Up')).toMatchObject({ key: 'ArrowUp' });
    expect(parseAccelerator('Down')).toMatchObject({ key: 'ArrowDown' });
  });

  it('is case-insensitive for modifier names but preserves non-letter key tokens', () => {
    expect(parseAccelerator('COMMAND+shift+c')).toMatchObject({ metaKey: true, shiftKey: true, key: 'c' });
    expect(parseAccelerator('Ctrl+=')).toMatchObject({ ctrlKey: true, key: '=' });
  });
});

describe('matchesAccelerator', () => {
  it('matches a bare key with no modifiers held', () => {
    expect(matchesAccelerator('X', 'x', noMods)).toBe(true);
  });

  it('does not match when an unexpected modifier is held', () => {
    expect(matchesAccelerator('X', 'x', { ...noMods, shiftKey: true })).toBe(false);
    expect(matchesAccelerator('X', 'x', { ...noMods, ctrlKey: true })).toBe(false);
  });

  it('does not match when a required modifier is missing', () => {
    expect(matchesAccelerator('Alt+1', '1', noMods)).toBe(false);
  });

  it('matches exact modifier + key combos', () => {
    expect(matchesAccelerator('Alt+1', '1', { ...noMods, altKey: true })).toBe(true);
    expect(matchesAccelerator('Ctrl+Shift+C', 'c', { ...noMods, ctrlKey: true, shiftKey: true })).toBe(true);
  });

  it('rejects extra modifiers even if the required ones are present (tightened vs legacy sloppy matching)', () => {
    expect(matchesAccelerator('Alt+1', '1', { ...noMods, altKey: true, shiftKey: true })).toBe(false);
    expect(matchesAccelerator('Ctrl+A', 'a', { ...noMods, ctrlKey: true, metaKey: true })).toBe(false);
  });

  it('CmdOrCtrl matches exactly one of Ctrl/Cmd, never both or neither', () => {
    expect(matchesAccelerator('CmdOrCtrl+X', 'x', { ...noMods, ctrlKey: true })).toBe(true);
    expect(matchesAccelerator('CmdOrCtrl+X', 'x', { ...noMods, metaKey: true })).toBe(true);
    expect(matchesAccelerator('CmdOrCtrl+X', 'x', { ...noMods, ctrlKey: true, metaKey: true })).toBe(false);
    expect(matchesAccelerator('CmdOrCtrl+X', 'x', noMods)).toBe(false);
  });

  it('returns false for an empty/unbound accelerator', () => {
    expect(matchesAccelerator('', 'x', noMods)).toBe(false);
    expect(matchesAccelerator(undefined, 'x', noMods)).toBe(false);
  });

  it('matches Arrow-key aliases', () => {
    expect(matchesAccelerator('Left', 'ArrowLeft', noMods)).toBe(true);
    expect(matchesAccelerator('Alt+Right', 'ArrowRight', { ...noMods, altKey: true })).toBe(true);
  });

  it('Tab is matched as an exact modifier, just like Shift/Ctrl/Alt/Cmd', () => {
    expect(matchesAccelerator('Tab+1', '1', { ...noMods, tabKey: true })).toBe(true);
    expect(matchesAccelerator('Tab+1', '1', noMods)).toBe(false); // required Tab missing
    expect(matchesAccelerator('Alt+1', '1', { ...noMods, altKey: true, tabKey: true })).toBe(false); // unexpected extra Tab
  });
});

describe('acceleratorFromKeyEvent', () => {
  it('returns null while only a standalone modifier key is pressed', () => {
    expect(acceleratorFromKeyEvent({ key: 'Shift', ...noMods, shiftKey: true })).toBeNull();
    expect(acceleratorFromKeyEvent({ key: 'Control', ...noMods, ctrlKey: true })).toBeNull();
    expect(acceleratorFromKeyEvent({ key: 'Alt', ...noMods, altKey: true })).toBeNull();
    expect(acceleratorFromKeyEvent({ key: 'Meta', ...noMods, metaKey: true })).toBeNull();
    expect(acceleratorFromKeyEvent({ key: 'Tab', ...noMods, tabKey: true })).toBeNull();
  });

  it('captures a bare single-character key, uppercased for display', () => {
    const captured = acceleratorFromKeyEvent({ key: 'x', ...noMods });
    expect(captured).toEqual({ accelerator: 'X', key: 'x', mods: noMods });
  });

  it('captures modifier + key combos in a canonical order', () => {
    const captured = acceleratorFromKeyEvent({ key: 'c', shiftKey: true, ctrlKey: true, altKey: false, metaKey: false });
    expect(captured?.accelerator).toBe('Ctrl+Shift+C');
  });

  it('the captured accelerator round-trips through matchesAccelerator', () => {
    const mods: KeyModifiers = { shiftKey: true, ctrlKey: true, altKey: false, metaKey: false, tabKey: false };
    const captured = acceleratorFromKeyEvent({ key: 'c', ...mods })!;
    expect(matchesAccelerator(captured.accelerator, captured.key, captured.mods)).toBe(true);
  });

  it('captures Tab held as a modifier (simulating a caller that tracks it manually, since KeyboardEvent has no native tabKey flag)', () => {
    const captured = acceleratorFromKeyEvent({ key: '1', ...noMods, tabKey: true });
    expect(captured?.accelerator).toBe('Tab+1');
    expect(captured?.mods.tabKey).toBe(true);
    expect(matchesAccelerator(captured!.accelerator, captured!.key, captured!.mods)).toBe(true);
  });

  it('tabKey defaults to false when omitted (callers without manual Tab tracking)', () => {
    const captured = acceleratorFromKeyEvent({ key: 'x', shiftKey: false, ctrlKey: false, altKey: false, metaKey: false });
    expect(captured?.accelerator).toBe('X');
    expect(captured?.mods.tabKey).toBe(false);
  });

  it('preserves non-letter key tokens (e.g. arrow keys) as-is', () => {
    const captured = acceleratorFromKeyEvent({ key: 'ArrowLeft', ...noMods, altKey: true });
    expect(captured).toEqual({ accelerator: 'Alt+ArrowLeft', key: 'ArrowLeft', mods: { ...noMods, altKey: true } });
  });

  // Regression: on macOS, Option (Alt) is a dead-key modifier on the US
  // layout for most digit/letter/punctuation keys, so `KeyboardEvent.key`
  // reports the produced character ('¡', '™', etc.) rather than the
  // physical digit/letter the user pressed. `code` (when available) must
  // take priority so the captured accelerator is "Alt+1", not "Alt+¡".
  it('uses the physical code instead of a macOS Option dead-key character for digits', () => {
    const capturedOne = acceleratorFromKeyEvent({ key: '¡', code: 'Digit1', ...noMods, altKey: true });
    expect(capturedOne?.accelerator).toBe('Alt+1');
    expect(capturedOne?.key).toBe('1');

    const capturedTwo = acceleratorFromKeyEvent({ key: '™', code: 'Digit2', ...noMods, altKey: true });
    expect(capturedTwo?.accelerator).toBe('Alt+2');
    expect(capturedTwo?.key).toBe('2');
  });

  it('uses the physical code instead of a macOS Option dead-key character for letters', () => {
    // Option+C types 'ç' on the US mac layout.
    const captured = acceleratorFromKeyEvent({ key: 'ç', code: 'KeyC', ...noMods, altKey: true });
    expect(captured?.accelerator).toBe('Alt+C');
    expect(captured?.key).toBe('c');
  });

  it('falls back to key when code is absent or unmapped (e.g. non-DOM callers, arrow keys)', () => {
    const captured = acceleratorFromKeyEvent({ key: 'x', ...noMods, altKey: true });
    expect(captured?.accelerator).toBe('Alt+X');
  });

  it('an unmodified digit press produces the same result whether or not code is supplied', () => {
    const withCode = acceleratorFromKeyEvent({ key: '1', code: 'Digit1', ...noMods });
    const withoutCode = acceleratorFromKeyEvent({ key: '1', ...noMods });
    expect(withCode).toEqual(withoutCode);
  });
});
