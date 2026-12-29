import React from 'react'
import { BREAK_EVERY } from './textmodModel.js'

/* Shown every 20 resolved items. The text stays hidden and Reveal is off until the reviewer says they are back. */
export default function BreakBanner({ resolved, onBack }) {
  return (
    <div className="banner note nb-tm-break" role="status" data-testid="break-banner">
      <div>
        <strong>Time for a short break.</strong> You have resolved {resolved} items in this session ({BREAK_EVERY} in a row is a lot to read).
        Stand up, drink some water, look away from the screen. The text stays hidden until you are back.
      </div>
      <button type="button" onClick={onBack}>I took a break, continue</button>
    </div>
  )
}
