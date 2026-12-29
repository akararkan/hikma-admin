/**
 * Small shared pieces for the Nibras ops screens (media review, second opinion, pipelines, feed v2).
 * Palette rule: blue (Oxford family) for information, red for danger, grey for neutral. NEVER yellow/amber —
 * so these screens do not use the older `.banner.warn` / `.chip.warn` styles.
 */
import React from 'react'
import { normalizeRole } from '../roles.js'
import { useAuth } from '../auth/AuthContext'

/** A callout box. kind: 'info' (Oxford blue) | 'danger' (red) | 'muted' (grey). */
export function Callout({ kind = 'info', title, children }) {
  if (!children && !title) return null
  return (
    <div className={`nb-callout ${kind}`} role={kind === 'danger' ? 'alert' : 'note'}>
      {title ? <strong className="nb-callout-title">{title}</strong> : null}
      {children ? <div>{children}</div> : null}
    </div>
  )
}

/** Honest-numbers reminder used wherever a rate is shown. */
export function NoInventedNumbers({ children }) {
  return (
    <Callout kind="muted" title="Read these numbers carefully">
      {children || 'Real accuracy and false-positive rates only exist after real traffic and a human-labelled calibration set. Small counts are noise. Nothing on this page is a promise about the future.'}
    </Callout>
  )
}

/** A thin horizontal bar. `value`/`max` give the fill; `danger` paints it red instead of Oxford blue. */
export function Meter({ value, max = 1, label, danger, display }) {
  const v = Number(value)
  const m = Number(max) || 1
  const w = Number.isFinite(v) ? Math.max(0, Math.min(100, (v / m) * 100)) : 0
  return (
    <div className="nb-meter-row" title={label || ''}>
      {label ? <span className="nb-meter-label">{label}</span> : null}
      <div className="nb-meter"><span className={danger ? 'danger' : ''} style={{ width: `${w}%` }} /></div>
      <span className="nb-meter-val mono">{display ?? (Number.isFinite(v) ? v.toFixed(3) : '—')}</span>
    </div>
  )
}

/** Label/value list whose values may be React nodes (the shared <KV> JSON-stringifies objects, so it cannot show an <Id>). */
export function Facts({ rows }) {
  return (
    <dl className="kv">
      {rows.filter(Boolean).map(([k, v]) => (
        <React.Fragment key={k}>
          <dt>{k}</dt>
          <dd>{v === null || v === undefined || v === '' ? <span className="muted">—</span> : v}</dd>
        </React.Fragment>
      ))}
    </dl>
  )
}

/** True when the signed-in role is one of `roles` (the server is the real gate; this only hides dead buttons).
 *  Only the two real roles can match — a gate naming a removed role (MODERATOR …) matches nobody. */
export function useCan(...roles) {
  const { user } = useAuth()
  const mine = normalizeRole(user?.role)
  return roles.flat().some((r) => (r === 'ADMIN' || r === 'USER') && r === mine)
}

export const pct = (v, digits = 1) => (v == null || !Number.isFinite(Number(v)) ? '—' : `${(Number(v) * 100).toFixed(digits)}%`)

/** 95 → "1m 35s"; 4000 → "1h 6m". */
export function fmtSecs(n) {
  if (n == null || !Number.isFinite(Number(n))) return '—'
  const s = Math.round(Number(n))
  if (s < 60) return `${s}s`
  const m = Math.floor(s / 60)
  if (m < 60) return `${m}m ${s % 60}s`
  return `${Math.floor(m / 60)}h ${m % 60}m`
}

export function fmtMinutes(n) {
  if (n == null || !Number.isFinite(Number(n))) return '—'
  return fmtSecs(Number(n) * 60)
}

/** The backend stores some JSON as text (moderation_actions.scores / detail). Never throws. */
export function parseJson(v) {
  if (v == null || v === '') return null
  if (typeof v === 'object') return v
  try { return JSON.parse(v) } catch { return null }
}

/** Message for an ApiError that means "someone else changed this first — reload". */
export const isConflict = (e) => e?.status === 409
