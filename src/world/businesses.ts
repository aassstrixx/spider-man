// The names over the city's doors. All of them are made up for this game.
export type Business = 'shop' | 'cafe' | 'diner' | 'bank' | 'cinema' | 'theatre';

export const SIGNS: [Business, string][] = [
  ['shop', '24/7 DELI & GROCERY'], ['shop', 'CORNER PHARMACY'], ['shop', 'BOOKS & MAPS'], ['shop', 'FRESH CUTS BARBER'], ['shop', 'SPIN CITY RECORDS'],
  ['shop', 'ROSIE’S FLOWERS'], ['shop', 'HANDY HARDWARE'], ['shop', 'SUDS LAUNDROMAT'], ['shop', 'BODEGA LUNA'], ['shop', 'STEP UP SHOES'],
  ['cafe', 'WHISTLE STOP COFFEE'], ['cafe', 'THE BLUE PIGEON'], ['cafe', 'BAKERY No. 7'], ['cafe', 'CAFÉ VERDE'], ['cafe', 'STEAM TEA HOUSE'],
  ['diner', 'TRATTORIA NINA'], ['diner', 'BRIDGE NOODLE BAR'], ['diner', 'BIG SAL’S PIZZA'], ['diner', 'FISH MARKET GRILL'], ['diner', 'THE FORK DINER'],
  ['bank', 'GRANITE BANK'], ['bank', 'RIVER CREDIT UNION'], ['bank', 'ORLOV SAVINGS'], ['bank', 'NORTHSTAR SAVINGS'],
  ['cinema', 'MERIDIAN CINEMA'], ['cinema', 'SPARK PICTURE HOUSE'],
  ['theatre', 'FOOTLIGHT THEATRE'], ['theatre', 'LANTERN CABARET'],
];

export const SIGN_SETS = SIGNS.reduce((sets, [kind], i) => {
  (sets[kind] ??= []).push(i);
  return sets;
}, {} as Record<Business, number[]>);
