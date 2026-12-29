import React from 'react'
import { Err, Note, Warn } from '../../components/ui'
import { describeError, isNotAvailable, isForbidden } from './textmodModel.js'

/** One place that turns a failed request into a sentence: 404 "not available yet", 403 "not on the list", anything else the server's words. */
export function Problem({ err, what }) {
  if (!err) return null
  if (isNotAvailable(err)) return <Note>{describeError(err, what)}</Note>
  if (isForbidden(err)) return <Warn>{describeError(err, what)}</Warn>
  return <Err e={{ message: describeError(err, what) }} />
}

export const when = (v) => (v ? String(v).replace('T', ' ').replace(/\.\d+Z?$|Z$/, '') : '')
export const langLabel = (l) => (l ? String(l) : 'unknown')

export function Chip({ children, kind }) {
  return <span className={`nb-tm-chip${kind ? ` ${kind}` : ''}`}>{children}</span>
}
