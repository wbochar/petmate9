import React, {
  Component,
  Fragment,
  FC,
  MouseEvent,
  useEffect,
  useRef,
  useState
} from 'react';
import { connect } from 'react-redux'

import Modal from '../components/Modal'
import { RootState, Rgb, PaletteName, EditBranch, vic20PaletteName, petPaletteName, ThemeMode, ShiftDrawingMode, EmulatorPaths, ConvertSettings, ConversionToolName, Img2PetsciiMatcherMode, Petmate9DitherMode } from '../redux/types'
import {
  Toolbar,
  defaultLinePresets,
  defaultBoxPresets,
  defaultTexturePresets,
  defaultCustomFadeSources,
  defaultFadeSourceToggles,
  buildGroupedBoxPresets,
  buildGroupedTexturePresets,
} from '../redux/toolbar'
import * as settings from '../redux/settings'
import { getBundledDefaultsSettingsPatch } from '../utils/bundledDefaults';

import * as selectors from '../redux/settingsSelectors'
// TODO ts need utils/index to be .ts
import * as utils from '../utils/palette'
import { vdcPalette } from '../utils/palette'

import {
  ColorPalette,
} from '../components/ColorPicker'
import { bindActionCreators } from 'redux';
import { electron } from '../utils/electronImports';
import {
  KEYBINDING_ACTIONS,
  KeybindingAction,
  getKeybindingAction,
  getDefaultAccelerator,
  buildDefaultKeybindings,
} from '../keybindings/registry';
import { matchesAccelerator, acceleratorFromKeyEvent } from '../keybindings/matchAccelerator';

import common from './ModalCommon.module.css'


interface PaletteOptionProps {
  onClick: (e: MouseEvent<HTMLElement>) => void;
  selected: boolean;
  label: string;
  colorPalette: Rgb[];
  totalBlocks: number;
  chipSize?: number;
}

const PaletteOption: FC<PaletteOptionProps> = (props: PaletteOptionProps) => {
  return (
    <div
      onClick={props.onClick}
      style={{
        cursor: 'pointer',
        backgroundColor: 'var(--secondary-bg-color)',

        marginTop: '4px',
        marginRight: '4px',
        padding: '4px',
        display: 'inline-flex',
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        borderStyle: 'solid',
        borderColor: props.selected ? 'var(--border-color)' : 'rgba(0,0,0,0)',
        borderWidth: '1px',
        fontSize:'small',
      }}>
      <div style={{width: '80px'}}>{props.label}</div>
      <ColorPalette totalBlocks={props.totalBlocks} colorPalette={props.colorPalette} chipSize={props.chipSize} />
    </div>
  )
}

interface PetColorPaletteSelectorProps {
  petcolorPalette: Rgb[];
  selectedPetColorPaletteName: petPaletteName;
  setPetSelectedColorPaletteName: (args: { branch: EditBranch, name: petPaletteName}) => void;
};

interface Vic20ColorPaletteSelectorProps {
  vic20colorPalette: Rgb[];
  selectedVic20ColorPaletteName: vic20PaletteName;
  setVic20SelectedColorPaletteName: (args: { branch: EditBranch, name: vic20PaletteName}) => void;
};

interface ColorPaletteSelectorProps {
  colorPalette: Rgb[];
  selectedColorPaletteName: PaletteName;
  setSelectedColorPaletteName: (args: { branch: EditBranch, name: PaletteName}) => void;

};

class ColorPaletteSelector extends Component<ColorPaletteSelectorProps> {
  handleClick = (_e: MouseEvent<Element>, name: PaletteName) => {
    this.props.setSelectedColorPaletteName({
      branch: 'editing',
      name
    })
  }

  render () {
    const opts: PaletteName[] = [
      'petmate',
      'colodore',
      'pepto',
      'vice',
    ]

    const { selectedColorPaletteName } = this.props

    return (
      <Fragment>
        <div className={common.colLabel}>C64 Color Palette</div>
        {opts.map(desc => {
          return (
            <PaletteOption
              key={desc}
              label={desc}
              selected={selectedColorPaletteName === desc}
              colorPalette={utils.colorPalettes[desc]}
              onClick={(e: MouseEvent<Element>) => this.handleClick(e, desc)}
              totalBlocks={16}
              chipSize={12}
            />
          )
        })}

</Fragment>

    )
  }
}


class PetColorPaletteSelector extends Component<PetColorPaletteSelectorProps> {
  handleClick = (_e: MouseEvent<Element>, name: petPaletteName) => {
    this.props.setPetSelectedColorPaletteName({
      branch: 'editing',
      name
    })
  }

  render () {


    const petopts: petPaletteName[] = [
      'petwhite',
      'petgreen',
      'petamber'


    ]


    const { selectedPetColorPaletteName } = this.props

    return (
      <Fragment>
        <div className={common.colLabel}>Pet Default Color</div>
        {petopts.map(desc => {
  return (
    <PaletteOption
      key={desc}
      label={desc}
      selected={selectedPetColorPaletteName === desc}
      colorPalette={utils.petColorPalettes[desc]}
      onClick={(e: MouseEvent<Element>) => this.handleClick(e, desc)}
      totalBlocks={2}
      chipSize={12}
   />
  )
})}
</Fragment>

    )
  }
}



class Vic20ColorPaletteSelector extends Component<Vic20ColorPaletteSelectorProps> {
  handleClick = (_e: MouseEvent<Element>, name: vic20PaletteName) => {
    this.props.setVic20SelectedColorPaletteName({
      branch: 'editing',
      name
    })
  }

  render () {


    const vic20opts: vic20PaletteName[] = [
      'vic20ntsc',
      'vic20pal',
    ]


    const { selectedVic20ColorPaletteName } = this.props

    return (
      <Fragment>
        <div className={common.colLabel}>Vic20 Color Palette</div>
        {vic20opts.map(desc => {
  return (
    <PaletteOption
      key={desc}
      label={desc}
      selected={selectedVic20ColorPaletteName === desc}
      colorPalette={utils.vic20ColorPalettes[desc]}
      onClick={(e: MouseEvent<Element>) => this.handleClick(e, desc)}
      totalBlocks={16}
      chipSize={12}
    />
  )
})}
</Fragment>

    )
  }
}

type SettingsTab = 'program' | 'ui' | 'colors' | 'emulation' | 'convert' | 'keybinds';

/** Group the registry's flat action list by category, preserving the
 *  declaration order of both categories and actions within each category. */
function groupKeybindingActionsByCategory(): [string, KeybindingAction[]][] {
  const order: string[] = [];
  const byCategory = new Map<string, KeybindingAction[]>();
  for (const action of KEYBINDING_ACTIONS) {
    if (!byCategory.has(action.category)) {
      order.push(action.category);
      byCategory.set(action.category, []);
    }
    byCategory.get(action.category)!.push(action);
  }
  return order.map(category => [category, byCategory.get(category)!]);
}
const KEYBINDING_CATEGORIES = groupKeybindingActionsByCategory();

/** Greedily distribute whole categories between two columns, always adding
 *  the next category to whichever column currently has fewer rows (header +
 *  one row per action). This keeps both columns roughly balanced in height
 *  without ever splitting a category's rows across columns. Using explicit
 *  columns (rather than CSS `column-count`) avoids the browser silently
 *  adding extra columns — and a horizontal scrollbar — when content doesn't
 *  fit a height constraint. */
function splitCategoriesIntoColumns(
  categories: [string, KeybindingAction[]][]
): [[string, KeybindingAction[]][], [string, KeybindingAction[]][]] {
  const left: [string, KeybindingAction[]][] = [];
  const right: [string, KeybindingAction[]][] = [];
  let leftRows = 0;
  let rightRows = 0;
  for (const entry of categories) {
    const rows = entry[1].length + 1; // +1 accounts for the category header
    if (leftRows <= rightRows) {
      left.push(entry);
      leftRows += rows;
    } else {
      right.push(entry);
      rightRows += rows;
    }
  }
  return [left, right];
}
const KEYBINDING_COLUMNS = splitCategoriesIntoColumns(KEYBINDING_CATEGORIES);

const EMULATOR_LABELS: { key: keyof EmulatorPaths; label: string }[] = [
  { key: 'c64',     label: 'C64 Emulator (x64sc)' },
  { key: 'c128',    label: 'C128 Emulator (x128)' },
  { key: 'c16',     label: 'C16/Plus4 Emulator (xplus4)' },
  { key: 'pet4032', label: 'PET 4032 Emulator (xpet)' },
  { key: 'pet8032', label: 'PET 8032 Emulator (xpet -model 8032)' },
  { key: 'vic20',   label: 'VIC-20 Emulator (xvic)' },
];

interface SettingsStateProps {
  showSettings: boolean;
  palette0: number[];
  palette1: number[];
  palette2: number[];
  colorPalette: Rgb[];
  vic20colorPalette: Rgb[];
  petcolorPalette: Rgb[];
  selectedColorPaletteName: PaletteName;
  selectedVic20ColorPaletteName: vic20PaletteName;
  selectedPetColorPaletteName: petPaletteName;
  integerScale: boolean;
  ultimateAddress: string;
  showColorNumbers: boolean;
  showFrameDimensions: boolean;
  showFrameNumbers: boolean;
  charPanelBgMode: 'document' | 'global';
  themeMode: ThemeMode;
  shiftDrawingMode: ShiftDrawingMode;
  emulatorPaths: EmulatorPaths;
  ultimatePresets: string[];
  scrollZoomSensitivity: number;
  pinchZoomSensitivity: number;
  defaultZoomLevel: number;
  defaultBorderOn: boolean;
  vdcBlinkIntervalMs: number;
  convertSettings: ConvertSettings;
  keybindings: Record<string, string>;
};

interface SettingsDispatchProps {
  Settings: settings.PropsFromDispatch;
  Toolbar: any;  // TODO ts
}

function SettingsInner(props: SettingsStateProps & SettingsDispatchProps) {
  const [activeTab, setActiveTab] = useState<SettingsTab>('program');
  const ultimateAddressInputRef = useRef<HTMLInputElement>(null);
  // Action id currently in "press a key to assign..." capture mode, or null.
  const [capturingId, setCapturingId] = useState<string | null>(null);

  // Exit capture mode if the dialog is closed (Cancel/OK) while capturing.
  useEffect(() => {
    if (!props.showSettings) setCapturingId(null);
  }, [props.showSettings]);

  // Tracks whether Tab is currently held *during capture*, so pressing
  // "Tab+1" can be recorded as such. Unlike Shift/Ctrl/Alt/Meta, the DOM's
  // native `KeyboardEvent` has no built-in "is Tab held" flag (it's not a
  // real modifier key as far as the browser is concerned), so it has to be
  // tracked manually from Tab's own keydown/keyup here -- mirroring how
  // `state.toolbar.tabKey` is tracked globally during normal app use (see
  // toolbar.ts's keyDown/keyUp), which doesn't update while this modal is
  // open (its keyDown thunk returns early for every key but Escape while a
  // modal is open, before reaching the modifier-tracking code).
  const tabHeldRef = useRef(false);

  // While capturing, intercept the very next keydown (capture phase, with
  // stopPropagation) so it never reaches the global tool-shortcut handler
  // in App.tsx, then turn it into an accelerator string and assign it.
  useEffect(() => {
    if (!capturingId) return;
    tabHeldRef.current = false;
    const handleCaptureKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Tab') tabHeldRef.current = false;
    };
    const handleCaptureKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat) return;
      if (e.key === 'Escape' && !e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey) {
        setCapturingId(null);
        return;
      }
      if (e.key === 'Tab') {
        tabHeldRef.current = true;
        return; // standalone modifier so far -- keep waiting for a real key
      }
      // Explicit property access (not `{...e}`): `KeyboardEvent`'s fields
      // are defined on its prototype, not as the instance's own enumerable
      // properties, so object-spreading `e` silently drops all of them.
      const captured = acceleratorFromKeyEvent({
        key: e.key,
        code: e.code,
        shiftKey: e.shiftKey,
        ctrlKey: e.ctrlKey,
        altKey: e.altKey,
        metaKey: e.metaKey,
        tabKey: tabHeldRef.current,
      });
      if (!captured) return; // only a modifier key so far -- keep waiting
      const action = getKeybindingAction(capturingId);
      if (!action) {
        setCapturingId(null);
        return;
      }
      const conflict = KEYBINDING_ACTIONS.find(a =>
        a.id !== capturingId &&
        matchesAccelerator(props.keybindings[a.id], captured.key, captured.mods)
      );
      if (conflict) {
        const reassign = window.confirm(
          `"${captured.accelerator}" is already assigned to "${conflict.label}".\n\nReassign it to "${action.label}" instead? "${conflict.label}" will be left unbound.`
        );
        if (!reassign) return; // keep capturing; let the user try another key
      }
      const next = { ...props.keybindings, [capturingId]: captured.accelerator };
      if (conflict) {
        next[conflict.id] = '';
      }
      props.Settings.setKeybindings({ branch: 'editing', keybindings: next });
      setCapturingId(null);
    };
    document.addEventListener('keydown', handleCaptureKeyDown, true);
    document.addEventListener('keyup', handleCaptureKeyUp, true);
    return () => {
      document.removeEventListener('keydown', handleCaptureKeyDown, true);
      document.removeEventListener('keyup', handleCaptureKeyUp, true);
    };
  }, [capturingId, props.keybindings, props.Settings]);

  const handleResetKeybind = (action: KeybindingAction) => {
    props.Settings.setKeybindings({
      branch: 'editing',
      keybindings: { ...props.keybindings, [action.id]: getDefaultAccelerator(action) },
    });
  };

  const handleResetAllKeybinds = () => {
    if (!window.confirm('Reset all keyboard shortcuts to their defaults?')) return;
    props.Settings.setKeybindings({ branch: 'editing', keybindings: buildDefaultKeybindings() });
  };

  const normalizeActiveUltimateAddress = () => {
    const currentAddress = props.ultimateAddress;
    const normalizedAddress = settings.normalizeUltimateUrl(currentAddress);
    if (normalizedAddress !== currentAddress) {
      props.Settings.setUltimateAddress({ branch: 'editing', address: normalizedAddress });
    }
    return normalizedAddress;
  };

  const handleTestUltimateAddress = () => {
    const addr = normalizeActiveUltimateAddress();
    if (!addr) { alert('Enter an Ultimate address first.'); return; }
    const TEST_TIMEOUT_MS = 2500;
    const http = window.require('http');
    let url: URL;
    try {
      url = new URL(addr);
    } catch {
      alert(`Invalid URL: ${addr}`);
      return;
    }
    if (url.protocol !== 'http:') {
      alert('Ultimate REST API only supports http://.');
      return;
    }
    const req = http.request(
      {
        hostname: url.hostname,
        port: url.port || 80,
        path: '/v1/version',
        method: 'GET',
      },
      (res: any) => {
        res.setEncoding('utf8');
        let body = '';
        res.on('data', (chunk: string) => { body += chunk; });
        res.on('end', () => {
          try {
            const info = JSON.parse(body);
            alert(`Connected!\nUltimate REST API v${info.version}`);
          } catch {
            alert(`Connected! (HTTP ${res.statusCode})`);
          }
        });
      }
    );
    req.setTimeout(TEST_TIMEOUT_MS, () => {
      req.destroy(new Error(`request timed out after ${TEST_TIMEOUT_MS}ms`));
    });
    req.on('error', (err: any) => alert(`Connection failed: ${err.message}`));
    req.end();
  };

  const handleOK = () => {
    normalizeActiveUltimateAddress();
    props.Toolbar.setShowSettings(false);
    props.Settings.saveEdits();
  };

  const handleCancel = () => {
    props.Toolbar.setShowSettings(false);
    props.Settings.cancelEdits();
  };

  const handleThemeMode = (e: any) => {
    props.Settings.setThemeMode({ branch: 'editing', mode: e.target.value as ThemeMode });
  };

  const handleShowColorNumbers = (e: any) => {
    props.Settings.setShowColorNumbers({ branch: 'editing', show: e.target.checked });
  };

  const handleShowFrameDimensions = (e: any) => {
    props.Settings.setShowFrameDimensions({ branch: 'editing', show: e.target.checked });
  };

  const handleShowFrameNumbers = (e: any) => {
    props.Settings.setShowFrameNumbers({ branch: 'editing', show: e.target.checked });
  };

  const handleCharPanelBgMode = (e: any) => {
    props.Settings.setCharPanelBgMode({ branch: 'editing', mode: e.target.value as 'document' | 'global' });
  };

  const handleShiftDrawingMode = (e: any) => {
    props.Settings.setShiftDrawingMode({ branch: 'editing', mode: e.target.value as ShiftDrawingMode });
  };

  const handleScrollZoomSensitivity = (e: any) => {
    props.Settings.setScrollZoomSensitivity({ branch: 'editing', value: Number(e.target.value) });
  };

  const handlePinchZoomSensitivity = (e: any) => {
    props.Settings.setPinchZoomSensitivity({ branch: 'editing', value: Number(e.target.value) });
  };
  const handleDefaultZoomLevel = (e: any) => {
    props.Settings.setDefaultZoomLevel({ branch: 'editing', value: Number(e.target.value) });
  };
  const handleDefaultBorderOn = (e: any) => {
    props.Settings.setDefaultBorderOn({ branch: 'editing', value: e.target.checked });
  };
  const handleVdcBlinkInterval = (e: any) => {
    props.Settings.setVdcBlinkIntervalMs({ branch: 'editing', value: Number(e.target.value) });
  };

  const getRestorePresetDefaults = () => {
    const bundled = getBundledDefaultsSettingsPatch();
    const linePresets = bundled?.linePresets
      ? bundled.linePresets.map((p) => ({ ...p, chars: [...p.chars] }))
      : defaultLinePresets.map((p) => ({ ...p, chars: [...p.chars] }));
    const boxPresetsByGroup = bundled?.boxPresetsByGroup
      ? { ...buildGroupedBoxPresets(defaultBoxPresets), ...bundled.boxPresetsByGroup }
      : buildGroupedBoxPresets(defaultBoxPresets);
    const texturePresetsByGroup = bundled?.texturePresetsByGroup
      ? { ...buildGroupedTexturePresets(defaultTexturePresets), ...bundled.texturePresetsByGroup }
      : buildGroupedTexturePresets(defaultTexturePresets);
    return {
      linePresets,
      boxPresetsByGroup,
      texturePresetsByGroup,
    };
  };

  const handleUltimateAddress = (e: any) => {
    props.Settings.setUltimateAddress({ branch: 'editing', address: e.target.value });
  };

  const handleSelectUltimatePreset = (address: string) => {
    props.Settings.setUltimateAddress({ branch: 'editing', address });
    setTimeout(() => ultimateAddressInputRef.current?.focus(), 0);
  };

  const handleAddUltimatePreset = () => {
    const address = normalizeActiveUltimateAddress();
    if (!address) {
      alert('Enter an Ultimate address first.');
      return;
    }
    if (props.ultimatePresets.includes(address)) return;
    props.Settings.setUltimatePresets({
      branch: 'editing',
      presets: settings.normalizeUltimatePresets([...props.ultimatePresets, address]),
    });
  };

  const handleRemoveUltimatePreset = (address: string) => {
    const nextPresets = props.ultimatePresets.filter((p) => p !== address);
    props.Settings.setUltimatePresets({ branch: 'editing', presets: nextPresets });
    // If we just removed the active address, switch to the first remaining one
    if (props.ultimateAddress === address) {
      props.Settings.setUltimateAddress({
        branch: 'editing',
        address: nextPresets[0] || '',
      });
    }
  };

  const handleEmulatorPath = (platform: keyof EmulatorPaths, value: string) => {
    props.Settings.setEmulatorPath({ branch: 'editing', platform, path: value });
  };

  const browseForEmulator = async (platform: keyof EmulatorPaths) => {
    const result = await electron.remote.dialog.showOpenDialog({
      title: `Select ${platform} emulator binary`,
      properties: ['openFile'],
    });
    if (!result.canceled && result.filePaths.length > 0) {
      handleEmulatorPath(platform, result.filePaths[0]);
    }
  };

  const renderKeybindCategory = (category: string, actions: KeybindingAction[]) => (
    <div key={category} style={{ marginBottom: '10px' }}>
      <div className={common.colLabel} style={{ marginTop: 0 }}>{category}</div>
      <div className={common.presetList} style={{ maxHeight: 'none' }}>
        {actions.map(action => {
          const current = props.keybindings[action.id] ?? '';
          const isDefault = current === getDefaultAccelerator(action);
          const isCapturing = capturingId === action.id;
          return (
            <div key={action.id} className={common.presetRow} style={{ cursor: 'default' }}>
              <span className={common.presetAddr} title={action.context}>{action.label}</span>
              <span style={{
                fontSize: '11px',
                color: isCapturing ? 'var(--button-primary-bg)' : 'var(--subtle-text-color)',
                minWidth: '70px',
                textAlign: 'right',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}>
                {isCapturing ? 'Press key…' : (current || '(none)')}
              </span>
              {!isDefault && !isCapturing && (
                <button
                  className={common.presetDelete}
                  title={`Reset to default (${getDefaultAccelerator(action) || 'none'})`}
                  onClick={() => handleResetKeybind(action)}
                >↺</button>
              )}
              <button
                className='secondary'
                style={{ fontSize: '11px', padding: '2px 6px', minWidth: 'auto', margin: 0, whiteSpace: 'nowrap' }}
                onClick={() => setCapturingId(isCapturing ? null : action.id)}
              >
                {isCapturing ? 'Cancel' : 'Change…'}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );

  const tabClass = (tab: SettingsTab) =>
    `${common.tab} ${activeTab === tab ? common.tabActive : ''}`;

  const { colorPalette, vic20colorPalette, petcolorPalette,
          selectedColorPaletteName, selectedVic20ColorPaletteName,
          selectedPetColorPaletteName } = props;

  return (
    <div>
      <Modal showModal={props.showSettings} contentStyle={{ width: '720px' }}>
        <div className={common.container} style={{ overflowY: 'auto' }}>
          <div className={common.title}>Preferences</div>

          <div className={common.tabBar}>
            <div className={tabClass('program')} onClick={() => setActiveTab('program')}>Program</div>
            <div className={tabClass('ui')} onClick={() => setActiveTab('ui')}>UI</div>
            <div className={tabClass('colors')} onClick={() => setActiveTab('colors')}>Colors</div>
            <div className={tabClass('emulation')} onClick={() => setActiveTab('emulation')}>Emulation</div>
            <div className={tabClass('convert')} onClick={() => setActiveTab('convert')}>Convert</div>
            <div className={tabClass('keybinds')} onClick={() => setActiveTab('keybinds')}>Keybinds</div>
          </div>

          <div className={common.tabContent}>
            {/* ── Program tab ── */}
            {activeTab === 'program' && (
              <Fragment>
                <div className={common.colLabel}>Appearance</div>
                <div className={common.inlineField}>
                  <span className={common.fieldLabel}>Theme</span>
                  <select
                    className={common.select}
                    value={props.themeMode}
                    onChange={handleThemeMode}
                  >
                    <option value="system">System Default</option>
                    <option value="dark">Dark</option>
                    <option value="light">Light</option>
                  </select>
                </div>

                <div className={common.colLabel}>Zoom</div>
                <div className={common.inlineField}>
                  <span className={common.fieldLabel} style={{ minWidth: '120px' }}>Scroll Sensitivity</span>
                  <input
                    type="range"
                    min={1}
                    max={10}
                    step={1}
                    value={props.scrollZoomSensitivity}
                    onChange={handleScrollZoomSensitivity}
                    style={{ flex: 1 }}
                  />
                  <span className={common.unit}>{props.scrollZoomSensitivity}</span>
                </div>
                <div className={common.inlineField}>
                  <span className={common.fieldLabel} style={{ minWidth: '120px' }}>Pinch Sensitivity</span>
                  <input
                    type="range"
                    min={1}
                    max={10}
                    step={1}
                    value={props.pinchZoomSensitivity}
                    onChange={handlePinchZoomSensitivity}
                    style={{ flex: 1 }}
                  />
                  <span className={common.unit}>{props.pinchZoomSensitivity}</span>
                </div>

                <div style={{ marginTop: '14px' }}>
                  <button className='secondary' onClick={() => {
                    props.Settings.setThemeMode({ branch: 'editing', mode: settings.defaultSettings.themeMode });
                    props.Settings.setScrollZoomSensitivity({ branch: 'editing', value: settings.defaultSettings.scrollZoomSensitivity });
                    props.Settings.setPinchZoomSensitivity({ branch: 'editing', value: settings.defaultSettings.pinchZoomSensitivity });
                  }}>Reset to Defaults</button>
                </div>
              </Fragment>
            )}

            {/* ── UI tab ── */}
            {activeTab === 'ui' && (
              <Fragment>
                <div className={common.colLabel}>Colors Panel</div>
                <label className={common.check}>
                  Show color numbers on picker chips
                  <input
                    type="checkbox"
                    checked={props.showColorNumbers}
                    onChange={handleShowColorNumbers}
                  />
                  <span className={common.checkMark}></span>
                </label>

                <div className={common.colLabel}>Frame Tabs</div>
                <label className={common.check}>
                  Show frame dimensions on frame tabs
                  <input
                    type="checkbox"
                    checked={props.showFrameDimensions}
                    onChange={handleShowFrameDimensions}
                  />
                  <span className={common.checkMark}></span>
                </label>
                <label className={common.check}>
                  Show frame number on frame tabs
                  <input
                    type="checkbox"
                    checked={props.showFrameNumbers}
                    onChange={handleShowFrameNumbers}
                  />
                  <span className={common.checkMark}></span>
                </label>

                <div className={common.colLabel}>Characters Panel</div>
                <div className={common.inlineField}>
                  <span className={common.fieldLabel} style={{ minWidth: '100px' }}>Background</span>
                  <select
                    className={common.select}
                    value={props.charPanelBgMode}
                    onChange={handleCharPanelBgMode}
                  >
                    <option value="document">Document Background</option>
                    <option value="global">Panel Background</option>
                  </select>
                </div>
                <div className={common.inlineField}>
                  <span className={common.fieldLabel} style={{ minWidth: '100px' }}>VDC Blink (ms)</span>
                  <input
                    type="range"
                    min={80}
                    max={1200}
                    step={20}
                    value={props.vdcBlinkIntervalMs}
                    onChange={handleVdcBlinkInterval}
                    style={{ flex: 1 }}
                  />
                  <span className={common.unit}>{props.vdcBlinkIntervalMs}</span>
                </div>

                <div className={common.colLabel} style={{ marginTop: '10px' }}>Drawing</div>
                <div style={{ fontSize: '11px', color: 'var(--subtle-text-color)', marginBottom: '6px', lineHeight: '1.4' }}>
                  Controls how the SHIFT modifier affects the pen, colorize,
                  character-only, reverse, and fade/lighten tools.  SHIFT+right-click
                  uses the line-draw mode to erase (and SHIFT+CTRL+right-click to clear to transparent).
                </div>
                <label className={common.radio}>
                  <strong>Axis Lock</strong> — shift constrains a drag to a single axis
                  <input
                    type="radio"
                    name="shiftDrawingMode"
                    value="axisLock"
                    checked={props.shiftDrawingMode === 'axisLock'}
                    onChange={handleShiftDrawingMode}
                  />
                  <span className={common.radioMark}></span>
                </label>
                <label className={common.radio}>
                  <strong>Link Line Draw</strong> — shift+click anchors, subsequent shift+clicks draw connected lines until SHIFT is released
                  <input
                    type="radio"
                    name="shiftDrawingMode"
                    value="linkLine"
                    checked={props.shiftDrawingMode === 'linkLine'}
                    onChange={handleShiftDrawingMode}
                  />
                  <span className={common.radioMark}></span>
                </label>

                <div className={common.colLabel} style={{ marginTop: '10px' }}>New Screen Defaults</div>
                <div className={common.inlineField}>
                  <span className={common.fieldLabel} style={{ minWidth: '120px' }}>Zoom</span>
                  <input
                    type="range"
                    min={1}
                    max={8}
                    step={1}
                    value={props.defaultZoomLevel}
                    onChange={handleDefaultZoomLevel}
                    style={{ flex: 1 }}
                  />
                  <span className={common.unit}>x{props.defaultZoomLevel}</span>
                </div>
                <label className={common.check}>
                  Border on by default for new screens
                  <input
                    type="checkbox"
                    checked={props.defaultBorderOn}
                    onChange={handleDefaultBorderOn}
                  />
                  <span className={common.checkMark}></span>
                </label>

                <div className={common.colLabel} style={{ marginTop: '10px' }}>Tool Presets</div>
                <div style={{ fontSize: '11px', color: 'var(--subtle-text-color)', marginBottom: '8px', lineHeight: '1.4' }}>
                  Tool presets are automatically saved whenever you add, edit, remove, or reorder them.
                  Use the buttons below to restore the built-in defaults for each tool.
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                  <button className='secondary' onClick={() => {
                    if (confirm('Reset Separator presets to defaults?')) {
                      const defaults = getRestorePresetDefaults();
                      props.Settings.persistLinePresets(defaults.linePresets);
                      props.Toolbar.setSelectedLinePresetIndex(0);
                    }
                  }}>Separators</button>
                  <button className='secondary' onClick={() => {
                    if (confirm('Reset Box presets to defaults?')) {
                      const defaults = getRestorePresetDefaults();
                      props.Settings.persistBoxPresetsByGroup(defaults.boxPresetsByGroup);
                      props.Toolbar.setSelectedBoxPresetIndex(0);
                    }
                  }}>Boxes</button>
                  <button className='secondary' onClick={() => {
                    if (confirm('Reset Texture presets to defaults?')) {
                      const defaults = getRestorePresetDefaults();
                      props.Settings.persistTexturePresetsByGroup(defaults.texturePresetsByGroup);
                      props.Toolbar.setSelectedTexturePresetIndex(0);
                    }
                  }}>Textures</button>
                  <button className='secondary' onClick={() => {
                    if (confirm('Reset Fade/Lighten presets to defaults?')) {
                      // Reset all groups to defaults
                      const { buildGroupedFadeSources, buildGroupedFadeToggles } = require('../redux/toolbar');
                      const srcMap = buildGroupedFadeSources();
                      const tglMap = buildGroupedFadeToggles();
                      for (const g of Object.keys(srcMap)) {
                        props.Settings.setCustomFadeSourcesForGroup(g, srcMap[g]);
                        props.Settings.setFadeSourceTogglesForGroup(g, tglMap[g]);
                      }
                      // Persist only the fade-related keys -- saveEdits() would
                      // also commit any other unrelated, still-pending edits
                      // made elsewhere in this dialog (breaking Cancel for them).
                      props.Settings.persistEditingKeys(['customFadeSourcesByGroup', 'fadeSourceTogglesByGroup']);
                    }
                  }}>Fade/Lighten</button>
                </div>

                <div style={{ marginTop: '14px' }}>
                  <button className='secondary' onClick={() => {
                    if (!confirm('Reset all UI settings and tool presets to defaults?')) return;
                    const defaults = getRestorePresetDefaults();
                    props.Settings.setShowColorNumbers({ branch: 'editing', show: settings.defaultSettings.showColorNumbers });
                    props.Settings.setShowFrameDimensions({ branch: 'editing', show: settings.defaultSettings.showFrameDimensions });
                    props.Settings.setShowFrameNumbers({ branch: 'editing', show: settings.defaultSettings.showFrameNumbers });
                    props.Settings.setCharPanelBgMode({ branch: 'editing', mode: settings.defaultSettings.charPanelBgMode });
                    props.Settings.setShiftDrawingMode({ branch: 'editing', mode: settings.defaultSettings.shiftDrawingMode });
                    props.Settings.setDefaultZoomLevel({ branch: 'editing', value: settings.defaultSettings.defaultZoomLevel });
                    props.Settings.setDefaultBorderOn({ branch: 'editing', value: settings.defaultSettings.defaultBorderOn });
                    props.Settings.setVdcBlinkIntervalMs({ branch: 'editing', value: settings.defaultSettings.vdcBlinkIntervalMs });
                    props.Settings.persistLinePresets(defaults.linePresets);
                    props.Toolbar.setSelectedLinePresetIndex(0);
                    props.Settings.persistBoxPresetsByGroup(defaults.boxPresetsByGroup);
                    props.Toolbar.setSelectedBoxPresetIndex(0);
                    props.Settings.persistTexturePresetsByGroup(defaults.texturePresetsByGroup);
                    props.Toolbar.setSelectedTexturePresetIndex(0);
                    const { buildGroupedFadeSources: bfs2, buildGroupedFadeToggles: bft2 } = require('../redux/toolbar');
                    const srcMap2 = bfs2();
                    const tglMap2 = bft2();
                    for (const g2 of Object.keys(srcMap2)) {
                      props.Settings.setCustomFadeSourcesForGroup(g2, srcMap2[g2]);
                      props.Settings.setFadeSourceTogglesForGroup(g2, tglMap2[g2]);
                    }
                    // Persist only the keys this button actually resets --
                    // saveEdits() would also commit any other unrelated,
                    // still-pending edits made elsewhere in this dialog
                    // (breaking Cancel for them).
                    props.Settings.persistEditingKeys([
                      'showColorNumbers', 'showFrameDimensions', 'showFrameNumbers', 'charPanelBgMode', 'shiftDrawingMode',
                      'defaultZoomLevel', 'defaultBorderOn', 'vdcBlinkIntervalMs',
                      'customFadeSourcesByGroup', 'fadeSourceTogglesByGroup',
                    ]);
                  }}>Reset All to Defaults</button>
                </div>
              </Fragment>
            )}

            {/* ── Colors tab ── */}
            {activeTab === 'colors' && (
              <Fragment>
                <ColorPaletteSelector
                  colorPalette={colorPalette}
                  selectedColorPaletteName={selectedColorPaletteName}
                  setSelectedColorPaletteName={props.Settings.setSelectedColorPaletteName}
                />
                <Vic20ColorPaletteSelector
                  vic20colorPalette={vic20colorPalette}
                  selectedVic20ColorPaletteName={selectedVic20ColorPaletteName}
                  setVic20SelectedColorPaletteName={props.Settings.setVic20SelectedColorPaletteName}
                />
                <PetColorPaletteSelector
                  petcolorPalette={petcolorPalette}
                  selectedPetColorPaletteName={selectedPetColorPaletteName}
                  setPetSelectedColorPaletteName={props.Settings.setPetSelectedColorPaletteName}
                />
                <div className={common.colLabel}>C128 VDC Colors (RGBI &mdash; fixed)</div>
                <div style={{
                  cursor: 'default',
                  backgroundColor: 'var(--secondary-bg-color)',
                  marginTop: '4px',
                  marginRight: '4px',
                  padding: '4px',
                  display: 'inline-flex',
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  borderStyle: 'solid',
                  borderColor: 'rgba(0,0,0,0)',
                  borderWidth: '1px',
                  fontSize: 'small',
                }}>
                  <div style={{ width: '80px' }}>VDC RGBI</div>
                  <ColorPalette totalBlocks={16} colorPalette={vdcPalette} chipSize={12} />
                </div>
                <div style={{ fontSize: '10px', color: 'var(--subtle-text-color)', marginTop: '4px' }}>
                  The C128 VDC uses a fixed RGBI palette and cannot be changed.
                </div>
                <div style={{ marginTop: '14px' }}>
                  <button className='secondary' onClick={() => {
                    props.Settings.setSelectedColorPaletteName({ branch: 'editing', name: settings.defaultSettings.selectedColorPalette });
                    props.Settings.setVic20SelectedColorPaletteName({ branch: 'editing', name: settings.defaultSettings.selectedVic20ColorPalette });
                    props.Settings.setPetSelectedColorPaletteName({ branch: 'editing', name: settings.defaultSettings.selectedPetColorPalette });
                  }}>Reset to Defaults</button>
                </div>
              </Fragment>
            )}

            {/* ── Convert tab ── */}
            {activeTab === 'convert' && (
              <Fragment>
                <div className={common.colLabel}>Conversion Tool</div>
                <div className={common.inlineField}>
                  <span className={common.fieldLabel} style={{ minWidth: '100px' }}>Tool</span>
                  <select
                    className={common.select}
                    value={props.convertSettings.selectedTool}
                    onChange={(e) => props.Settings.setConvertSettings({
                      branch: 'editing',
                      settings: { selectedTool: e.target.value as ConversionToolName }
                    })}
                  >
                    <option value="petsciiator">Petsciiator</option>
                    <option value="img2petscii">img2petscii</option>
                    <option value="petmate9">Pet9scii Converter</option>
                  </select>
                </div>

                <div className={common.colLabel}>Background Color</div>
                <label className={common.check}>
                  Use current document background color
                  <input
                    type="checkbox"
                    checked={props.convertSettings.forceBackgroundColor}
                    onChange={(e) => props.Settings.setConvertSettings({
                      branch: 'editing',
                      settings: { forceBackgroundColor: e.target.checked }
                    })}
                  />
                  <span className={common.checkMark}></span>
                </label>
                <div style={{ fontSize: '10px', color: 'var(--subtle-text-color)', marginBottom: '4px' }}>
                  When off, the converter picks the best background color from the image.
                </div>

                {props.convertSettings.selectedTool === 'petsciiator' && (
                  <Fragment>
                    <div className={common.colLabel}>Petsciiator Settings</div>
                    <div style={{ fontSize: '11px', color: 'var(--subtle-text-color)', marginBottom: '6px', lineHeight: '1.4' }}>
                      By EgonOlsen71 (used with permission). Fast feature-vector character matching with optional Floyd-Steinberg dithering.
                    </div>
                    <label className={common.check}>
                      Enable dithering (Floyd-Steinberg)
                      <input
                        type="checkbox"
                        checked={props.convertSettings.petsciiator.dithering}
                        onChange={(e) => props.Settings.setConvertSettings({
                          branch: 'editing',
                          settings: { petsciiator: { ...props.convertSettings.petsciiator, dithering: e.target.checked } }
                        })}
                      />
                      <span className={common.checkMark}></span>
                    </label>
                  </Fragment>
                )}

                {props.convertSettings.selectedTool === 'img2petscii' && (
                  <Fragment>
                    <div className={common.colLabel}>img2petscii Settings</div>
                    <div style={{ fontSize: '11px', color: 'var(--subtle-text-color)', marginBottom: '6px', lineHeight: '1.4' }}>
                      By Michel de Bree (used with permission). Pixel-by-pixel tile matching — slower but more accurate than feature vectors.
                    </div>
                    <div className={common.inlineField}>
                      <span className={common.fieldLabel} style={{ minWidth: '100px' }}>Matcher</span>
                      <select
                        className={common.select}
                        value={props.convertSettings.img2petscii.matcherMode}
                        onChange={(e) => props.Settings.setConvertSettings({
                          branch: 'editing',
                          settings: { img2petscii: { ...props.convertSettings.img2petscii, matcherMode: e.target.value as Img2PetsciiMatcherMode } }
                        })}
                      >
                        <option value="slow">Slow (best quality)</option>
                        <option value="fast">Fast</option>
                      </select>
                    </div>
                    <label className={common.check}>
                      Mono mode
                      <input
                        type="checkbox"
                        checked={props.convertSettings.img2petscii.monoMode}
                        onChange={(e) => props.Settings.setConvertSettings({
                          branch: 'editing',
                          settings: { img2petscii: { ...props.convertSettings.img2petscii, monoMode: e.target.checked } }
                        })}
                      />
                      <span className={common.checkMark}></span>
                    </label>
                    {props.convertSettings.img2petscii.monoMode && (
                      <div className={common.inlineField}>
                        <span className={common.fieldLabel} style={{ minWidth: '100px' }}>Threshold</span>
                        <input
                          type="range"
                          min={0}
                          max={255}
                          step={1}
                          value={props.convertSettings.img2petscii.monoThreshold}
                          onChange={(e) => props.Settings.setConvertSettings({
                            branch: 'editing',
                            settings: { img2petscii: { ...props.convertSettings.img2petscii, monoThreshold: Number(e.target.value) } }
                          })}
                          style={{ flex: 1 }}
                        />
                        <span className={common.unit}>{props.convertSettings.img2petscii.monoThreshold}</span>
                      </div>
                    )}
                  </Fragment>
                )}

                {props.convertSettings.selectedTool === 'petmate9' && (
                  <Fragment>
                    <div className={common.colLabel}>Pet9scii Converter Settings</div>
                    <div style={{ fontSize: '11px', color: 'var(--subtle-text-color)', marginBottom: '6px', lineHeight: '1.4' }}>
                      Perceptual Lab color matching, SSIM structural similarity, and two-pass candidate filtering for the best quality.
                    </div>
                    <div className={common.inlineField}>
                      <span className={common.fieldLabel} style={{ minWidth: '100px' }}>Dithering</span>
                      <select
                        className={common.select}
                        value={props.convertSettings.petmate9.ditherMode}
                        onChange={(e) => props.Settings.setConvertSettings({
                          branch: 'editing',
                          settings: { petmate9: { ...props.convertSettings.petmate9, ditherMode: e.target.value as Petmate9DitherMode } }
                        })}
                      >
                        <option value="floyd-steinberg">Floyd-Steinberg</option>
                        <option value="bayer4x4">Bayer 4×4 (ordered)</option>
                        <option value="bayer2x2">Bayer 2×2 (ordered)</option>
                        <option value="none">None (nearest color)</option>
                      </select>
                    </div>
                    <div className={common.inlineField}>
                      <span className={common.fieldLabel} style={{ minWidth: '100px' }}>SSIM Weight</span>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={1}
                        value={props.convertSettings.petmate9.ssimWeight}
                        onChange={(e) => props.Settings.setConvertSettings({
                          branch: 'editing',
                          settings: { petmate9: { ...props.convertSettings.petmate9, ssimWeight: Number(e.target.value) } }
                        })}
                        style={{ flex: 1 }}
                      />
                      <span className={common.unit}>{props.convertSettings.petmate9.ssimWeight}%</span>
                    </div>
                    <div style={{ fontSize: '10px', color: 'var(--subtle-text-color)', marginTop: '2px' }}>
                      0% = pure color accuracy · 100% = pure structural match
                    </div>
                  </Fragment>
                )}

                <div style={{ marginTop: '14px' }}>
                  <button className='secondary' onClick={() => {
                    props.Settings.setConvertSettings({
                      branch: 'editing',
                      settings: settings.defaultSettings.convertSettings
                    });
                  }}>Reset to Defaults</button>
                </div>
              </Fragment>
            )}

            {/* ── Emulation tab ── */}
            {activeTab === 'emulation' && (
              <Fragment>
                <div className={common.colLabel}>Saved Ultimates</div>
                <div className={common.presetList}>
                  {props.ultimatePresets.length === 0 ? (
                    <div className={common.presetEmpty}>No saved addresses. Type below and press +</div>
                  ) : (
                    props.ultimatePresets.map((preset, idx) => {
                      const isActive = preset === props.ultimateAddress;
                      return (
                        <div
                          key={`${preset}-${idx}`}
                          className={`${common.presetRow} ${isActive ? common.presetRowActive : ''}`}
                          onClick={() => handleSelectUltimatePreset(preset)}
                        >
                          <span className={common.presetAddr}>{preset}</span>
                          <button
                            className={common.presetDelete}
                            title="Remove this address"
                            onClick={(e) => { e.stopPropagation(); handleRemoveUltimatePreset(preset); }}
                          >×</button>
                        </div>
                      );
                    })
                  )}
                </div>
                <div style={{ fontSize: '11px', color: '#aaa', marginBottom: '4px' }}>http://x.x.x.x or http://dnsname</div>
                <div style={{ display: 'flex', gap: '4px', alignItems: 'center' }}>
                  <input
                    ref={ultimateAddressInputRef}
                    className={common.textInput}
                    style={{ flex: 1 }}
                    placeholder="Enter Ultimate address..."
                    onKeyDown={(e) => e.stopPropagation()}
                    onKeyUp={(e) => e.stopPropagation()}
                    onChange={handleUltimateAddress}
                    onBlur={normalizeActiveUltimateAddress}
                    value={props.ultimateAddress}
                  />
                  <button
                    className='secondary'
                    style={{ width: '26px', padding: '0', fontSize: '14px', lineHeight: '22px' }}
                    title="Save current address to the list"
                    onClick={handleAddUltimatePreset}
                  >+</button>
                  <button className='secondary' style={{ whiteSpace: 'nowrap', fontSize: '11px' }} onClick={handleTestUltimateAddress}>Test</button>
                </div>

                <div className={common.colLabel}>Emulator Binaries</div>
                {EMULATOR_LABELS.map(({ key, label }) => (
                  <Fragment key={key}>
                    <div style={{ fontSize: '11px', color: 'var(--main-text-color)', marginTop: '6px', marginBottom: '2px' }}>{label}</div>
                    <div className={common.browseRow}>
                      <input
                        className={common.textInput}
                        value={props.emulatorPaths[key]}
                        placeholder="Path to emulator binary..."
                        onKeyDown={(e) => e.stopPropagation()}
                        onKeyUp={(e) => e.stopPropagation()}
                        onChange={(e) => handleEmulatorPath(key, e.target.value)}
                      />
                      <button className={common.browseBtn} onClick={() => browseForEmulator(key)}>Browse…</button>
                    </div>
                  </Fragment>
                ))}
                <div style={{ marginTop: '14px' }}>
                  <button className='secondary' onClick={() => {
                    props.Settings.setUltimateAddress({ branch: 'editing', address: settings.defaultSettings.ultimateAddress });
                    props.Settings.setUltimatePresets({ branch: 'editing', presets: settings.defaultSettings.ultimatePresets });
                    for (const { key } of EMULATOR_LABELS) {
                      props.Settings.setEmulatorPath({ branch: 'editing', platform: key, path: '' });
                    }
                  }}>Reset to Defaults</button>
                </div>
              </Fragment>
            )}

            {/* ── Keybinds tab ── */}
            {activeTab === 'keybinds' && (
              <Fragment>
                <div style={{ fontSize: '11px', color: 'var(--subtle-text-color)', marginBottom: '8px', lineHeight: '1.4' }}>
                  Click “Change…” and press a key combination to reassign a shortcut. Press Esc to cancel.
                </div>
                {/* A single vertical scrollbar for the whole list; the two
                    columns below are explicit flex children (not CSS
                    `column-count`), so content never overflows horizontally
                    — everything is reachable by scrolling this container
                    vertically only. */}
                <div style={{ maxHeight: '50vh', overflowY: 'auto', overflowX: 'hidden', paddingRight: '4px' }}>
                  <div style={{ display: 'flex', gap: '14px', alignItems: 'flex-start' }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      {KEYBINDING_COLUMNS[0].map(([category, actions]) => renderKeybindCategory(category, actions))}
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      {KEYBINDING_COLUMNS[1].map(([category, actions]) => renderKeybindCategory(category, actions))}
                    </div>
                  </div>
                </div>
                <div style={{ marginTop: '14px' }}>
                  <button className='secondary' onClick={handleResetAllKeybinds}>Reset All to Defaults</button>
                </div>
              </Fragment>
            )}
          </div>

          <div className={common.footer}>
            <button className='cancel' onClick={handleCancel}>Cancel</button>
            <button className='primary' onClick={handleOK}>OK</button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

export default connect(
  (state: RootState) => {
    const { getSettingsEditing, getSettingsEditingCurrentColorPalette } = selectors;
    return {
      showSettings: state.toolbar.showSettings,
      palette0: getSettingsEditing(state).palettes[1],
      palette1: getSettingsEditing(state).palettes[2],
      palette2: getSettingsEditing(state).palettes[3],
      colorPalette: getSettingsEditingCurrentColorPalette(state),
      vic20colorPalette: getSettingsEditingCurrentColorPalette(state),
      selectedVic20ColorPaletteName: getSettingsEditing(state).selectedVic20ColorPalette,
      petcolorPalette: getSettingsEditingCurrentColorPalette(state),
      selectedPetColorPaletteName: getSettingsEditing(state).selectedPetColorPalette,
      selectedColorPaletteName: getSettingsEditing(state).selectedColorPalette,
      integerScale: getSettingsEditing(state).integerScale,
      ultimateAddress: getSettingsEditing(state).ultimateAddress,
      showColorNumbers: getSettingsEditing(state).showColorNumbers,
      showFrameDimensions: getSettingsEditing(state).showFrameDimensions,
      showFrameNumbers: getSettingsEditing(state).showFrameNumbers,
      charPanelBgMode: getSettingsEditing(state).charPanelBgMode,
      themeMode: getSettingsEditing(state).themeMode,
      shiftDrawingMode: getSettingsEditing(state).shiftDrawingMode,
      emulatorPaths: getSettingsEditing(state).emulatorPaths,
      ultimatePresets: getSettingsEditing(state).ultimatePresets,
      scrollZoomSensitivity: getSettingsEditing(state).scrollZoomSensitivity,
      pinchZoomSensitivity: getSettingsEditing(state).pinchZoomSensitivity,
      defaultZoomLevel: getSettingsEditing(state).defaultZoomLevel,
      defaultBorderOn: getSettingsEditing(state).defaultBorderOn,
      vdcBlinkIntervalMs: getSettingsEditing(state).vdcBlinkIntervalMs,
      convertSettings: getSettingsEditing(state).convertSettings,
      keybindings: getSettingsEditing(state).keybindings,
    }
  },
  (dispatch) => {
    return {
      Toolbar: Toolbar.bindDispatch(dispatch),
      Settings: bindActionCreators(settings.actions, dispatch)
    }
  }
)(SettingsInner)
