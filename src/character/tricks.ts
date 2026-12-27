// Which trick the hero does: chosen by the direction held and where they are,
// never the same one twice running.

export const TRICKS = {
  none: ['twist', 'screw', 'spin', 'star', 'scissor', 'butterfly', 'grab', 'lotus', 'scorpion', 'flare', 'windmill'],
  forward: ['flip', 'pike', 'double', 'swan', 'webster', 'arabian', 'cannonball'],
  back: ['backflip', 'layout', 'jackknife', 'gainer', 'full_out', 'eagle', 'kickout'],
  left: ['barrel_l', 'cartwheel_l', 'corkscrew_l', 'rodeo', 'torpedo'],
  right: ['barrel_r', 'cartwheel_r', 'corkscrew_r', 'rodeo', 'torpedo'],
  diagonalLeft: ['corkscrew_l', 'cartwheel_l', 'screw', 'arabian'],
  diagonalRight: ['corkscrew_r', 'cartwheel_r', 'screw', 'arabian'],
  line: ['line_spin', 'line_flip', 'line_scissor', 'line_fan', 'line_whirl', 'line_overhead', 'line_cork'],
  wall: ['wallflip', 'wallspin'],
  /** while diving: the arms stay swept back */
  dive: ['dive_twist', 'dive_screw'],
  /** quick ones, when there is no room for anything longer */
  snap: ['snap_twist', 'snap_tuck', 'snap_roll'],
} as const;

const ALL = new Set<string>(Object.values(TRICKS).flat());
export const isTrick = (name: string) => ALL.has(name.endsWith('~') ? name.slice(0, -1) : name);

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
