import { esc } from '../utils/dom.js'

let containerEl = null

function ensureContainer() {
  if (containerEl && containerEl.isConnected) return containerEl
  containerEl = document.createElement('div')
  containerEl.className = 'toast-stack'
  containerEl.setAttribute('aria-live', 'polite')
  containerEl.setAttribute('aria-relevant', 'additions text')
  document.body.appendChild(containerEl)
  return containerEl
}

/**
 * Displays a crisp sports-broadcast toast notification.
 * @param {string} message
 * @param {'info'|'success'|'error'|'gold'} type
 * @param {{ title?: string, duration?: number }} options
 */
export function showToast(message, type = 'info', { title = '', duration = 3600 } = {}) {
  const host = ensureContainer()

  // Keep toast stack tidy (max 3 visible)
  while (host.children.length >= 3) {
    host.firstElementChild?.remove()
  }

  const icons = {
    success: `<svg viewBox="0 0 20 20" width="18" height="18" fill="none" aria-hidden="true"><path d="M16.5 5.5L8.2 13.8L4 9.6" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
    error: `<svg viewBox="0 0 20 20" width="18" height="18" fill="none" aria-hidden="true"><path d="M10 6.5V10.5M10 13.5H10.01M18 10A8 8 0 1 1 2 10a8 8 0 0 1 16 0z" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`,
    gold: `<svg viewBox="0 0 20 20" width="18" height="18" fill="none" aria-hidden="true"><path d="M10 2.5l2.3 4.7 5.2.7-3.8 3.6.9 5.2-4.6-2.5-4.6 2.5.9-5.2-3.8-3.6 5.2-.7L10 2.5z" fill="currentColor"/></svg>`,
    info: `<svg viewBox="0 0 20 20" width="18" height="18" fill="none" aria-hidden="true"><path d="M10 9v5M10 6.5h.01M18 10A8 8 0 1 1 2 10a8 8 0 0 1 16 0z" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`,
  }

  const el = document.createElement('div')
  el.className = `toast toast--${type}`
  el.setAttribute('role', type === 'error' ? 'alert' : 'status')
  el.innerHTML = `
    <span class="toast__icon">${icons[type] || icons.info}</span>
    <div class="toast__body">
      ${title ? `<strong class="toast__title">${esc(title)}</strong>` : ''}
      <span class="toast__msg">${esc(message)}</span>
    </div>
    <button type="button" class="toast__close" aria-label="Dismiss notification">×</button>
  `

  let dismissed = false
  const dismiss = () => {
    if (dismissed) return
    dismissed = true
    el.setAttribute('data-closing', '')
    const anims = el.getAnimations ? el.getAnimations() : []
    if (anims.length > 0) {
      Promise.race([
        Promise.allSettled(anims.map((a) => a.finished)),
        new Promise((r) => setTimeout(r, 400)),
      ]).then(() => el.remove())
    } else {
      el.remove()
    }
  }

  el.querySelector('.toast__close')?.addEventListener('click', dismiss)
  host.appendChild(el)

  if (duration > 0) {
    setTimeout(dismiss, duration)
  }
}
