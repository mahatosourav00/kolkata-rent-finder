import { MODES, setTravelMode, useTravelMode } from '../lib/travel'

/** Drive / Bike / Walk: how trip times are worked out. Remembered on this phone. */
export function TravelMode() {
  const mode = useTravelMode()
  return (
    <div className="mode-switch" role="group" aria-label="How you travel">
      {MODES.map((m) => (
        <button key={m.id} type="button" aria-pressed={mode === m.id} onClick={() => setTravelMode(m.id)}>
          {m.label}
        </button>
      ))}
    </div>
  )
}
