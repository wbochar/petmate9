import {
  computeInitialPlaybackState,
  computeNextPlaybackStep,
  resolveEffectiveFrameIndices,
} from './transportPlayback';

describe('computeInitialPlaybackState', () => {
  it('starts at position 0, direction 1 when not reversed', () => {
    expect(computeInitialPlaybackState(false, 5)).toEqual({ position: 0, direction: 1 });
  });

  it('starts at the last position, direction -1 when reversed', () => {
    expect(computeInitialPlaybackState(true, 5)).toEqual({ position: 4, direction: -1 });
  });

  it('clamps to position 0 for an empty sequence even when reversed', () => {
    expect(computeInitialPlaybackState(true, 0)).toEqual({ position: 0, direction: -1 });
  });
});

describe('computeNextPlaybackStep', () => {
  it('sequenceLength <= 1: loop/pingPong never advance and never stop', () => {
    const state = { position: 0, direction: 1 as const };
    expect(computeNextPlaybackStep(state, 1, 'loop', false)).toEqual({ state, stopped: false });
    expect(computeNextPlaybackStep(state, 0, 'pingPong', false)).toEqual({ state, stopped: false });
  });

  it('sequenceLength <= 1: playOnce stops immediately', () => {
    const state = { position: 0, direction: 1 as const };
    const result = computeNextPlaybackStep(state, 1, 'playOnce', false);
    expect(result.stopped).toBe(true);
  });

  describe('loop mode', () => {
    it('advances forward and wraps to 0 past the end', () => {
      let state = { position: 0, direction: 1 as const };
      const r1 = computeNextPlaybackStep(state, 3, 'loop', false);
      expect(r1).toEqual({ state: { position: 1, direction: 1 }, stopped: false });
      const r2 = computeNextPlaybackStep(r1.state, 3, 'loop', false);
      expect(r2.state.position).toBe(2);
      const r3 = computeNextPlaybackStep(r2.state, 3, 'loop', false);
      expect(r3).toEqual({ state: { position: 0, direction: 1 }, stopped: false });
    });

    it('advances backward and wraps to the end when reverse is set', () => {
      const state = { position: 0, direction: -1 as const };
      const result = computeNextPlaybackStep(state, 3, 'loop', true);
      expect(result).toEqual({ state: { position: 2, direction: -1 }, stopped: false });
    });

    it('never stops', () => {
      const state = { position: 2, direction: 1 as const };
      const result = computeNextPlaybackStep(state, 3, 'loop', false);
      expect(result.stopped).toBe(false);
    });
  });

  describe('playOnce mode', () => {
    it('advances forward and stops exactly at the last frame', () => {
      let state = { position: 0, direction: 1 as const };
      let result = computeNextPlaybackStep(state, 3, 'playOnce', false);
      expect(result.stopped).toBe(false);
      expect(result.state.position).toBe(1);
      result = computeNextPlaybackStep(result.state, 3, 'playOnce', false);
      expect(result.stopped).toBe(true);
      expect(result.state.position).toBe(2);
    });

    it('advances backward and stops exactly at the first frame when reversed', () => {
      let state = { position: 2, direction: -1 as const };
      let result = computeNextPlaybackStep(state, 3, 'playOnce', true);
      expect(result.stopped).toBe(false);
      expect(result.state.position).toBe(1);
      result = computeNextPlaybackStep(result.state, 3, 'playOnce', true);
      expect(result.stopped).toBe(true);
      expect(result.state.position).toBe(0);
    });
  });

  describe('pingPong mode', () => {
    it('bounces off the far end and reverses direction without repeating the endpoint', () => {
      // sequenceLength=4: positions 0,1,2,3. Starting at 2 moving forward (+1).
      let state = { position: 2, direction: 1 as const };
      let result = computeNextPlaybackStep(state, 4, 'pingPong', false);
      expect(result).toEqual({ state: { position: 3, direction: 1 }, stopped: false });
      // Next tick would overshoot past 3 -- bounce back to direction -1, landing on 2.
      result = computeNextPlaybackStep(result.state, 4, 'pingPong', false);
      expect(result).toEqual({ state: { position: 2, direction: -1 }, stopped: false });
    });

    it('bounces off the near end and reverses direction', () => {
      let state = { position: 1, direction: -1 as const };
      let result = computeNextPlaybackStep(state, 4, 'pingPong', false);
      expect(result).toEqual({ state: { position: 0, direction: -1 }, stopped: false });
      result = computeNextPlaybackStep(result.state, 4, 'pingPong', false);
      expect(result).toEqual({ state: { position: 1, direction: 1 }, stopped: false });
    });

    it('never stops, continuing to bounce indefinitely', () => {
      let state = computeInitialPlaybackState(false, 3);
      for (let i = 0; i < 20; i++) {
        const result = computeNextPlaybackStep(state, 3, 'pingPong', false);
        expect(result.stopped).toBe(false);
        expect(result.state.position).toBeGreaterThanOrEqual(0);
        expect(result.state.position).toBeLessThan(3);
        state = result.state;
      }
    });
  });
});

describe('resolveEffectiveFrameIndices', () => {
  const screens = [100, 200, 300, 400, 500]; // framebuf ids at indices 0..4

  it("'all' mode returns every screen-list index in order", () => {
    expect(resolveEffectiveFrameIndices('all', 0, 0, screens, [])).toEqual([0, 1, 2, 3, 4]);
  });

  it("'all' mode on an empty project returns an empty array", () => {
    expect(resolveEffectiveFrameIndices('all', 0, 0, [], [])).toEqual([]);
  });

  it("'startEnd' mode returns the inclusive index range", () => {
    expect(resolveEffectiveFrameIndices('startEnd', 1, 3, screens, [])).toEqual([1, 2, 3]);
  });

  it("'startEnd' mode normalizes a reversed start/end into ascending order", () => {
    expect(resolveEffectiveFrameIndices('startEnd', 3, 1, screens, [])).toEqual([1, 2, 3]);
  });

  it("'startEnd' mode clamps out-of-range indices", () => {
    expect(resolveEffectiveFrameIndices('startEnd', -5, 99, screens, [])).toEqual([0, 1, 2, 3, 4]);
  });

  it("'selected' mode maps framebuf ids to their current screen-list index, in selection order", () => {
    expect(resolveEffectiveFrameIndices('selected', 0, 0, screens, [400, 100])).toEqual([3, 0]);
  });

  it("'selected' mode drops ids no longer present in the screen list", () => {
    expect(resolveEffectiveFrameIndices('selected', 0, 0, screens, [400, 999, 100])).toEqual([3, 0]);
  });

  it("'selected' mode returns an empty array when nothing is selected", () => {
    expect(resolveEffectiveFrameIndices('selected', 0, 0, screens, [])).toEqual([]);
  });
});
