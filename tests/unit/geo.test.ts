import { describe, expect, it } from 'vitest';
import {
  GeoError,
  captureLocation,
  currentWeather,
  formatPlace,
  formatPlaceWeather,
  formatWeather,
  getPosition,
  lookupPlaceAndWeather,
  reverseGeocode,
  weatherInfo,
  type FetchLike,
} from '../../src/lib/geo';

function jsonResponse(body: unknown, ok = true): Response {
  return { ok, json: async () => body } as unknown as Response;
}

/** A fake fetch that answers by URL and records what was requested. */
function fakeFetch(routes: { geo?: unknown | Error; weather?: unknown | Error; ok?: boolean }) {
  const calls: string[] = [];
  const fn: FetchLike = async (url) => {
    calls.push(url);
    const body = url.includes('bigdatacloud') ? routes.geo : routes.weather;
    if (body instanceof Error) throw body;
    return jsonResponse(body, routes.ok ?? true);
  };
  return { fn, calls };
}

function fakeGeolocation(result: { lat: number; lon: number } | { code: number }): Geolocation {
  return {
    getCurrentPosition(ok: PositionCallback, fail?: PositionErrorCallback | null) {
      if ('code' in result) fail?.({ code: result.code, message: 'x' } as GeolocationPositionError);
      else ok({ coords: { latitude: result.lat, longitude: result.lon } } as GeolocationPosition);
    },
  } as unknown as Geolocation;
}

describe('weather codes', () => {
  it('maps WMO codes to labels and emoji', () => {
    expect(weatherInfo(0)).toEqual({ label: 'Clear sky', emoji: '☀️' });
    expect(weatherInfo(2).label).toBe('Partly cloudy');
    expect(weatherInfo(63).label).toBe('Rain');
    expect(weatherInfo(95).emoji).toBe('⛈️');
  });

  it('falls back for unknown codes', () => {
    expect(weatherInfo(1234)).toEqual({ label: 'Weather', emoji: '🌡️' });
  });
});

describe('formatting', () => {
  it('formats place and weather like the chip', () => {
    const place = { lat: 31.52, lon: 74.36, name: 'Lahore, Pakistan' };
    const weather = { tempC: 23.6, code: 2, label: 'Partly cloudy' };
    expect(formatPlaceWeather(place, weather)).toBe('📍 Lahore, Pakistan · ⛅ 24°C');
    expect(formatPlaceWeather(place, null)).toBe('📍 Lahore, Pakistan');
    expect(formatPlaceWeather(null, weather)).toBe('⛅ 24°C');
    expect(formatPlaceWeather(null, null)).toBe('');
  });

  it('shows coordinates when there is no place name', () => {
    expect(formatPlace({ lat: 31.5204, lon: 74.3587 })).toBe('31.520, 74.359');
  });

  it('rounds the temperature', () => {
    expect(formatWeather({ tempC: -0.4, code: 71, label: 'Light snow' })).toBe('🌨️ 0°C');
  });
});

describe('lookups', () => {
  it('builds a place name from city and country, sending rounded coordinates only', async () => {
    const { fn, calls } = fakeFetch({ geo: { city: 'Lahore', countryName: 'Pakistan' } });
    expect(await reverseGeocode(31.52049, 74.35871, fn)).toBe('Lahore, Pakistan');
    expect(calls[0]).toContain('latitude=31.52&longitude=74.36');
    expect(calls[0]).not.toContain('31.5204');
  });

  it('uses locality or region when there is no city', async () => {
    expect(await reverseGeocode(1, 2, fakeFetch({ geo: { locality: 'Murree', countryName: 'Pakistan' } }).fn)).toBe(
      'Murree, Pakistan',
    );
    expect(await reverseGeocode(1, 2, fakeFetch({ geo: { principalSubdivision: 'Punjab' } }).fn)).toBe('Punjab');
    expect(await reverseGeocode(1, 2, fakeFetch({ geo: {} }).fn)).toBeUndefined();
  });

  it('reads the current weather', async () => {
    const { fn, calls } = fakeFetch({ weather: { current: { temperature_2m: 24.26, weather_code: 3 } } });
    expect(await currentWeather(31.52, 74.36, fn)).toEqual({ tempC: 24.3, code: 3, label: 'Overcast' });
    expect(calls[0]).toContain('current=temperature_2m,weather_code');
  });

  it('returns nothing when a service fails, is offline or answers oddly', async () => {
    expect(await reverseGeocode(1, 2, fakeFetch({ geo: new Error('offline') }).fn)).toBeUndefined();
    expect(await reverseGeocode(1, 2, fakeFetch({ geo: { city: 'X' }, ok: false }).fn)).toBeUndefined();
    expect(await currentWeather(1, 2, fakeFetch({ weather: new Error('offline') }).fn)).toBeNull();
    expect(await currentWeather(1, 2, fakeFetch({ weather: { current: {} } }).fn)).toBeNull();
    expect(await currentWeather(1, 2, fakeFetch({ weather: { current: { temperature_2m: 20 } }, ok: false }).fn)).toBeNull();
  });

  it('keeps the place when the weather fails, and vice versa', async () => {
    const a = await lookupPlaceAndWeather(31.52, 74.36, fakeFetch({ geo: { city: 'Lahore', countryName: 'Pakistan' }, weather: new Error('x') }).fn);
    expect(a).toEqual({ place: { lat: 31.52, lon: 74.36, name: 'Lahore, Pakistan' }, weather: null });

    const b = await lookupPlaceAndWeather(31.52, 74.36, fakeFetch({ geo: new Error('x'), weather: { current: { temperature_2m: 10, weather_code: 0 } } }).fn);
    expect(b).toEqual({ place: { lat: 31.52, lon: 74.36 }, weather: { tempC: 10, code: 0, label: 'Clear sky' } });
  });
});

describe('device position', () => {
  it('returns rounded coordinates', async () => {
    expect(await getPosition(fakeGeolocation({ lat: 31.520491, lon: 74.358712 }))).toEqual({ lat: 31.5205, lon: 74.3587 });
  });

  it('explains a denied permission', async () => {
    await expect(getPosition(fakeGeolocation({ code: 1 }))).rejects.toThrow(/permission was denied/);
    await expect(getPosition(fakeGeolocation({ code: 3 }))).rejects.toThrow(/took too long/);
    await expect(getPosition(fakeGeolocation({ code: 2 }))).rejects.toBeInstanceOf(GeoError);
  });

  it('fails clearly without geolocation', async () => {
    await expect(getPosition(undefined)).rejects.toThrow(/cannot share its location/);
  });

  it('captureLocation puts it all together', async () => {
    const { fn } = fakeFetch({ geo: { city: 'Karachi', countryName: 'Pakistan' }, weather: { current: { temperature_2m: 30, weather_code: 1 } } });
    const r = await captureLocation({ geo: fakeGeolocation({ lat: 24.86, lon: 67.01 }), fetchFn: fn });
    expect(formatPlaceWeather(r.place, r.weather)).toBe('📍 Karachi, Pakistan · 🌤️ 30°C');
  });
});
