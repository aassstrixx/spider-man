// Which trick the hero does: chosen by the direction held and where they are,
// never the same one twice running.

export const TRICKS = {
  none: ['twist', 'screw', 'spin', 'star', 'scissor'],
  forward: ['flip', 'pike', 'double', 'swan'],
  back: ['backflip', 'layout', 'jackknife'],
  left: ['barrel_l', 'cartwheel_l', 'corkscrew_l'],
  right: ['barrel_r', 'cartwheel_r', 'corkscrew_r'],
  diagonalLeft: ['corkscrew_l', 'cartwheel_l', 'screw'],
  diagonalRight: ['corkscrew_r', 'cartwheel_r', 'screw'],
  line: ['line_spin', 'line_flip', 'line_scissor', 'line_fan'],
  wall: ['wallflip', 'wallspin'],
} as const;

const ALL = new Set<string>(Object.values(TRICKS).flat());
export const isTrick = (name: string) => ALL.has(name);

/** random pick that skips what was used lately */
export class Variety {
  private recent: string[] = [];
  pick<T extends string>(list: readonly T[]): T {
    const fresh = list.filter((n) => !this.recent.includes(n));
    const from = fresh.length ? fresh : list;
    const name = from[Math.floor(Math.random() * from.length)];
    this.recent.push(name);
    if (this.recent.length > 2) this.recent.shift();
    return name;
  }
}

export function trickGroup(x: number, y: number): keyof typeof TRICKS {
  if (x && y) return x < 0 ? 'diagonalLeft' : 'diagonalRight';
  if (y) return y > 0 ? 'forward' : 'back';
  if (x) return x < 0 ? 'left' : 'right';
  return 'none';
}
