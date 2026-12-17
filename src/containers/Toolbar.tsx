import React, {
  Component,
  Fragment,
  PureComponent,
  FC,
} from "react";
import { connect } from "react-redux";
import { bindActionCreators, Dispatch } from "redux";
import classnames from "classnames";
import { ActionCreators } from "redux-undo";

import ColorPicker from "../components/ColorPicker";
import * as utils from "../utils";
import * as fp from "../utils/fp";
import { Toolbar } from "../redux/toolbar";
import { Framebuffer } from "../redux/editor";
import * as framebuf from "../redux/editor";
import * as toolbar from "../redux/toolbar";
import * as selectors from "../redux/selectors";
import * as screensSelectors from "../redux/screensSelectors";
import {
  getSettingsPaletteRemap,
  getSettingsCurrentColorPalette,
  getSettingsCurrentVic20ColorPalette,
  getSettingsCurrentPetColorPalette,
  getSettingsCurrentTedColorPalette,
  getSettingsMirrorDraw,
} from "../redux/settingsSelectors";
import * as Root from "../redux/root";
import { framebufIndexMergeProps } from "../redux/utils";
import { Tool, Rgb, RootState, FramebufUIState, UltimateDetectedMode, UltimateMachineType, MirrorDrawSettings } from "../redux/types";
import { vdcPalette } from "../utils/palette";
import { resolveColumnMode } from "../utils/platformChecks";

import { withHoverFade } from "./hoc";
//faSave, faExpand,faExpandAlt,  faMagic
import {
  faClone,
  faPencilAlt,
  faUndo,
  faRedo,
  faCog,
  faArrowsAlt,
  faKeyboard,
  faFillDrip,
  faSearch,
  faEraser,
  faCropAlt,
  faImage,
  faGripLines,
  faVectorSquare,
  faAdjust,
  faSnowflake,
} from "@fortawesome/free-solid-svg-icons";
import { faFlipboard } from "@fortawesome/free-brands-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";

import styles from "./Toolbar.module.css";
import { IconProp } from "@fortawesome/fontawesome-svg-core";

import { electron } from '../utils/electronImports'

const os = electron.remote.process.platform;



interface IconProps {
  selected?: boolean;
  selectedColorOnly?: boolean;
  tooltip: string | null;
  iconName: IconProp | null;
  bottom: boolean;
  subIcon?: FC<{}>;
  extraStyle?: React.CSSProperties;
  onIconClick: () => void;
  // Roving-tabindex support for icon groups (e.g. the toolbar tool strip):
  // when provided, overrides the default tabIndex of 0 so only one icon in
  // a group is a Tab stop at a time, and the group's arrow-key handler can
  // move DOM focus between its (otherwise tabIndex=-1) siblings.
  // onIconFocus lets the group know focus landed here (e.g. via a mouse
  // click), so Tab/Shift+Tab out-and-back returns to the same icon.
  tabIndex?: number;
  onIconFocus?: () => void;
}

function getUltimateHostFromAddress(address: string): string {
  const trimmed = (address || '').trim();
  if (trimmed === '') return 'n/a';
  try {
    return new URL(trimmed).host || trimmed;
  } catch {
    return trimmed;
  }
}

function formatUltimateLastContacted(dateTime: string | null): string {
  if (!dateTime) return 'n/a';
  const dt = new Date(dateTime);
  if (Number.isNaN(dt.getTime())) return dateTime;
  return dt.toLocaleString();
}

export class Icon extends PureComponent<IconProps> {
  static defaultProps = {
    bottom: false,
    subIcon: undefined,
    selectedColorOnly: false,
  };

  // Enter activates the icon, matching native <button> behavior. Space is
  // deliberately NOT handled here -- it is reserved for canvas panning
  // (see App.tsx/toolbar.ts keyDown), and these icons sit outside the
  // canvas's own focus scope, but keeping Space's default (e.g. scrolling
  // the toolbar) avoids ambiguity with that reserved shortcut.
  handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      this.props.onIconClick();
    }
  };

  render() {
    const isSelected = this.props.selected !== undefined && this.props.selected;
    const selectedClass =
      isSelected && !this.props.selectedColorOnly
        ? styles.selectedTool
        : null;
    const iconStyle: React.CSSProperties = {
      ...this.props.extraStyle,
      ...(isSelected && this.props.selectedColorOnly ? { color: 'var(--toolbar-toggle-on-color)' } : {}),
    };
    const toggleOnStyle = isSelected && this.props.selectedColorOnly
      ? { color: 'var(--toolbar-toggle-on-color)' } : undefined;
    const tooltip =
      this.props.tooltip !== null ? (
        <span className={styles.tooltiptext}>{this.props.tooltip}</span>
      ) : null;
    return (
      <div
        className={classnames(
          styles.tooltip,
          selectedClass,
          this.props.bottom ? styles.end : null
        )}
        onClick={() => this.props.onIconClick()}
        onKeyDown={this.handleKeyDown}
        onFocus={this.props.onIconFocus}
        style={iconStyle}
        role="button"
        tabIndex={this.props.tabIndex ?? 0}
        aria-label={this.props.tooltip ?? undefined}
        aria-pressed={this.props.selected !== undefined ? isSelected : undefined}
      >
        <span className={styles.iconGlyph}>
          {this.props.iconName !== null ? <FontAwesomeIcon className={styles.icon} icon={this.props.iconName} style={toggleOnStyle} /> : null}
          {this.props.subIcon !== undefined ? <this.props.subIcon /> : null}
        </span>
        {tooltip}
      </div>
    );
  }
}

interface SelectableToolProps {
  tool: Tool;
  selectedTool: Tool;
  setSelectedTool: (tool: Tool) => void;
}

type Omit<T, K> = Pick<T, Exclude<keyof T, K>>;

class SelectableTool extends PureComponent<
  SelectableToolProps & Omit<IconProps, "onIconClick" | "bottom">
> {
  handleClick = () => {
    this.props.setSelectedTool(this.props.tool);
  };
  render() {
    const { tool, ...props } = this.props;
    return (
      <Icon
        onIconClick={this.handleClick}
        selected={tool === this.props.selectedTool}
        {...props}
      />
    );
  }
}

interface FbColorPickerProps {
  active: boolean;
  fadeOut: boolean;
  colorPalette: Rgb[];
  paletteRemap: number[];
  color: number;
  tooltip: string;
  charset?: string;
  overlayMode?: boolean;

  onSelectColor: (idx: number) => void;
  onToggleActive: () => void;
}

class FbColorPicker_ extends PureComponent<FbColorPickerProps> {
  handleSelectColor = (idx: number) => {
    this.props.onSelectColor(idx);
  };

  render() {
    const { colorPalette } = this.props;
    const bg = utils.colorIndexToCssRgb(colorPalette, this.props.color);

    let s;
    if (this.props.overlayMode) {
      s = {
        height: "25px",
        marginTop: "-35px",
        backgroundColor: bg,
        flex: "none",
        width: "27px",
      };
    } else {
      s = {
        height: "40px",
        marginTop: "10px",
        backgroundColor: bg,
        flex: 1,
      };
    }

    let picker = null;
    let tooltip = null;
    if (this.props.active) {
      picker = (
        <div
          className={classnames(
            styles.colorpicker,
            this.props.fadeOut ? styles.fadeOut : null
          )}
          style={{
            top: "9px",
            filter: "drop-shadow(2.5px 2.5px 1.5px rgba(0,0,0,0.5))",
          }}
        >
          <ColorPicker
            onSelectColor={this.handleSelectColor}
            paletteRemap={this.props.paletteRemap}
            colorPalette={colorPalette}
            selected={this.props.color}
            scale={{ scaleX: 1.5, scaleY: 1.5 }}
            twoRows={true}
            ctrlKey={false}
            charset={this.props.charset}
          />
        </div>
      );
      tooltip = null;
    } else {
      tooltip = (
        <span className={styles.tooltiptext}>{this.props.tooltip}</span>
      );
    }
    return (
      <Fragment>
        <div style={s} onClick={this.props.onToggleActive} />
        {picker}
        {tooltip}
      </Fragment>
    );
  }
}
const FbColorPicker = withHoverFade(FbColorPicker_);

// These three badges overlay the pencil icon, offset to the right of its
// center. They're positioned relative to .tooltip (NOT the tightly-wrapped
// .iconGlyph span -- see .iconGlyph's comment in Toolbar.module.css),
// since .tooltip is the stable, consistently-sized box shared by every
// toolbar icon: `left: calc(50% + 5px)` places the badge's left edge
// 5px to the right of .tooltip's horizontal center, regardless of
// .tooltip's exact computed width.
const renderColorizeSubIcon: FC<{}> = () => {
  return (
    <div
      style={{
        backgroundColor: "#d77",
        position: "absolute",
        width: "9px",
        height: "9px",
        bottom: "3px",
        left: "calc(50% + 5px)",
        borderRadius: "50%",
      }}
    ></div>
  );
};

const renderCharSubIcon: FC<{}> = () => {
  return (
    <div
      style={{
        position: "absolute",
        width: "9px",
        height: "9px",
        bottom: "2px",
        left: "calc(50% + 5px)",
        fontSize: "11px",
        lineHeight: 1,
      }}
    >
      A
    </div>
  );
};

const renderRvsSubIcon: FC<{}> = () => {
  return (
    <div
      style={{
        position: "absolute",
        width: "9px",
        height: "9px",
        bottom: "2px",
        left: "calc(50% + 5px)",
        backgroundColor: "var(--toolbar-rvs-box-bg, #aaa)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        fontSize: "8px",
        paddingBottom: "1px",
        fontWeight: "bold",
        transform: "scaleX(-1)",
        lineHeight: 1,
        color: "var(--toolbar-rvs-r-color, #333)",
      }}
    >
      R
    </div>
  );
};


const renderSelectDashed: FC<{}> = () => {
  return (
    <div
      style={{ margin: "7px",
        width: "12px",
        height: "12px",
        border: "2px dashed var(--toolbar-icon-color, #787878)",
      }}
    ></div>
  );
};

const renderDiagonalLine: FC<{}> = () => {
  return (
    <svg
      viewBox="0 0 24 24"
      width="20"
      height="20"
      style={{ margin: "5px 7px", color: "var(--toolbar-icon-color)" }}
    >
      <line
        x1="4" y1="20" x2="20" y2="4"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
    </svg>
  );
};

const renderCircleOutline: FC<{}> = () => {
  return (
    <svg
      viewBox="0 0 24 24"
      width="20"
      height="20"
      style={{ margin: "3px 7px", color: "var(--toolbar-icon-color)" }}
    >
      <circle
        cx="12" cy="12" r="8"
        stroke="currentColor"
        strokeWidth="2.5"
        fill="none"
      />
    </svg>
  );
};

const renderFindReplaceIcon: FC<{}> = () => {
  return (
    <div
      style={{
        width: "26px",
        height: "22px",
        margin: "5px 5px",
        color: "var(--toolbar-icon-color)",
        position: "relative",
      }}
    >
      <div
        style={{
          position: "absolute",
          inset: "2px",
          border: "1px dashed var(--toolbar-icon-color, #787878)",
          boxSizing: "border-box",
        }}
      />
      <FontAwesomeIcon
        icon={faSearch}
        style={{
          position: "absolute",
          fontSize: "10px",
          stroke: "currentColor",
          strokeWidth: "2px",
          right: "5px",
          bottom: "5px",
          backgroundColor: "transparent",
          padding: "1px",
          borderRadius: "2px",
        }}
      />
    </div>
  );
};

interface CanvasFitSubMenuProps {
  fit: FramebufUIState["canvasFit"];
  setFit: (fit: FramebufUIState["canvasFit"]) => void;
}

interface SelectButtonProps extends CanvasFitSubMenuProps {
  name: FramebufUIState["canvasFit"];
  children?: React.ReactNode;
}

const SelectButton: FC<SelectButtonProps> = (props: SelectButtonProps) => {
  const { name, fit, setFit, children } = props;
  return (
    <div
      className={styles.canvasFitSelectButton}
      style={{
        borderStyle: "solid",
        borderWidth: "0px",
        borderColor:
          name === fit ? "rgba(255,255,255,0.4)" : "rgba(255,255,255,0.0)",
      }}
      onClick={() => setFit(name)}
    >
      {children}
    </div>
  );
};

class CanvasFitSubMenu extends PureComponent<CanvasFitSubMenuProps> {
  render() {

    return (
      <div
        style={{

          alignItems: "center",
          fontSize: "0.6em",
          color: "rgb(120,120,120)",
          display: "None",
        }}
      >


        <SelectButton
          name="fitWidth"
          fit={this.props.fit}
          setFit={this.props.setFit}
        >
          W
        </SelectButton>
        <SelectButton
          name="fitWidthHeight"
          fit={this.props.fit}
          setFit={this.props.setFit}
        >
          WxH
        </SelectButton>
        <SelectButton
          name="fitHeight"
          fit={this.props.fit}
          setFit={this.props.setFit}
        >
          H
        </SelectButton>
      </div>
    );
  }
}

interface ToolbarSelectorProps {
  charset: string | null;
  framebufIndex: number | null;
  selectedTool: Tool;
  backgroundColor: number | null;
  borderColor: number | null;
  borderOn: boolean | null;
  width:  number | null;
  height:  number | null;
  paletteRemap: number[];
  colorPalette: Rgb[];
  vic20colorPalette:Rgb[]
  petcolorPalette:Rgb[]
  tedcolorPalette:Rgb[]
  canvasFit: FramebufUIState["canvasFit"];
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  guideLayerVisible: boolean;
  ultimateOnline: boolean;
  ultimateMachineType: UltimateMachineType;
  ultimateMode: UltimateDetectedMode;
  ultimateLastContactedAt: string | null;
  ultimateAddress: string;
  mirrorDraw: MirrorDrawSettings;
}

interface ToolbarViewProps extends ToolbarSelectorProps {
  readonly Framebuffer: framebuf.PropsFromDispatch;
  readonly Toolbar: toolbar.PropsFromDispatch;
  setFramebufCanvasFit: (fit: FramebufUIState["canvasFit"]) => void;
  // Undoable dispatchers
  undo: () => void;
  redo: () => void;
}

interface ToolbarViewState {
  readonly pickerActive: {
    border: boolean;
    background: boolean;
  };
  // Roving-tabindex index into TOOL_CONFIGS: the one tool icon that is
  // currently a Tab stop (all others get tabIndex=-1). Updated by the
  // tool group's arrow-key handler and by focusing an icon directly
  // (e.g. via mouse click), so Tab/Shift+Tab out-and-back-in returns
  // focus to the same icon rather than always the first one.
  readonly toolFocusIndex: number;
}

// The toolbar's drawing-tool strip (ARIA "toolbar" pattern, vertical
// orientation to match the toolbar's layout -- see handleToolGroupKeyDown).
// Hoisted to module scope (rather than rebuilt in render()) since it's
// static data with no dependency on props/state, and the roving-tabindex
// index needs stable positions to index into.
type MkToolArgs = {
  tool: Tool;
  iconName: IconProp | null;
  tooltip: string;
  subIcon?: FC<{}>;
  extraStyle?: React.CSSProperties;
};
const TOOL_CONFIGS: MkToolArgs[] = [
  {
    tool: Tool.PanZoom,
    iconName: faArrowsAlt,
    tooltip: "Pan (scroll to zoom)",
  },
  {
    tool: Tool.Brush,
    iconName: null,
    tooltip: "Select",
    subIcon: renderSelectDashed,
  },
  {
    tool: Tool.Draw,
    iconName: faPencilAlt,
    tooltip: "Char & Color",
  },
  {
    tool: Tool.Colorize,
    iconName: faPencilAlt,
    tooltip: "Color only",
    subIcon: renderColorizeSubIcon,
    extraStyle: { marginBottom: "2px" },
  },
  {
    tool: Tool.CharDraw,
    iconName: faPencilAlt,
    tooltip: "Char only",
    subIcon: renderCharSubIcon,
    extraStyle: { marginBottom: "2px" },
  },
  {
    tool: Tool.RvsPen,
    iconName: faPencilAlt,
    tooltip: "RVS Pen",
    subIcon: renderRvsSubIcon,
    extraStyle: { marginBottom: "2px" },
  },
  {
    tool: Tool.FloodFill,
    iconName: faFillDrip,
    tooltip: "Flood Fill",
    extraStyle: { marginTop: "4px", marginBottom: "-2px" },
  },
  {
    tool: Tool.LinesDraw,
    iconName: null,
    tooltip: "Lines",
    subIcon: renderDiagonalLine,
  },
  {
    tool: Tool.Boxes,
    iconName: faVectorSquare,
    tooltip: "Boxes",
  },
  {
    tool: Tool.Circles,
    iconName: null,
    tooltip: "Circles",
    subIcon: renderCircleOutline,
  },
  {
    tool: Tool.Lines,
    iconName: faGripLines,
    tooltip: "Separators",
  },
  {
    tool: Tool.Text,
    iconName: faKeyboard,
    tooltip: "Keyboard Entry Mode",
  },
  {
    tool: Tool.FindReplace,
    iconName: null,
    tooltip: "Find and Replace",
    subIcon: renderFindReplaceIcon,
  },
  {
    tool: Tool.FadeLighten,
    iconName: faAdjust,
    tooltip: "Fade/Lighten",
  },
  {
    tool: Tool.Textures,
    iconName: faFlipboard,
    tooltip: "Textures",
  },
];

export class ToolbarView extends Component<
  ToolbarViewProps & ToolbarSelectorProps,
  ToolbarViewState
> {
  state = {
    pickerActive: {
      border: false,
      background: false,
    },
    toolFocusIndex: 0,
  };

  private toolGroupRef = React.createRef<HTMLDivElement>();

  // ARIA toolbar pattern, vertical orientation (the strip lays out
  // top-to-bottom -- see Toolbar.module.css's .toolbar flex-direction).
  // ArrowDown/ArrowUp move focus between tool icons (wrapping at the
  // ends); Home/End jump to the first/last. Arrow keys only move focus --
  // they don't change the selected tool -- Enter (handled by Icon itself)
  // activates whichever icon is focused, matching the D3 Icon convention.
  handleToolGroupKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Home' && e.key !== 'End') {
      return;
    }
    const container = this.toolGroupRef.current;
    if (!container) return;
    const items = Array.from(container.querySelectorAll<HTMLElement>('[role="button"]'));
    if (items.length === 0) return;
    const currentIndex = items.indexOf(document.activeElement as HTMLElement);
    let nextIndex: number;
    if (e.key === 'ArrowDown') {
      nextIndex = currentIndex < 0 ? 0 : (currentIndex + 1) % items.length;
    } else if (e.key === 'ArrowUp') {
      nextIndex = currentIndex < 0 ? items.length - 1 : (currentIndex - 1 + items.length) % items.length;
    } else if (e.key === 'Home') {
      nextIndex = 0;
    } else {
      nextIndex = items.length - 1;
    }
    e.preventDefault();
    this.setState({ toolFocusIndex: nextIndex });
    items[nextIndex].focus();
  };

  setPickerActive = (
    pickerId: "border" | "background" | "canvasFit",
    val: boolean
  ) => {
    this.setState((prevState) => {
      return {
        pickerActive: {
          ...prevState.pickerActive,
          [pickerId]: val,
        },
      };
    });
  };

  handleSelectBgColor = (color: number) => {
    this.setPickerActive("background", false);
    this.props.Framebuffer.setBackgroundColor(color);
  };

  handleSelectBorderColor = (color: number) => {
    this.setPickerActive("border", false);
    this.props.Framebuffer.setBorderColor(color);
  };

  render() {
    if (this.props.backgroundColor === null) {
      return null;
    }
    const mkTool = ({ tool, iconName, tooltip, subIcon, extraStyle }: MkToolArgs, index: number) => {
      return (
        <SelectableTool
          key={tool}
          tool={tool}
          setSelectedTool={this.props.Toolbar.setSelectedTool}
          selectedTool={this.props.selectedTool}
          iconName={iconName}
          tooltip={tooltip}
          subIcon={subIcon}
          extraStyle={extraStyle}
          tabIndex={index === this.state.toolFocusIndex ? 0 : -1}
          onIconFocus={() => this.setState({ toolFocusIndex: index })}
        />
      );
    };
    const tools = TOOL_CONFIGS.map((cfg, index) => mkTool(cfg, index));



    var cr = this.props.paletteRemap;
    var cp = this.props.colorPalette;
    var cb = cr;
    var tr = true;

    const charPrefix = this.props.charset?.substring(0,3);
    const effectiveColumnMode = resolveColumnMode({
      charset: this.props.charset ?? 'upper',
      width: this.props.width ?? 40,
    });
    const isVDC80 = charPrefix === 'c12' && effectiveColumnMode === 80;
    switch(charPrefix)
    {
      case "c16":
        cr = Array.from({ length: 128 }, (_, i) => i);
        cb = cr;
        cp = this.props.tedcolorPalette;
        tr = false;
      break;
      case "vic":
        cr = this.props.paletteRemap
        cb = this.props.paletteRemap.slice(0,8);
        cp = this.props.vic20colorPalette;
        tr = false;
      break;
      case "pet":
        cr = this.props.paletteRemap.slice(0,1);
        cp = this.props.petcolorPalette;
        cb = this.props.paletteRemap.slice(0,1);
        tr = false;
      break;
      case "c12":
        if (isVDC80) {
          cr = Array.from({ length: 16 }, (_, i) => i);
          cb = cr;
          cp = vdcPalette;
        }
      break;
      default:
      break;
    }
    const ultimateModeLabel =
      this.props.ultimateMode === "c64"
        ? "64"
        : this.props.ultimateMode === "c128"
          ? "128"
          : this.props.ultimateMode === "c128vdc"
            ? "128 VDC"
            : this.props.ultimateMode === "cpm"
              ? "CP/M"
              : this.props.ultimateMachineType === "c64"
                ? "64"
                : this.props.ultimateMachineType === "c128"
                  ? "128"
                  : null;
    const ultimateBadgeText = ultimateModeLabel === null ? null : `ULT ${ultimateModeLabel}`;
    const showUltimateBadge = this.props.ultimateOnline && ultimateBadgeText !== null;
    const ultimateBadgeTooltip =
      ultimateBadgeText === null
        ? ''
        : `${ultimateBadgeText} IP: ${getUltimateHostFromAddress(this.props.ultimateAddress)} Last contacted: ${formatUltimateLastContacted(this.props.ultimateLastContactedAt)}`;


    return (
      <div className={styles.toolbar}>
        {/* Undo/Redo icons hidden
        <Icon onIconClick={this.props.undo} iconName={faUndo} tooltip="Undo" />
        <Icon onIconClick={this.props.redo} iconName={faRedo} tooltip="Redo" />
        */}
        <div
          ref={this.toolGroupRef}
          className={styles.toolGroup}
          role="toolbar"
          aria-orientation="vertical"
          aria-label="Drawing tools"
          onKeyDown={this.handleToolGroupKeyDown}
        >
          {tools}
        </div>
        <Icon
          onIconClick={()=>{

          this.props.Toolbar.resizeDims();
           this.props.Toolbar.setShowResizeSettings(true);

        }}
          iconName={faCropAlt}
          tooltip="Crop/Resize"
        />
        <Icon
          onIconClick={()=>{
          this.props.Toolbar.clearCanvas();
        }}
          iconName={faEraser}
          tooltip="Clear canvas"
        />
        <Icon
          onIconClick={() => {
            this.props.Toolbar.setGuideLayerVisible(!this.props.guideLayerVisible);
          }}
          iconName={faImage}
          tooltip="Guide Layer (G)"
          selected={this.props.guideLayerVisible}
          selectedColorOnly={true}
          extraStyle={{ color: 'var(--toolbar-icon-guide-border-color)' }}
        />
        <Icon
          onIconClick={() => this.props.Toolbar.toggleMirrorDraw()}
          iconName={faSnowflake}
          tooltip="Mirror Draw"
          selected={this.props.mirrorDraw.mode !== 'off'}
          selectedColorOnly={true}
        />
        {!isVDC80 && (
          <>
            <Icon
              onIconClick={() => {

    if(this.props.ctrlKey||this.props.shiftKey||this.props.altKey)
    {
                if(this.props.ctrlKey){
                  if(this.props.shiftKey)
                  {
                    this.props.Toolbar.setAllBorder(false);
                  }else
                  {
                  this.props.Toolbar.setAllBorder(true);
                  }
                }
                if(this.props.altKey)
                {
                  this.props.Toolbar.setAllBorderFlip();
                }
              }else
              {
                this.props.Framebuffer.setBorderOn(!this.props.borderOn!);
              }

              }}
              iconName={faClone}
              tooltip="Border On/Off"
              selected={this.props.borderOn!}
              selectedColorOnly={true}
              extraStyle={{ color: 'var(--toolbar-icon-guide-border-color)' }}
            />

            <FbColorPicker
              pickerId="border"
              containerClassName={styles.tooltip}
              active={this.state.pickerActive.border}
              color={this.props.borderColor!}
              onSetActive={this.setPickerActive}
              onSelectColor={this.handleSelectBorderColor}
              paletteRemap={cb}
              colorPalette={cp}
              tooltip="Border"
              charset={this.props.charset || 'c64'}
            />
          </>
        )}
        <FbColorPicker
          pickerId="background"
          containerClassName={styles.tooltip}
          active={this.state.pickerActive.background}
          color={this.props.backgroundColor}
          onSetActive={this.setPickerActive}
          onSelectColor={this.handleSelectBgColor}
          paletteRemap={cr}
          colorPalette={cp}
          tooltip="Background"
          overlayMode={!isVDC80}
          charset={this.props.charset || 'c64'}
        />
        <CanvasFitSubMenu
          fit={this.props.canvasFit}
          setFit={this.props.setFramebufCanvasFit}
        />
        <div className={styles.bottomControls}>
          {showUltimateBadge && (
            <div className={classnames(styles.tooltip, styles.ultimateBadgeTooltip)}>
              <div className={styles.ultimateBadge}>{ultimateBadgeText}</div>
              <span className={styles.tooltiptext}>{ultimateBadgeTooltip}</span>
            </div>
          )}
          <Icon
            onIconClick={() => this.props.Toolbar.setShowSettings(true)}
            iconName={faCog}
            tooltip="Preferences"
          />
        </div>
      </div>
    );
  }
}

const undoActions = {
  undo: (framebufIndex: number) => {
    return {
      ...ActionCreators.undo(),
      framebufIndex,
    };
  },
  redo: (framebufIndex: number) => {
    return {
      ...ActionCreators.redo(),
      framebufIndex,
    };
  },
};
const mapDispatchToProps = (dispatch: any) => {
  function setCanvasFit(canvasFit: FramebufUIState["canvasFit"]) {
    return (dispatch: Dispatch, getState: any) => {
      const state = getState();
      const fbIndex = screensSelectors.getCurrentScreenFramebufIndex(state)!;
      const prevState = selectors.getFramebufUIState(getState(), fbIndex);
      dispatch(
        Toolbar.actions.setFramebufUIState(fbIndex, {
          ...prevState!,
          canvasFit,
        })
      );
    };
  }
  return {
    ...bindActionCreators(undoActions, dispatch),
    ...bindActionCreators(Root.actions, dispatch),
    Toolbar: Toolbar.bindDispatch(dispatch),
    Framebuffer: Framebuffer.bindDispatch(dispatch),
    setFramebufCanvasFit: (f: FramebufUIState["canvasFit"]) =>
      dispatch(setCanvasFit(f)),
  };
};

const mapStateToProps = (state: RootState): ToolbarSelectorProps => {
  const framebuf = selectors.getCurrentFramebuf(state);
  const framebufIndex = screensSelectors.getCurrentScreenFramebufIndex(state);
  let canvasFit: FramebufUIState["canvasFit"] = "fitWidth";

  if (framebufIndex !== null) {


    const uis = selectors.getFramebufUIState(state, framebufIndex);
    canvasFit = uis!.canvasFit;
  }
  return {
    framebufIndex,
    charset:  fp.maybe(framebuf, null, (fb) => fb.charset),
    backgroundColor: fp.maybe(framebuf, null, (fb) => fb.backgroundColor),
    borderColor: fp.maybe(framebuf, null, (fb) => fb.borderColor),
    borderOn: fp.maybe(framebuf, null, (fb) => fb.borderOn),
    width:fp.maybe(framebuf, null, (fb) => fb.width),
    height:fp.maybe(framebuf, null, (fb) => fb.height),
    selectedTool: state.toolbar.selectedTool,
    paletteRemap: getSettingsPaletteRemap(state),
    colorPalette: getSettingsCurrentColorPalette(state),
    vic20colorPalette: getSettingsCurrentVic20ColorPalette(state),
    petcolorPalette: getSettingsCurrentPetColorPalette(state),
    tedcolorPalette: getSettingsCurrentTedColorPalette(state),
    canvasFit,
    ctrlKey: os==="darwin" ? state.toolbar.metaKey : state.toolbar.ctrlKey,
    shiftKey: state.toolbar.shiftKey,
    altKey: state.toolbar.altKey,
    guideLayerVisible: state.toolbar.guideLayerVisible,
    ultimateOnline: state.toolbar.ultimateOnline,
    ultimateMachineType: state.toolbar.ultimateMachineType,
    ultimateMode: state.toolbar.ultimateMode,
    ultimateLastContactedAt: state.toolbar.ultimateLastContactedAt,
    ultimateAddress: state.settings.saved.ultimateAddress,
    mirrorDraw: getSettingsMirrorDraw(state),
  };
};
export default connect(
  mapStateToProps,
  mapDispatchToProps,
  framebufIndexMergeProps
)(ToolbarView);
