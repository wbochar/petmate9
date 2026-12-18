import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { connect } from 'react-redux';
import { bindActionCreators } from 'redux';

import Modal from '../components/Modal';
import { RootState, Framebuf } from '../redux/types';
import { Toolbar } from '../redux/toolbar';
import * as screens from '../redux/screens';
import { RENAME_FRAME_TEMPLATES, resolveFrameName } from '../redux/screens';
import * as screensSelectors from '../redux/screensSelectors';
import * as selectors from '../redux/selectors';
import { frameNamingTokens } from '../utils/platformChecks';

import common from './ModalCommon.module.css';

type RenameScope = 'all' | 'selected';

interface RenameFramesStateProps {
  showRenameFrames: boolean;
  allFramebufIds: number[];
  selectedFramebufIds: number[];
  getFramebufByIndex: (fbid: number) => Framebuf | null;
}

interface RenameFramesDispatchProps {
  Toolbar: any;  // TODO ts
  Screens: screens.PropsFromDispatch;
}

function RenameFramesModal(props: RenameFramesStateProps & RenameFramesDispatchProps) {
  const [templateIdx, setTemplateIdx] = useState(0);
  const [customText, setCustomText] = useState('Frame');
  const [startIndex, setStartIndex] = useState(1);
  const [padWidth, setPadWidth] = useState(3);
  const hasMultiSelection = props.selectedFramebufIds.length >= 2;
  const [scope, setScope] = useState<RenameScope>(hasMultiSelection ? 'selected' : 'all');

  // Re-sync the default scope choice whenever the dialog opens with a
  // different selection state (e.g. opened once with no selection, closed,
  // then reopened after the user multi-selected some frames).
  useEffect(() => {
    if (props.showRenameFrames) {
      setScope(hasMultiSelection ? 'selected' : 'all');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.showRenameFrames]);

  const targetIds = scope === 'selected' && hasMultiSelection
    ? props.selectedFramebufIds
    : props.allFramebufIds;

  const template = RENAME_FRAME_TEMPLATES[templateIdx]?.template ?? RENAME_FRAME_TEMPLATES[0].template;
  const usesCustomText = template.includes('{text}');

  const previewNames = useMemo(() => {
    const preview: string[] = [];
    let n = startIndex;
    for (const fbid of targetIds.slice(0, 3)) {
      const fb = props.getFramebufByIndex(fbid);
      if (!fb) { n++; continue; }
      const { computer, frameType } = frameNamingTokens(fb);
      preview.push(resolveFrameName(template, {
        computer,
        frameType,
        dimensions: `${fb.width}x${fb.height}`,
        customText,
        n,
        padWidth,
      }));
      n++;
    }
    return preview;
  }, [targetIds, template, customText, startIndex, padWidth, props]);

  const handleOK = useCallback(() => {
    props.Toolbar.setShowRenameFrames(false);
    props.Screens.renameFrames(targetIds, template, {
      startIndex,
      padWidth,
      customText,
    });
  }, [props, targetIds, template, startIndex, padWidth, customText]);

  const handleCancel = useCallback(() => {
    props.Toolbar.setShowRenameFrames(false);
  }, [props]);

  return (
    <div>
      <Modal showModal={props.showRenameFrames} contentStyle={{ width: '480px' }}>
        <div className={common.container}>
          <div className={common.title}>Rename All Frames</div>

          <div className={common.colLabel}>Scope</div>
          <label className={common.radio}>
            All Frames ({props.allFramebufIds.length})
            <input
              type="radio"
              name="renameScope"
              value="all"
              checked={scope === 'all'}
              onChange={() => setScope('all')}
            />
            <span className={common.radioMark}></span>
          </label>
          <label className={common.radio}>
            Selected Frames ({props.selectedFramebufIds.length})
            <input
              type="radio"
              name="renameScope"
              value="selected"
              disabled={!hasMultiSelection}
              checked={scope === 'selected'}
              onChange={() => setScope('selected')}
            />
            <span className={common.radioMark}></span>
          </label>

          <div className={common.colLabel} style={{ marginTop: '10px' }}>Naming Scheme</div>
          {RENAME_FRAME_TEMPLATES.map((t, idx) => (
            <label className={common.radio} key={t.template}>
              {t.label}
              <input
                type="radio"
                name="renameTemplate"
                value={idx}
                checked={templateIdx === idx}
                onChange={() => setTemplateIdx(idx)}
              />
              <span className={common.radioMark}></span>
            </label>
          ))}

          {usesCustomText && (
            <div className={common.inlineField} style={{ marginTop: '6px' }}>
              <span className={common.fieldLabel}>Custom Text</span>
              <input
                className={common.textInput}
                type="text"
                value={customText}
                onKeyDown={(e) => e.stopPropagation()}
                onKeyUp={(e) => e.stopPropagation()}
                onChange={(e) => setCustomText(e.target.value)}
              />
            </div>
          )}

          <div className={common.colLabel} style={{ marginTop: '10px' }}>Numbering</div>
          <div className={common.inlineField}>
            <span className={common.fieldLabel} style={{ minWidth: '90px' }}>Start Index</span>
            <input
              className={common.numInput}
              type="text"
              inputMode="numeric"
              value={startIndex}
              onKeyDown={(e) => e.stopPropagation()}
              onKeyUp={(e) => e.stopPropagation()}
              onChange={(e) => setStartIndex(Math.max(0, Number(e.target.value) || 0))}
            />
          </div>
          <div className={common.inlineField}>
            <span className={common.fieldLabel} style={{ minWidth: '90px' }}>Pad Width</span>
            <input
              className={common.numInput}
              type="text"
              inputMode="numeric"
              value={padWidth}
              onKeyDown={(e) => e.stopPropagation()}
              onKeyUp={(e) => e.stopPropagation()}
              onChange={(e) => setPadWidth(Math.max(1, Math.min(10, Number(e.target.value) || 1)))}
            />
          </div>

          <div className={common.colLabel} style={{ marginTop: '10px' }}>Preview</div>
          <div style={{ fontSize: '12px', color: 'var(--subtle-text-color)', lineHeight: '1.6' }}>
            {previewNames.length === 0 ? (
              <div>(no frames in scope)</div>
            ) : (
              previewNames.map((name, i) => <div key={i}>{name}</div>)
            )}
            {targetIds.length > previewNames.length && <div>&hellip;</div>}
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
    return {
      showRenameFrames: state.toolbar.showRenameFrames,
      allFramebufIds: screensSelectors.getScreens(state),
      selectedFramebufIds: screensSelectors.getSelectedFrames(state),
      getFramebufByIndex: (fbid: number) => selectors.getFramebufByIndex(state, fbid),
    };
  },
  (dispatch) => {
    return {
      Toolbar: Toolbar.bindDispatch(dispatch),
      Screens: bindActionCreators(screens.actions, dispatch),
    };
  }
)(RenameFramesModal);
