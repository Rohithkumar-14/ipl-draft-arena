/**
 * DOM, formatting, and safety utilities.
 */

export function esc(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

export function debounce(fn, delay = 180) {
  let timer = null
  const wrapped = (...args) => {
    clearTimeout(timer)
    timer = setTimeout(() => fn(...args), delay)
  }
  wrapped.cancel = () => clearTimeout(timer)
  return wrapped
}

export function getInitials(name) {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
  if (!parts.length) return '??'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  // Handle single-letter cricket initials like "MS Dhoni" or "AB de Villiers"
  if (parts[0].length <= 2 && parts.length >= 2) {
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
  }
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
}

/**
 * Generates a deterministic subtle accent hue/pair for fallback player avatars
 * based strictly on their ID/name — zero invented metadata or photos.
 */
const AVATAR_PALETTES = [
  ['#1E3A8A', '#3478F6'],
  ['#4C1D95', '#8657E8'],
  ['#78350F', '#F4BD50'],
  ['#065F46', '#32C98A'],
  ['#164E63', '#22D3EE'],
  ['#7F1D1D', '#FF657A'],
  ['#312E81', '#818CF8'],
  ['#1E293B', '#60A5FA'],
]

export function getAvatarColors(seed) {
  let hash = 0
  const str = String(seed || 'player')
  for (let i = 0; i < str.length; i++) {
    hash = (hash * 31 + str.charCodeAt(i)) >>> 0
  }
  return AVATAR_PALETTES[hash % AVATAR_PALETTES.length]
}

/**
 * Renders a reliable player avatar.
 * Shows the database `image_url` ONLY when actually provided; falls back cleanly
 * to a broadcast-style jersey silhouette & initials emblem if missing or broken.
 */
export function renderPlayerAvatar(player, { size = 44, className = '', accentColor = null } = {}) {
  const name = player?.full_name || 'Player'
  const initials = getInitials(name)
  const [c1, c2] = getAvatarColors(player?.id || name)
  const ring = accentColor || c2

  const fallback = `
    <span class="player-avatar__fallback" style="--av-c1:${esc(c1)};--av-c2:${esc(ring)}" aria-hidden="true">
      <svg class="player-avatar__silhouette" viewBox="0 0 40 40" fill="none">
        <path d="M20 21c3.866 0 7-3.134 7-7s-3.134-7-7-7-7 3.134-7 7 3.134 7 7 7zm0 3c-6.627 0-12 3.806-12 8.5V36h24v-3.5c0-4.694-5.373-8.5-12-8.5z" fill="currentColor" opacity="0.22"/>
      </svg>
      <span class="player-avatar__initials">${esc(initials)}</span>
    </span>
  `

  if (player?.image_url) {
    return `
      <span class="player-avatar ${esc(className)}" style="width:${size}px;height:${size}px">
        <img
          src="${esc(player.image_url)}"
          alt="${esc(name)}"
          width="${size}"
          height="${size}"
          loading="lazy"
          decoding="async"
          referrerpolicy="no-referrer"
          class="player-avatar__img"
          data-fallback-img
        />
        <span class="player-avatar__fallback-wrap">${fallback}</span>
      </span>
    `
  }

  return `
    <span class="player-avatar ${esc(className)}" style="width:${size}px;height:${size}px">
      ${fallback}
    </span>
  `
}

/** Show nationality class only when the stored classification is verified. */
export function renderNationalityIndicator(player) {
  if (player?.overseas_classification_status !== 'verified' || typeof player.is_overseas !== 'boolean') return ''
  const label = player.is_overseas ? 'Overseas' : 'Domestic'
  const flag = player.is_overseas ? '✈️' : '🇮🇳'
  return `<span class="nationality-indicator" role="img" aria-label="${label}" title="${label}">${flag}</span>`
}

/**
 * Installs a single delegated error listener so broken image_url / logo_url
 * resources gracefully swap to their built-in fallback elements.
 */
export function installImageFallbackHandler() {
  document.addEventListener(
    'error',
    (event) => {
      const img = event.target
      if (!(img instanceof HTMLImageElement) || !img.hasAttribute('data-fallback-img')) return
      img.hidden = true
      const next = img.nextElementSibling
      if (next instanceof HTMLElement) next.hidden = false
    },
    true
  )
}

export async function copyToClipboard(text) {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch {
      // Fall through to execCommand fallback
    }
  }
  try {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.setAttribute('readonly', '')
    ta.style.position = 'fixed'
    ta.style.opacity = '0'
    ta.style.pointerEvents = 'none'
    document.body.appendChild(ta)
    ta.select()
    const ok = document.execCommand('copy')
    ta.remove()
    return ok
  } catch {
    return false
  }
}

export function prefersReducedMotion() {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
}

export function buildInviteUrl(roomCode) {
  const url = new URL(window.location.href)
  url.search = ''
  url.hash = ''
  url.searchParams.set('room', String(roomCode || '').toUpperCase().trim())
  return url.toString()
}

export function formatRelativeTime(iso) {
  if (!iso) return ''
  const ms = Date.now() - new Date(iso).getTime()
  if (ms < 5000) return 'just now'
  const sec = Math.floor(ms / 1000)
  if (sec < 60) return `${sec}s ago`
  const min = Math.floor(sec / 60)
  if (min < 60) return `${min}m ago`
  const hr = Math.floor(min / 60)
  return `${hr}h ago`
}

export function normalizeSearchText(str) {
  return String(str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
}
