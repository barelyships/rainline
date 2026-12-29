// Numbers and names as people say them.

/** 872 -> "14:32", 3872 -> "1:04:32" */
export function clock(seconds) {
  const s = Math.max(0, Math.floor(seconds)),
    two = (n) => String(n).padStart(2, '0');
  const hours = Math.floor(s / 3600),
    minutes = Math.floor(s / 60) % 60;
  return hours ? `${hours}:${two(minutes)}:${two(s % 60)}` : `${minutes}:${two(s % 60)}`;
}

/** 640 -> "640 m", 4231 -> "4.2 km" */
export const distance = (m) => (m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(1)} km`);

export const WEATHER_WORDS = {
  drizzle: 'Drizzle',
  steady: 'Steady rain',
  downpour: 'Downpour',
  hail: 'Hail',
  storm: 'Storm',
  mist: 'Mist',
  break: 'Sun through rain',
  clear: 'Clear',
};
