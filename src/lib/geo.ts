import type { Place, Weather } from './types';

/**
 * Location & weather for diary entries (opt-in).
 *
 * Privacy: coordinates are rounded to 2 decimals (about 1 km) before they are sent to the
 * place-name and weather services. Nothing from the diary is ever sent.
 */

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

const defaultFetch: FetchLike = (url, init) => fetch(url, init);

/** WMO weather interpretation codes (used by Open-Meteo) -> label + emoji. */
const WMO: Record<number, [string, string]> = {
  0: ['Clear sky', '☀️'],
  1: ['Mainly clear', '🌤️'],
  2: ['Partly cloudy', '⛅'],
  3: ['Overcast', '☁️'],
  45: ['Fog', '🌫️'],
  48: ['Freezing fog', '🌫️'],
  51: ['Light drizzle', '🌦️'],
  53: ['Drizzle', '🌦️'],
  55: ['Heavy drizzle', '🌧️'],
  56: ['Freezing drizzle', '🌧️'],
  57: ['Freezing drizzle', '🌧️'],
  61: ['Light rain', '🌦️'],
  63: ['Rain', '🌧️'],
  65: ['Heavy rain', '🌧️'],
  66: ['Freezing rain', '🌧️'],
  67: ['Freezing rain', '🌧️'],
  71: ['Light snow', '🌨️'],
  73: ['Snow', '🌨️'],
  75: ['Heavy snow', '❄️'],
  77: ['Snow grains', '🌨️'],
  80: ['Rain showers', '🌦️'],
  81: ['Rain showers', '🌧️'],
  82: ['Violent rain showers', '⛈️'],
  85: ['Snow showers', '🌨️'],
  86: ['Heavy snow showers', '❄️'],
  95: ['Thunderstorm', '⛈️'],
  96: ['Thunderstorm with hail', '⛈️'],
  99: ['Thunderstorm with hail', '⛈️'],
};

export function weatherInfo(code: number): { label: string; emoji: string } {
  const hit = WMO[code];
  return hit ? { label: hit[0], emoji: hit[1] } : { label: 'Weather', emoji: '🌡️' };
}

export function formatPlace(p: Place): string {
  return p.name?.trim() || `${p.lat.toFixed(3)}, ${p.lon.toFixed(3)}`;
}

export function formatWeather(w: Weather): string {
  return `${weatherInfo(w.code).emoji} ${Math.round(w.tempC)}°C`;
}

/** "📍 Lahore, Pakistan · ⛅ 24°C" (either part may be missing). */
export function formatPlaceWeather(place?: Place | null, weather?: Weather | null): string {
  return [place ? '📍 ' + formatPlace(place) : null, weather ? formatWeather(weather) : null]
    .filter(Boolean)
    .join(' · ');
}

const round = (n: number, digits: number) => Math.round(n * 10 ** digits) / 10 ** digits;

export class GeoError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GeoError';
  }
}

/** Asks the device for its position. Throws GeoError with a friendly message. */
export function getPosition(
  geo: Geolocation | undefined = typeof navigator !== 'undefined' ? navigator.geolocation : undefined,
  timeout = 10_000,
): Promise<{ lat: number; lon: number }> {
  return new Promise((resolve, reject) => {
    if (!geo) {
      reject(new GeoError('This device cannot share its location.'));
      return;
    }
    geo.getCurrentPosition(
      (pos) => resolve({ lat: round(pos.coords.latitude, 4), lon: round(pos.coords.longitude, 4) }),
      (err) => {
        const msg =
          err.code === 1
            ? 'Location permission was denied. You can allow it in your browser or phone settings.'
            : err.code === 3
              ? 'Finding your location took too long. Try again outdoors or with Wi-Fi on.'
              : 'Your location is not available right now.';
        reject(new GeoError(msg));
      },
      { enableHighAccuracy: false, timeout, maximumAge: 5 * 60_000 },
    );
  });
}

function withTimeout(ms: number): RequestInit {
  return typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal ? { signal: AbortSignal.timeout(ms) } : {};
}

/** Place name such as "Lahore, Pakistan", or undefined if the lookup fails. */
export async function reverseGeocode(lat: number, lon: number, fetchFn: FetchLike = defaultFetch): Promise<string | undefined> {
  const url =
    'https://api.bigdatacloud.net/data/reverse-geocode-client' +
    `?latitude=${round(lat, 2)}&longitude=${round(lon, 2)}&localityLanguage=en`;
  try {
    const res = await fetchFn(url, withTimeout(8000));
    if (!res.ok) return undefined;
    const j = (await res.json()) as { city?: string; locality?: string; principalSubdivision?: string; countryName?: string };
    const local = j.city?.trim() || j.locality?.trim() || j.principalSubdivision?.trim();
    const name = [local, j.countryName?.trim()].filter(Boolean).join(', ');
    return name || undefined;
  } catch {
    return undefined;
  }
}

/** Current weather, or null if the lookup fails. */
export async function currentWeather(lat: number, lon: number, fetchFn: FetchLike = defaultFetch): Promise<Weather | null> {
  const url =
    'https://api.open-meteo.com/v1/forecast' +
    `?latitude=${round(lat, 2)}&longitude=${round(lon, 2)}&current=temperature_2m,weather_code`;
  try {
    const res = await fetchFn(url, withTimeout(8000));
    if (!res.ok) return null;
    const j = (await res.json()) as { current?: { temperature_2m?: number; weather_code?: number } };
    const t = j.current?.temperature_2m;
    const code = j.current?.weather_code;
    if (typeof t !== 'number' || !Number.isFinite(t) || typeof code !== 'number') return null;
    return { tempC: Math.round(t * 10) / 10, code, label: weatherInfo(code).label };
  } catch {
    return null;
  }
}

/** Looks up the place name and weather together; either may be missing. */
export async function lookupPlaceAndWeather(
  lat: number,
  lon: number,
  fetchFn: FetchLike = defaultFetch,
): Promise<{ place: Place; weather: Weather | null }> {
  const [name, weather] = await Promise.all([reverseGeocode(lat, lon, fetchFn), currentWeather(lat, lon, fetchFn)]);
  return { place: name ? { lat, lon, name } : { lat, lon }, weather };
}

/** Position + place name + weather. Throws GeoError only when the position itself fails. */
export async function captureLocation(
  opts: { geo?: Geolocation; fetchFn?: FetchLike } = {},
): Promise<{ place: Place; weather: Weather | null }> {
  const { lat, lon } = await getPosition(opts.geo);
  return lookupPlaceAndWeather(lat, lon, opts.fetchFn);
}
