import { describe, expect, it } from 'vitest'
import { RANDOM_WEATHER, randomWeather, weatherFromCode } from '../src/lib/noImageWeather.ts'

describe('no-image weather scenes', () => {
  it('keeps exactly the eleven requested weather categories', () => {
    expect(RANDOM_WEATHER).toHaveLength(11)
    expect(RANDOM_WEATHER).toEqual([
      'sunny', 'partly-cloudy', 'cloudy', 'rain', 'heavy-rain', 'thunderstorm', 'stormy', 'snow', 'blizzard', 'fog', 'windy',
    ])
  })

  it('maps WMO conditions accurately, including wind-driven weather', () => {
    expect(weatherFromCode(0, true)).toEqual({ kind: 'sunny', isNight: false })
    expect(weatherFromCode(2, true)).toEqual({ kind: 'partly-cloudy', isNight: false })
    expect(weatherFromCode(3, true)).toEqual({ kind: 'cloudy', isNight: false })
    expect(weatherFromCode(61, false)).toEqual({ kind: 'rain', isNight: true })
    expect(weatherFromCode(65, true)).toEqual({ kind: 'heavy-rain', isNight: false })
    expect(weatherFromCode(99, true)).toEqual({ kind: 'thunderstorm', isNight: false })
    expect(weatherFromCode(86, true)).toEqual({ kind: 'snow', isNight: false })
    expect(weatherFromCode(86, true, 40)).toEqual({ kind: 'blizzard', isNight: false })
    expect(weatherFromCode(45, true)).toEqual({ kind: 'fog', isNight: false })
    expect(weatherFromCode(0, true, 40)).toEqual({ kind: 'windy', isNight: false })
    expect(weatherFromCode(0, true, 70)).toEqual({ kind: 'stormy', isNight: false })
    expect(weatherFromCode(73, true, 40)).toEqual({ kind: 'blizzard', isNight: false })
  })

  it('chooses a random scene within the supported set', () => {
    const scene = randomWeather(() => 0.99)
    expect(RANDOM_WEATHER).toContain(scene.kind)
    expect(typeof scene.isNight).toBe('boolean')
  })
})
