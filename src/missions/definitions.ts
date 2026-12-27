// Original story and side content for The Broken Dimension.
import { Vector3 } from 'three';
import type { MissionDef } from './types';
import type { WorldManager } from '../world/WorldManager';
import { data } from '../world/city/data';

const v = (x: number, y: number, z: number) => new Vector3(x, y, z);

export function buildMissions(world: WorldManager): MissionDef[] {
  const start = v(world.city.start.x, world.city.start.y, world.city.start.z);
  const roof = (x: number, z: number) => world.roofNear(x, z);
  const above = (p: Vector3, h: number) => p.clone().add(v(0, h, 0));

  // rings hang in the street canyons, where there is always a wall to hook:
  // down the avenue from the square and along 42nd Street
  const ringA = v(0, 46, 90), ringB = v(0, 42, 200), ringC = v(110, 48, 249);
  const arena1 = world.roofNear(-150, -110, 90), arena2 = world.roofNear(360, 120, 90), finalArena = world.roofNear(180, -560, 110);
  // the middle of the old stone bridge, on its boardwalk
  const span = data.index.bridges.find((b) => b.id === 'brooklyn')!;

  const story: MissionDef = {
    id: 'misprint', title: 'Разлом тиража', kind: 'story',
    steps: [
      {
        type: 'cine', unmasked: true,
        shots: [
          // in over the lit square to the lone figure on the edge of the roof
          { from: above(start, 16).add(v(30, 0, 74)), to: above(start, 5).add(v(10, 0, 19)), look: above(start, -3), dur: 5, fov: 58 },
          { from: start.clone().add(v(3.5, 1.3, 5.6)), to: start.clone().add(v(1.6, 1.7, 2.2)), look: start.clone().add(v(0, 1.55, 0)), dur: 5.5, fov: 40 },
        ],
        lines: [
          { who: 'Нико', text: 'Таймс-сквер. Здесь никто не смотрит под ноги — только на экраны. Обычно всё на своих местах.' },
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
        path: [above(ringC, 4), v(230, 44, 249), v(272, 44, 190), v(272, 46, 90), v(272, 50, 4), v(190, 46, 4), v(90, 52, 4), v(0, 48, 30), v(0, 46, 90), v(110, 60, 92), above(arena2, 12)],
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
        type: 'fight', text: 'Победи Эхо на крыше к северу от площади', at: finalArena, waves: [['echo']],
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

  const raceStart = v(272, 0, 330);
  const rescueAt = v(-276, 0, -40);
  const patrol = v(272, 0, -154);
  const shards: Vector3[] = [
    above(roof(-110, -20), 2), above(roof(-260, 200), 2), above(roof(499, 936), 2), v(span.mid[0], span.deck + 7, span.mid[1]),
    above(roof(498, 333), 2), above(roof(200, 0), 2), above(roof(330, -90), 2), above(roof(480, 130), 2),
    above(roof(-520, -200), 2), above(roof(-420, 330), 2), above(roof(620, -300), 2), v(216, 14, -2159),
  ];

  return [
    story,
    {
      id: 'race', title: 'Испытание скорости', kind: 'side', start: raceStart,
      steps: [{
        type: 'race', text: 'Пройди все метки до конца таймера', time: 62,
        points: [v(272, 30, 260), v(200, 32, 249), v(60, 45, 249), v(0, 60, 170), v(0, 40, 40), v(90, 40, 4), v(270, 34, 40), above(raceStart, 30)],
      }],
    },
    {
      id: 'rescue', title: 'Спасение на перекрёстке', kind: 'side', start: v(-276, 0, -20),
      steps: [
        { type: 'rescue', text: 'Отнеси жителя от разлома в безопасное место (E)', at: rescueAt, safe: v(-276, 0, 60), say: { who: 'Житель', text: 'Помогите! Асфальт под ногами превращается в бумагу!' } },
        { type: 'rescue', text: 'Ещё один человек дальше по улице (E)', at: v(-276, 0, -130), safe: v(-276, 0, 60) },
      ],
    },
    {
      id: 'shards', title: 'Осколки разлома', kind: 'side', start: v(-276, 0, 120),
      steps: [{ type: 'collect', text: 'Собери осколки по всему городу', points: shards }],
    },
    {
      id: 'patrol', title: 'Патруль на Шестой авеню', kind: 'side', start: patrol,
      steps: [{ type: 'fight', text: 'Разгони патруль Корректоров', at: patrol, waves: [['grunt', 'grunt', 'grunt'], ['brute', 'drone', 'grunt']] }],
    },
  ];
}
