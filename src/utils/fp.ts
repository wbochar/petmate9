
// Make a new array and initialize with f(idx)
export const mkArray = <T>(n: number, f: (idx: number) => T): T[] => {
  let arr = Array(n).fill(0)
  for (let i = 0; i < n; i++) {
    arr[i] = f(i)
  }
  return arr
}

export const arraySet = <T>(arr: T[], idx: number, newVal: T): T[] => {
  return arr.map((v,i) => {
    if (i === idx) {
      return newVal
    }
    return v
  })
}

export const arrayInsertAt = <T>(arr: T[], idx: number, val: T): T[] => {
  return [...arr.slice(0, idx), val, ...arr.slice(idx)]
}

export const arrayRemoveAt = <T>(arr: T[], idx: number): T[] => {
  return [...arr.slice(0, idx), ...arr.slice(idx + 1)]
}

// Move a group of elements (identified by value, e.g. framebuf ids) so they
// sit as one contiguous block immediately before `dropBefore`, preserving
// their original relative order. Used for FramebufferTabs' group-drag
// reorder (dragging one of several Ctrl/Cmd+Click multi-selected tabs moves
// the whole selection together). Returns `arr` unchanged (same reference)
// when `dropBefore` is itself one of `movedIds` (dropping inside the
// dragged block is a no-op) or when `movedIds` is empty.
export const arrayMoveGroup = <T>(arr: T[], movedIds: T[], dropBefore: T): T[] => {
  if (movedIds.length === 0 || movedIds.includes(dropBefore)) {
    return arr;
  }
  const movedSet = new Set(movedIds);
  // Preserve selection order among the moved items (not their order within
  // `arr`), matching FramebufferTabs' "frames re-inserted in the order they
  // were selected/dragged" semantics.
  const moved = movedIds.filter((id) => arr.includes(id));
  const rest = arr.filter((id) => !movedSet.has(id));
  const dropIdx = rest.indexOf(dropBefore);
  if (dropIdx === -1) {
    // dropBefore no longer exists (shouldn't normally happen) -- append at the end.
    return [...rest, ...moved];
  }
  return [...rest.slice(0, dropIdx), ...moved, ...rest.slice(dropIdx)]
}

export const maybeDefault = <T>(val: (T | undefined | null), defaultVal: T): T => {
  if (val === undefined || val === null) {
    return defaultVal;
  }
  return val;
}

export const maybe = <T, S>(val: (T | undefined | null), defaultVal: S, f: (v: T) => S): S => {
  if (val === undefined || val === null) {
    return defaultVal
  }
  return f(val)
}
