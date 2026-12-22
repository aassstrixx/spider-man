// The names over the city's doors. All of them are made up for this game.
export type Business = 'shop' | 'cafe' | 'diner' | 'bank' | 'cinema' | 'theatre';

export const SIGNS: [Business, string][] = [
  ['shop', 'ПРОДУКТЫ 24'], ['shop', 'АПТЕКА'], ['shop', 'КНИГИ И КАРТЫ'], ['shop', 'ЦИРЮЛЬНЯ'], ['shop', 'ПЛАСТИНКИ'],
  ['shop', 'ЦВЕТЫ'], ['shop', 'СКОБЯНАЯ ЛАВКА'], ['shop', 'ПРАЧЕЧНАЯ'], ['shop', 'BODEGA LUNA'], ['shop', 'ОБУВЬ «ШАГ»'],
  ['cafe', 'КОФЕЙНЯ «ПОЛУСТАНОК»'], ['cafe', 'КАФЕ «ГОЛУБЬ»'], ['cafe', 'БУЛОЧНАЯ №7'], ['cafe', 'CAFÉ VERDE'], ['cafe', 'ЧАЙНАЯ «ПАР»'],
  ['diner', 'ТРАТТОРИЯ НИНА'], ['diner', 'ЛАПША У МОСТА'], ['diner', 'ПИЦЦА «КУСОК»'], ['diner', 'РЫБНЫЙ ДВОР'], ['diner', 'ОБЕДЫ «ВИЛКА»'],
  ['bank', 'БАНК «ГРАНИТ»'], ['bank', 'РЕЧНОЙ КРЕДИТ'], ['bank', 'СБЕРКАССА ОРЛОВА'], ['bank', 'СЕВЕРНЫЙ БАНК'],
  ['cinema', 'КИНО «МЕРИДИАН»'], ['cinema', 'КИНО «ИСКРА»'],
  ['theatre', 'ТЕАТР «ПОДМОСТКИ»'], ['theatre', 'ВАРЬЕТЕ «ФОНАРЬ»'],
];

export const SIGN_SETS = SIGNS.reduce((sets, [kind], i) => {
  (sets[kind] ??= []).push(i);
  return sets;
}, {} as Record<Business, number[]>);
