import { RootState } from './types'

export function getScreens(state: RootState) {
  return state.screens.list
}

export function getCurrentScreenIndex(state: RootState) {
  return state.screens.current
}

export function getCurrentScreenFramebufIndex(state: RootState) {
  const idx = getCurrentScreenIndex(state)
  const screens = getScreens(state)
  if (idx !== null && idx < screens.length) {
    return screens[idx]
  }
  return null;
}

/** Ordered (selection-order) array of framebuf ids multi-selected via
 *  Ctrl/Cmd+Click on their tab. See Screens.selectedFrames's doc comment. */
export function getSelectedFrames(state: RootState) {
  return state.screens.selectedFrames
}

