// Where the sights stand. The points are approximate, entered by hand; the
// converter snaps each to the building footprint under it, and prints the roof
// height it found there so a wrong match shows. `about` is the height one
// would expect of the real place, in metres, only for that comparison.

export interface Sight { id: string; name: string; lat: number; lon: number; about?: number; open?: boolean }

export const SIGHTS: Sight[] = [
  { id: 'empire', name: 'Эмпайр-стейт-билдинг', lat: 40.74844, lon: -73.98566, about: 381 },
  { id: 'chrysler', name: 'Крайслер-билдинг', lat: 40.75162, lon: -73.97550, about: 282 },
  { id: 'wtc', name: 'Всемирный торговый центр 1', lat: 40.71274, lon: -74.01338, about: 417 },
  { id: 'flatiron', name: 'Флэтайрон-билдинг', lat: 40.74106, lon: -73.98965, about: 87 },
  { id: 'grandcentral', name: 'Центральный вокзал', lat: 40.75273, lon: -73.97723, about: 38 },
  { id: 'library', name: 'Публичная библиотека', lat: 40.75318, lon: -73.98225, about: 30 },
  { id: 'rockefeller', name: 'Рокфеллер-центр', lat: 40.75890, lon: -73.97935, about: 259 },
  { id: 'patrick', name: 'Собор Святого Патрика', lat: 40.75846, lon: -73.97599, about: 100 },
  { id: 'trinity', name: 'Церковь Троицы', lat: 40.70808, lon: -74.01216, about: 86 },
  { id: 'woolworth', name: 'Вулворт-билдинг', lat: 40.71238, lon: -74.00834, about: 241 },
  { id: 'exchange', name: 'Фондовая биржа', lat: 40.70690, lon: -74.01113, about: 37 },
  { id: 'federal', name: 'Федерал-холл', lat: 40.70733, lon: -74.01022, about: 24 },
  { id: 'cityhall', name: 'Мэрия', lat: 40.71274, lon: -74.00598, about: 30 },
  { id: 'municipal', name: 'Муниципальное здание', lat: 40.71305, lon: -74.00388, about: 177 },
  { id: 'washington', name: 'Арка на Вашингтон-сквер', lat: 40.73125, lon: -73.99709, about: 23, open: true },
  { id: 'un', name: 'Штаб-квартира ООН', lat: 40.74885, lon: -73.96806, about: 154 },
  { id: 'met', name: 'Метрополитен-музей', lat: 40.77944, lon: -73.96324, about: 30 },
  { id: 'guggenheim', name: 'Музей Гуггенхайма', lat: 40.78298, lon: -73.95897, about: 28 },
  { id: 'garden', name: 'Мэдисон-сквер-гарден', lat: 40.75051, lon: -73.99350, about: 46 },
  { id: 'onesquare', name: 'Уан-Таймс-сквер', lat: 40.75640, lon: -73.98648, about: 111 },
  { id: 'redsteps', name: 'Красные ступени', lat: 40.759150, lon: -73.984943, about: 5, open: true },
  { id: 'liberty', name: 'Статуя Свободы', lat: 40.68925, lon: -74.04450, about: 93 },
  { id: 'ellis', name: 'Остров Эллис', lat: 40.69947, lon: -74.03956, about: 30 },
  { id: 'belvedere', name: 'Замок Бельведер', lat: 40.77945, lon: -73.96916, about: 15, open: true },
  { id: 'bethesda', name: 'Терраса и фонтан Бетесда', lat: 40.77406, lon: -73.97087, open: true },
  { id: 'bowbridge', name: 'Мост Боу', lat: 40.77582, lon: -73.97179, open: true },
];

export interface Span {
  id: string; name: string;
  /** names of the centreline segments that run over it */
  match: RegExp;
  /** middle of the river span, entered by hand */
  lat: number; lon: number;
  /** metres: the river span, each side span, towers above the water, deck width and height */
  main: number; side: number; tower: number; width: number; deck: number;
}

export const BRIDGES: Span[] = [
  { id: 'brooklyn', name: 'Бруклинский мост', match: /BROOKLYN BRIDGE|BROOKLYN BRG/, lat: 40.70590, lon: -73.99640, main: 486, side: 283, tower: 84, width: 26, deck: 40 },
  { id: 'manhattan', name: 'Манхэттенский мост', match: /MANHATTAN BRIDGE|MANHATTAN BRG/, lat: 40.70720, lon: -73.99080, main: 448, side: 221, tower: 102, width: 37, deck: 41 },
  { id: 'williamsburg', name: 'Вильямсбургский мост', match: /WILLIAMSBURG BR/, lat: 40.71355, lon: -73.97220, main: 488, side: 182, tower: 102, width: 36, deck: 41 },
  { id: 'queensboro', name: 'Мост Куинсборо', match: /QUEENSBORO|ED KOCH/, lat: 40.75690, lon: -73.95430, main: 360, side: 190, tower: 107, width: 30, deck: 40 },
];
