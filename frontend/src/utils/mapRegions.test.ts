// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import countryRows from './geo/countries.json';
import admin1Rows from './geo/admin1/index.json';
import {
  buildAdmin1Index,
  buildCountryIndex,
  countriesSuffice,
  distinctRegionValues,
  matchAdmin1,
  matchCountries,
  normalizeRegionKey,
  pickRegionMatch,
  type Admin1Row,
  type CountryRow,
} from './mapRegions';

const countries = buildCountryIndex(countryRows as unknown as CountryRow[]);
const admin1 = buildAdmin1Index(admin1Rows as unknown as Admin1Row[]);

const countryOf = (value: string) => matchCountries([value], countries).regions.get(value)?.id;
const admin1Ids = (values: string[]) => {
  const match = matchAdmin1(values, admin1);
  return values.map((value) => match.regions.get(value)?.id ?? null);
};

describe('normalizeRegionKey', () => {
  it('ignores case, accents, punctuation and leading zeros of numeric codes', () => {
    expect(normalizeRegionKey("  Côte d'Ivoire ")).toBe('cote divoire');
    expect(normalizeRegionKey('Côte d’Ivoire')).toBe('cote divoire');
    expect(normalizeRegionKey('Bosnia and Herz.')).toBe('bosnia and herz');
    expect(normalizeRegionKey('US-CA')).toBe('us ca');
    expect(normalizeRegionKey('036')).toBe('36');
    expect(normalizeRegionKey(36)).toBe('36');
    expect(normalizeRegionKey(null)).toBe('');
  });
});

describe('matchCountries', () => {
  it.each([
    ['Germany', 'Germany'],
    ['DEU', 'Germany'],
    ['de', 'Germany'],
    ['276', 'Germany'],
    [' united states ', 'United States of America'],
    ['U.S.A.', 'United States of America'],
    ['Ivory Coast', "Côte d'Ivoire"],
    ["Cote d'Ivoire", "Côte d'Ivoire"],
    ['DR Congo', 'Dem. Rep. Congo'],
    ['Dem. Rep. Congo', 'Dem. Rep. Congo'],
    ['Republic of the Congo', 'Congo'],
    ['Russia', 'Russia'],
    ['Czech Republic', 'Czechia'],
    ['Burma', 'Myanmar'],
    ['Türkiye', 'Turkey'],
    ['Kosovo', 'Kosovo'],
    ['XK', 'Kosovo'],
    ['Somaliland', 'Somaliland'],
    ['Northern Cyprus', 'N. Cyprus'],
    ['Singapore', 'Singapore'],
    ['Deutschland', 'Germany'],
    ['Österreich', 'Austria'],
    ['Oesterreich', 'Austria'],
    ['Weissrussland', 'Belarus'],
    ['Großbritannien', 'United Kingdom'],
    ['Syrien', 'Syria'],
    ['DR Kongo', 'Dem. Rep. Congo'],
  ])('%s → %s', (value, atlasName) => {
    expect(countryOf(value)).toBe(atlasName);
  });

  it('gives a numeric code shared by two shapes to the country, not the islands (036)', () => {
    expect(countryOf('036')).toBe('Australia');
    expect(countryOf('AU')).toBe('Australia');
  });

  it('reads plain numbers as ISO codes only when the column looks like them', () => {
    expect(matchCountries(['276', '250', '36', '840'], countries).regions.size).toBe(4);
    const stateNumbers = Array.from({ length: 16 }, (_, i) => i + 1);
    expect(matchCountries(stateNumbers.map(String), countries).regions.size).toBe(0);
    expect(matchCountries(stateNumbers.map((n) => String(n).padStart(2, '0')), countries).regions.size).toBe(0);
    expect(countryOf('08')).toBeUndefined();
    expect(countryOf('008')).toBe('Albania');
  });

  it('does not guess ambiguous names, unknown names, or ISO entries drawn as part of another country', () => {
    const match = matchCountries(['Congo', 'Kongo', 'Atlantis', 'Réunion', 'French Guiana'], countries);
    expect(match.regions.size).toBe(0);
    expect(match.unmatched).toEqual(['Congo', 'Kongo', 'Atlantis', 'Réunion', 'French Guiana']);
  });

  it('carries the main-part bounds: the contiguous US, metropolitan France', () => {
    const us = matchCountries(['US'], countries).regions.get('US')!;
    expect(us.bounds[0]).toBeGreaterThan(-130); // no Alaska, no Hawaii
    const france = matchCountries(['FR'], countries).regions.get('FR')!;
    expect(france.bounds[0]).toBeGreaterThan(-10); // no French Guiana
  });
});

describe('matchAdmin1', () => {
  it('matches names, ISO 3166-2 codes and postal codes', () => {
    expect(admin1Ids(['California', 'Texas', 'New York'])).toEqual(['US-CA', 'US-TX', 'US-NY']);
    expect(admin1Ids(['US-CA', 'DE-BY'])).toEqual(['US-CA', 'DE-BY']);
    expect(admin1Ids(['CA', 'TX', 'NY', 'WA'])).toEqual(['US-CA', 'US-TX', 'US-NY', 'US-WA']);
    expect(admin1Ids(['Bavaria', 'Bayern', 'Hamburg'])).toEqual(['DE-BY', 'DE-BY', 'DE-HH']);
  });

  it('settles a name shared by countries on the country most values belong to', () => {
    expect(admin1Ids(['Georgia', 'Alabama', 'Florida'])).toEqual(['US-GA', 'US-AL', 'US-FL']);
    expect(admin1Ids(['Punjab', 'Sindh', 'Balochistan'])[0]).toMatch(/^PK-/);
    expect(admin1Ids(['Punjab', 'Kerala', 'Bihar'])[0]).toMatch(/^IN-/);
  });

  it('a region of several shapes sharing an ISO code is one region with all of them', () => {
    const region = matchAdmin1(['US-HI'], admin1).regions.get('US-HI')!;
    expect(region.chunks).toEqual(['USA']);
    expect(region.shapes.length).toBeGreaterThanOrEqual(1);
    const shared = (admin1Rows as unknown as Admin1Row[]).filter((row) => row[3] === 'MW-CT');
    expect(shared.length).toBeGreaterThan(1);
    expect(matchAdmin1(['MW-CT'], admin1).regions.get('MW-CT')!.shapes).toHaveLength(shared.length);
  });

  it('matches German states by name, spelled-out umlauts, abbreviation and short code', () => {
    expect(admin1Ids(['Thüringen', 'Thueringen', 'Baden-Wuerttemberg', 'NRW', 'Freistaat Bayern'])).toEqual([
      'DE-TH', 'DE-TH', 'DE-BW', 'DE-NW', 'DE-BY',
    ]);
    const codes = 'BW BY BE BB HB HH HE MV NI NW RP SL SN ST SH TH'.split(' ');
    expect(admin1Ids(codes)).toEqual(codes.map((code) => `DE-${code}`)); // BE is Berlin, not Brandenburg
  });

  it('matches a further country by short codes only when several values point to it', () => {
    expect(admin1Ids(['BY', 'NW', 'HH', 'TH', 'TX'])).toEqual(['DE-BY', 'DE-NW', 'DE-HH', 'DE-TH', null]);
    const states = 'CA TX NY WA FL OH IL MI'.split(' ');
    const provinces = 'ON BC QC AB'.split(' ');
    expect(admin1Ids([...states, ...provinces])).toEqual([
      ...states.map((code) => `US-${code}`),
      ...provinces.map((code) => `CA-${code}`),
    ]);
    expect(admin1Ids(['Bayern', 'Hessen', 'Ontario'])).toEqual(['DE-BY', 'DE-HE', 'CA-ON']); // names do
  });

  it('reports values without a region', () => {
    expect(matchAdmin1(['California', 'Atlantis'], admin1).unmatched).toEqual(['Atlantis']);
  });
});

describe('region level (auto)', () => {
  const autoLevel = (values: string[]) => {
    const countryMatch = matchCountries(values, countries);
    if (countriesSuffice(countryMatch, values.length)) return 'countries';
    return pickRegionMatch(countryMatch, matchAdmin1(values, admin1)).level;
  };

  it('settles on countries when nearly all values are countries', () => {
    const values = ['Germany', 'France', 'Italy'];
    expect(countriesSuffice(matchCountries(values, countries), values.length)).toBe(true);
  });

  it('keeps countries when some values match nothing', () => {
    expect(autoLevel(['Germany', 'France', 'Narnia'])).toBe('countries');
    expect(autoLevel(['DE', 'FR', 'IT', 'ES', 'PL', 'NL', 'BE', 'AT', 'SE', 'EU', 'WW'])).toBe('countries');
  });

  it('keeps country codes with aggregates among them, though more of them hit state codes', () => {
    const values = 'SI BG FR IS NL LT RO PL SK EA EL'.split(' ');
    expect(matchAdmin1(values, admin1).regions.size).toBeGreaterThan(matchCountries(values, countries).regions.size);
    expect(autoLevel(values)).toBe('countries');
  });

  it('reads German short codes as states', () => {
    expect(autoLevel('BW BY BE BB HB HH HE MV NI NW RP SL SN ST SH TH'.split(' '))).toBe('admin1');
  });

  it('reads US state codes as states, though most are country codes too', () => {
    const codes = (
      'AL AZ AR CA CO CT DE DC FL GA ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT ' +
      'NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY'
    ).split(' ');
    expect(autoLevel(codes)).toBe('admin1');
    expect(admin1Ids(codes)).toEqual(codes.map((code) => `US-${code}`));
  });

  it('takes admin-1 when it matches more values than countries do', () => {
    const values = ['California', 'Texas', 'Georgia'];
    const countryMatch = matchCountries(values, countries); // Georgia is a country too
    expect(countriesSuffice(countryMatch, values.length)).toBe(false);
    expect(pickRegionMatch(countryMatch, matchAdmin1(values, admin1)).level).toBe('admin1');
  });
});

describe('distinctRegionValues', () => {
  it('keeps each value once, as text, without blanks', () => {
    const rows = [{ c: 'DE' }, { c: 'DE' }, { c: 276 }, { c: null }, { c: ' ' }, {}];
    expect(distinctRegionValues(rows, 'c')).toEqual(['DE', '276']);
  });
});
