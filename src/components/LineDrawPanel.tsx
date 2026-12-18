import React, { useCallback } from 'react';
import { connect } from 'react-redux';

import { Toolbar } from '../redux/toolbar';
import { RootState } from '../redux/types';

// ---- Style constants matching the dark UI theme ----

const checkboxRow: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: '6px',
  fontSize: '11px',
  color: 'var(--panel-btn-color)',
  padding: '4px 0',
  userSelect: 'none',
};

// ---- Connected LineDrawPanel ----

interface LineDrawPanelStateProps {
  lineDrawChunkyMode: boolean;
  lineDrawMergeMode: boolean;
  lineDrawActive: boolean;
}

interface LineDrawPanelDispatchProps {
  Toolbar: ReturnType<typeof Toolbar.bindDispatch>;
}

type LineDrawPanelProps = LineDrawPanelStateProps & LineDrawPanelDispatchProps;

function LineDrawPanel({
  lineDrawChunkyMode,
  lineDrawMergeMode,
  lineDrawActive,
  Toolbar: toolbarActions,
}: LineDrawPanelProps) {
  const handleToggle = useCallback(() => {
    toolbarActions.setLineDrawChunkyMode(!lineDrawChunkyMode);
  }, [toolbarActions, lineDrawChunkyMode]);

  const handleMergeToggle = useCallback(() => {
    toolbarActions.setLineDrawMergeMode(!lineDrawMergeMode);
  }, [toolbarActions, lineDrawMergeMode]);

  return (
    <div style={{ padding: '4px', display: 'flex', flexDirection: 'column', gap: '4px' }}>
      <label style={checkboxRow}>
        <input
          type="checkbox"
          checked={lineDrawChunkyMode}
          onChange={handleToggle}
          style={{ accentColor: '#6af' }}
        />
        Chunky Pixel Mode
      </label>
      <label
        style={{ ...checkboxRow, opacity: lineDrawChunkyMode ? 1 : 0.5 }}
        title={lineDrawChunkyMode ? undefined : 'Only applies in Chunky Pixel Mode'}
      >
        <input
          type="checkbox"
          checked={lineDrawMergeMode}
          disabled={!lineDrawChunkyMode}
          onChange={handleMergeToggle}
          style={{ accentColor: '#6af' }}
        />
        Merge Line
      </label>
      <div style={{ fontSize: '9px', color: 'var(--panel-hint-color)', lineHeight: '1.3' }}>
        {lineDrawActive
          ? 'Click to draw next segment. Escape to finish.'
          : 'Click on the canvas to set the start point.'}
      </div>
    </div>
  );
}

export default connect(
  (state: RootState) => ({
    lineDrawChunkyMode: state.toolbar.lineDrawChunkyMode,
    lineDrawMergeMode: state.toolbar.lineDrawMergeMode,
    lineDrawActive: state.toolbar.lineDrawActive,
  }),
  (dispatch: any) => ({
    Toolbar: Toolbar.bindDispatch(dispatch),
  })
)(LineDrawPanel);
