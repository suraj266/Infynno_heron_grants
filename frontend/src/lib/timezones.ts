/** One timezone to choose from. */
export interface TimezoneOption {
  /** The IANA name, which is what the API stores: "America/Argentina/Buenos_Aires". */
  id: string;
  /** The city first, so that typing its first letters in the list finds it. */
  label: string;
}

/** The timezones of one part of the world. */
export interface TimezoneRegion {
  name: string;
  timezones: TimezoneOption[];
}

/** Where zones without a region go, such as "UTC". */
const NO_REGION = 'Other';

/** Some browsers still list these cities under an old name. People look for the current one. */
const CURRENT_NAMES: Readonly<Record<string, string>> = {
  'America/Godthab': 'America/Nuuk',
  'Asia/Calcutta': 'Asia/Kolkata',
  'Asia/Katmandu': 'Asia/Kathmandu',
  'Asia/Rangoon': 'Asia/Yangon',
  'Asia/Saigon': 'Asia/Ho_Chi_Minh',
  'Atlantic/Faeroe': 'Atlantic/Faroe',
  'Europe/Kiev': 'Europe/Kyiv',
};

/**
 * Every timezone this browser knows, grouped by region and sorted by city.
 *
 * `current` is always included, because browsers don't all list the same names.
 */
export function timezoneRegions(current: string): TimezoneRegion[] {
  const known = Intl.supportedValuesOf('timeZone').map((id) => CURRENT_NAMES[id] ?? id);
  const ids = new Set([...known, 'UTC', current]);
  const regions = new Map<string, TimezoneOption[]>();

  for (const id of ids) {
    const { region, label } = describeTimezone(id);
    const timezones = regions.get(region) ?? [];
    timezones.push({ id, label });
    regions.set(region, timezones);
  }

  return [...regions]
    .map(([name, timezones]) => ({
      name,
      timezones: timezones.toSorted((a, b) => a.label.localeCompare(b.label, 'en')),
    }))
    .toSorted((a, b) => a.name.localeCompare(b.name, 'en'));
}

/** "America/Argentina/Buenos_Aires" becomes "Buenos Aires, Argentina" in the region "America". */
function describeTimezone(id: string): { region: string; label: string } {
  const [region, ...place] = id.replaceAll('_', ' ').split('/');
  if (region === undefined || place.length === 0) return { region: NO_REGION, label: id };
  return { region, label: place.toReversed().join(', ') };
}
