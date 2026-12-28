import { esc } from '../utils/dom.js'

/**
 * Visual identity metadata for the 10 current IPL franchises.
 * Colors are applied to badges, borders, headers, and exported posters.
 * If a franchise row in Supabase has a non-null `logo_url`, that image is used
 * automatically with graceful fallback to the custom geometric shield emblem.
 */
export const FRANCHISE_META = {
  CSK: {
    primary: '#F9CD05',
    secondary: '#1B3A8A',
    surface: 'rgba(249, 205, 5, 0.14)',
    textOnPrimary: '#080D1B',
    city: 'Chennai',
    tagline: 'Yellow Brigade',
  },
  MI: {
    primary: '#004BA0',
    secondary: '#D1AB3E',
    surface: 'rgba(0, 75, 160, 0.22)',
    textOnPrimary: '#F3F6FC',
    city: 'Mumbai',
    tagline: 'Blue & Gold',
  },
  RCB: {
    primary: '#EC1C24',
    secondary: '#D4AF37',
    surface: 'rgba(236, 28, 36, 0.18)',
    textOnPrimary: '#F3F6FC',
    city: 'Bengaluru',
    tagline: 'Royal Red',
  },
  KKR: {
    primary: '#5C33A4',
    secondary: '#F4BD50',
    surface: 'rgba(92, 51, 164, 0.24)',
    textOnPrimary: '#F3F6FC',
    city: 'Kolkata',
    tagline: 'Purple & Gold',
  },
  SRH: {
    primary: '#FF6B1A',
    secondary: '#1B1B1B',
    surface: 'rgba(255, 107, 26, 0.18)',
    textOnPrimary: '#080D1B',
    city: 'Hyderabad',
    tagline: 'Orange Army',
  },
  RR: {
    primary: '#EA1A85',
    secondary: '#1F4B99',
    surface: 'rgba(234, 26, 133, 0.18)',
    textOnPrimary: '#F3F6FC',
    city: 'Jaipur',
    tagline: 'Royal Pink',
  },
  DC: {
    primary: '#1E6AE1',
    secondary: '#EF3E42',
    surface: 'rgba(30, 106, 225, 0.20)',
    textOnPrimary: '#F3F6FC',
    city: 'Delhi',
    tagline: 'Capital Blue',
  },
  PBKS: {
    primary: '#DD1F2D',
    secondary: '#E5E7EB',
    surface: 'rgba(221, 31, 45, 0.18)',
    textOnPrimary: '#F3F6FC',
    city: 'Punjab',
    tagline: 'Crimson Kings',
  },
  GT: {
    primary: '#1C3C6B',
    secondary: '#DBBA6F',
    surface: 'rgba(219, 186, 111, 0.15)',
    textOnPrimary: '#F3F6FC',
    city: 'Gujarat',
    tagline: 'Titans Navy',
  },
  LSG: {
    primary: '#00A8C6',
    secondary: '#F58220',
    surface: 'rgba(0, 168, 198, 0.18)',
    textOnPrimary: '#080D1B',
    city: 'Lucknow',
    tagline: 'Super Teal',
  },
}

export const ALL_TEAMS_META = {
  id: 'ALL',
  name: 'All-Time IPL XI',
  short_name: 'ALL',
  primary: '#3478F6',
  secondary: '#F4BD50',
  surface: 'rgba(52, 120, 246, 0.18)',
  textOnPrimary: '#F3F6FC',
  city: 'All Franchises',
  tagline: 'Open Pool',
}

export function getFranchiseMeta(franchiseId) {
  if (!franchiseId) return ALL_TEAMS_META
  return FRANCHISE_META[franchiseId] || {
    primary: '#3478F6',
    secondary: '#8657E8',
    surface: 'rgba(52, 120, 246, 0.18)',
    textOnPrimary: '#F3F6FC',
    city: '',
    tagline: franchiseId,
  }
}

export function getFranchiseStyleVars(franchiseId) {
  const m = getFranchiseMeta(franchiseId)
  return `--team-primary:${m.primary};--team-secondary:${m.secondary};--team-surface:${m.surface};--team-on-primary:${m.textOnPrimary};`
}

/**
 * Generates an inline SVG shield crest representing a franchise (or ALL-XI).
 * Designed cleanly so it renders razor-sharp on screen and inside exported HTML/UI.
 */
export function renderFranchiseShield(franchise, { size = 44, className = '' } = {}) {
  const id = franchise?.id || 'ALL'
  const short = franchise?.short_name || id
  const meta = getFranchiseMeta(franchise?.id)
  const logoUrl = franchise?.logo_url

  const svgMarkup = `
    <svg class="franchise-shield__svg" viewBox="0 0 64 64" width="${size}" height="${size}" fill="none" aria-hidden="true">
      <path d="M32 3L57 12.5V30.5C57 46.2 46.2 56.8 32 61C17.8 56.8 7 46.2 7 30.5V12.5L32 3Z"
            fill="${esc(meta.primary)}" fill-opacity="0.20"
            stroke="${esc(meta.primary)}" stroke-width="2.5"/>
      <path d="M32 7.5L52.5 15.3V30.2C52.5 43.2 43.6 52.1 32 55.8C20.4 52.1 11.5 43.2 11.5 30.2V15.3L32 7.5Z"
            fill="#0D1629" stroke="${esc(meta.secondary)}" stroke-width="1.25" stroke-opacity="0.75"/>
      <path d="M16 17.5L48 17.5" stroke="${esc(meta.primary)}" stroke-width="2" stroke-linecap="round" stroke-opacity="0.8"/>
      <text x="32" y="${short.length >= 4 ? '36.5' : '37.5'}"
            text-anchor="middle"
            fill="#F3F6FC"
            font-family="'Barlow Condensed', system-ui, sans-serif"
            font-weight="800"
            font-size="${short.length >= 4 ? '15.5' : short.length === 3 ? '18.5' : '21'}"
            letter-spacing="0.04em">${esc(short)}</text>
      <circle cx="32" cy="46.5" r="2.5" fill="${esc(meta.secondary)}"/>
    </svg>
  `

  if (logoUrl) {
    return `
      <span class="franchise-shield ${esc(className)}" style="width:${size}px;height:${size}px" data-franchise="${esc(id)}">
        <img src="${esc(logoUrl)}" alt="${esc(franchise?.name || short)} logo" width="${size}" height="${size}" loading="lazy" decoding="async" referrerpolicy="no-referrer" class="franchise-shield__img" data-fallback-img />
        <span class="franchise-shield__fallback">${svgMarkup}</span>
      </span>
    `
  }

  return `
    <span class="franchise-shield ${esc(className)}" style="width:${size}px;height:${size}px" data-franchise="${esc(id)}">
      ${svgMarkup}
    </span>
  `
}

/**
 * Helper to draw the same crisp franchise shield directly onto an HTML5 Canvas
 * for the exported PNG posters.
 */
export function drawFranchiseShieldOnCanvas(ctx, cx, cy, size, franchiseId, shortName) {
  const meta = getFranchiseMeta(franchiseId)
  const s = size / 64
  ctx.save()
  ctx.translate(cx - size / 2, cy - size / 2)
  ctx.scale(s, s)

  const traceShield = (pts) => {
    ctx.beginPath()
    ctx.moveTo(32, pts.top)
    ctx.lineTo(pts.right, pts.shoulder)
    ctx.lineTo(pts.right, pts.hip)
    ctx.bezierCurveTo(pts.right, pts.c1, pts.c2, pts.c3, 32, pts.bottom)
    ctx.bezierCurveTo(64 - pts.c2, pts.c3, 64 - pts.right, pts.c1, 64 - pts.right, pts.hip)
    ctx.lineTo(64 - pts.right, pts.shoulder)
    ctx.closePath()
  }

  // Outer shield
  traceShield({ top: 3, right: 57, shoulder: 12.5, hip: 30.5, c1: 46.2, c2: 46.2, c3: 56.8, bottom: 61 })
  ctx.fillStyle = meta.surface
  ctx.fill()
  ctx.lineWidth = 2.6
  ctx.strokeStyle = meta.primary
  ctx.stroke()

  // Inner shield
  traceShield({ top: 7.5, right: 52.5, shoulder: 15.3, hip: 30.2, c1: 43.2, c2: 43.6, c3: 52.1, bottom: 55.8 })
  ctx.fillStyle = '#0D1629'
  ctx.fill()
  ctx.lineWidth = 1.4
  ctx.strokeStyle = meta.secondary
  ctx.globalAlpha = 0.85
  ctx.stroke()
  ctx.globalAlpha = 1

  // Accent bar
  ctx.beginPath()
  ctx.moveTo(18, 18)
  ctx.lineTo(46, 18)
  ctx.strokeStyle = meta.primary
  ctx.lineWidth = 2.2
  ctx.lineCap = 'round'
  ctx.stroke()

  // Short code text
  const label = (shortName || franchiseId || 'ALL').toUpperCase()
  ctx.fillStyle = '#F3F6FC'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = `800 ${label.length >= 4 ? 15.5 : label.length === 3 ? 18.5 : 21}px "Barlow Condensed", "Segoe UI", sans-serif`
  ctx.fillText(label, 32, 33)

  // Bottom diamond dot
  ctx.beginPath()
  ctx.arc(32, 46.5, 2.5, 0, Math.PI * 2)
  ctx.fillStyle = meta.secondary
  ctx.fill()

  ctx.restore()
}
