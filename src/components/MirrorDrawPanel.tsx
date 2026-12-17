import React from 'react';

import { MirrorDrawMode, MirrorDrawFidelity, MirrorDrawStampOrientation, MirrorDrawSettings } from '../redux/types';
import { buttonA11yProps } from '../utils/a11y';
import { btnStyle, activeBtnStyle } from './panelButtonStyles';

// 'off' is deliberately excluded -- this panel only renders while a mode is
// already active (Editor.tsx gates it on `mirrorDraw.mode !== 'off'`), and
// the Toolbar's Mirror Draw icon is the on/off toggle, so there's never a
// moment where this selector needs to offer or display "Off" itself.
const MODE_OPTIONS: { value: MirrorDrawMode; label: string }[] = [
  { value: 'horizontal', label: 'Horizontal' },
  { value: 'vertical', label: 'Vertical' },
  { value: 'quadrant', label: 'Quadrant' },
  { value: 'kaleidoscope8', label: '8-way Kaleidoscope' },
];

const FIDELITY_OPTIONS: { value: MirrorDrawFidelity; label: string }[] = [
  { value: 'copy', label: 'Copy glyph' },
  { value: 'visualMirror', label: 'Visual mirror' },
];

const STAMP_ORIENTATION_OPTIONS: { value: MirrorDrawStampOrientation; label: string }[] = [
  { value: 'translate', label: 'Translate' },
  { value: 'flip', label: 'Flip orientation' },
];

const rowStyle: React.CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: '3px',
  marginBottom: '8px',
};

const groupStyle: React.CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  gap: '4px',
};

const labelStyle: React.CSSProperties = {
  fontSize: '10px',
  color: 'var(--panel-label-color)',
  fontWeight: 'bold',
};

interface MirrorDrawPanelProps {
  mirrorDraw: MirrorDrawSettings;
  onChange: (patch: Partial<MirrorDrawSettings>) => void;
}

function OptionRow<T extends string>({
  label, options, selected, onSelect, title,
}: {
  label: string;
  options: { value: T; label: string }[];
  selected: T;
  onSelect: (value: T) => void;
  title?: string;
}) {
  return (
    <div style={rowStyle} title={title}>
      <div style={labelStyle}>{label}</div>
      <div style={groupStyle}>
        {options.map((opt) => {
          const isSelected = opt.value === selected;
          return (
            <div
              key={opt.value}
              onClick={() => onSelect(opt.value)}
              style={isSelected ? activeBtnStyle : btnStyle}
              {...buttonA11yProps(() => onSelect(opt.value), { label: opt.label, pressed: isSelected })}
            >
              {opt.label}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Always-visible sidebar panel (under "Characters" in Editor.tsx's right
 *  column, since Mirror Draw is a global setting, not tool-specific) for
 *  configuring the Mirror Draw (kaleidoscope) global drawing mode. The
 *  Toolbar's Mirror Draw icon is just a quick on/off toggle; this panel is
 *  where mode/fidelity/stamp-orientation get fine-tuned. Purely
 *  presentational -- it never reads/writes Redux directly (Editor.tsx wires
 *  `onChange` to `Settings.applyMirrorDrawImmediate`), so it's easy to unit
 *  test and reuse. */
export default function MirrorDrawPanel({ mirrorDraw, onChange }: MirrorDrawPanelProps) {
  return (
    <div style={{ padding: '6px' }}>
      <OptionRow
        label="Split"
        options={MODE_OPTIONS}
        selected={mirrorDraw.mode}
        onSelect={(mode) => onChange({ mode })}
        title="Mirror the current drawing tool across the canvas"
      />
      <OptionRow
        label="Mirrored glyph"
        options={FIDELITY_OPTIONS}
        selected={mirrorDraw.fidelity}
        onSelect={(fidelity) => onChange({ fidelity })}
        title="Copy: mirrored cells use the exact same character. Visual mirror: use a visually-flipped character where one exists."
      />
      <OptionRow
        label="Brush/Lines/Boxes/Circles/Textures"
        options={STAMP_ORIENTATION_OPTIONS}
        selected={mirrorDraw.stampOrientation}
        onSelect={(stampOrientation) => onChange({ stampOrientation })}
        title="Translate: stamped shapes keep their orientation. Flip: stamped shapes are reoriented to match each mirrored position."
      />
    </div>
  );
}
