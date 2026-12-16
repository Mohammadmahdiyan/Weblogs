export type WeatherKind = 'clear' | 'partly-cloudy' | 'cloudy' | 'fog' | 'drizzle' | 'rain' | 'heavy-rain' | 'snow' | 'snow-heavy' | 'showers' | 'thunderstorm' | 'thunderstorm-rain'

export interface WeatherScene {
  kind: WeatherKind
  isNight: boolean
}

export const RANDOM_WEATHER: readonly WeatherKind[] = [
  'clear', 'partly-cloudy', 'cloudy', 'fog', 'drizzle', 'rain', 'heavy-rain',
  'snow', 'snow-heavy', 'showers', 'thunderstorm', 'thunderstorm-rain',
]

const WEATHER_WEIGHTS: readonly [WeatherKind, number][] = [
  ['clear', 34], ['partly-cloudy', 26], ['cloudy', 17], ['fog', 4], ['drizzle', 4], ['rain', 6],
  ['heavy-rain', 1], ['snow', 2], ['snow-heavy', 0.5], ['showers', 3], ['thunderstorm', 1], ['thunderstorm-rain', 1.5],
]

export function randomWeather(random: () => number = Math.random): WeatherScene {
  const total = WEATHER_WEIGHTS.reduce((sum, [, weight]) => sum + weight, 0)
  let pick = random() * total
  let kind: WeatherKind = 'clear'
  for (const [candidate, weight] of WEATHER_WEIGHTS) {
    pick -= weight
    if (pick < 0) { kind = candidate; break }
  }
  return { kind, isNight: new Date().getHours() < 6 || new Date().getHours() >= 19 }
}

/** Maps the Open-Meteo WMO weather code to one of twelve illustrated scene types. */
export function weatherFromCode(code: number, isDay: boolean): WeatherScene {
  let kind: WeatherKind
  if (code === 0) kind = 'clear'
  else if (code === 1 || code === 2) kind = 'partly-cloudy'
  else if (code === 3) kind = 'cloudy'
  else if (code === 45 || code === 48) kind = 'fog'
  else if (code === 51 || code === 53 || code === 55 || code === 56 || code === 57) kind = 'drizzle'
  else if (code === 61 || code === 63 || code === 66 || code === 67) kind = 'rain'
  else if (code === 65 || code === 82) kind = 'heavy-rain'
  else if (code === 71 || code === 73 || code === 77) kind = 'snow'
  else if (code === 75 || code ===  snowCode) kind = 'snow-heavy'
  else if (code === 80 || code === 81) kind = 'showers'
  else if (code === 95) kind = 'thunderstorm'
  else if (code === 96 || code === 99) kind = 'thunderstorm-rain'
  else kind = 'partly-cloudy'
  return { kind, isNight: !isDay }
}

const snowCode = 86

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
  url.search = new URLSearchParams({ latitude: String(latitude), longitude: String(longitude), current: 'weather_code,is_day', forecast_days: '1' }).toString()
  const response = await fetch(url, { signal })
  if (!response.ok) throw new Error(`Weather request failed: ${response.status}`)
  const data = await response.json() as { current?: { weather_code?: number; is_day?: number } }
  if (typeof data.current?.weather_code !== 'number' || typeof data.current.is_day !== 'number') throw new Error('Weather data unavailable')
  return weatherFromCode(data.current.weather_code, data.current.is_day === 1)
}
