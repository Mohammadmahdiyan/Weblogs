import { describe, expect, it } from 'vitest'
import { RANDOM_WEATHER, randomWeather, weatherFromCode } from '../src/lib/noImageWeather.ts'

describe('no-image weather scenes', () => {
  it('maps representative Open-Meteo codes to the small supported scene set', () => {
    expect(weatherFromCode(0, true)).toEqual({ kind: 'clear', isNight: false })
    expect(weatherFromCode(61, false)).toEqual({ kind: 'rain', isNight: true })
    expect(weatherFromCode(99, true)).toEqual({ kind: 'thunderstorm-rain', isNight: false })
    expect(weatherFromCode(86, true)).toEqual({ kind: 'snow-heavy', isNight: false })
  })

  it('chooses a random scene within the supported set', () => {
    const scene = randomWeather(() => 0.99)
    expect(RANDOM_WEATHER).toContain(scene.kind)
    expect(typeof scene.isNight).toBe('boolean')
  })
})
