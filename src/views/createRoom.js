import { getFranchiseStyleVars, renderFranchiseShield } from '../data/franchises.js'
import { getMeMember, state } from '../store/state.js'
import { buildInviteUrl, esc } from '../utils/dom.js'

export function renderCreateRoomView() {
  const { displayName, mode, franchiseId, submitting, error } = state.createForm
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
        <section class="glass-panel form-panel" aria-labelledby="create-heading">
          <div class="panel-header">
            <span class="eyebrow eyebrow--blue">HOST AN ARENA</span>
            <h1 id="create-heading">Create Draft Room</h1>
            <p class="panel-subtitle">Set your manager name, pick a format, and generate an instant 6-character invite code.</p>
          </div>

          ${error ? `<div class="alert alert--error" role="alert">${esc(error)}</div>` : ''}

          <form id="form-create-room" class="arena-form" novalidate aria-labelledby="create-heading">
            <div class="field-group">
              <label for="create-name" class="field-label">Your Display Name <span class="req" aria-hidden="true">*</span></label>
              <input
                type="text"
                id="create-name"
                name="displayName"
                class="field-input"
                value="${esc(displayName)}"
                placeholder="e.g. Rohit, Captain Cool"
                maxlength="28"
                required
                autocomplete="nickname"
                enterkeyhint="next"
                aria-describedby="create-name-hint"
              />
              <span id="create-name-hint" class="field-hint">Shown to your opponent during toss, draft, and on the final poster.</span>
            </div>

            <fieldset class="field-group mode-fieldset">
              <legend class="field-label">Game Mode</legend>
              <div class="mode-picker">
                <label class="mode-option ${mode === 'team_vs_team' ? 'is-selected' : ''}">
                  <input type="radio" name="mode" value="team_vs_team" ${mode === 'team_vs_team' ? 'checked' : ''} class="visually-hidden" />
                  <div class="mode-option__body">
                    <span class="mode-tag mode-tag--gold">TEAM VS TEAM</span>
                    <strong>Franchise All-Time XI</strong>
                    <span>Each manager picks one IPL franchise and drafts from its full historical roster.</span>
                  </div>
                </label>

                <label class="mode-option ${mode === 'all_teams' ? 'is-selected' : ''}">
                  <input type="radio" name="mode" value="all_teams" ${mode === 'all_teams' ? 'checked' : ''} class="visually-hidden" />
                  <div class="mode-option__body">
                    <span class="mode-tag mode-tag--blue">ALL TEAMS</span>
                    <strong>Open Pool Draft</strong>
                    <span>Draft any player from all ${state.refData?.players?.length || 389} eligible IPL players.</span>
                  </div>
                </label>
              </div>
            </fieldset>

            <div class="field-group franchise-section" data-franchise-section ${mode === 'team_vs_team' ? '' : 'hidden'}>
              <span class="field-label">Select Your Franchise <span class="req" aria-hidden="true">*</span></span>
              <p class="field-hint">Counts show eligible players who represented each franchise in IPL history.</p>
              <div class="franchise-grid" role="radiogroup" aria-label="Choose your IPL franchise">
                ${franchises
                  .map((f) => {
                    const selected = franchiseId === f.id
                    return `
                    <button
                      type="button"
                      class="franchise-card ${selected ? 'is-selected' : ''}"
                      data-action="pick-create-franchise"
                      data-franchise-id="${esc(f.id)}"
                      style="${getFranchiseStyleVars(f.id)}"
                      role="radio"
                      aria-checked="${selected}"
                    >
                      ${renderFranchiseShield(f, { size: 42 })}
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
                ${submitting ? `<span class="btn-spinner" aria-hidden="true"></span> Creating Arena…` : 'Create Room & Get Code →'}
              </button>
            </div>
          </form>
        </section>
      </main>
    </div>
  `
}

export function renderWaitingLobbyView() {
  const room = state.room
  const me = getMeMember()
  const franchise = me?.franchise_id ? state.refData?.franchiseById?.[me.franchise_id] : null
  const inviteUrl = buildInviteUrl(room?.room_code)
  const isTvt = room?.mode === 'team_vs_team'

  return `
    <div class="screen screen--lobby">
      <header class="site-header site-header--compact">
        <button type="button" class="btn btn--ghost btn--sm" data-action="go-landing">
          ← Home
        </button>
        <div class="brand brand--sm">
          <span class="brand__text"><strong>IPL DRAFT</strong> <span>ARENA</span></span>
        </div>
        <span class="sync-pill sync-pill--${state.realtimeStatus === 'SUBSCRIBED' ? 'live' : 'connecting'}">
          <span class="live-dot" aria-hidden="true"></span>
          ${state.realtimeStatus === 'SUBSCRIBED' ? 'Live Sync' : 'Syncing…'}
        </span>
      </header>

      <main class="panel-shell">
        <section class="glass-panel waiting-panel reveal-card" aria-labelledby="waiting-heading">
          <div class="waiting-panel__badge">
            <span class="pulse-ring" aria-hidden="true"></span>
            WAITING FOR OPPONENT (1 / 2)
          </div>

          <h1 id="waiting-heading" class="waiting-title">Room Ready — Share the Code</h1>
          <p class="panel-subtitle">Send this room code or direct invite link to your opponent. The Coin Toss starts automatically as soon as they join.</p>

          <div class="room-code-showcase">
            <span class="room-code-showcase__label">ROOM CODE</span>
            <div class="room-code-showcase__value mono" data-testid="room-code">${esc(room?.room_code || '')}</div>
            <button type="button" class="btn btn--gold btn--sm" data-action="copy-code" data-code="${esc(room?.room_code || '')}">
              Copy Code
            </button>
          </div>

          <div class="invite-box">
            <label for="invite-url-input" class="visually-hidden">Invitation link</label>
            <input id="invite-url-input" type="text" class="invite-box__input mono" readonly value="${esc(inviteUrl)}" />
            <button type="button" class="btn btn--secondary btn--sm" data-action="copy-invite" data-url="${esc(inviteUrl)}">
              Copy Invite Link
            </button>
          </div>

          <div class="waiting-matchup">
            <div class="lobby-seat lobby-seat--filled" style="${getFranchiseStyleVars(me?.franchise_id)}">
              ${renderFranchiseShield(franchise || { id: 'ALL', short_name: 'ALL' }, { size: 52 })}
              <div class="lobby-seat__info">
                <span class="eyebrow eyebrow--gold">SEAT 1 · HOST</span>
                <strong>${esc(me?.display_name || 'Host')}</strong>
                <span class="lobby-seat__sub">${esc(isTvt ? franchise?.name || me?.franchise_id || '' : 'All-Time IPL Open Pool')}</span>
              </div>
            </div>

            <div class="lobby-vs" aria-hidden="true">VS</div>

            <div class="lobby-seat lobby-seat--empty">
              <div class="empty-avatar" aria-hidden="true">?</div>
              <div class="lobby-seat__info">
                <span class="eyebrow">SEAT 2 · CHALLENGER</span>
                <strong>Waiting for player…</strong>
                <span class="lobby-seat__sub">${esc(isTvt ? 'They will pick their own franchise' : 'Will join the open pool draft')}</span>
              </div>
            </div>
          </div>

          <div class="waiting-meta">
            <span class="meta-pill">Mode: <strong>${isTvt ? 'Team vs Team' : 'All Teams vs All Teams'}</strong></span>
            <span class="meta-pill">Format: <strong>11 Regular + 1 Impact</strong></span>
            <button type="button" class="btn btn--ghost btn--sm" data-action="refresh-room">Check Now</button>
          </div>
        </section>
      </main>
    </div>
  `
}
