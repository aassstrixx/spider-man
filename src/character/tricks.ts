// Which trick the hero does: chosen by the direction held and where they are,
// never the same one twice running.

export const TRICKS = {
  none: ['twist', 'screw', 'star', 'scissor', 'butterfly', 'grab', 'lotus', 'scorpion', 'flare', 'pir_attitude', 'pir_close', 'pir_layback', 'pir_camel', 'stag_l', 'stag_r', 'hurdle_twist', 'toe_touch', 'ring_leap', 'spider_spin', 'heel_click', 'cradle', 'airflare'],
  forward: ['flip', 'pike', 'double', 'swan', 'webster', 'arabian', 'cannonball', 'split_flip', 'heron', 'reach_flip', 'barani', 'rudy', 'triple', 'lunge_flip'],
  back: ['backflip', 'jackknife', 'gainer', 'full_out', 'eagle', 'kickout', 'straddle', 'knee_grab', 'coil_l', 'coil_r', 'back_full', 'kip', 'seat_drop'],
  left: ['axel_l', 'corkscrew_l', 'rodeo', 'stag_l', 'coil_l', 'method', 'dragon'],
  right: ['axel_r', 'corkscrew_r', 'rodeo', 'stag_r', 'coil_r', 'melon', 'japan'],
  diagonalLeft: ['corkscrew_l', 'axel_l', 'screw', 'arabian', 'barani', 'method'],
  diagonalRight: ['corkscrew_r', 'axel_r', 'screw', 'arabian', 'rudy', 'japan'],
  line: ['line_spin', 'line_flip', 'line_scissor', 'line_fan', 'line_whirl', 'line_overhead', 'line_cork', 'line_stag', 'line_pretzel', 'line_heron', 'line_knees',
    'line_lay_turn', 'line_upend', 'line_method', 'line_toes', 'line_scythe', 'line_attitude', 'line_chair_turn', 'line_ring', 'line_kip', 'line_coil'],
  wall: ['wallflip', 'wallspin'],
  /** the called tricks, by the direction held with the trick key (see STYLE_NAMES) */
  styleNone: ['st_burst', 'st_chair', 'st_stand'],
  styleForward: ['st_heron', 'st_hook'],
  styleBack: ['st_sail', 'st_shard'],
  styleLeft: ['st_top_l', 'st_blade_l'],
  styleRight: ['st_top_r', 'st_blade_r'],
  /** while diving: the arms stay swept back */
  dive: ['dive_twist', 'dive_screw', 'dive_coil', 'dive_scissor', 'dive_tuck'],
  /** quick ones, when there is no room for anything longer */
  snap: ['snap_twist', 'snap_tuck', 'snap_kick', 'snap_method', 'snap_pike'],
  /** after letting go, by how he flies: going up, dropping fast, racing level */
  rising: ['backflip', 'double', 'flip', 'gainer', 'full_out', 'eagle', 'webster', 'arabian', 'cannonball', 'lotus', 'straddle', 'knee_grab', 'heron', 'split_flip', 'pir_attitude', 'pir_close',
    'barani', 'back_full', 'rudy', 'triple', 'kip', 'lunge_flip', 'seat_drop', 'toe_touch', 'ring_leap'],
  falling: ['swan', 'star', 'screw', 'scorpion', 'eagle', 'butterfly', 'pir_layback', 'pir_camel', 'stag_l', 'stag_r', 'cradle', 'airflare', 'dragon', 'spider_spin', 'method', 'ring_leap'],
  racing: ['coil_l', 'coil_r', 'corkscrew_l', 'corkscrew_r', 'reach_flip', 'rodeo', 'flare', 'butterfly', 'grab', 'kickout', 'axel_l', 'axel_r', 'stag_l', 'stag_r', 'hurdle_twist',
    'method', 'melon', 'japan', 'heel_click', 'barani', 'airflare', 'dragon'],
  /** on a fresh line, by how the arc runs */
  lineRising: ['line_flip', 'line_fan', 'line_scissor', 'line_heron', 'line_overhead', 'line_upend', 'line_kip', 'line_toes', 'line_lay_turn', 'line_scythe'],
  lineRacing: ['line_whirl', 'line_cork', 'line_stag', 'line_overhead', 'line_pretzel', 'line_method', 'line_coil', 'line_ring', 'line_attitude', 'line_scythe'],
  lineEasy: ['line_spin', 'line_stag', 'line_pretzel', 'line_knees', 'line_scissor', 'line_chair_turn', 'line_lay_turn', 'line_attitude', 'line_toes', 'line_upend'],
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

/** how many turns a flight is good for: 1 to 3 after letting go, 0 to 2 on a fresh line */
export function howMany(onLine: boolean, r = Math.random()): number {
  return onLine ? (r < 0.12 ? 0 : r < 0.62 ? 1 : 2) : (r < 0.45 ? 1 : r < 0.82 ? 2 : 3);
}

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
