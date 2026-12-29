export const ITINERARY = [
  {
    key: 'day_0',
    label: 'Day 0',
    spots: ['Kopar Khairane'],
  },
  {
    key: 'day_1',
    label: 'Day 1',
    spots: ['Gangeshwar Temple', 'Somnath', 'Junagadh / Girnar'],
  },
  {
    key: 'day_2',
    label: 'Day 2',
    spots: ['Girnar Trek'],
  },
  {
    key: 'day_3',
    label: 'Day 3',
    spots: ['Dwarka', 'Bet Dwarka'],
  },
  {
    key: 'day_4',
    label: 'Day 4',
    spots: ['Bhuj', 'Dholavira', 'White Rann'],
  },
  {
    key: 'day_5',
    label: 'Day 5',
    spots: ['Rani Ki Vav', 'Modhera', 'Adalaj', 'Akshardham'],
  },
  {
    key: 'day_6',
    label: 'Day 6',
    spots: ['Pavagadh', 'Vadodara', 'Kuber Bhandari', 'Nilkanthdham'],
  },
  {
    key: 'day_7',
    label: 'Day 7',
    spots: ['Statue of Unity'],
  },
  {
    key: 'day_8',
    label: 'Day 8',
    spots: ['Ujjain', 'Sarafa Bazar', 'Omkareshwar'],
  },
  {
    key: 'day_9',
    label: 'Day 9',
    spots: ['Omkareshwar', 'Ghrishneshwar'],
  },
  {
    key: 'day_10',
    label: 'Day 10',
    spots: ['Ellora Caves', 'Kopar Khairane'],
  },
  {
    key: 'extras',
    label: 'Extras',
    spots: [],
  },
];

export const VALID_DAY_KEYS = new Set(ITINERARY.map((day) => day.key));

export const DAY_MAP = Object.fromEntries(ITINERARY.map((day) => [day.key, day]));

export function isValidDayKey(dayKey) {
  return typeof dayKey === 'string' && VALID_DAY_KEYS.has(dayKey);
}

export function getDayByKey(dayKey) {
  return DAY_MAP[dayKey] || null;
}

export function getSpotsForDay(dayKey) {
  return DAY_MAP[dayKey]?.spots ?? [];
}

export function slugifySpot(value) {
  if (typeof value !== 'string') return '';
  return value
    .trim()
    .toLowerCase()
    .replace(/[/\\]+/g, ' ')
    .replace(/[^a-z0-9\s_-]/g, '')
    .replace(/[\s_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}
