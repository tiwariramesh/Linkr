import { Hono } from 'hono';
import { z } from 'zod';
import { HttpError, parseInput, type AppEnv } from '../http.ts';
import { readLimited, safeFetch } from '../lib/safe-fetch.ts';

// The dashboard's weather widget, through Open-Meteo (free, no key). The server asks on the
// browser's behalf, so the browser never talks to a third party, and answers are kept for 15
// minutes, so a dashboard open on many devices asks once.

const TTL_MS = 15 * 60 * 1000;
const MAX_CACHED = 500;
const cache = new Map<string, { at: number; value: unknown }>();

// Tests run without the internet: WEATHER_FAKE=1 answers from here and counts the calls, so a
// test can see the cache at work (the temperature is the number of upstream calls so far).
let fakeCalls = 0;
function fakeUpstream(url: URL): unknown {
  fakeCalls++;
  if (url.hostname.startsWith('geocoding')) {
    const name = url.searchParams.get('name') ?? '';
    return name.toLowerCase() === 'nowhere'
      ? {}
      : { results: [{ name, latitude: 51.5, longitude: -0.12, country: 'Testland', admin1: 'Test', timezone: 'UTC' }] };
  }
  return {
    timezone: 'UTC',
    current: {
      temperature_2m: fakeCalls,
      apparent_temperature: fakeCalls,
      relative_humidity_2m: 50,
      wind_speed_10m: 10,
      weather_code: 3,
      is_day: 1,
    },
    daily: {
      time: ['2026-11-27', '2026-11-28'],
      weather_code: [3, 61],
      temperature_2m_max: [10, 8],
      temperature_2m_min: [2, 1],
      precipitation_probability_max: [10, 80],
    },
  };
}

async function upstream(url: URL): Promise<unknown> {
  const key = url.toString();
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value;
  let value: unknown;
  if (process.env.WEATHER_FAKE === '1') {
    value = fakeUpstream(url);
  } else {
    const response = await safeFetch(key, 'application/json');
    const body = await readLimited(response, 512 * 1024);
    if (!response.ok) throw new HttpError(502, 'The weather service didn’t answer');
    try {
      value = JSON.parse(body.toString('utf8'));
    } catch {
      throw new HttpError(502, 'The weather service sent something unexpected');
    }
  }
  // Oldest out first (a Map keeps insertion order).
  cache.delete(key);
  cache.set(key, { at: Date.now(), value });
  while (cache.size > MAX_CACHED) cache.delete(cache.keys().next().value!);
  return value;
}

const forecastSchema = z.object({
  timezone: z.string().optional(),
  current: z.object({
    temperature_2m: z.number(),
    apparent_temperature: z.number().nullish(),
    relative_humidity_2m: z.number().nullish(),
    wind_speed_10m: z.number().nullish(),
    weather_code: z.number(),
    is_day: z.number().nullish(),
  }),
  daily: z.object({
    time: z.array(z.string()),
    weather_code: z.array(z.number().nullable()),
    temperature_2m_max: z.array(z.number().nullable()),
    temperature_2m_min: z.array(z.number().nullable()),
    precipitation_probability_max: z.array(z.number().nullable()).optional(),
  }),
});

const placesSchema = z.object({
  results: z
    .array(
      z.object({
        name: z.string(),
        latitude: z.number(),
        longitude: z.number(),
        country: z.string().optional(),
        admin1: z.string().optional(),
        timezone: z.string().optional(),
      })
    )
    .optional(),
});

function parseUpstream<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new HttpError(502, 'The weather service sent something unexpected');
  return result.data;
}

export const weatherRoutes = new Hono<AppEnv>()
  // Places matching what was typed, for picking a city.
  .get('/weather/places', async (c) => {
    const { q } = parseInput(z.object({ q: z.string().trim().min(2).max(100) }), c.req.query());
    const url = new URL('https://geocoding-api.open-meteo.com/v1/search');
    url.search = new URLSearchParams({ name: q, count: '6', language: 'en', format: 'json' }).toString();
    const data = parseUpstream(placesSchema, await upstream(url));
    return c.json({
      places: (data.results ?? []).map((place) => ({
        name: place.name,
        region: [place.admin1, place.country].filter(Boolean).join(', '),
        lat: place.latitude,
        lon: place.longitude,
        timezone: place.timezone ?? null,
      })),
    });
  })
  // Current conditions and the next days for one place.
  .get('/weather', async (c) => {
    const query = parseInput(
      z.object({
        lat: z.coerce.number().min(-90).max(90),
        lon: z.coerce.number().min(-180).max(180),
        unit: z.enum(['c', 'f']).default('c'),
      }),
      c.req.query()
    );
    // About a kilometre: near-identical places share one cached answer.
    const url = new URL('https://api.open-meteo.com/v1/forecast');
    url.search = new URLSearchParams({
      latitude: query.lat.toFixed(2),
      longitude: query.lon.toFixed(2),
      current: 'temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,weather_code,is_day',
      daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max',
      timezone: 'auto',
      forecast_days: '6',
      temperature_unit: query.unit === 'f' ? 'fahrenheit' : 'celsius',
      wind_speed_unit: query.unit === 'f' ? 'mph' : 'kmh',
    }).toString();
    const data = parseUpstream(forecastSchema, await upstream(url));
    const daily = data.daily;
    return c.json({
      unit: query.unit,
      timezone: data.timezone ?? null,
      current: {
        temperature: data.current.temperature_2m,
        apparent: data.current.apparent_temperature ?? null,
        humidity: data.current.relative_humidity_2m ?? null,
        wind: data.current.wind_speed_10m ?? null,
        code: data.current.weather_code,
        isDay: data.current.is_day !== 0,
      },
      days: daily.time.map((date, i) => ({
        date,
        code: daily.weather_code[i] ?? null,
        max: daily.temperature_2m_max[i] ?? null,
        min: daily.temperature_2m_min[i] ?? null,
        rain: daily.precipitation_probability_max?.[i] ?? null,
      })),
    });
  });
