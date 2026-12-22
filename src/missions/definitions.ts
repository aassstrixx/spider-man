// Original story and side content for The Broken Dimension.
import { Vector3 } from 'three';
import type { MissionDef } from './types';
import type { WorldManager } from '../world/WorldManager';
import { arenaPoint, BRIDGE_Y, BRIDGE_Z, RAIL_X, RAIL_Y } from '../world/layout';

const v = (x: number, y: number, z: number) => new Vector3(x, y, z);

export function buildMissions(world: WorldManager): MissionDef[] {
  const start = v(world.city.start.x, world.city.start.y, world.city.start.z);
  const roof = (x: number, z: number) => world.roofNear(x, z);
  const above = (p: Vector3, h: number) => p.clone().add(v(0, h, 0));

  // rings hang in the street canyons, where there is always a wall to hook
  const ringA = v(400, 40, -70), ringB = v(400, 46, 0), ringC = v(320, 48, 0);
  const spot = (name: Parameters<typeof arenaPoint>[0]) => { const p = arenaPoint(name); return v(p.x, p.y, p.z); };
  const arena1 = spot('binder'), arena2 = spot('ambush'), finalArena = spot('rival');

  const story: MissionDef = {
    id: 'misprint', title: 'Разлом тиража', kind: 'story',
    steps: [
      {
        type: 'cine', unmasked: true,
        shots: [
          // down on to the red steps from high behind, with the whole lit square ahead
          { from: above(start, 44).add(v(-7, 0, -31)), to: above(start, 8).add(v(-3, 0, -11)), look: above(start, 3).add(v(13, 0, 60)), dur: 5, fov: 62 },
          { from: start.clone().add(v(3.5, 1.3, 5.6)), to: start.clone().add(v(1.6, 1.7, 2.2)), look: start.clone().add(v(0, 1.55, 0)), dur: 5.5, fov: 40 },
        ],
        lines: [
          { who: 'Нико', text: 'Площадь Фонарей. Здесь никто не смотрит под ноги — только на экраны. Обычно всё на своих местах.' },
          { who: 'Нико', text: 'Сегодня небо треснуло над рекой, и из трещины что-то вышло.' },
        ],
      },
      {
        type: 'goto', text: 'Доберись до трещин: пролети через метки на тросе',
        points: [ringA, ringB, ringC], radius: 9,
        say: { who: 'Нико', text: 'Маска на месте. Трос заряжен. Поехали.' },
      },
      {
        type: 'chase', text: 'Догони дрон, укравший осколок разлома', speed: 21,
        path: [above(ringC, 4), v(240, 44, 0), v(240, 44, -80), v(240, 46, -160), v(160, 46, -160), v(80, 50, -160), v(-80, 46, -160), v(-160, 46, -160), v(-160, 74, -240), above(arena2, 12)],
        say: { who: 'Нико', text: 'Эй! Этот осколок держит трещину открытой. Верни!' },
      },
      {
        type: 'fight', text: 'Отбейся от Корректоров  (F — удар, V — уклонение)', at: arena2, waves: [['grunt', 'grunt'], ['grunt', 'grunt', 'drone']],
        say: { who: 'Корректор', text: 'Обнаружена опечатка. Приступаем к исправлению.' },
      },
      {
        type: 'fight', text: 'Переплётчика пробивает только разряд  (Q — удар, удержать Q — взрыв)', at: arena1, waves: [['brute', 'grunt'], ['brute', 'drone', 'drone']],
        say: { who: 'Нико', text: 'Опечатка? Сейчас я вам такую поправку внесу.' },
      },
      {
        type: 'cine',
        shots: [{ from: above(finalArena, 16).add(v(-26, 0, 18)), to: above(finalArena, 6).add(v(-9, 0, 7)), look: above(finalArena, 1.5), dur: 4.5, fov: 50 }],
        lines: [{ who: 'Эхо', text: 'Привет, Нико. В моей версии города ты не справился.' }],
      },
      {
        type: 'fight', text: 'Победи Эхо на крыше за мостом', at: finalArena, waves: [['echo']],
        say: { who: 'Эхо', text: 'Один из нас — лишняя копия. Это не я.' },
      },
      {
        type: 'cine',
        shots: [
          { from: above(finalArena, 4).add(v(7, 0, 5)), to: above(finalArena, 3).add(v(4, 0, 2.5)), look: above(finalArena, 1.3), dur: 4.5, fov: 45 },
          { from: above(finalArena, 40).add(v(40, 0, -40)), to: above(finalArena, 90).add(v(64, 0, -64)), look: above(finalArena, -10).add(v(-100, 0, 100)), dur: 6, fov: 62 },
        ],
        lines: [
          { who: 'Нико', text: 'Я не твоя копия. И проигрывать за тебя не собираюсь.' },
          { who: 'Нико', text: 'Трещина закрылась. Но осколки разлетелись по всему городу. Работы много.' },
        ],
      },
    ],
  };

  const raceStart = v(-80, 0, 100);
  const rescueAt = v(-240, 0, -31);
  const patrol = v(400, 0, 0);
  const shards: Vector3[] = [
    above(roof(-110, -20), 2), above(roof(-260, 200), 2), v(RAIL_X, RAIL_Y + 2, -60), v(0, BRIDGE_Y + 2, BRIDGE_Z),
    v(44, 79.5, BRIDGE_Z), above(roof(200, 0), 2), above(roof(330, -90), 2), above(roof(480, 130), 2),
    above(roof(-520, -200), 2), above(roof(-420, 330), 2), above(roof(620, -300), 2), v(-400, 2, 11),
  ];

  return [
    story,
    {
      id: 'race', title: 'Испытание скорости', kind: 'side', start: raceStart,
      steps: [{
        type: 'race', text: 'Пройди все метки до конца таймера', time: 62,
        points: [v(-80, 30, 150), v(-30, 30, 170), v(80, 45, 120), v(160, 60, 40), v(80, 40, -80), v(20, 40, -240), v(-80, 32, -190), above(raceStart, 30)],
      }],
    },
    {
      id: 'rescue', title: 'Спасение на перекрёстке', kind: 'side', start: v(-240, 0, -18),
      steps: [
        { type: 'rescue', text: 'Отнеси жителя от разлома в безопасное место (E)', at: rescueAt, safe: v(-160, 0, -31), say: { who: 'Житель', text: 'Помогите! Асфальт под ногами превращается в бумагу!' } },
        { type: 'rescue', text: 'Ещё один человек дальше по улице (E)', at: v(-320, 0, -40), safe: v(-160, 0, -31) },
      ],
    },
    {
      id: 'shards', title: 'Осколки разлома', kind: 'side', start: v(-240, 0, 80),
      steps: [{ type: 'collect', text: 'Собери осколки по всему городу', points: shards }],
    },
    {
      id: 'patrol', title: 'Патруль в Неоновом квартале', kind: 'side', start: patrol,
      steps: [{ type: 'fight', text: 'Разгони патруль Корректоров', at: patrol, waves: [['grunt', 'grunt', 'grunt'], ['brute', 'drone', 'grunt']] }],
    },
  ];
}
