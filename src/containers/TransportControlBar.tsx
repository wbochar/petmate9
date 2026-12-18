import React, { Component } from 'react';
import { connect } from 'react-redux';

import { faPlay, faStop } from '@fortawesome/free-solid-svg-icons';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';

import { Toolbar } from '../redux/toolbar';
import * as screensSelectors from '../redux/screensSelectors';
import { RootState, TransportPlaybackMode, TransportRangeMode } from '../redux/types';
import { TRANSPORT_FPS_PRESETS } from '../redux/toolbarSlices/transportSlice';
import {
  PlaybackState,
  computeInitialPlaybackState,
  computeNextPlaybackStep,
  resolveEffectiveFrameIndices,
} from '../utils/transportPlayback';

interface TransportControlBarStateProps {
  transportOpen: boolean;
  transportPlaying: boolean;
  transportMode: TransportPlaybackMode;
  transportReverse: boolean;
  transportFps: number;
  transportRangeMode: TransportRangeMode;
  transportRangeStart: number;
  transportRangeEnd: number;
  screens: number[];
  selectedFrames: number[];
}

interface TransportControlBarDispatchProps {
  Toolbar: ReturnType<typeof Toolbar.bindDispatch>;
}

type TransportControlBarProps = TransportControlBarStateProps & TransportControlBarDispatchProps;

// This panel lives in the right-hand sidebar's narrow (~290px) column
// (see Editor.tsx, rendered just above the Colors panel) -- previously it
// was a full-width bar rendered as a sibling of FramebufferTabs/Editor
// inside App.tsx's `.editor` flex-row container, which squeezed it into a
// sliver that ended up overlapped by the canvas and never received clicks.
// Stack every control on its own row instead of a horizontal bar layout.
const panelStyle: React.CSSProperties = {
  padding: '4px',
  display: 'flex',
  flexDirection: 'column',
  gap: '6px',
  fontSize: '11px',
  color: 'var(--panel-btn-color)',
};

const rowStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: '6px',
};

const labelStyle: React.CSSProperties = {
  minWidth: '42px',
};

const selectStyle: React.CSSProperties = {
  flex: 1,
  fontSize: '11px',
  background: 'var(--panel-btn-bg)',
  color: 'var(--panel-btn-color)',
  border: '1px solid var(--panel-btn-border)',
  padding: '2px',
  minWidth: 0,
};

const playButtonStyle = (playing: boolean): React.CSSProperties => ({
  flex: 1,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: '6px',
  padding: '4px',
  cursor: 'pointer',
  background: playing ? 'var(--panel-btn-active-bg)' : 'var(--panel-btn-bg)',
  color: playing ? 'var(--panel-btn-active-color)' : 'var(--panel-btn-color)',
  border: '1px solid var(--panel-btn-border)',
  borderRadius: '3px',
  userSelect: 'none',
});

// Exported (in addition to the default connected component below) so the
// playback engine's tick/start/stop logic can be unit-tested by
// instantiating this class directly, without a react-redux Provider.
export class TransportControlBar_ extends Component<TransportControlBarProps> {
  private timer: ReturnType<typeof setInterval> | null = null;
  private playbackState: PlaybackState | null = null;

  componentDidMount() {
    this.syncTimer(null);
  }

  componentDidUpdate(prevProps: TransportControlBarProps) {
    this.syncTimer(prevProps);
  }

  componentWillUnmount() {
    this.clearTimer();
  }

  private getEffectiveIndices(): number[] {
    const { transportRangeMode, transportRangeStart, transportRangeEnd, screens, selectedFrames } = this.props;
    return resolveEffectiveFrameIndices(transportRangeMode, transportRangeStart, transportRangeEnd, screens, selectedFrames);
  }

  private clearTimer() {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  // Starts, stops, or restarts (on fps/mode/reverse/range changes while
  // playing) the interval-driven playback timer so it always reflects the
  // latest props. `prevProps` is null on mount.
  private syncTimer(prevProps: TransportControlBarProps | null) {
    const p = this.props;
    const justStartedPlaying = p.transportPlaying && (prevProps === null || !prevProps.transportPlaying);
    const justStoppedPlaying = !p.transportPlaying && prevProps !== null && prevProps.transportPlaying;
    const relevantSettingsChanged = prevProps !== null && p.transportPlaying && (
      prevProps.transportFps !== p.transportFps ||
      prevProps.transportMode !== p.transportMode ||
      prevProps.transportReverse !== p.transportReverse ||
      prevProps.transportRangeMode !== p.transportRangeMode ||
      prevProps.transportRangeStart !== p.transportRangeStart ||
      prevProps.transportRangeEnd !== p.transportRangeEnd
    );

    if (justStoppedPlaying) {
      this.clearTimer();
      this.playbackState = null;
      return;
    }

    if (justStartedPlaying) {
      const effective = this.getEffectiveIndices();
      this.playbackState = computeInitialPlaybackState(p.transportReverse, effective.length);
      this.clearTimer();
      this.timer = setInterval(this.tick, Math.max(1, Math.round(1000 / p.transportFps)));
      return;
    }

    if (relevantSettingsChanged) {
      // Restart the interval at the new fps / re-derive the range without
      // losing the in-progress position when only e.g. fps changed.
      this.clearTimer();
      this.timer = setInterval(this.tick, Math.max(1, Math.round(1000 / p.transportFps)));
    }
  }

  private tick = () => {
    const effective = this.getEffectiveIndices();
    if (effective.length === 0) {
      this.props.Toolbar.setTransportPlaying(false);
      return;
    }
    if (this.playbackState === null) {
      this.playbackState = computeInitialPlaybackState(this.props.transportReverse, effective.length);
    }
    const result = computeNextPlaybackStep(
      this.playbackState,
      effective.length,
      this.props.transportMode,
      this.props.transportReverse,
    );
    this.playbackState = result.state;
    const screenIndex = effective[result.state.position];
    if (screenIndex !== undefined) {
      this.props.Toolbar.setCurrentScreenIndexWithColor(screenIndex);
    }
    if (result.stopped) {
      this.props.Toolbar.setTransportPlaying(false);
    }
  };

  private handlePlayStop = () => {
    this.props.Toolbar.setTransportPlaying(!this.props.transportPlaying);
  };

  render() {
    const {
      transportOpen,
      transportPlaying,
      transportMode,
      transportReverse,
      transportFps,
      transportRangeMode,
      transportRangeStart,
      transportRangeEnd,
      screens,
      selectedFrames,
      Toolbar: toolbarActions,
    } = this.props;

    if (!transportOpen) {
      return null;
    }

    const lastIndex = Math.max(0, screens.length - 1);
    const canPlaySelected = selectedFrames.length >= 2;

    return (
      <div style={panelStyle}>
        <div style={rowStyle}>
          <div
            style={playButtonStyle(transportPlaying)}
            onClick={this.handlePlayStop}
            title={transportPlaying ? 'Stop' : 'Play'}
          >
            <FontAwesomeIcon icon={transportPlaying ? faStop : faPlay} size="xs" />
            <span>{transportPlaying ? 'Stop' : 'Play'}</span>
          </div>
        </div>

        <div style={rowStyle}>
          <span style={labelStyle}>Mode</span>
          <select
            style={selectStyle}
            value={transportMode}
            onChange={(e) => toolbarActions.setTransportMode(e.target.value as TransportPlaybackMode)}
          >
            <option value="loop">Loop</option>
            <option value="playOnce">Play Once</option>
            <option value="pingPong">Ping-Pong</option>
          </select>
        </div>

        <label style={{ ...rowStyle, cursor: 'pointer', userSelect: 'none' }}>
          <input
            type="checkbox"
            checked={transportReverse}
            onChange={(e) => toolbarActions.setTransportReverse(e.target.checked)}
          />
          <span>Reverse</span>
        </label>

        <div style={rowStyle}>
          <span style={labelStyle}>FPS</span>
          <select
            style={selectStyle}
            value={transportFps}
            onChange={(e) => toolbarActions.setTransportFps(Number(e.target.value))}
          >
            {TRANSPORT_FPS_PRESETS.map((fps) => (
              <option key={fps} value={fps}>{fps}</option>
            ))}
          </select>
        </div>

        <div style={rowStyle}>
          <span style={labelStyle}>Range</span>
          <select
            style={selectStyle}
            value={transportRangeMode}
            onChange={(e) => toolbarActions.setTransportRangeMode(e.target.value as TransportRangeMode)}
          >
            <option value="all">All Frames</option>
            <option value="startEnd">Start/End</option>
            <option value="selected" disabled={!canPlaySelected}>
              Selected{canPlaySelected ? '' : ' (2+ tabs)'}
            </option>
          </select>
        </div>
        {transportRangeMode === 'startEnd' && (
          <div style={rowStyle}>
            <span style={labelStyle}>From</span>
            <select
              style={selectStyle}
              value={Math.min(transportRangeStart, lastIndex)}
              onChange={(e) => toolbarActions.setTransportRangeStart(Number(e.target.value))}
            >
              {screens.map((_id, idx) => (
                <option key={idx} value={idx}>{idx + 1}</option>
              ))}
            </select>
            <span>to</span>
            <select
              style={selectStyle}
              value={Math.min(transportRangeEnd, lastIndex)}
              onChange={(e) => toolbarActions.setTransportRangeEnd(Number(e.target.value))}
            >
              {screens.map((_id, idx) => (
                <option key={idx} value={idx}>{idx + 1}</option>
              ))}
            </select>
          </div>
        )}
      </div>
    );
  }
}

export default connect(
  (state: RootState) => ({
    transportOpen: state.toolbar.transportOpen,
    transportPlaying: state.toolbar.transportPlaying,
    transportMode: state.toolbar.transportMode,
    transportReverse: state.toolbar.transportReverse,
    transportFps: state.toolbar.transportFps,
    transportRangeMode: state.toolbar.transportRangeMode,
    transportRangeStart: state.toolbar.transportRangeStart,
    transportRangeEnd: state.toolbar.transportRangeEnd,
    screens: screensSelectors.getScreens(state),
    selectedFrames: screensSelectors.getSelectedFrames(state),
  }),
  (dispatch: any) => ({
    Toolbar: Toolbar.bindDispatch(dispatch),
  })
)(TransportControlBar_);
