// Which trick the hero does: chosen by the direction held and where they are,
// never the same one twice running.

export const TRICKS = {
  none: ['twist', 'screw', 'star', 'scissor', 'butterfly', 'grab', 'lotus', 'scorpion', 'flare', 'pir_attitude', 'pir_close', 'pir_layback', 'pir_camel', 'stag_l', 'stag_r', 'hurdle_twist'],
  forward: ['flip', 'pike', 'double', 'swan', 'webster', 'arabian', 'cannonball', 'split_flip', 'heron', 'reach_flip'],
  back: ['backflip', 'jackknife', 'gainer', 'full_out', 'eagle', 'kickout', 'straddle', 'knee_grab', 'coil_l', 'coil_r'],
  left: ['axel_l', 'corkscrew_l', 'rodeo', 'stag_l', 'coil_l'],
  right: ['axel_r', 'corkscrew_r', 'rodeo', 'stag_r', 'coil_r'],
  diagonalLeft: ['corkscrew_l', 'axel_l', 'screw', 'arabian'],
  diagonalRight: ['corkscrew_r', 'axel_r', 'screw', 'arabian'],
  line: ['line_spin', 'line_flip', 'line_scissor', 'line_fan', 'line_whirl', 'line_overhead', 'line_cork', 'line_stag', 'line_pretzel', 'line_heron', 'line_knees'],
  wall: ['wallflip', 'wallspin'],
  /** the called tricks, by the direction held with the trick key (see STYLE_NAMES) */
  styleNone: ['st_burst', 'st_chair', 'st_stand'],
  styleForward: ['st_heron', 'st_hook'],
  styleBack: ['st_sail', 'st_shard'],
  styleLeft: ['st_top_l', 'st_blade_l'],
  styleRight: ['st_top_r', 'st_blade_r'],
  /** while diving: the arms stay swept back */
  dive: ['dive_twist', 'dive_screw'],
  /** quick ones, when there is no room for anything longer */
  snap: ['snap_twist', 'snap_tuck', 'snap_kick'],
} as const;

/** what each called trick is called on screen */
export const STYLE_NAMES: Record<string, string> = {
  st_burst: 'Разлом', st_chair: 'Кресло', st_stand: 'Стойка в пустоте', st_heron: 'Цапля', st_hook: 'Крюк',
  st_sail: 'Парус', st_shard: 'Осколок', st_top_l: 'Волчок', st_top_r: 'Волчок', st_blade_l: 'Лезвие', st_blade_r: 'Лезвие',
};

export function styleGroup(x: number, y: number): keyof typeof TRICKS {
  if (y) return y > 0 ? 'styleForward' : 'styleBack';
  if (x) return x < 0 ? 'styleLeft' : 'styleRight';
  return 'styleNone';
}

const ALL = new Set<string>(Object.values(TRICKS).flat());
export const isTrick = (name: string) => ALL.has(name.endsWith('~') ? name.slice(0, -1) : name);

/** random pick that skips what was used lately */
export class Variety {
  private recent: string[] = [];
  constructor(private keep = 2) {}
  pick<T extends string>(list: readonly T[]): T {
    let from = list.filter((n) => !this.recent.includes(n));
    // all of them used lately: anything but the very last
    if (!from.length) from = list.filter((n) => n !== this.recent[this.recent.length - 1]);
    if (!from.length) from = [...list];
    const name = from[Math.floor(Math.random() * from.length)];
    this.recent.push(name);
    if (this.recent.length > this.keep) this.recent.shift();
    return name;
  }
}

export function trickGroup(x: number, y: number): keyof typeof TRICKS {
  if (x && y) return x < 0 ? 'diagonalLeft' : 'diagonalRight';
  if (y) return y > 0 ? 'forward' : 'back';
  if (x) return x < 0 ? 'left' : 'right';
  return 'none';
}
