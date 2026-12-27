// The true street surface of the city, cooked by tools/map/roadbed.ts from the
// planimetric survey (NYC Open Data): where the asphalt is, its medians and the
// plazas closed to traffic, how wide each street really is.
import url from '../../assets/city/roadbed.pack?url';
import type { Street } from './format';

export const enum Paving { Road, Median, Plaza }
export const enum Marks { Surveyed = 1, Closed = 2, BusLane = 4 }

export interface Patch {
  kind: Paving;
  rings: [number, number][][];
  /** per ring, one bit per edge: a kerb stands along it */
  kerbs: Uint8Array[];
}
interface Filed { streets: Int32Array; patches: Patch[] }

/** read the file; a chunk is looked up by "i,j" */
export async function loadRoadbed(): Promise<Map<string, Filed>> {
  const packed = await (await fetch(url)).arrayBuffer();
  const bytes = new Uint8Array(packed);
  const raw = bytes[0] === 0x1f && bytes[1] === 0x8b
    ? await new Response(new Blob([packed]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
    : packed;
  const view = new DataView(raw);
  const headLength = view.getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(raw, 4, headLength))) as { chunks: [number, number, number, number][] };
  const out = new Map<string, Filed>();
  for (const [i, j, offset] of head.chunks) {
    let at = 4 + headLength + offset;
    const u8 = () => view.getUint8(at++);
    const u16 = () => { at += 2; return view.getUint16(at - 2, true); };
    const i16 = () => { at += 2; return view.getInt16(at - 2, true); };
    const i32 = () => { at += 4; return view.getInt32(at - 4, true); };
    const count = u16();
    // (width in dm, shift in dm, marks)
    const streets = new Int32Array(count * 3);
    for (let n = 0; n < count; n++) {
      streets[n * 3] = u16();
      streets[n * 3 + 1] = (u8() << 24) >> 24;
      streets[n * 3 + 2] = u8();
    }
    const patches: Patch[] = [];
    for (let p = u16(); p > 0; p--) {
      const patch: Patch = { kind: u8(), rings: [], kerbs: [] };
      for (let r = u8(); r > 0; r--) {
        const n = u16();
        let x = i32(), z = i32();
        const ring: [number, number][] = [[x / 10, z / 10]];
        for (let a = 1; a < n; a++) {
          x += i16();
          z += i16();
          ring.push([x / 10, z / 10]);
        }
        patch.rings.push(ring);
        patch.kerbs.push(new Uint8Array(raw.slice(at, (at += (n + 7) >> 3))));
      }
      patches.push(patch);
    }
    out.set(`${i},${j}`, { streets, patches });
  }
  return out;
}

/** give the streets of a chunk their surveyed widths and centres */
export function survey(streets: Street[], filed: Filed | undefined) {
  if (!filed || filed.streets.length !== streets.length * 3) return;
  streets.forEach((s, n) => {
    const marks = filed.streets[n * 3 + 2];
    s.width = filed.streets[n * 3] / 10;
    s.shift = filed.streets[n * 3 + 1] / 10;
    s.marks = marks;
    // (a closed plaza: no vehicles, whatever the centreline says)
    if (marks & Marks.Closed) s.flags &= ~7;
  });
}
