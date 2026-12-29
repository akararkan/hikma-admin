import React, { useEffect, useState } from 'react'
import { REVEAL_SECONDS, HIDDEN_DECOY } from './textmodModel.js'

/* Reviewer welfare (BRIEF 4.8): sensitive text is hidden first and only a click on Reveal shows it.
   The blur is REAL: while hidden the real text is not in the page at all (only a placeholder bar, blurred for the look), so find-in-page,
   copy and screen readers get nothing. A revealed text hides again when (a) the break reminder comes up (`locked`), (b) REVEAL_SECONDS pass,
   (c) the browser tab is hidden. Text is plain text only (never a link, never HTML). */
export default function Blurred({ text, label = 'Text', locked = false, lockedWhy = '', empty = 'No preview for this item.', rtlAuto = true }) {
  const [shown, setShown] = useState(false)
  const visible = shown && !locked
  useEffect(() => { if (locked) setShown(false) }, [locked])
  useEffect(() => {
    if (!visible) return undefined
    const t = setTimeout(() => setShown(false), REVEAL_SECONDS * 1000)
    const onVis = () => { if (document.hidden) setShown(false) }
    document.addEventListener('visibilitychange', onVis)
    return () => { clearTimeout(t); document.removeEventListener('visibilitychange', onVis) }
  }, [visible])
  if (text == null || text === '') return <div className="nb-tm-text nb-tm-nopreview" data-testid="no-preview">{empty}</div>
  return (
    <div className="nb-tm-textwrap">
      {visible
        ? <div className="nb-tm-text" data-blurred="false" role="group" aria-label={label} dir={rtlAuto ? 'auto' : undefined}>{text}</div>
        : <div className="nb-tm-text blurred" data-blurred="true" aria-hidden="true">{HIDDEN_DECOY}</div>}
      {visible ? null : <span className="nb-tm-sr">{label} is hidden until you press Reveal text.</span>}
      <div className="nb-tm-textbar">
        {visible
          ? <button type="button" className="secondary small" onClick={() => setShown(false)}>Hide again</button>
          : <button type="button" className="secondary small" disabled={locked} title={locked ? lockedWhy : undefined} onClick={() => setShown(true)}>Reveal text</button>}
        {locked && lockedWhy ? <span className="footnote">{lockedWhy}</span> : null}
        {visible ? <span className="footnote">Hides again by itself after {REVEAL_SECONDS} seconds.</span> : null}
      </div>
    </div>
  )
}
