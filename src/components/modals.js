import { BATTING_SLOTS, buildBattingSlotMap, previewInsertAtPosition } from '../utils/battingOrder.js'
import { esc, renderPlayerAvatar } from '../utils/dom.js'

let lightDismissInitialized = false

/**
 * Fallback light-dismiss for browsers without <dialog closedby="any"> support
 * (Safari). Uses pointer coordinates rather than event.target so padding clicks
 * or text-selection drags don't accidentally dismiss the modal.
 */
function attachLightDismissFallback(dialog) {
  if ('closedBy' in HTMLDialogElement.prototype) return
  if (dialog.dataset.ldBound) return
  dialog.dataset.ldBound = '1'

  const isOutside = (e) => {
    const r = dialog.getBoundingClientRect()
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom
  }
  let pressedOutside = false
  dialog.addEventListener('pointerdown', (e) => {
    pressedOutside = isOutside(e)
  })
  dialog.addEventListener('pointerup', (e) => {
    if (pressedOutside && isOutside(e)) dialog.close()
  })
}

function getOrCreateDialog(id, markup) {
  let el = document.getElementById(id)
  if (!el) {
    el = document.createElement('dialog')
    el.id = id
    el.className = 'arena-dialog'
    el.setAttribute('closedby', 'any')
    el.innerHTML = markup
    document.body.appendChild(el)
    el.addEventListener('close', () => {
      el.returnValue = ''
    })
  }
  attachLightDismissFallback(el)
  if (!lightDismissInitialized) lightDismissInitialized = true
  return el
}

/**
 * Opens the How to Play modal explaining exact game rules.
 */
export function openHowToPlayModal() {
  const dialog = getOrCreateDialog(
    'dialog-how-to-play',
    `
      <div class="arena-dialog__header">
        <div>
          <span class="eyebrow eyebrow--gold">OFFICIAL RULEBOOK</span>
          <h1 id="htp-title" class="arena-dialog__title">How to Play</h1>
        </div>
        <form method="dialog">
          <button type="submit" class="icon-btn" aria-label="Close How to Play">✕</button>
        </form>
      </div>
      <div class="arena-dialog__body rules-grid">
        <div class="rule-step">
          <span class="rule-step__num">01</span>
          <div>
            <h3>Create or Join a Room</h3>
            <p>Every arena holds exactly <strong>2 players</strong>. Share the 6-character code or invite link so your opponent can lock in.</p>
          </div>
        </div>
        <div class="rule-step">
          <span class="rule-step__num">02</span>
          <div>
            <h3>Two Draft Modes</h3>
            <p><strong>All Teams vs All Teams:</strong> Pick from all 389 eligible IPL players (15+ match appearances).<br/>
            <strong>Team vs Team:</strong> Choose one franchise each and draft anyone who represented that franchise in IPL history — including shared players.</p>
          </div>
        </div>
        <div class="rule-step">
          <span class="rule-step__num">03</span>
          <div>
            <h3>Server-Verified Coin Toss</h3>
            <p>The host calls <strong>Heads</strong> or <strong>Tails</strong>. The backend resolves the toss securely and assigns the first draft pick to the winner.</p>
          </div>
        </div>
        <div class="rule-step">
          <span class="rule-step__num">04</span>
          <div>
            <h3>11 Regular Picks Each</h3>
            <p>Draft turns alternate until both managers complete <strong>11 regular players</strong> (22 total). Once drafted, a player is locked globally across the room.</p>
          </div>
        </div>
        <div class="rule-step rule-step--gold">
          <span class="rule-step__num">05</span>
          <div>
            <h3>Impact Player Phase</h3>
            <p>After both XIs are filled, the arena shifts to the <strong>Impact Player Phase</strong>. Seat 1 picks first, Seat 2 picks second. Regular players cannot be reused.</p>
          </div>
        </div>
        <div class="rule-step">
          <span class="rule-step__num">06</span>
          <div>
            <h3>Undo & Championship Poster</h3>
            <p>You may undo only your own latest pick <strong>before your opponent selects</strong>. Finish both Impact Players to unlock the side-by-side presentation and downloadable PNG posters.</p>
          </div>
        </div>
      </div>
      <div class="arena-dialog__footer">
        <form method="dialog">
          <button type="submit" class="btn btn--primary" autofocus>Got It — Let's Draft</button>
        </form>
      </div>
    `
  )
  dialog.setAttribute('aria-labelledby', 'htp-title')
  dialog.showModal()
}

/**
 * Opens a styled confirmation dialog (used when leaving an active room or creating a second room).
 */
export function openConfirmModal({ title, message, confirmLabel = 'Confirm', cancelLabel = 'Cancel', tone = 'primary' }) {
  return new Promise((resolve) => {
    const id = 'dialog-confirm'
    document.getElementById(id)?.remove()

    const dialog = document.createElement('dialog')
    dialog.id = id
    dialog.className = 'arena-dialog arena-dialog--compact'
    dialog.setAttribute('aria-labelledby', 'confirm-title')
    dialog.innerHTML = `
      <div class="arena-dialog__header">
        <h1 id="confirm-title" class="arena-dialog__title">${esc(title)}</h1>
      </div>
      <div class="arena-dialog__body">
        <p class="confirm-copy">${esc(message)}</p>
      </div>
      <div class="arena-dialog__footer">
        <form method="dialog" class="dialog-actions">
          <button type="submit" value="cancel" class="btn btn--ghost" autofocus>${esc(cancelLabel)}</button>
          <button type="submit" value="confirm" class="btn ${tone === 'danger' ? 'btn--danger' : 'btn--primary'}">${esc(confirmLabel)}</button>
        </form>
      </div>
    `
    document.body.appendChild(dialog)
    dialog.addEventListener('close', () => {
      const confirmed = dialog.returnValue === 'confirm'
      dialog.returnValue = ''
      dialog.remove()
      resolve(confirmed)
    })
    dialog.showModal()
  })
}

/**
 * Opens the Poster Export modal allowing users to switch between
 * Desktop 16:9 Landscape and Mobile 9:16 Portrait PNG posters, preview live, and download.
 */
export function openPosterModal({ initialOrientation = 'landscape', generateFn, roomCode }) {
  const id = 'dialog-poster'
  document.getElementById(id)?.remove()

  const dialog = document.createElement('dialog')
  dialog.id = id
  dialog.className = 'arena-dialog arena-dialog--wide'
  dialog.setAttribute('closedby', 'any')
  dialog.setAttribute('aria-labelledby', 'poster-title')

  let currentOrientation = initialOrientation
  let currentUrl = null

  dialog.innerHTML = `
    <div class="arena-dialog__header">
      <div>
        <span class="eyebrow eyebrow--gold">BROADCAST EXPORT</span>
        <h1 id="poster-title" class="arena-dialog__title">Download Matchup Poster</h1>
      </div>
      <form method="dialog">
        <button type="submit" class="icon-btn" aria-label="Close Poster Export">✕</button>
      </form>
    </div>
    <div class="arena-dialog__body poster-modal__body">
      <div class="segmented-control" role="tablist" aria-label="Poster format">
        <button type="button" class="segmented-control__btn ${currentOrientation === 'landscape' ? 'is-active' : ''}" data-orient="landscape" role="tab" aria-selected="${currentOrientation === 'landscape'}">
          Desktop Landscape · 16:9
        </button>
        <button type="button" class="segmented-control__btn ${currentOrientation === 'portrait' ? 'is-active' : ''}" data-orient="portrait" role="tab" aria-selected="${currentOrientation === 'portrait'}">
          Mobile Portrait · 9:16
        </button>
      </div>
      <div class="poster-preview-stage" data-preview-stage>
        <div class="poster-preview-loading">Rendering high-resolution PNG…</div>
      </div>
    </div>
    <div class="arena-dialog__footer poster-modal__footer">
      <span class="poster-meta-label" data-meta-label>1920 × 1080 PNG</span>
      <div class="dialog-actions">
        <form method="dialog">
          <button type="submit" class="btn btn--ghost">Close</button>
        </form>
        <a class="btn btn--gold" data-download-link download="ipl-draft-arena-${esc(roomCode || 'match')}-16x9.png" aria-disabled="true">
          Download PNG
        </a>
      </div>
    </div>
  `

  document.body.appendChild(dialog)
  attachLightDismissFallback(dialog)

  const stage = dialog.querySelector('[data-preview-stage]')
  const metaLabel = dialog.querySelector('[data-meta-label]')
  const dlLink = dialog.querySelector('[data-download-link]')

  const renderPoster = async (orient) => {
    currentOrientation = orient
    dialog.querySelectorAll('[data-orient]').forEach((b) => {
      const active = b.dataset.orient === orient
      b.classList.toggle('is-active', active)
      b.setAttribute('aria-selected', String(active))
    })
    stage.innerHTML = `<div class="poster-preview-loading">Rendering high-resolution ${orient === 'landscape' ? '16:9' : '9:16'} poster…</div>`
    dlLink.setAttribute('aria-disabled', 'true')
    dlLink.removeAttribute('href')
    metaLabel.textContent = orient === 'landscape' ? '1920 × 1080 PNG' : '1080 × 1920 PNG'

    try {
      const dataUrl = await generateFn(orient)
      if (!dialog.isConnected || currentOrientation !== orient) return
      currentUrl = dataUrl
      stage.innerHTML = `<img src="${dataUrl}" alt="IPL Draft Arena matchup poster preview" class="poster-preview-img poster-preview-img--${orient}" />`
      dlLink.href = dataUrl
      dlLink.download = `ipl-draft-arena-${(roomCode || 'match').toLowerCase()}-${orient === 'landscape' ? '16x9' : '9x16'}.png`
      dlLink.removeAttribute('aria-disabled')
    } catch {
      stage.innerHTML = `<div class="poster-preview-loading poster-preview-loading--err">Could not render poster. Please try again.</div>`
    }
  }

  dialog.querySelectorAll('[data-orient]').forEach((btn) => {
    btn.addEventListener('click', () => renderPoster(btn.dataset.orient))
  })

  dlLink.addEventListener('click', (e) => {
    if (!currentUrl) e.preventDefault()
  })

  dialog.addEventListener('close', () => {
    dialog.returnValue = ''
    dialog.remove()
  })

  dialog.showModal()
  renderPoster(currentOrientation)
}

/**
 * Opens the Batting Position Selection Modal BEFORE confirming a player pick.
 * - For REGULAR picks: displays positions No. 1–11, live automatic-shift preview,
 *   No. 11 overflow warning, and explicit Swap alternative.
 * - For IMPACT picks: lets user optionally choose a planned batting position (1–11)
 *   or leave unassigned, without touching the regular XI order!
 *
 * Resolves with `{ battingPosition: number|null, strategy: 'shift'|'swap' }` or `null` if cancelled.
 */
export function openBattingPositionModal({ player, regularSelections = [], playerById = {}, isImpact = false }) {
  return new Promise((resolve) => {
    const id = 'dialog-batting-position'
    document.getElementById(id)?.remove()

    const { slotMap } = buildBattingSlotMap(regularSelections)
    let selectedPos = isImpact ? null : null
    let strategy = 'shift'
    let settled = false

    const dialog = document.createElement('dialog')
    dialog.id = id
    dialog.className = 'arena-dialog arena-dialog--pos-picker'
    dialog.setAttribute('aria-labelledby', 'pos-picker-title')

    const renderContent = () => {
      const preview =
        !isImpact && selectedPos !== null
          ? previewInsertAtPosition(regularSelections, selectedPos, strategy)
          : null

      const canConfirm = isImpact
        ? true
        : Boolean(selectedPos !== null && preview?.ok)

      const slotsHtml = BATTING_SLOTS.map((pos) => {
        const occ = slotMap.get(pos)
        const occPlayer = occ ? playerById[occ.player_id] : null
        const isChosen = selectedPos === pos
        const willOverflow =
          !isImpact && isChosen && strategy === 'shift' && preview && !preview.ok

        return `
          <button
            type="button"
            class="pos-slot-btn ${occ ? 'is-occupied' : 'is-empty'} ${isChosen ? 'is-selected' : ''} ${willOverflow ? 'is-overflow' : ''}"
            data-pick-pos="${pos}"
            role="radio"
            aria-checked="${isChosen}"
          >
            <span class="pos-slot-btn__num mono">No. ${pos}</span>
            <span class="pos-slot-btn__label">${
              occPlayer
                ? esc(occPlayer.full_name)
                : isImpact
                  ? 'Regular slot empty'
                  : 'Open slot'
            }</span>
            <span class="pos-slot-btn__tag">${
              occ
                ? isImpact
                  ? 'REGULAR'
                  : 'OCCUPIED'
                : 'OPEN'
            }</span>
          </button>
        `
      }).join('')

      let feedbackHtml = ''
      if (isImpact) {
        feedbackHtml = `
          <div class="pos-preview pos-preview--gold">
            <strong>Impact Player Slot (Separate from Regular XI)</strong>
            <p>${
              selectedPos
                ? `<strong>${esc(player?.full_name)}</strong> will stay in the Impact Player slot with planned batting position <strong>No. ${selectedPos}</strong>. Your regular XI (1–11) will not be altered.`
                : `You can assign an optional planned batting position now, or confirm with <strong>Unassigned</strong> and set it later.`
            }</p>
          </div>
        `
      } else if (selectedPos === null) {
        feedbackHtml = `
          <div class="pos-preview pos-preview--muted">
            Choose a batting position from <strong>No. 1 to No. 11</strong> for <strong>${esc(player?.full_name)}</strong>.
          </div>
        `
      } else if (!preview.ok) {
        feedbackHtml = `
          <div class="pos-preview pos-preview--error" role="alert">
            <strong>⚠ Position 11 Overflow Blocked</strong>
            <p>${esc(preview.reason)}</p>
            ${
              preview.canSwapAlternative
                ? `<button type="button" class="btn btn--gold btn--xs" data-switch-strategy="swap">Switch to Swap Instead (Moves ${esc(playerById[preview.occupant?.player_id]?.full_name || 'occupant')} → No. ${preview.suggestedEmpty})</button>`
                : ''
            }
          </div>
        `
      } else if (preview.occupied) {
        const lines = preview.shifted
          .map((s) => {
            const nm = playerById[s.playerId]?.full_name || 'Player'
            return `<li><span>${esc(nm)}</span> <span class="mono">No. ${s.from} → No. ${s.to}</span></li>`
          })
          .join('')
        feedbackHtml = `
          <div class="pos-preview pos-preview--shift">
            <div class="pos-strategy-toggle" role="group" aria-label="Placement mode">
              <button type="button" class="pos-strat-btn ${strategy === 'shift' ? 'is-active' : ''}" data-switch-strategy="shift">
                Auto-Shift Down
              </button>
              <button type="button" class="pos-strat-btn ${strategy === 'swap' ? 'is-active' : ''}" data-switch-strategy="swap" ${preview.suggestedEmpty === null ? 'disabled' : ''}>
                Swap to Open Slot${preview.suggestedEmpty ? ` (No. ${preview.suggestedEmpty})` : ''}
              </button>
            </div>
            <p>
              <strong>${esc(player?.full_name)}</strong> will be placed at <strong>No. ${selectedPos}</strong>.
              ${strategy === 'shift' ? 'Existing players below shift down automatically:' : 'Displaced player moves cleanly to open slot:'}
            </p>
            <ul class="pos-shift-list">${lines}</ul>
          </div>
        `
      } else {
        feedbackHtml = `
          <div class="pos-preview pos-preview--ok">
            <strong>Ready to Lock In:</strong> ${esc(player?.full_name)} at batting position <strong>No. ${selectedPos}</strong> (open slot).
          </div>
        `
      }

      dialog.innerHTML = `
        <div class="arena-dialog__header">
          <div class="pos-picker-head">
            ${renderPlayerAvatar(player || { full_name: '?' }, { size: 48, accentColor: isImpact ? '#F4BD50' : '#3478F6' })}
            <div>
              <span class="eyebrow ${isImpact ? 'eyebrow--gold' : 'eyebrow--blue'}">${isImpact ? 'IMPACT PLAYER POSITION' : 'SELECT BATTING POSITION'}</span>
              <h1 id="pos-picker-title" class="arena-dialog__title">${esc(player?.full_name || 'Player')}</h1>
            </div>
          </div>
          <button type="button" class="icon-btn" data-pos-cancel aria-label="Cancel selection">✕</button>
        </div>

        <div class="arena-dialog__body pos-picker-body">
          <p class="pos-picker-sub">
            ${
              isImpact
                ? 'Select an optional planned batting position (does not overwrite or shift your regular XI).'
                : 'Choose where this player bats. Draft pick order and batting position are saved separately.'
            }
          </p>

          ${
            isImpact
              ? `
            <button type="button" class="pos-unassigned-btn ${selectedPos === null ? 'is-selected' : ''}" data-pick-pos="none">
              Leave Planned Position Unassigned (Impact Slot Only)
            </button>
          `
              : ''
          }

          <div class="pos-slot-grid" role="radiogroup" aria-label="Batting positions 1 to 11">
            ${slotsHtml}
          </div>

          ${feedbackHtml}
        </div>

        <div class="arena-dialog__footer poster-modal__footer">
          <span class="poster-meta-label">
            ${
              isImpact
                ? selectedPos
                  ? `Impact · Planned No. ${selectedPos}`
                  : 'Impact Slot Only'
                : selectedPos
                  ? `Selected: No. ${selectedPos} (${strategy})`
                  : 'Pick No. 1–11 to continue'
            }
          </span>
          <div class="dialog-actions">
            <button type="button" class="btn btn--ghost" data-pos-cancel>Cancel</button>
            <button type="button" class="btn ${isImpact ? 'btn--gold' : 'btn--primary'}" data-pos-confirm ${canConfirm ? '' : 'disabled'}>
              ${
                isImpact
                  ? `Confirm Impact Pick${selectedPos ? ` (Plan No. ${selectedPos})` : ''}`
                  : selectedPos
                    ? `Confirm ${esc(player?.full_name)} at No. ${selectedPos}`
                    : 'Choose Position'
              }
            </button>
          </div>
        </div>
      `

      dialog.querySelectorAll('[data-pick-pos]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const val = btn.dataset.pickPos
          if (val === 'none') {
            selectedPos = null
          } else {
            selectedPos = Number(val)
          }
          // Default to shift whenever changing slot (unless previous shift overflows, user can click swap)
          strategy = 'shift'
          renderContent()
        })
      })

      dialog.querySelectorAll('[data-switch-strategy]').forEach((btn) => {
        btn.addEventListener('click', () => {
          strategy = btn.dataset.switchStrategy === 'swap' ? 'swap' : 'shift'
          renderContent()
        })
      })

      dialog.querySelectorAll('[data-pos-cancel]').forEach((btn) => {
        btn.addEventListener('click', () => {
          if (!settled) {
            settled = true
            dialog.close()
            resolve(null)
          }
        })
      })

      dialog.querySelector('[data-pos-confirm]')?.addEventListener('click', () => {
        if (!canConfirm || settled) return
        settled = true
        dialog.close()
        resolve({ battingPosition: selectedPos, strategy })
      })
    }

    document.body.appendChild(dialog)
    dialog.addEventListener('close', () => {
      if (!settled) {
        settled = true
        resolve(null)
      }
      dialog.remove()
    })

    renderContent()
    dialog.showModal()
  })
}
