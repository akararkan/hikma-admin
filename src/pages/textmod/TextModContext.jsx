import React, { createContext, useContext, useMemo, useRef, useState } from 'react'
import { breakDue, BREAK_EVERY } from './textmodModel.js'

/* What the pages under /moderation/text share: the server's answer to "what may I do" and the reviewer's own counters.
   The counters live in memory for as long as the page is open. They are never written to the browser's storage:
   a closed tab starts a fresh session, which is also what a break is for. */
const Ctx = createContext(null)
export const useTextMod = () => useContext(Ctx)

export function TextModProvider({ status, reloadStatus, viewerId, children }) {
  const [resolved, setResolved] = useState(0)
  const [ackedAt, setAckedAt] = useState(0)
  const startedAt = useRef(null)
  const value = useMemo(() => ({
    status, reloadStatus, viewerId,
    abilities: status.abilities,
    resolved,
    onResolved: () => { if (startedAt.current === null) startedAt.current = Date.now(); setResolved((n) => n + 1) },
    breakDue: breakDue(resolved, ackedAt, BREAK_EVERY),
    ackBreak: () => setAckedAt(resolved),
  }), [status, reloadStatus, viewerId, resolved, ackedAt])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}
