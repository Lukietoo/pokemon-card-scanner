export interface CardEra {
  era: string;
  year: string;
}

const SET_ERAS: Record<string, CardEra> = {
  base1: { era: 'WOTC', year: '1999' },
  base2: { era: 'WOTC', year: '1999' },
  base3: { era: 'WOTC', year: '1999' },
  base4: { era: 'WOTC', year: '2000' },
  base5: { era: 'WOTC', year: '2000' },
  base6: { era: 'WOTC', year: '2002' },
  gym1: { era: 'WOTC', year: '2000' },
  gym2: { era: 'WOTC', year: '2000' },
  neo1: { era: 'WOTC', year: '2000' },
  neo2: { era: 'WOTC', year: '2001' },
  neo3: { era: 'WOTC', year: '2001' },
  neo4: { era: 'WOTC', year: '2002' },
  ecard1: { era: 'WOTC', year: '2002' },
  ecard2: { era: 'WOTC', year: '2003' },
  ecard3: { era: 'WOTC', year: '2003' },
  ex1: { era: 'EX', year: '2003' },
  ex8: { era: 'EX', year: '2005' },
  dp1: { era: 'Diamond & Pearl', year: '2007' },
  bw1: { era: 'Black & White', year: '2011' },
  bw11: { era: 'Black & White', year: '2013' },
  xy1: { era: 'XY', year: '2014' },
  xy12: { era: 'XY', year: '2016' },
  sm1: { era: 'Sun & Moon', year: '2017' },
  sm115: { era: 'Sun & Moon', year: '2019' },
  swsh1: { era: 'Sword & Shield', year: '2020' },
  swsh7: { era: 'Sword & Shield', year: '2021' },
  swsh9: { era: 'Sword & Shield', year: '2022' },
  swsh12: { era: 'Sword & Shield', year: '2022' },
  swsh45: { era: 'Sword & Shield', year: '2021' },
  cel25: { era: 'Sword & Shield', year: '2021' },
  pgo: { era: 'Sword & Shield', year: '2022' },
  sv1: { era: 'Scarlet & Violet', year: '2023' },
  sv2: { era: 'Scarlet & Violet', year: '2023' },
  sv3: { era: 'Scarlet & Violet', year: '2023' },
  sv3pt5: { era: 'Scarlet & Violet', year: '2023' },
  sv4: { era: 'Scarlet & Violet', year: '2023' },
  sv4pt5: { era: 'Scarlet & Violet', year: '2024' },
  sv5: { era: 'Scarlet & Violet', year: '2024' },
  sv6: { era: 'Scarlet & Violet', year: '2024' },
  sv6pt5: { era: 'Scarlet & Violet', year: '2024' },
  sv7: { era: 'Scarlet & Violet', year: '2024' },
  sv8: { era: 'Scarlet & Violet', year: '2024' },
  sv8pt5: { era: 'Scarlet & Violet', year: '2025' },
  sv9: { era: 'Scarlet & Violet', year: '2025' },
};

const SET_NAME_ERAS: Record<string, CardEra> = {
  base: { era: 'WOTC', year: '1999' },
  jungle: { era: 'WOTC', year: '1999' },
  fossil: { era: 'WOTC', year: '1999' },
  '151': { era: 'Scarlet & Violet', year: '2023' },
};

export function setIdFromCardId(cardId?: string): string | undefined {
  const value = cardId?.trim();
  if (!value) return undefined;
  const split = value.lastIndexOf('-');
  if (split <= 0) return value;
  return value.slice(0, split);
}

export function eraForSetId(setId?: string): CardEra | undefined {
  const id = setId?.trim().toLowerCase();
  if (!id) return undefined;
  if (SET_ERAS[id]) return SET_ERAS[id];
  if (id.startsWith('base') || id.startsWith('gym') || id.startsWith('neo') || id.startsWith('ecard')) {
    return { era: 'WOTC', year: '1999' };
  }
  if (id.startsWith('ex')) return { era: 'EX', year: '2003' };
  if (id.startsWith('dp') || id.startsWith('pl') || id.startsWith('hgss')) {
    return { era: 'Diamond & Pearl', year: '2007' };
  }
  if (id.startsWith('bw')) return { era: 'Black & White', year: '2011' };
  if (id.startsWith('xy')) return { era: 'XY', year: '2014' };
  if (id.startsWith('sm')) return { era: 'Sun & Moon', year: '2017' };
  if (id.startsWith('swsh') || id.startsWith('cel') || id === 'pgo') {
    return { era: 'Sword & Shield', year: '2020' };
  }
  if (id.startsWith('sv')) return { era: 'Scarlet & Violet', year: '2023' };
  return undefined;
}

export function eraForCard(cardId?: string, setName?: string): CardEra | undefined {
  const fromId = eraForSetId(setIdFromCardId(cardId));
  if (fromId) return fromId;
  const named = setName?.trim().toLowerCase();
  if (named && SET_NAME_ERAS[named]) return SET_NAME_ERAS[named];
  return undefined;
}

export function formatEraYear(cardId?: string, setName?: string): string | undefined {
  const era = eraForCard(cardId, setName);
  if (!era) return undefined;
  return `${era.era} ${era.year}`;
}
