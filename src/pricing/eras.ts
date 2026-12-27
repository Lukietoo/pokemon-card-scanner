export type TcgEra =
  | 'wotc'
  | 'ex'
  | 'dp-platinum'
  | 'hgss'
  | 'bw'
  | 'xy'
  | 'sm'
  | 'swsh'
  | 'sv'
  | 'mega';

export interface SetEraInfo {
  setId: string;
  setName: string;
  era: TcgEra;
  years: string;
  printedTotal?: number | null;
}

export const ERA_LABELS: Record<TcgEra, string> = {
  wotc: 'WOTC (1999–2003)',
  ex: 'EX / Gold Star (2003–2007)',
  'dp-platinum': 'Diamond & Pearl / Platinum (2007–2009)',
  hgss: 'HeartGold SoulSilver / Call of Legends (2010–2011)',
  bw: 'Black & White (2011–2013)',
  xy: 'XY (2014–2016)',
  sm: 'Sun & Moon (2017–2019)',
  swsh: 'Sword & Shield (2020–2023)',
  sv: 'Scarlet & Violet (2023–2025)',
  mega: 'Mega Evolution (2025–2026)',
};

const SET_ROWS: Array<[string, string, TcgEra, string, number | null]> = [
  ['base1', 'Base', 'wotc', '1999', 102],
  ['base2', 'Jungle', 'wotc', '1999', 64],
  ['base3', 'Fossil', 'wotc', '1999', 62],
  ['base4', 'Base Set 2', 'wotc', '2000', 130],
  ['base5', 'Team Rocket', 'wotc', '2000', 82],
  ['base6', 'Legendary Collection', 'wotc', '2002', 110],
  ['neo1', 'Neo Genesis', 'wotc', '2000', 111],
  ['neo3', 'Neo Revelation', 'wotc', '2001', 64],
  ['neo4', 'Neo Destiny', 'wotc', '2002', 105],
  ['ex7', 'Team Rocket Returns', 'ex', '2004', 109],
  ['ex8', 'Deoxys', 'ex', '2005', 107],
  ['ex9', 'Emerald', 'ex', '2005', 106],
  ['ex10', 'Unseen Forces', 'ex', '2005', 115],
  ['ex11', 'Delta Species', 'ex', '2005', 113],
  ['ex12', 'Legend Maker', 'ex', '2006', 92],
  ['ex13', 'Holon Phantoms', 'ex', '2006', 110],
  ['ex14', 'Crystal Guardians', 'ex', '2006', 100],
  ['ex15', 'Dragon Frontiers', 'ex', '2006', 101],
  ['ex16', 'Power Keepers', 'ex', '2007', 108],
  ['pop5', 'POP Series 5', 'ex', '2007', 17],
  ['dp2', 'Mysterious Treasures', 'dp-platinum', '2007', 123],
  ['dp3', 'Secret Wonders', 'dp-platinum', '2007', 132],
  ['dp4', 'Great Encounters', 'dp-platinum', '2008', 106],
  ['dp7', 'Stormfront', 'dp-platinum', '2008', 100],
  ['dpp', 'DP Black Star Promos', 'dp-platinum', '2007-2009', 56],
  ['pl1', 'Platinum', 'dp-platinum', '2009', 127],
  ['pl2', 'Rising Rivals', 'dp-platinum', '2009', 111],
  ['pl3', 'Supreme Victors', 'dp-platinum', '2009', 147],
  ['pl4', 'Arceus', 'dp-platinum', '2009', 99],
  ['hgss1', 'HeartGold & SoulSilver', 'hgss', '2010', 123],
  ['hgss2', 'HS—Unleashed', 'hgss', '2010', 95],
  ['hgss3', 'HS—Undaunted', 'hgss', '2010', 90],
  ['hgss4', 'HS—Triumphant', 'hgss', '2010', 102],
  ['col1', 'Call of Legends', 'hgss', '2011', 95],
  ['hsp', 'HGSS Black Star Promos', 'hgss', '2010', 25],
  ['bw1', 'Black & White', 'bw', '2011', 114],
  ['bw4', 'Next Destinies', 'bw', '2012', 99],
  ['bw5', 'Dark Explorers', 'bw', '2012', 108],
  ['bw6', 'Dragons Exalted', 'bw', '2012', 124],
  ['bw7', 'Boundaries Crossed', 'bw', '2012', 149],
  ['bw8', 'Plasma Storm', 'bw', '2013', 135],
  ['bw9', 'Plasma Freeze', 'bw', '2013', 116],
  ['bw10', 'Plasma Blast', 'bw', '2013', 101],
  ['bw11', 'Legendary Treasures', 'bw', '2013', 113],
  ['bwp', 'BW Black Star Promos', 'bw', '2011-2013', 101],
  ['xy2', 'Flashfire', 'xy', '2014', 106],
  ['xy4', 'Phantom Forces', 'xy', '2014', 119],
  ['xy5', 'Primal Clash', 'xy', '2015', 160],
  ['xy6', 'Roaring Skies', 'xy', '2015', 108],
  ['g1', 'Generations', 'xy', '2016', 83],
  ['xy12', 'Evolutions', 'xy', '2016', 108],
  ['xyp', 'XY Black Star Promos', 'xy', '2013-2016', 211],
  ['sm3', 'Burning Shadows', 'sm', '2017', 147],
  ['sm7', 'Celestial Storm', 'sm', '2018', 168],
  ['sm9', 'Team Up', 'sm', '2019', 181],
  ['sm10', 'Unbroken Bonds', 'sm', '2019', 214],
  ['sm11', 'Unified Minds', 'sm', '2019', 236],
  ['sma', 'Hidden Fates Shiny Vault', 'sm', '2019', 94],
  ['sm12', 'Cosmic Eclipse', 'sm', '2019', 236],
  ['smp', 'SM Black Star Promos', 'sm', '2017-2019', 248],
  ['swsh7', 'Evolving Skies', 'swsh', '2021', 203],
  ['swsh8', 'Fusion Strike', 'swsh', '2021', 264],
  ['swsh9', 'Brilliant Stars', 'swsh', '2022', 172],
  ['swsh9tg', 'Brilliant Stars Trainer Gallery', 'swsh', '2022', 30],
  ['swsh11', 'Lost Origin', 'swsh', '2022', 196],
  ['swsh11tg', 'Lost Origin Trainer Gallery', 'swsh', '2022', 30],
  ['swsh12', 'Silver Tempest', 'swsh', '2022', 195],
  ['swsh12tg', 'Silver Tempest Trainer Gallery', 'swsh', '2022', 30],
  ['swsh12pt5', 'Crown Zenith', 'swsh', '2023', 159],
  ['swsh12pt5gg', 'Crown Zenith Galarian Gallery', 'swsh', '2023', 70],
  ['swshp', 'SWSH Black Star Promos', 'swsh', '2019-2023', 307],
  ['cel25', 'Celebrations', 'swsh', '2021', 25],
  ['pgo', 'Pokémon GO', 'swsh', '2022', 78],
  ['sv2', 'Paldea Evolved', 'sv', '2023', 193],
  ['sv3', 'Obsidian Flames', 'sv', '2023', 197],
  ['sv3pt5', '151', 'sv', '2023', 165],
  ['sv4', 'Paradox Rift', 'sv', '2023', 182],
  ['sv4pt5', 'Paldean Fates', 'sv', '2024', 91],
  ['sv6', 'Twilight Masquerade', 'sv', '2024', 167],
  ['sv6pt5', 'Shrouded Fable', 'sv', '2024', 64],
  ['sv7', 'Stellar Crown', 'sv', '2024', 142],
  ['sv8', 'Surging Sparks', 'sv', '2024', 191],
  ['sv8pt5', 'Prismatic Evolutions', 'sv', '2025', 131],
  ['sv9', 'Journey Together', 'sv', '2025', 159],
  ['sv10', 'Destined Rivals', 'sv', '2025', 182],
  ['zsv10pt5', 'Black Bolt', 'sv', '2025', 86],
  ['rsv10pt5', 'White Flare', 'sv', '2025', 86],
  ['svp', 'Scarlet & Violet Black Star Promos', 'sv', '2023-2025', 102],
  ['me1', 'Mega Evolution', 'mega', '2025', 132],
  ['me2', 'Phantasmal Flames', 'mega', '2025', 94],
  ['me2pt5', 'Ascended Heroes', 'mega', '2026', 217],
  ['me3', 'Perfect Order', 'mega', '2026', 88],
  ['me4', 'Chaos Rising', 'mega', '2026', 86],
  ['me5', 'Pitch Black', 'mega', '2026', 84],
  ['me55', '30th Celebration', 'mega', '2026', 128],
  ['me6', 'Delta Reign', 'mega', '2026', 103],
];

export const SET_ERA_METADATA: SetEraInfo[] = SET_ROWS.map(([setId, setName, era, years, printedTotal]) => ({
  setId,
  setName,
  era,
  years,
  printedTotal,
}));

const SET_ERA_BY_ID = new Map(SET_ERA_METADATA.map((row) => [row.setId, row]));

export function setIdFromCardId(cardId: string): string {
  return cardId.split('-')[0] ?? cardId;
}

export function eraForSetId(setId: string): TcgEra | undefined {
  return SET_ERA_BY_ID.get(setId)?.era;
}

export function eraForCardId(cardId: string): TcgEra | undefined {
  return eraForSetId(setIdFromCardId(cardId));
}

export function setMetaForCardId(cardId: string): SetEraInfo | undefined {
  return SET_ERA_BY_ID.get(setIdFromCardId(cardId));
}
