// In-page diagnostics (the audit brief §5 helpers, adapted). Each export is a self-contained function
// serialised into the page with Runtime.evaluate — keep them free of closures over module scope.

/** Installed before any app script runs: layout-shift observer + font/coverage probes. */
export const PRELUDE = `(() => {
  window.__cls = 0; window.__shifts = [];
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) {
        if (e.hadRecentInput) continue;
        window.__cls += e.value;
        const r = (q) => [q.x, q.y, q.width, q.height].map(Math.round);
        window.__shifts.push({ value: +e.value.toFixed(4), at: Math.round(e.startTime), nodes: (e.sources || []).map((s) => s.node && s.node.nodeType === 1 ? (s.node.tagName.toLowerCase() + '.' + String(s.node.className || '').slice(0, 40)) : '#text'), rects: (e.sources || []).slice(0, 3).map((s) => ({ prev: r(s.previousRect), cur: r(s.currentRect) })) });
      }
    }).observe({ type: 'layout-shift', buffered: true });
  } catch (e) {}
})();`

/** Everything measured on a loaded page. Returns plain JSON. */
export function collect() {
  const vw = document.documentElement.clientWidth
  const out = {}
  const visible = (el) => {
    // Not rendered at all (closed <details>, display:contents parents, detached) → no client rects.
    if (el.getClientRects().length === 0) return false
    // content-visibility (closed <details>, skipped subtrees) — checkVisibility knows about it.
    if (el.checkVisibility && !el.checkVisibility({ contentVisibilityAuto: true, opacityProperty: true, visibilityProperty: true })) return false
    for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
      const s = getComputedStyle(n)
      if (s.display === 'none' || s.visibility === 'hidden' || s.opacity === '0') return false
    }
    return true
  }
  const label = (el) => {
    const id = el.id ? '#' + el.id : ''
    const cls = typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\s+/).slice(0, 3).join('.') : ''
    return el.tagName.toLowerCase() + id + cls
  }

  // §5.1 horizontal overflow
  out.hScroll = document.documentElement.scrollWidth > document.documentElement.clientWidth
  out.scrollWidth = document.documentElement.scrollWidth
  out.clientWidth = vw
  const off = []
  document.querySelectorAll('body *').forEach((el) => {
    const r = el.getBoundingClientRect()
    if (r.width === 0 && r.height === 0) return
    if (!visible(el)) return
    if (r.right > vw + 1 || r.left < -1) {
      // Ignore descendants of a horizontal scroll container that clips them (an intended table scroller).
      let clipped = false
      for (let p = el.parentElement; p; p = p.parentElement) {
        const ps = getComputedStyle(p)
        if (/auto|scroll|hidden|clip/.test(ps.overflowX)) { const pr = p.getBoundingClientRect(); if (pr.right <= vw + 1 && pr.left >= -1) { clipped = true; break } }
      }
      if (!clipped) off.push({ el: label(el), left: Math.round(r.left), right: Math.round(r.right), w: Math.round(r.width) })
    }
  })
  // keep the outermost offenders only
  out.offscreen = off.slice(0, 25)

  // §5.3 undefined CSS custom properties
  const used = new Set()
  const walk = (rules) => { for (const r of rules) { if (r.cssRules) walk(r.cssRules); if (r.cssText) for (const m of r.cssText.matchAll(/var\((--[\w-]+)/g)) used.add(m[1]) } }
  for (const sheet of document.styleSheets) { try { walk(sheet.cssRules) } catch (e) { /* cross-origin */ } }
  const rs = getComputedStyle(document.documentElement)
  out.undefinedVars = [...used].filter((n) => rs.getPropertyValue(n).trim() === '')

  // §5.4 layout shift
  out.cls = +(window.__cls || 0).toFixed(4)
  out.shifts = (window.__shifts || []).slice(0, 10)

  // §5.6 fonts — loaded faces and per-script coverage of the primary stack
  out.fontsStatus = document.fonts.status
  const faces = new Set(); document.fonts.forEach((f) => { if (f.status === 'loaded') faces.add(f.family.replace(/"/g, '') + ' ' + f.weight) })
  out.fontFaces = [...faces].sort()
  const cv = document.createElement('canvas').getContext('2d')
  const covered = (family, text) => {
    // If the family lacks the glyphs, "family, serif" renders exactly like plain "serif" (pure fallback).
    const w = (stack) => { cv.font = '32px ' + stack; return cv.measureText(text).width }
    return Math.abs(w(family + ', serif') - w('serif')) > 0.5
  }
  const bodyFamily = getComputedStyle(document.body).fontFamily.split(',')[0].trim()
  out.coverage = {
    family: bodyFamily,
    latin: covered(bodyFamily, 'Hamburgefonstiv'),
    kurmanji: covered(bodyFamily, 'çêîûşÇÊÎÛŞ'),
    sorani: covered(bodyFamily, 'ڕڵێۆەڤژگپچکی'),
    arabic: covered(bodyFamily, 'العربية'),
  }

  // Text contrast (§9) — solid backgrounds only; gradients/images are reported as unknown.
  const parse = (c) => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(/[ ,\/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 } }
  const lum = ({ r, g, b }) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b) }
  const blend = (fg, bg) => ({ r: fg.r * fg.a + bg.r * (1 - fg.a), g: fg.g * fg.a + bg.g * (1 - fg.a), b: fg.b * fg.a + bg.b * (1 - fg.a), a: 1 })
  const bgOf = (el) => {
    let layers = []
    for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
      const s = getComputedStyle(n)
      if (s.backgroundImage && s.backgroundImage !== 'none') return null
      const c = parse(s.backgroundColor)
      if (c && c.a > 0) { layers.push(c); if (c.a >= 1) break }
    }
    let bg = { r: 255, g: 255, b: 255, a: 1 }
    for (let i = layers.length - 1; i >= 0; i--) bg = blend(layers[i], bg)
    return bg
  }
  const low = []
  const seen = new Set()
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  for (let t = walker.nextNode(); t; t = walker.nextNode()) {
    if (!t.textContent.trim()) continue
    const el = t.parentElement; if (!el || seen.has(el) || !visible(el)) continue
    seen.add(el)
    const r = el.getBoundingClientRect(); if (r.width === 0 || r.bottom < 0 || r.top > innerHeight * 3) continue
    const s = getComputedStyle(el)
    const fg = parse(s.color); const bg = bgOf(el); if (!fg || !bg) continue
    const c = blend(fg, bg)
    const L1 = lum(c), L2 = lum(bg)
    const ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05)
    const size = parseFloat(s.fontSize); const bold = parseInt(s.fontWeight, 10) >= 700
    const large = size >= 24 || (bold && size >= 18.66)
    const need = large ? 3 : 4.5
    if (ratio < need - 0.01 && !el.closest('[disabled],[aria-disabled="true"],.nb-soon')) low.push({ el: label(el), text: t.textContent.trim().slice(0, 40), ratio: +ratio.toFixed(2), need })
  }
  out.lowContrast = low.slice(0, 30)
  out.lowContrastCount = low.length

  // Target size (§9: 24×24 minimum) — inline links inside running text are exempt.
  const small = []
  document.querySelectorAll('button, a[href], input:not([type=hidden]), select, textarea, [role=button], [role=tab], [tabindex]:not([tabindex="-1"])').forEach((el) => {
    if (!visible(el)) return
    const r = el.getBoundingClientRect(); if (r.width === 0 && r.height === 0) return
    if (el.tagName === 'A' && getComputedStyle(el).display === 'inline') return
    if (r.width < 24 || r.height < 24) small.push({ el: label(el), w: Math.round(r.width), h: Math.round(r.height), text: (el.innerText || el.getAttribute('aria-label') || '').trim().slice(0, 30) })
  })
  out.smallTargets = small.slice(0, 30)
  out.smallTargetCount = small.length

  // Accessible names on controls
  const nameless = []
  document.querySelectorAll('button, a[href], [role=button]').forEach((el) => {
    if (!visible(el)) return
    const name = (el.getAttribute('aria-label') || el.getAttribute('title') || el.innerText || '').trim()
    if (!name) nameless.push(label(el))
  })
  out.nameless = nameless.slice(0, 20)
  // Form controls without a label
  const unlabeled = []
  document.querySelectorAll('input:not([type=hidden]), select, textarea').forEach((el) => {
    if (!visible(el)) return
    const has = el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') || el.closest('label') || (el.id && document.querySelector('label[for="' + el.id + '"]')) || el.getAttribute('title')
    if (!has) unlabeled.push(label(el) + (el.placeholder ? ' [ph:' + el.placeholder.slice(0, 20) + ']' : ''))
  })
  out.unlabeled = unlabeled.slice(0, 20)

  // Arabic-script text: no letter-spacing (§4.3), and isolated direction when it sits in LTR UI (§4.1)
  const AR = /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/
  const spaced = [], unisolated = []
  const w2 = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  const seen2 = new Set()
  for (let t = w2.nextNode(); t; t = w2.nextNode()) {
    if (!AR.test(t.textContent)) continue
    const el = t.parentElement; if (!el || seen2.has(el) || !visible(el)) continue
    seen2.add(el)
    const s = getComputedStyle(el)
    const ls = parseFloat(s.letterSpacing)
    if (Number.isFinite(ls) && Math.abs(ls) > 0.01) spaced.push({ el: label(el), letterSpacing: s.letterSpacing, text: t.textContent.trim().slice(0, 30) })
    if (s.textTransform === 'uppercase') { /* harmless for Arabic but flag together */ }
    // Block elements are isolated by the UA stylesheet anyway; what matters is whether the paragraph takes its
    // direction from its own text (dir attribute / bdi / unicode-bidi: plaintext). Flag text that STARTS with a
    // right-to-left letter but is laid out left-to-right.
    const firstStrong = (t.textContent.match(/[A-Za-z\u00C0-\u024F\u0590-\u08FF\uFB1D-\uFEFF]/) || [''])[0]
    const startsRtl = /[\u0590-\u08FF\uFB1D-\uFEFF]/.test(firstStrong)
    let iso = false
    for (let n = el; n && n.nodeType === 1 && n !== document.body; n = n.parentElement) {
      if (n.hasAttribute('dir') || n.tagName === 'BDI' || getComputedStyle(n).unicodeBidi === 'plaintext') { iso = true; break }
    }
    if (!iso && startsRtl && s.direction === 'ltr') unisolated.push({ el: label(el), text: t.textContent.trim().slice(0, 30) })
  }
  out.arabicLetterSpacing = spaced.slice(0, 20)
  out.arabicLetterSpacingCount = spaced.length
  out.arabicUnisolated = unisolated.slice(0, 20)
  out.arabicUnisolatedCount = unisolated.length

  // z-index inventory of what is actually painted (stacking sanity)
  const z = {}
  document.querySelectorAll('*').forEach((el) => { const s = getComputedStyle(el); if (s.position !== 'static' && s.zIndex !== 'auto') { const k = label(el) + ' z=' + s.zIndex; z[k] = (z[k] || 0) + 1 } })
  out.zIndexes = Object.keys(z).slice(0, 30)

  // Clipped text: fixed-height boxes that hide content (§3.4)
  const clipped = []
  document.querySelectorAll('body *').forEach((el) => {
    if (!visible(el)) return
    const s = getComputedStyle(el)
    if (!/hidden|clip/.test(s.overflowY) || s.textOverflow === 'ellipsis' || s.whiteSpace === 'nowrap') return
    if (el.scrollHeight > el.clientHeight + 2 && el.clientHeight > 0 && el.innerText && el.innerText.trim()) clipped.push({ el: label(el), sh: el.scrollHeight, ch: el.clientHeight })
  })
  out.clipped = clipped.slice(0, 15)

  // Brand rule: nothing yellow/amber anywhere (hue ≈ 38–65°, clearly saturated, not near-white/near-black).
  const yellow = []
  const hsl = (c) => { const r = c.r / 255, g = c.g / 255, b = c.b / 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b); const l = (mx + mn) / 2; if (mx === mn) return { h: 0, s: 0, l }; const d = mx - mn; const s2 = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn); let h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; return { h: h * 60, s: s2, l } }
  document.querySelectorAll('body *').forEach((el) => {
    if (!visible(el)) return
    const s = getComputedStyle(el)
    for (const prop of ['color', 'backgroundColor', 'borderTopColor', 'outlineColor']) {
      const c = parse(s[prop]); if (!c || c.a < 0.2) continue
      const { h, s: sat, l } = hsl(c)
      if (h >= 38 && h <= 65 && sat >= 0.45 && l > 0.2 && l < 0.92) { yellow.push({ el: label(el), prop, value: s[prop] }); break }
    }
  })
  out.yellow = yellow.slice(0, 10)
  out.yellowCount = yellow.length
  out.title = document.title
  out.h1 = document.querySelector('h1')?.innerText?.slice(0, 80) || null
  return out
}

/** Is the element at the centre of each visible button the button itself (nothing covering it)? */
export function hitTests(scope) {
  const res = []
  const vh = innerHeight, vw = innerWidth
  ;(scope ? document.querySelector(scope) || document : document).querySelectorAll('button, a.navlink, [role=tab]').forEach((el) => {
    const r = el.getBoundingClientRect()
    if (r.width < 2 || r.height < 2 || r.bottom <= 0 || r.top >= vh || r.right <= 0 || r.left >= vw) return
    if (el.checkVisibility && !el.checkVisibility({ contentVisibilityAuto: true, opacityProperty: true, visibilityProperty: true })) return
    // Scrolled out of view inside its own scroll container (a tall table) is not "covered".
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2
    for (let p = el.parentElement; p; p = p.parentElement) {
      if (!/auto|scroll|hidden|clip/.test(getComputedStyle(p).overflowY + getComputedStyle(p).overflowX)) continue
      const pr = p.getBoundingClientRect()
      if (cx < pr.left || cx > pr.right || cy < pr.top || cy > pr.bottom) return
    }
    const s = getComputedStyle(el); if (s.visibility === 'hidden' || s.display === 'none' || s.pointerEvents === 'none') return
    for (let n = el; n; n = n.parentElement) { const ps = getComputedStyle(n); if (ps.visibility === 'hidden' || ps.opacity === '0') return }
    const x = r.left + r.width / 2, y = r.top + r.height / 2
    const hit = document.elementFromPoint(x, y)
    if (hit && hit !== el && !el.contains(hit)) {
      res.push({ el: (el.innerText || el.getAttribute('aria-label') || el.className).toString().trim().slice(0, 30), coveredBy: hit.tagName.toLowerCase() + '.' + String(hit.className).slice(0, 40) })
    }
  })
  return res.slice(0, 20)
}

/** After a Tab key press: is the focused element visible, and not hidden under a sticky/fixed bar? */
export function focusCheck() {
  const el = document.activeElement
  if (!el || el === document.body) return null
  const r = el.getBoundingClientRect()
  let obscuredBy = null
  // Probe a few points inside the focused box; if most land on something that is neither the element nor inside it,
  // and that something is part of a sticky/fixed layer, focus is hidden (WCAG 2.4.11).
  const pts = [[0.5, 0.5], [0.2, 0.5], [0.8, 0.5]].map(([fx, fy]) => [r.left + r.width * fx, r.top + r.height * fy])
  let covered = 0, coverer = null
  for (const [x, y] of pts) {
    if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) continue
    const hit = document.elementFromPoint(x, y)
    if (hit && hit !== el && !el.contains(hit) && !hit.contains(el)) {
      for (let n = hit; n && n !== document.body; n = n.parentElement) {
        if (/sticky|fixed/.test(getComputedStyle(n).position)) { covered++; coverer = n; break }
      }
    }
  }
  if (covered >= 2) obscuredBy = coverer.tagName.toLowerCase() + '.' + String(coverer.className).slice(0, 40)
  const s = getComputedStyle(el)
  const ring = (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) || s.boxShadow !== 'none'
  return { el: el.tagName.toLowerCase() + '.' + String(el.className).slice(0, 30), text: (el.innerText || el.value || el.getAttribute('aria-label') || '').trim().slice(0, 30), top: Math.round(r.top), obscuredBy, ring }
}
