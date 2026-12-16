export type WeatherKind =
  | 'sunny'
  | 'partly-cloudy'
  | 'cloudy'
  | 'rain'
  | 'heavy-rain'
  | 'thunderstorm'
  | 'stormy'
  | 'snow'
  | 'blizzard'
  | 'fog'
  | 'windy'

export interface WeatherScene {
  kind: WeatherKind
  isNight: boolean
}

/** Exactly the eleven scene types shown in the no-image illustration. */
export const RANDOM_WEATHER: readonly WeatherKind[] = [
  'sunny', 'partly-cloudy', 'cloudy', 'rain', 'heavy-rain', 'thunderstorm', 'stormy', 'snow', 'blizzard', 'fog', 'windy',
]

const WEATHER_WEIGHTS: readonly [WeatherKind, number][] = [
  ['sunny', 34], ['partly-cloudy', 26], ['cloudy', 17], ['rain', 7], ['heavy-rain', 2],
  ['thunderstorm', 1], ['stormy', 1], ['snow', 2], ['blizzard', 0.5], ['fog', 4], ['windy', 5.5],
]

export function randomWeather(random: () => number = Math.random): WeatherScene {
  const total = WEATHER_WEIGHTS.reduce((sum, [, weight]) => sum + weight, 0)
  let pick = random() * total
  let kind: WeatherKind = 'sunny'
  for (const [candidate, weight] of WEATHER_WEIGHTS) {
    pick -= weight
    if (pick < 0) { kind = candidate; break }
  }
  const hour = new Date().getHours()
  return { kind, isNight: hour < 6 || hour >= 19 }
}

/** Convert WMO codes and wind speed (km/h) to the site's deliberately small set of illustrated scenes. */
export function weatherFromCode(code: number, isDay: boolean, windSpeedKmh = 0): WeatherScene {
  let kind: WeatherKind
  if (code === 0 || code === 1) kind = 'sunny'
  else if (code === 2) kind = 'partly-cloudy'
  else if (code === 3) kind = 'cloudy'
  else if (code === 45 || code === 48) kind = 'fog'
  else if ([51, 53, 55, 56, 57, 61, 63, 66, 67, 80, 81].includes(code)) kind = 'rain'
  else if (code === 65 || code === 82) kind = 'heavy-rain'
  else if ([71, 73, 75, 77, 85, 86].includes(code)) kind = 'snow'
  else if ([95, 96, 99].includes(code)) kind = 'thunderstorm'
  else kind = 'partly-cloudy'

  // Strong winds change ordinary scenes to a wind scene; snow with strong wind becomes a blizzard.
  // Thunderstorms retain their lightning scene, which is the more useful visual signal.
  if (kind === 'snow' && windSpeedKmh >= 35) kind = 'blizzard'
  else if (kind !== 'thunderstorm' && windSpeedKmh >= 65) kind = 'stormy'
  else if (kind !== 'thunderstorm' && windSpeedKmh >= 35) kind = 'windy'

  return { kind, isNight: !isDay }
}

let visitorWeatherPromise: Promise<WeatherScene> | undefined

/** Ask once per page load even when several no-image cards mount at once. */
export function getVisitorWeather(): Promise<WeatherScene> {
  if (visitorWeatherPromise) return visitorWeatherPromise
  visitorWeatherPromise = new Promise<WeatherScene>((resolve, reject) => {
    const geolocation = (navigator as unknown as { geolocation?: { getCurrentPosition: (success: (position: { coords: { latitude: number; longitude: number } }) => void, error: (error: unknown) => void, options: { enableHighAccuracy: boolean; timeout: number; maximumAge: number }) => void } }).geolocation
    if (!geolocation) {
      reject(new Error('Geolocation is unavailable'))
      return
    }
    geolocation.getCurrentPosition(({ coords }) => {
      void fetchWeatherAt(coords.latitude, coords.longitude).then(resolve, reject)
    }, reject, { enableHighAccuracy: false, timeout: 8000, maximumAge: 30 * 60 * 1000 })
  })
  return visitorWeatherPromise
}

export async function fetchWeatherAt(latitude: number, longitude: number, signal?: AbortSignal): Promise<WeatherScene> {
  const url = new URL('https://api.open-meteo.com/v1/forecast')
  url.search = new URLSearchParams({
    latitude: String(latitude),
    longitude: String(longitude),
    current: 'weather_code,is_day,wind_speed_10m',
    forecast_days: '1',
  }).toString()
  const response = await fetch(url, { signal })
  if (!response.ok) throw new Error(`Weather request failed: ${response.status}`)
  const data = await response.json() as { current?: { weather_code?: number; is_day?: number; wind_speed_10m?: number } }
  if (typeof data.current?.weather_code !== 'number' || typeof data.current.is_day !== 'number') throw new Error('Weather data unavailable')
  return weatherFromCode(data.current.weather_code, data.current.is_day === 1, data.current.wind_speed_10m ?? 0)
}
