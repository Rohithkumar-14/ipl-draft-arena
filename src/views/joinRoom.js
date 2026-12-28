import { getFranchiseStyleVars, renderFranchiseShield } from '../data/franchises.js'
import { state } from '../store/state.js'
import { esc } from '../utils/dom.js'

export function renderJoinRoomView() {
  const { roomCode, displayName, franchiseId, needsFranchise, submitting, error } = state.joinForm
  const franchises = state.refData?.franchises || []
  const counts = state.refData?.franchiseCounts || {}

  return `
    <div class="screen screen--lobby">
      <header class="site-header site-header--compact">
        <button type="button" class="btn btn--ghost btn--sm" data-action="go-landing">
          ← Back
        </button>
        <div class="brand brand--sm">
          <span class="brand__text"><strong>IPL DRAFT</strong> <span>ARENA</span></span>
        </div>
        <button type="button" class="btn btn--ghost btn--sm" data-action="open-rules">Rules</button>
      </header>

      <main class="panel-shell">
        <section class="glass-panel form-panel" aria-labelledby="join-heading">
          <div class="panel-header">
            <span class="eyebrow eyebrow--violet">ENTER AN ARENA</span>
            <h1 id="join-heading">Join Draft Room</h1>
            <p class="panel-subtitle">Enter the 6-character code shared by your host (or open an invite link to pre-fill automatically).</p>
          </div>

          ${error ? `<div class="alert ${needsFranchise ? 'alert--gold' : 'alert--error'}" role="alert">${esc(error)}</div>` : ''}

          <form id="form-join-room" class="arena-form" novalidate aria-labelledby="join-heading">
            <div class="form-row-2">
              <div class="field-group">
                <label for="join-code" class="field-label">Room Code <span class="req" aria-hidden="true">*</span></label>
                <input
                  type="text"
                  id="join-code"
                  name="roomCode"
                  class="field-input field-input--code mono"
                  value="${esc(roomCode)}"
                  placeholder="ABC123"
                  maxlength="8"
                  required
                  autocorrect="off"
                  autocapitalize="characters"
                  spellcheck="false"
                  enterkeyhint="next"
                />
              </div>

              <div class="field-group">
                <label for="join-name" class="field-label">Your Display Name <span class="req" aria-hidden="true">*</span></label>
                <input
                  type="text"
                  id="join-name"
                  name="displayName"
                  class="field-input"
                  value="${esc(displayName)}"
                  placeholder="e.g. Virat, Challenger"
                  maxlength="28"
                  required
                  autocomplete="nickname"
                  enterkeyhint="done"
                />
              </div>
            </div>

            <div class="field-group franchise-section ${needsFranchise ? 'franchise-section--highlight' : ''}">
              <div class="field-label-row">
                <span class="field-label">
                  Franchise ${needsFranchise ? '<span class="req" aria-hidden="true">*</span>' : '<span class="optional-tag">(Required only for Team vs Team rooms)</span>'}
                </span>
                ${
                  franchiseId && !needsFranchise
                    ? `<button type="button" class="text-btn" data-action="clear-join-franchise">Clear</button>`
                    : ''
                }
              </div>
              <p class="field-hint">
                ${
                  needsFranchise
                    ? 'Choose your IPL franchise below, then click Join Arena again.'
                    : 'Not sure which mode the room uses? Leave empty for All Teams — we will prompt you automatically if it is Team vs Team.'
                }
              </p>

              <div class="franchise-grid" role="radiogroup" aria-label="Choose your IPL franchise">
                ${franchises
                  .map((f) => {
                    const selected = franchiseId === f.id
                    return `
                    <button
                      type="button"
                      class="franchise-card ${selected ? 'is-selected' : ''}"
                      data-action="pick-join-franchise"
                      data-franchise-id="${esc(f.id)}"
                      style="${getFranchiseStyleVars(f.id)}"
                      role="radio"
                      aria-checked="${selected}"
                    >
                      ${renderFranchiseShield(f, { size: 40 })}
                      <span class="franchise-card__code">${esc(f.short_name)}</span>
                      <span class="franchise-card__name">${esc(f.name)}</span>
                      <span class="franchise-card__count">${counts[f.id] || 0} players</span>
                    </button>
                  `
                  })
                  .join('')}
              </div>
            </div>

            <div class="form-actions">
              <button type="submit" class="btn btn--primary btn--lg btn--block" ${submitting ? 'disabled' : ''}>
                ${submitting ? `<span class="btn-spinner" aria-hidden="true"></span> Joining Arena…` : needsFranchise ? 'Join Arena with Selected Franchise →' : 'Join Arena →'}
              </button>
            </div>
          </form>
        </section>
      </main>
    </div>
  `
}
