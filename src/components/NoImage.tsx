import { useEffect, useId, useRef, useState, type CSSProperties } from 'react'
import siteConfig from '../site.config'
import { createSkyEvent, crossing, type SkyActor } from '../lib/skyEvents'
import { getVisitorWeather, randomWeather, type WeatherScene } from '../lib/noImageWeather'

/** The animation delay of one star / tree / sparkle (read by the CSS as `--d`). */
const delay = (seconds: number): CSSProperties => ({ '--d': `${seconds}s` }) as CSSProperties

/** A theme colour of the scene (the variables are defined in src/styles/theme.css, light and dark). */
const color = (name: string) => `var(--no-image-${name})`

/** Where the small stars of the night sky are: [x, y, radius, animation delay in seconds]. */
const STARS: readonly (readonly [number, number, number, number])[] = [
  [220, 63, 2, 0],
  [285, 108, 1.6, 1.1],
  [572, 57, 2.2, 0.5],
  [120, 48, 1.5, 1.8],
  [352, 38, 1.8, 0.8],
  [418, 150, 1.4, 2.2],
  [60, 150, 1.6, 1.4],
  [620, 118, 1.5, 0.3],
  [165, 92, 1.3, 2.6],
  [520, 24, 1.5, 1.7],
]

/** The twelve rays of the sun: [x1, y1, x2, y2], around (486, 104). */
const RAYS = Array.from({ length: 12 }, (_, index) => {
  const angle = (index * Math.PI) / 6
  const inner = index % 2 === 0 ? 58 : 60
  const outer = index % 2 === 0 ? 80 : 70
  return [
    486 + Math.sin(angle) * inner,
    104 - Math.cos(angle) * inner,
    486 + Math.sin(angle) * outer,
    104 - Math.cos(angle) * outer,
  ] as const
})

/**
 * The picture shown where an article has no image: a mountain landscape that follows the site's theme.
 * By day the sun's light swells and fades, its rays turn slowly, clouds drift and the trees sway; by night (the
 * dark theme) stars twinkle and the moon glows. In both, clouds and crows cross the sky from one side to the other,
 * so slowly that it goes unnoticed at first glance; what crosses is picked at random each time (one to three clouds,
 * one to three crows, or a cloud with a crow: src/lib/skyEvents.ts). The movement is CSS (src/index.css, `.no-image …`);
 * with "reduce motion" switched on nothing moves.
 */
export function NoImage({ className = '', loading = false }: { className?: string; loading?: boolean }) {
  const uid = useId().replace(/:/g, '')
  const id = (name: string) => `${uid}-${name}`

  // The first event is already under way when the picture appears. When everything of an event has crossed,
  // after a pause the next, different event begins.
  const [event, setEvent] = useState(() => ({ id: 0, actors: createSkyEvent(Math.random, true) }))
  const [scene, setScene] = useState<WeatherScene>(() => randomWeather())
  const [batteryLow, setBatteryLow] = useState(false)
  const [mountains] = useState(() => Array.from({ length: 3 + Math.floor(Math.random() * 4) }, (_, index) => ({
    x: index * 640 / 5 - 70 + Math.random() * 45,
    y: 94 + Math.random() * 85,
    width: 100 + Math.random() * 115,
    height: 90 + Math.random() * 100,
  })))
  const [traffic] = useState(() => Array.from({ length: Math.floor(Math.random() * 4) }, (_, index) => ({ kind: Math.random() < 0.55 ? 'car' : 'motorcycle', delay: -Math.random() * 28, lane: index % 2, direction: Math.random() < 0.5 ? 1 : -1 })))
  const [aircraft] = useState(() => Math.random() < 0.65 ? [{ delay: -Math.random() * 50, y: 75 + Math.random() * 75 }] : [])
  const [trees] = useState(() => Array.from({ length: 5 + Math.floor(Math.random() * 7) }, (_, index) => ({
    x: 25 + index * 590 / 10 + Math.random() * 36,
    y: 310 + Math.random() * 32,
    scale: 0.42 + Math.random() * 0.72,
    shape: Math.floor(Math.random() * 3),
  })))
  const finished = useRef(0)
  const pause = useRef(0)
  useEffect(() => () => window.clearTimeout(pause.current), [])
  useEffect(() => {
    if (!siteConfig.noImageWeather) return
    let cancelled = false
    void getVisitorWeather().then((next) => {
      if (!cancelled) setScene(next)
    }).catch(() => {
      // Location is optional: denied or unavailable permission leaves the immediate random scene in place.
    })
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    type BatteryInfo = { level: number; addEventListener: (name: 'levelchange', listener: () => void) => void; removeEventListener: (name: 'levelchange', listener: () => void) => void }
    const batteryNavigator = navigator as Navigator & { getBattery?: () => Promise<BatteryInfo> }
    if (!batteryNavigator.getBattery) return
    let battery: BatteryInfo | undefined
    const update = () => setBatteryLow(Boolean(battery && battery.level < 0.1))
    let alive = true
    void batteryNavigator.getBattery().then((info) => {
      if (!alive) return
      battery = info
      update()
      battery.addEventListener('levelchange', update)
    }).catch(() => {})
    return () => { alive = false; battery?.removeEventListener('levelchange', update) }
  }, [])

  function onActorEnd() {
    finished.current += 1
    if (finished.current < event.actors.length) return
    pause.current = window.setTimeout(
      () => {
        finished.current = 0
        setEvent((previous) => ({ id: previous.id + 1, actors: createSkyEvent() }))
      },
      3000 + Math.random() * 9000,
    )
  }

  return (
    <div
      role="img"
      aria-label={loading ? 'در حال بارگذاری تصویر' : 'تصویر پیش‌فرض مقاله'}
      aria-busy={loading || undefined}
      data-weather={scene.kind}
      data-time={scene.isNight ? 'night' : 'day'}
      data-low-battery={batteryLow ? 'true' : 'false'}
      className={`no-image aspect-video w-full overflow-hidden ${loading ? 'no-image-loading' : ''} ${className}`}
    >
      <svg viewBox="0 0 640 360" preserveAspectRatio="xMidYMid slice" aria-hidden="true" className="block size-full">
        <defs>
          <linearGradient id={id('sky')} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" style={{ stopColor: color('sky') }} />
            <stop offset="100%" style={{ stopColor: color('bg') }} />
          </linearGradient>
          <linearGradient id={id('sun')} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" style={{ stopColor: color('sun') }} />
            <stop offset="100%" style={{ stopColor: color('sun'), stopOpacity: 0.55 }} />
          </linearGradient>
          <linearGradient id={id('mountain')} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" style={{ stopColor: color('mountain') }} />
            <stop offset="100%" style={{ stopColor: color('foreground') }} />
          </linearGradient>
          <linearGradient id={id('path')} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" style={{ stopColor: color('snow'), stopOpacity: 0.78 }} />
            <stop offset="100%" style={{ stopColor: color('snow'), stopOpacity: 0.12 }} />
          </linearGradient>
          <clipPath id={id('frame')}>
            <rect width="640" height="360" />
          </clipPath>
        </defs>

        <g clipPath={`url(#${id('frame')})`}>
          <rect width="640" height="360" fill={`url(#${id('sky')})`} />

          {/* ── day: the sun */}
          <g className="no-image-day">
            <circle className="ni-glow" cx="486" cy="104" r="71" fill={`url(#${id('sun')})`} />
            <g className="ni-rays" stroke={color('sun')} strokeWidth="2.4" strokeLinecap="round">
              {RAYS.map(([x1, y1, x2, y2], index) => (
                <line key={index} x1={x1} y1={y1} x2={x2} y2={y2} />
              ))}
            </g>
            <circle cx="486" cy="104" r="48" fill={`url(#${id('sun')})`} opacity=".94" />
            <circle cx="486" cy="104" r="61" fill="none" stroke={color('sun')} strokeWidth="1.5" opacity=".38" />
          </g>

          {/* ── night: stars and the moon */}
          <g className="no-image-night">
            <g fill={color('star')}>
              {STARS.map(([x, y, r, starDelay]) => (
                <circle key={`${x}-${y}`} className="ni-star" cx={x} cy={y} r={r} style={delay(starDelay)} />
              ))}
              <path className="ni-star" style={delay(0.6)} d="M190 125l2.2 5.8 5.8 2.2-5.8 2.2-2.2 5.8-2.2-5.8-5.8-2.2 5.8-2.2z" />
              <path className="ni-star" style={delay(1.9)} d="M558 153l1.5 4 4 1.5-4 1.5-1.5 4-1.5-4-4-1.5 4-1.5z" />
            </g>
            <g className="ni-meteor" stroke={color('star')} strokeWidth="2" strokeLinecap="round"><path d="M0 0l-48 24" /><path d="M0 0l-30 16" /></g>
            <g className="ni-meteor ni-meteor-late" stroke={color('star')} strokeWidth="1.5" strokeLinecap="round"><path d="M0 0l-38 19" /></g>
            <circle cx="486" cy="104" r="34" fill={color('moon')} />
          </g>

          {/* ── what passes through the sky: clouds and crows, chosen at random, crossing very slowly */}
          <g>
            {event.actors.map((actor, index) => (
              <SkyActorShape key={`${event.id}-${index}`} actor={actor} onEnd={onActorEnd} />
            ))}
          </g>
          {/* With "reduce motion" nothing travels: two clouds stand still instead. */}
          <g className="ni-still-cloud" fill={color('cloud')}>
            <path d="M75 112c0-9 7-16 16-16 3-11 13-18 25-18 13 0 24 9 26 21 9 1 16 8 16 17H75z" opacity=".6" />
            <path d="M334 91c0-7 6-13 13-13 2-9 10-15 20-15 11 0 19 7 21 17 7 1 12 6 12 13h-66z" opacity=".45" />
          </g>

          <g className="ni-weather-cloud" fill={color('cloud')} opacity=".72"><path d="M390 118c0-13 10-23 23-23 5-16 20-26 37-26 20 0 35 13 39 31 13 1 23 11 23 24H390z" /></g>
          <g className="ni-wind" fill="none" stroke={color('rain')} strokeWidth="3" strokeLinecap="round">
            <path d="M255 91h115q19 0 19-13 0-10-10-10-8 0-10 7" />
            <path d="M292 111h147q18 0 18 12 0 10-10 10-8 0-9-7" />
            <path d="M333 75h83q15 0 15-10 0-8-8-8" />
          </g>
          {/* Weather effects: precipitation, fog and occasional lightning, selected from the local forecast. */}
          <g className="ni-precipitation" stroke={color('rain')} strokeWidth="2" strokeLinecap="round" opacity=".72">
            {Array.from({ length: 18 }, (_, i) => <path key={i} className="ni-rain-drop" style={{ '--d': `${(i % 9) * -0.17}s` } as CSSProperties} d={`M${390 + (i % 9) * 13} ${139 + (i % 3) * 6}v${8 + (i % 3) * 4}`} />)}
          </g>
          <g className="ni-snowfall" fill={color('snow')} opacity=".85">
            {Array.from({ length: 18 }, (_, i) => <circle key={i} className="ni-snowflake" style={{ '--d': `${(i % 12) * -0.35}s` } as CSSProperties} cx={394 + (i % 9) * 13} cy={139 + (i % 3) * 6} r={1.2 + (i % 3) * 0.7} />)}
          </g>
          <rect className="ni-fog" x="0" y="150" width="640" height="105" fill={color('cloud')} />
          <path className="ni-lightning" d="m460 70-23 42h18l-14 31 39-48h-20l14-25z" fill={color('lightning')} />

          {aircraft.map((plane, index) => <g key={index} className="ni-aircraft" style={{ '--d': `${plane.delay}s`, '--y': `${plane.y}px` } as CSSProperties} fill={color('aircraft')}>
            <path d="M0 12 20 9 32 0h5l-6 10 20-1 13 3-13 3-20-1 6 10h-5L20 15z" />
            <path d="M40 11.5h2v1h-2zm4 0h2v1h-2zm4 0h2v1h-2z" fill={color('sky')} />
          </g>)}

          {/* ── the land */}
          <path
            d="M0 236c46-24 91-23 133-4 35 16 54 13 83-7 48-33 104-30 151 1 36 24 59 17 92-1 47-26 91-17 128 2 19 10 34 13 53 7v126H0z"
            fill={color('hill-back')}
          />
          <path
            d="M0 269c35-17 66-25 101-14 32 10 53 28 89 16 44-15 69-35 119-22 42 11 61 30 100 19 44-13 66-35 114-21 47 13 69 29 117 13v100H0z"
            fill={color('hill-back')}
            opacity=".66"
          />
          {mountains.map((mountain, index) => {
            const peak = mountain.x + mountain.width / 2
            const base = 306 + (index % 2) * 22
            const height = base - mountain.y
            return <g key={index}>
              <path d={`M${mountain.x} ${base} L${peak} ${mountain.y} L${mountain.x + mountain.width} ${base} Z`} fill={`url(#${id('mountain')})`} />
              <path d={`M${peak - mountain.width * 0.12} ${mountain.y + height * 0.2} L${peak} ${mountain.y} L${peak + mountain.width * 0.12} ${mountain.y + height * 0.2} L${peak} ${mountain.y + height * 0.3} Z`} fill={color('snow')} opacity=".72" />
            </g>
          })}

          <path d="M-20 326c76-46 141-49 210-22 60-29 124-31 186-6 69-35 142-39 264 2v100H-20z" fill={color('foreground')} />
          <path d="M286 360c-6-28-6-46 10-67 12-17 27-27 45-39-5 18-13 31-25 44-13 16-14 35-5 62z" fill={`url(#${id('path')})`} opacity=".8" />
          <path d="M319 360c-3-24 1-39 14-56" fill="none" stroke={color('snow')} strokeWidth="2" opacity=".38" />

          {/* Random evergreen, round-canopy and slender trees */}
          <g fill={color('foreground')}>
            {trees.map((tree, index) => <g key={index} className="ni-tree" style={delay(index * 0.31)} transform={`translate(${tree.x} ${tree.y}) scale(${tree.scale})`}>
              {tree.shape === 0 ? <><path d="M0-62-24-15h14L-29 8h20v22h18V8h20L10-15h14z" /><path d="m-7-47 7-15 7 15z" fill={color('snow')} opacity=".55" /></> : tree.shape === 1 ? <><path d="M-3 24v-28h6v28z" /><circle cx="0" cy="-18" r="19" /><circle cx="-13" cy="-5" r="13" /><circle cx="13" cy="-5" r="13" /></> : <><path d="M-3 24v-46h6v46z" /><path d="M0-54c-17 12-20 30-2 35-12 10-9 22 2 24 12-6 14-17 3-25 15-8 13-25-3-34z" /></>}
            </g>)}
          </g>

          <g className="ni-road">
            <path d="M0 322c170-23 425 22 640-1v39c-215 25-436-18-640 7z" fill={color('road')} opacity=".9" />
            <path d="M0 341c194-22 409 21 640-1" fill="none" stroke={color('road-line')} strokeWidth="2" strokeDasharray="20 18" opacity=".72" />
          </g>
          {traffic.map((vehicle, index) => <g key={index} className="ni-vehicle" style={{ '--d': `${vehicle.delay}s`, '--direction': vehicle.direction, '--lane': vehicle.lane, '--y': `${vehicle.kind === 'motorcycle' ? (vehicle.lane ? 324 : 306) : (vehicle.lane ? 339 : 321)}px` } as CSSProperties} fill={vehicle.kind === 'car' ? color('vehicle') : color('aircraft')}>
            {vehicle.kind === 'car' ? <><path d="M0 10 3 4h5l4-4h11l5 4h5l3 6v5H0z" /><circle cx="8" cy="15" r="3" fill={color('road')} /><circle cx="29" cy="15" r="3" fill={color('road')} /></> : <g stroke={color('vehicle')} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" fill="none" transform="scale(1.1)">
              <circle cx="9" cy="25" r="6" /><circle cx="38" cy="25" r="6" />
              <path d="m9 25 9-12 9 12H9l7-9h13l9 9-8-1-5-8m-7-3 7-2 5 3" />
              <circle cx="23" cy="3.5" r="3" fill={color('vehicle')} stroke="none" />
              <path d="m22 7 5 7 8 3m-9-2-7 7 7 3m-5-10-7 3" />
            </g>}
          </g>)}

          {/* sparkles in the grass: flowers' glint by day, fireflies by night */}
          <g fill={color('sun')} opacity=".72">
            {(
              [
                [156, 320, 2],
                [178, 333, 1.5],
                [466, 319, 2],
                [492, 336, 1.5],
                [136, 345, 1.4],
                [515, 350, 1.4],
              ] as const
            ).map(([x, y, r], index) => (
              <circle key={index} className="ni-spark" cx={x} cy={y} r={r} style={delay(index * 0.45)} />
            ))}
          </g>
        </g>
      </svg>
      {loading && <span aria-hidden="true" className="no-image-spinner" />}
    </div>
  )
}

// A cloud, shaped around its own middle so that `y` is where it floats.
const CLOUD_SHAPES = [
  'M0 16c0-9 7-16 16-16 3-11 13-18 25-18 13 0 24 9 26 21 9 1 16 8 16 17z',
  'M0 13c0-7 6-13 13-13 2-9 10-15 20-15 11 0 19 7 21 17 7 1 12 6 12 13z',
] as const

/** One cloud or crow crossing the picture once (the movement itself is the CSS animation `ni-cross`). */
function SkyActorShape({ actor, onEnd }: { actor: SkyActor; onEnd: () => void }) {
  const { from, to } = crossing(actor)
  const style = {
    '--from': `${from}px`,
    '--to': `${to}px`,
    animationDuration: `${actor.duration}s`,
    animationDelay: `${actor.delay}s`,
  } as CSSProperties

  return (
    <g
      className="ni-actor"
      style={style}
      onAnimationEnd={(animation) => {
        if (animation.target === animation.currentTarget) onEnd()
      }}
    >
      {actor.kind === 'cloud' ? (
        <g transform={`translate(0 ${actor.y}) scale(${actor.scale})`} fill={color('cloud')} opacity={actor.opacity}>
          <path d={CLOUD_SHAPES[actor.shape]} />
        </g>
      ) : (
        // The crow faces left; one that flies to the right is mirrored.
        <g transform={`translate(0 ${actor.y}) scale(${actor.direction === 1 ? -actor.scale : actor.scale} ${actor.scale})`}>
          <g className="ni-crow-bob" style={{ animationDelay: `${-actor.flapOffset * 2}s` }}>
            <g fill="#06090d" stroke="rgba(175,193,210,.45)" strokeWidth=".6" strokeLinejoin="round">
              <path d="M8 0 16 -2.6 15 2.4Z" />
              <ellipse cx="0" cy="0" rx="9.5" ry="3.8" />
              <circle cx="-10.5" cy="-1.6" r="3.1" />
              <path d="M-13.2 -2.4 -19 -0.9 -13.2 0.2Z" />
              <path className="ni-wing" style={{ animationDelay: `${-actor.flapOffset}s` }} d="M-2 -1C2 -11 10 -16 21 -16 15 -10 13 -5 12 1Z" />
            </g>
          </g>
        </g>
      )}
    </g>
  )
}
