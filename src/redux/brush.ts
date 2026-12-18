
import { Toolbar } from './toolbar'
import { Angle360, Brush, Pixel, Transform, Font } from './types'

import * as fp from '../utils/fp'

type CharsetBits = number[];  // TODO ts
type MirrorBits = number; // TODO ts

const MIRROR_X: MirrorBits = Toolbar.MIRROR_X
const MIRROR_Y: MirrorBits = Toolbar.MIRROR_Y

function reverseBits(b: number) {
  const b0 = (b & 1)
  const b1 = (b & 2) >> 1
  const b2 = (b & 4) >> 2
  const b3 = (b & 8) >> 3
  const b4 = (b & 16) >> 4
  const b5 = (b & 32) >> 5
  const b6 = (b & 64) >> 6
  const b7 = (b & 128) >> 7
  return (b0 << 7) | (b1 << 6) | (b2 << 5) | (b3 << 4) | (b4 << 3) | (b5 << 2) | (b6 << 1) | b7
}

function mirrorChar(bits: number[], mirror: MirrorBits) {
  if ((mirror & MIRROR_Y) !== 0) {
    bits.reverse()
  }
  if ((mirror & MIRROR_X) !== 0) {
    for (let i = 0; i < 8; i++) {
      bits[i] = reverseBits(bits[i])
    }
  }
  return bits
}

function rotateChar(charset: CharsetBits, code: number, angle: Angle360) {
  const offs = code*8
  let bits = [...charset.slice(offs, offs+8)]
  if (angle === 0) {
    return bits
  }
  if (angle === 90) {
    let res = Array(8).fill(0)
    for (let y = 0; y < 8; y++) {
      let c = bits[y]
      for (let i = 0; i < 8; i++) {
        res[i] |= ((c & (1<<i))>>i) << (7-y)
      }
    }
    return res
  }
  if (angle === 180) {
    return mirrorChar(bits, MIRROR_X | MIRROR_Y)
  }
  if (angle === 270) {
    let res = Array(8).fill(0)
    for (let y = 0; y < 8; y++) {
      let c = bits[y]
      for (let i = 0; i < 8; i++) {
        res[7-i] |= ((c & (1<<i))>>i) << y
      }
    }
    return res
  }
  return bits
}


// Curated character-rotation families.
//
// The generic bit-exact search below (rotate the glyph, then look for
// another screencode whose bitmap matches exactly) works well for most
// PETSCII characters -- including, somewhat surprisingly, most 4-way
// box-drawing corners -- because those glyphs are true geometric rotations
// of one another down to the bit. But a number of hand-drawn ROM glyphs
// (mostly large diagonal/triangle shapes) are only an *approximation* of a
// true rotation of their sibling glyph -- e.g. $DF is meant to read as a
// 180° turn of $5F, but its bitmap is shifted by a fraction of a pixel row
// relative to a mathematically exact 180° rotation -- so the bit-exact
// search can never discover them on its own; the pair just doesn't look
// pixel-identical no matter how you rotate it.
//
// Each entry below is a 4-member [0°, 90°, 180°, 270°] screencode cycle
// confirmed by hand to represent the same visual shape through all four
// rotations, even though only the 0°/90° (and 180°/270°) pairs within it
// are bit-exact matches of each other. `referenceBits` records the exact
// bitmap each member had in the charset this family was curated against;
// findRotationFamilyResult() verifies every member still matches before
// applying the override, so a font that happens to reuse these screencodes
// for unrelated glyphs (e.g. the PET and VIC-20 "lower" charsets draw a
// dither pattern at $5F instead of this diagonal) safely falls through to
// the ordinary bit-exact search below instead of being misapplied.
const ROTATION_FAMILIES: ReadonlyArray<{ codes: number[]; referenceBits: number[][] }> = [
  {
    // $5F/$69 are a true bit-exact 90°/270° rotation pair (plain diagonal
    // triangle); $DF/$E9 are their reverse-video (+$80) counterparts, which
    // read as the 180°/270° turns of the shape even though they're not
    // exact bitwise rotations of $5F/$69.
    codes: [0x5F, 0x69, 0xDF, 0xE9],
    referenceBits: [
      [0xFF, 0x7F, 0x3F, 0x1F, 0x0F, 0x07, 0x03, 0x01], // $5F
      [0xFF, 0xFE, 0xFC, 0xF8, 0xF0, 0xE0, 0xC0, 0x80], // $69
      [0x00, 0x80, 0xC0, 0xE0, 0xF0, 0xF8, 0xFC, 0xFE], // $DF
      [0x00, 0x01, 0x03, 0x07, 0x0F, 0x1F, 0x3F, 0x7F], // $E9
    ],
  },
];

// Resolves ANY of the 16 (mirror, rotate) combinations against a curated
// 4-member [0°, 90°, 180°, 270°] family, not just pure rotations.
//
// The family's own 4 codes/referenceBits only curate the *rotation* axis
// (codes[i] = codes[0] rotated i*90°), but every pure-mirror and
// mirror+rotate combination is derivable from that same 4-cycle via plain
// dihedral-group composition, without needing any extra curated data:
//   - `mirror === MIRROR_X | MIRROR_Y` (both axes) is a coordinate identity
//     *for any bitmap, always* -- `rotateChar`'s own angle===180 branch
//     above literally computes it as `mirrorChar(bits, MIRROR_X|MIRROR_Y)`,
//     so "mirror both, rotate 0" and "mirror none, rotate 180" are the
//     exact same operation by construction: `idx -> (idx+2) % 4`.
//   - `mirror === MIRROR_X` alone was verified bit-exact against the real
//     C64 charset for this family (mirrorX($5F) === $69 and
//     mirrorX($DF) === $E9, bit for bit) -- i.e. pure horizontal mirroring
//     happens to coincide with a 90° rotation for this family's diagonal
//     shape. Composed with the family's own rotation cycle, mirroring
//     always lands exactly one 90°-pair away from the post-rotation index:
//     `idx -> idx XOR 1` (swaps 0<->1 and 2<->3).
//   - `mirror === MIRROR_Y` alone is then whatever's left after undoing
//     the X mirror from the X+Y identity above (mirrorY = mirrorX ∘
//     mirrorXY, since mirrorX is self-inverse): `idx -> ((idx+2)%4) XOR 1`.
// All four formulas were additionally cross-checked by hand against direct
// bit computation (rotateChar+mirrorChar applied to the curated reference
// bitmaps) for several (mirror, rotate) pairs before relying on them here.
function findFamilyResult(
  charset: CharsetBits,
  code: number,
  mirror: MirrorBits,
  angle: Angle360
): number | null {
  if (mirror === 0 && angle === 0) return null;
  for (const family of ROTATION_FAMILIES) {
    const idx = family.codes.indexOf(code);
    if (idx === -1) continue;
    const allMatch = family.codes.every((c, i) => {
      const offs = c * 8;
      const ref = family.referenceBits[i];
      for (let b = 0; b < 8; b++) {
        if (charset[offs + b] !== ref[b]) return false;
      }
      return true;
    });
    if (!allMatch) continue;
    const idxAfterRotate = (idx + angle / 90) % 4;
    let idxFinal: number;
    if (mirror === 0) {
      idxFinal = idxAfterRotate;
    } else if (mirror === MIRROR_X) {
      idxFinal = idxAfterRotate ^ 1;
    } else if (mirror === MIRROR_Y) {
      idxFinal = ((idxAfterRotate + 2) % 4) ^ 1;
    } else {
      // MIRROR_X | MIRROR_Y
      idxFinal = (idxAfterRotate + 2) % 4;
    }
    return family.codes[idxFinal];
  }
  return null;
}

function findTransformed(
  charset: CharsetBits,
  code: number,
  mirror: MirrorBits,
  angle: Angle360
) {
  // This identity check is a must-have here due to duplicate 8x8 blocks in
  // the character set.  If there's no transformation applied to the current
  // character, just return the original screencode rather than another one
  // that may be bit-wise equivalent.
  if (mirror === 0 && angle === 0) {
    return code
  }
  // Curated families take priority over the generic bit-exact search --
  // see findFamilyResult's comment for how pure-mirror and mirror+rotate
  // combinations are derived from the family's curated rotation cycle.
  const familyResult = findFamilyResult(charset, code, mirror, angle);
  if (familyResult !== null) {
    return familyResult;
  }
  // VDC fonts carry 512 glyphs (lower + alt bank).  Search the bank the
  // input glyph lives in so an alt-bank glyph doesn't get collapsed to
  // the lower bank.  For non-VDC fonts (256+overlay) the search range
  // stays 0..255, identical to the previous behaviour.
  const totalGlyphs = Math.floor(charset.length / 8);
  let searchStart = 0;
  let searchEnd = 256;
  if (totalGlyphs >= 512 && code >= 256) {
    searchStart = 256;
    searchEnd = 512;
  }
  const rotchar = rotateChar(charset, code, angle)
  const flippedChar = mirrorChar(rotchar, mirror)
  for (let ci = searchStart; ci < searchEnd; ci++) {
    let equals = true
    for (let i = 0; i < 8; i++) {
      if (charset[ci*8 + i] !== flippedChar[i]) {
        equals = false
        break
      }
    }
    if (equals) {
      return ci
    }
  }
  return code
}

export function findTransformedChar(font: Font, code: number, xform: Transform) {
  return findTransformed(font.bits, code, xform.mirror, xform.rotate)
}

export function findInverseChar(font: Font, code: number) {
  const fontData = font.bits
  const offs = code*8
  let bits = fontData.slice(offs, offs+8).map(v => (~v) & 255)

  for (let ci = 0; ci < 256; ci++) {
    let equals = true
    for (let i = 0; i < 8; i++) {
      if (fontData[ci*8 + i] !== bits[i]) {
        equals = false
        break
      }
    }
    if (equals) {
      return ci
    }
  }
  return code
}

/** Returns a copy of `brush` with every cell whose screencode is a literal
 *  space ($20, masked to the low byte so it also matches a stray
 *  ALT-bank-biased $120 from raw generator output -- see
 *  utils/vdcAttr.ts's encodeVdcGeneratedPixel doc comment for that
 *  convention) marked `transparent: true`.
 *
 *  Used by the Brush tool's Shift modifier (FramebufferView.brushDraw/its
 *  live-placement preview in containers/Editor.tsx) to treat $20 as a
 *  transient transparent/skip marker for a single paste, without mutating
 *  the captured brush itself. This deliberately only sets the
 *  `transparent` flag and leaves `code` untouched -- both setBrush's own
 *  transparency handling (redux/editor.ts) and the brush-overlay preview's
 *  rendering (components/CharGrid.tsx) already treat `pixel.transparent
 *  === true` as "leave the destination cell alone" / "render as
 *  see-through" for both VDC and non-VDC frames, so reusing that exact
 *  flag means no other code needs to change. */
export function markSpaceCellsTransparent(brush: Brush): Brush {
  return {
    ...brush,
    framebuf: brush.framebuf.map((row) =>
      row.map((pix) => ((pix.code & 0xff) === 0x20 ? { ...pix, transparent: true } : pix)),
    ),
  };
}

export function mirrorBrush(brush: Brush, brushTransform: Transform, font: Font) {
  const fontData = font.bits
  if (brush === null) {
    return null
  }
  const { mirror, rotate } = brushTransform
  if (rotate === 0 && mirror === 0) {
    return brush
  }
  const { framebuf } = brush
  const charset = fontData
  const { max } = brush.brushRegion
  let width = max.col+1
  let height = max.row+1
  if (rotate === 90 || rotate === 270) {
    width = max.row+1
    height = max.col+1
  }

  const nullpix = { code: 0, color: 0 };
  const fb = fp.mkArray(height, () => fp.mkArray(width, () => nullpix));
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let pix: Pixel = nullpix;
      if (rotate === 0) {
        pix = framebuf[y][x]
      } else if (rotate === 90) {
        pix = framebuf[x][height-y-1]
      } else if (rotate === 180) {
        pix = framebuf[height-y-1][width-x-1]
      } else if (rotate === 270) {
        pix = framebuf[width-x-1][y]
      }
      fb[y][x] = pix
    }
  }
  const rowsYFlipped =
    (mirror & MIRROR_Y) !== 0 ? [...fb].reverse() : fb

  const fbRows: Pixel[][] =
    (mirror & MIRROR_X) !== 0 ?
      rowsYFlipped.map(row => [...row].reverse()) :
      rowsYFlipped

  return {
    ...brush,
    brushRegion: {
      min: { row: 0, col: 0 },
      max: { row: height-1, col: width-1 }
    },
    framebuf: fbRows.map(row => {
      return row.map((pix) => {
        // Preserve every field on the pixel (VDC `attr`/`transparent` in
        // particular) and only overwrite `code` -- the previous code
        // rebuilt each pixel as `{ code, color }`, silently dropping the
        // REVERSE/UNDERLINE/BLINK/ALT attribute byte and transparency flag
        // on every brush mirror/rotate.
        return {
          ...pix,
          code: findTransformed(charset, pix.code, mirror, rotate),
        }
      })
    })
  }
}
