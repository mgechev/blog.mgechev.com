/**
 * Resolves talks from Hugo's config.yaml JSON into geographic location clusters.
 * Pure transformation module with zero DOM dependencies.
 */

import { CITIES, FLAG_FALLBACK_CITY } from './city_catalog.js';

const ONLINE_FLAG = '🌐';
const ONLINE_PATTERN = /\b(online|video call|webinar)\b|jsvidcon|angular bolivia|ng-conf hardwired/i;

/** Ordered keyword rules mapping event descriptions to one or more city IDs. */
const EVENT_CITY_RULES = Object.freeze([
  { match: /angular mega meetup/i, cities: ['athens', 'amsterdam', 'london'] },
  { match: /ngcopenhagen.*angular oslo/i, cities: ['copenhagen', 'oslo'] },
  { match: /colombia/i, cities: ['medellin'] },
  { match: /\bjsconf us\b/i, cities: ['cambridge-md'] },
  { match: /\bng-conf\b/i, resolve: (talk) => (/\b2025\b/.test(talk.date || '') ? ['cambridge-md'] : ['salt-lake-city']) },
  { match: /enterpriseng/i, cities: ['salt-lake-city'] },
  { match: /google i\/o|silicon valley|mountain view|angular mtv|south bay javascript|modern web/i, cities: ['mountain-view'] },
  { match: /tesla motors|palo alto/i, cities: ['palo-alto'] },
  { match: /oakland/i, cities: ['oakland'] },
  { match: /san francisco|sfnode|gdg sf|bay fest|angularjs-sf|angular-sf/i, cities: ['san-francisco'] },
  { match: /orange county/i, cities: ['orange-county'] },
  { match: /los angeles|javascript la|socal codecamp/i, cities: ['los-angeles'] },
  { match: /las vegas|ng-vegas/i, cities: ['las-vegas'] },
  { match: /salt lake/i, cities: ['salt-lake-city'] },
  { match: /arizona/i, cities: ['phoenix'] },
  { match: /nghouston/i, cities: ['houston'] },
  { match: /angularkc/i, cities: ['kansas-city'] },
  { match: /connect\.tech|ngatlanta|atlanta/i, cities: ['atlanta'] },
  { match: /angular rtp/i, cities: ['raleigh'] },
  { match: /new york|ijs new york/i, cities: ['new-york'] },
  { match: /tsconf/i, cities: ['seattle'] },
  { match: /toronto/i, cities: ['toronto'] },
  { match: /ngcruise|bahamas/i, cities: ['nassau'] },
  { match: /bolivia|cochabamba/i, cities: ['cochabamba'] },
  { match: /ai coding summit|angularconnect|angular london|front endgineers london/i, cities: ['london'] },
  { match: /oxford/i, cities: ['oxford'] },
  { match: /reading,\s*uk/i, cities: ['reading'] },
  { match: /birmingham/i, cities: ['birmingham'] },
  { match: /dotjs|paris/i, cities: ['paris'] },
  { match: /jsnation|react summit|advancedjs|devworld|amsterdam/i, cities: ['amsterdam'] },
  { match: /ng-be|ghent/i, cities: ['ghent'] },
  { match: /berlin/i, cities: ['berlin'] },
  { match: /copenhagen|ngvikings/i, cities: ['copenhagen'] },
  { match: /oslo/i, cities: ['oslo'] },
  { match: /infoshare/i, cities: ['gdansk'] },
  { match: /poland|warsaw|frontend con/i, cities: ['warsaw'] },
  { match: /graz/i, cities: ['graz'] },
  { match: /ngrome|ng-rome/i, cities: ['rome'] },
  { match: /porto/i, cities: ['porto'] },
  { match: /belgrade/i, cities: ['belgrade'] },
  { match: /athens|devoxx greece/i, cities: ['athens'] },
  { match: /devcon/i, cities: ['bucharest'] },
  { match: /kharkiv/i, cities: ['kharkiv'] },
  { match: /kiev|kyiv|dev\.pro/i, cities: ['kyiv'] },
  { match: /minsk/i, cities: ['minsk'] },
  { match: /holyjs/i, resolve: (talk) => (/piter/i.test(talk.eventLink || '') ? ['st-petersburg'] : ['moscow']) },
  { match: /moscow/i, cities: ['moscow'] },
  { match: /plovdiv|plovdev/i, cities: ['plovdiv'] },
  { match: /burgas/i, cities: ['burgas'] },
  { match: /sofia|tedxlozenets|fmi club|devbg|jug bg|jstalks|ista|astea|careershow|hack for the future|drive-in conf/i, cities: ['sofia'] },
  { match: /tel aviv|angularup|ng-israel/i, cities: ['tel-aviv'] },
  { match: /lebanon/i, cities: ['beirut'] },
  { match: /yerevan/i, cities: ['yerevan'] },
  { match: /morocco/i, cities: ['casablanca'] },
  { match: /open source festival|oscafest|lagos/i, cities: ['lagos'] },
  { match: /kenya|nairobi/i, cities: ['nairobi'] },
  { match: /indore/i, cities: ['indore'] },
  { match: /keralam/i, cities: ['kochi'] },
  { match: /gids|nggirls|capgemini/i, cities: ['bengaluru'] },
  { match: /syntax 2021/i, cities: ['kathmandu'] },
  { match: /srilanka/i, cities: ['colombo'] },
  { match: /singapore/i, cities: ['singapore'] },
  { match: /kulkul/i, cities: ['jakarta'] },
  { match: /tokyo|builderscon/i, cities: ['tokyo'] },
  { match: /brisbane/i, cities: ['brisbane'] },
  { match: /sydney/i, cities: ['sydney'] },
  { match: /melbourne|angular australia/i, cities: ['melbourne'] },
]);

/**
 * Determines whether a talk was delivered online rather than in person.
 * @param {{ event?: string, flag?: string }} talk Raw talk entry.
 * @returns {boolean} True if the talk is online or virtual.
 */
export function isOnlineTalk(talk) {
  const flag = (talk.flag || '').trim();
  const event = talk.event || '';
  return flag === ONLINE_FLAG || ONLINE_PATTERN.test(event);
}

/**
 * Extracts country flag emoji tokens (regional indicator pairs) from a flag string.
 * @param {string} flagText Raw flag field from config.yaml.
 * @returns {string[]} Individual flag emojis.
 */
function extractFlagTokens(flagText) {
  return Array.from((flagText || '').matchAll(/\p{RI}\p{RI}/gu), (m) => m[0]);
}

/**
 * Resolves a single talk into one or more catalog city IDs, or empty array for global online talks.
 * @param {{ event?: string, date?: string, flag?: string, eventLink?: string, city?: string }} talk
 * @returns {string[]} Matching city IDs in CITIES.
 */
export function resolveTalkCityIds(talk) {
  const flag = (talk.flag || '').trim();
  if (flag === ONLINE_FLAG) return [];

  if (talk.city && CITIES[talk.city]) return [talk.city];

  const event = talk.event || '';
  for (const rule of EVENT_CITY_RULES) {
    if (!rule.match.test(event)) continue;
    return rule.resolve ? rule.resolve(talk) : rule.cities;
  }

  const flagCities = extractFlagTokens(flag)
    .map((token) => FLAG_FALLBACK_CITY[token])
    .filter(Boolean);

  return flagCities;
}

/**
 * Aggregates raw talks into sorted geographic pins and summary metrics for a given mode.
 * @param {Array<object>} talks Raw talks list from config.yaml.
 * @param {'all' | 'in-person' | 'online'} mode Filter mode for visible talks.
 * @returns {{ locations: Array<object>, visitedInPersonIso: Set<string>, visitedOnlineOnlyIso: Set<string>, stats: object }}
 */
export function aggregateLocations(talks, mode = 'all') {
  const buckets = new Map();
  let matchingTalkCount = 0;
  let globalOnlineCount = 0;

  for (const talk of talks) {
    const online = isOnlineTalk(talk);
    if ((talk.flag || '').trim() === ONLINE_FLAG) {
      globalOnlineCount += 1;
      continue;
    }
    if (mode === 'in-person' && online) continue;
    if (mode === 'online' && !online) continue;

    const cityIds = resolveTalkCityIds(talk);
    if (cityIds.length === 0) continue;

    matchingTalkCount += 1;
    for (const cityId of cityIds) {
      const meta = CITIES[cityId];
      if (!meta) continue;
      if (!buckets.has(cityId)) {
        buckets.set(cityId, { ...meta, talks: [], inPersonCount: 0, onlineCount: 0 });
      }
      const bucket = buckets.get(cityId);
      bucket.talks.push({ ...talk, isOnline: online });
      if (online) bucket.onlineCount += 1;
      else bucket.inPersonCount += 1;
    }
  }

  const locations = Array.from(buckets.values())
    .map((loc) => ({ ...loc, isOnlineOnly: loc.inPersonCount === 0 }))
    .sort((a, b) => Number(b.isOnlineOnly) - Number(a.isOnlineOnly) || a.talks.length - b.talks.length);

  const visitedInPersonIso = new Set();
  const visitedOnlineOnlyIso = new Set();
  const allCountrySet = new Set();

  for (const loc of locations) {
    allCountrySet.add(loc.country);
    if (loc.inPersonCount > 0) visitedInPersonIso.add(loc.iso);
  }
  for (const loc of locations) {
    if (!visitedInPersonIso.has(loc.iso)) visitedOnlineOnlyIso.add(loc.iso);
  }

  return {
    locations,
    visitedInPersonIso,
    visitedOnlineOnlyIso,
    stats: {
      cityCount: locations.length,
      countryCount: allCountrySet.size,
      talkCount: matchingTalkCount,
      globalOnlineCount,
    },
  };
}
