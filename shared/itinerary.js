export const TRIP_START_DATE = '2026-12-31';

export const ITINERARY = [
  {
    key: 'day_0',
    label: 'D0',
    title: 'Diu Drive',
    dressCode: 'Comfy Travel Set',
    date: '2026-12-31',
    spots: ['Kopar Khairane'],
  },
  {
    key: 'day_1',
    label: 'D1',
    title: 'Somnath',
    dressCode: 'Saree',
    date: '2027-01-01',
    spots: ['Gangeshwar Temple', 'Somnath', 'Junagadh / Girnar'],
  },
  {
    key: 'day_2',
    label: 'D2',
    title: 'Girnar',
    dressCode: 'Trek Outfit',
    date: '2027-01-02',
    spots: ['Girnar Trek'],
  },
  {
    key: 'day_3',
    label: 'D3',
    title: 'Dwarka',
    dressCode: "Dada's Dress",
    date: '2027-01-03',
    spots: ['Dwarka', 'Bet Dwarka'],
  },
  {
    key: 'day_4',
    label: 'D4',
    title: 'Bhuj',
    dressCode: 'Denim Outfit',
    date: '2027-01-04',
    spots: ['Bhuj', 'Dholavira', 'White Rann'],
  },
  {
    key: 'day_5',
    label: 'D5',
    title: 'Ahmedabad',
    dressCode: 'Short Kurti',
    date: '2027-01-05',
    spots: ['Rani Ki Vav', 'Modhera', 'Adalaj', 'Akshardham'],
  },
  {
    key: 'day_6',
    label: 'D6',
    title: 'Pavagadh Hills',
    dressCode: 'Skirt & Top',
    date: '2027-01-06',
    spots: ['Pavagadh', 'Vadodara', 'Kuber Bhandari', 'Nilkanthdham'],
  },
  {
    key: 'day_7',
    label: 'D7',
    title: 'Statue of Unity',
    dressCode: 'Hoodies',
    date: '2027-01-07',
    spots: ['Statue of Unity'],
  },
  {
    key: 'day_8',
    label: 'D8',
    title: 'Ujjain',
    dressCode: 'White Dress',
    date: '2027-01-08',
    spots: ['Ujjain', 'Sarafa Bazar', 'Omkareshwar'],
  },
  {
    key: 'day_9',
    label: 'D9',
    title: 'Omkareshwar',
    dressCode: 'Co-ord Set',
    date: '2027-01-09',
    spots: ['Omkareshwar', 'Ghrishneshwar'],
  },
  {
    key: 'day_10',
    label: 'D10',
    title: 'Grishneshwar',
    dressCode: 'Jumpsuit',
    date: '2027-01-10',
    spots: ['Ellora Caves', 'Kopar Khairane'],
  },
  {
    key: 'extras',
    label: 'Extras',
    title: 'Extras',
    dressCode: '',
    date: null,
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

export function formatDayShort(dayKey) {
  const day = getDayByKey(dayKey);
  if (!day) return dayKey;
  if (day.key === 'extras') return day.label;
  return `${day.label} · ${day.title}`;
}

export function inferDayKeyFromDate(now = new Date()) {
  const [startYear, startMonth, startDay] = TRIP_START_DATE.split('-').map(Number);
  const startUtc = Date.UTC(startYear, startMonth - 1, startDay);
  const localUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const diffDays = Math.round((localUtc - startUtc) / (24 * 60 * 60 * 1000));
  const clamped = Math.max(0, Math.min(10, diffDays));
  return `day_${clamped}`;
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
