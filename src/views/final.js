import { getFranchiseStyleVars, renderFranchiseShield } from '../data/franchises.js'
import { getSeatMember, getUserRoster, state } from '../store/state.js'
import { BATTING_SLOTS, buildBattingSlotMap, getPlayerAttributeBadges } from '../utils/battingOrder.js'
import { buildInviteUrl, esc, renderNationalityIndicator, renderPlayerAvatar } from '../utils/dom.js'

function renderBadges(player) {
  const badges = getPlayerAttributeBadges(player)
  if (!badges.length) return ''
  return badges
    .map((b) => `<span class="attr-badge attr-badge--${esc(b.kind)}">${esc(b.label)}</span>`)
    .join('')
}

function renderFinalTeamPanel(member, sideLabel) {
  const roster = member ? getUserRoster(member.user_id) : { regular: [], impact: null }
  const franchise = member?.franchise_id ? state.refData?.franchiseById?.[member.franchise_id] : null
  const isMe = member?.user_id === state.userId
  const canEdit = isMe && state.battingOrderSupported && !state.draftUI.reorderPending
  const swapSource = state.draftUI.swapSourcePlayerId
  const { slotMap, unassigned } = buildBattingSlotMap(roster.regular)

  const orderedRows = BATTING_SLOTS.map((pos, idx) => {
    const sel = slotMap.get(pos)
    if (!sel) {
      return `
        <li class="final-player-item final-player-item--empty" style="--stagger:${idx}" ${canEdit ? `data-drop-pos="${pos}"` : ''}>
          <span class="final-player-item__num mono">No. ${pos}</span>
          <span class="roster-slot__placeholder">Empty batting slot</span>
        </li>
      `
    }
    const player = state.refData?.playerById?.[sel.player_id]
    const isSwapSrc = sel.player_id === swapSource
    const isSwapTarget = Boolean(canEdit && swapSource && swapSource !== sel.player_id)

    return `
      <li
        class="final-player-item ${isSwapSrc ? 'is-swap-source' : ''} ${isSwapTarget ? 'is-swap-target' : ''}"
        style="--stagger:${idx}"
        ${canEdit ? `draggable="true" data-drag-player="${esc(sel.player_id)}" data-drag-pos="${pos}" data-drop-pos="${pos}"` : ''}
      >
        <span class="final-player-item__num mono">No. ${pos}</span>
        ${renderPlayerAvatar(player || { full_name: '?' }, { size: 38 })}
        <span class="final-player-item__info">
          <span class="final-player-item__name">${esc(player?.full_name || 'Player')} ${renderNationalityIndicator(player)}</span>
          <span class="final-player-item__meta">
            <span class="mono pick-mini">PICK #${sel.pick_order}</span>
            ${renderBadges(player)}
          </span>
        </span>
        ${
          canEdit
            ? `
          <span class="slot-controls" aria-label="Reorder ${esc(player?.full_name || 'player')}">
            <button type="button" class="mini-ctrl-btn" data-action="move-pos" data-player-id="${esc(sel.player_id)}" data-target-pos="${pos - 1}" title="Move up" ${pos <= 1 ? 'disabled' : ''}>↑</button>
            <button type="button" class="mini-ctrl-btn" data-action="move-pos" data-player-id="${esc(sel.player_id)}" data-target-pos="${pos + 1}" title="Move down" ${pos >= 11 ? 'disabled' : ''}>↓</button>
            <button type="button" class="mini-ctrl-btn ${isSwapSrc ? 'is-active' : ''}" data-action="swap-pick" data-player-id="${esc(sel.player_id)}" title="${isSwapSrc ? 'Cancel swap' : 'Swap position'}">⇄</button>
            <select class="mini-pos-select mono" data-action-pos-select data-player-id="${esc(sel.player_id)}" aria-label="Batting position for ${esc(player?.full_name || 'player')}">
              ${BATTING_SLOTS.map((n) => `<option value="${n}" ${n === pos ? 'selected' : ''}>No.${n}</option>`).join('')}
            </select>
          </span>
        `
            : ''
        }
      </li>
    `
  }).join('')

  const unassignedHtml = unassigned.length
    ? `
      <div class="unassigned-block unassigned-block--final">
        <span class="unassigned-block__title">Unassigned Batting Position (${unassigned.length})</span>
        <ul class="unassigned-list">
          ${unassigned
            .map((sel) => {
              const p = state.refData?.playerById?.[sel.player_id]
              return `
                <li class="unassigned-row">
                  <span>${esc(p?.full_name || 'Player')} ${renderNationalityIndicator(p)} <small class="mono">PICK #${sel.pick_order}</small> ${renderBadges(p)}</span>
                  ${
                    canEdit
                      ? `
                    <select class="mini-pos-select mono" data-action-pos-select data-player-id="${esc(sel.player_id)}" aria-label="Assign batting position for ${esc(p?.full_name || 'player')}">
                      <option value="">Assign…</option>
                      ${BATTING_SLOTS.map((n) => `<option value="${n}">No. ${n}</option>`).join('')}
                    </select>
                  `
                      : ''
                  }
                </li>
              `
            })
            .join('')}
        </ul>
      </div>
    `
    : ''

  const impSel = roster.impact
  const impPlayer = impSel ? state.refData?.playerById?.[impSel.player_id] : null
  const impPos = Number.isInteger(Number(impSel?.batting_position)) && Number(impSel?.batting_position) >= 1 ? Number(impSel.batting_position) : null

  return `
    <article class="final-team-card" style="${getFranchiseStyleVars(member?.franchise_id)}" aria-label="${esc(franchise?.name || 'All-Time IPL XI')} — ${esc(member?.display_name || sideLabel)}">
      <div class="final-team-card__top-bar" aria-hidden="true"></div>
      <header class="final-team-card__header">
        ${renderFranchiseShield(franchise || { id: 'ALL', short_name: 'ALL' }, { size: 70 })}
        <div class="final-team-card__titles">
          <span class="eyebrow eyebrow--gold">${esc(sideLabel)} ${isMe ? '· YOUR SQUAD' : ''}</span>
          <h2>${esc(franchise?.name || 'All-Time IPL XI')}</h2>
          <p class="final-team-card__owner">Manager: <strong>${esc(member?.display_name || 'Player')}</strong></p>
        </div>
      </header>

      ${isMe && state.battingOrderSupported && swapSource ? `<div class="swap-hint-bar">Click ⇄ on another player to swap positions · <button type="button" class="text-btn" data-action="cancel-swap">Cancel</button></div>` : ''}

      <div class="final-squad-section">
        <div class="final-squad-heading">
          <span>BATTING ORDER (NO. 1–11)</span>
          <span class="mono">${canEdit ? 'DRAG, ↑↓ OR ⇄ TO REARRANGE' : '11 PLAYERS'}</span>
        </div>
        <ol class="final-player-list" data-owner-list="${isMe ? 'me' : 'opp'}">
          ${orderedRows}
        </ol>
        ${unassignedHtml}
      </div>

      <div class="final-impact-card">
        <div class="final-impact-card__header">
          <span class="final-impact-card__badge">★ IMPACT PLAYER (SEPARATE SLOT)</span>
          ${
            canEdit && impSel
              ? `
            <label class="impact-plan-row impact-plan-row--final">
              <span>Planned Bat Pos:</span>
              <select class="mini-pos-select mini-pos-select--gold mono" data-action-impact-pos aria-label="Planned batting position for Impact Player">
                <option value="">Unassigned</option>
                ${BATTING_SLOTS.map((n) => `<option value="${n}" ${impPos === n ? 'selected' : ''}>No. ${n}</option>`).join('')}
              </select>
            </label>
          `
              : impPos
                ? `<span class="impact-plan-pill mono">PLANNED NO. ${impPos}</span>`
                : ''
          }
        </div>
        ${
          impSel
            ? `
              <div class="final-impact-card__content">
                ${renderPlayerAvatar(impPlayer || { full_name: '?' }, { size: 54, accentColor: '#F4BD50' })}
                <div class="final-impact-card__info">
                  <strong>${esc(impPlayer?.full_name || 'Impact Player')} ${renderNationalityIndicator(impPlayer)}</strong>
                  <span class="final-player-item__meta">
                    <span class="mono">PICK #${impSel.pick_order} · 12TH MAN</span>
                    ${renderBadges(impPlayer)}
                  </span>
                </div>
              </div>
            `
            : `<p class="final-impact-card__empty">Not selected</p>`
        }
      </div>
    </article>
  `
}

export function renderFinalView() {
  const room = state.room
  const seat1 = getSeatMember(1)
  const seat2 = getSeatMember(2)
  const isTvt = room?.mode === 'team_vs_team'
  const inviteUrl = buildInviteUrl(room?.room_code)
  const isFs = state.finalUI.isFullscreen

  return `
    <div class="screen screen--final ${isFs ? 'is-fullscreen-mode' : ''}" id="final-presentation">
      <header class="final-topbar">
        <div class="final-topbar__left">
          <button type="button" class="btn btn--ghost btn--sm" data-action="go-landing">← Home</button>
          <span class="brand brand--sm"><strong>IPL DRAFT</strong> <span>ARENA</span></span>
        </div>

        <div class="final-topbar__actions">
          <span class="sync-pill sync-pill--${state.realtimeStatus === 'SUBSCRIBED' ? 'live' : 'connecting'}">
            <span class="live-dot" aria-hidden="true"></span>
            ${state.realtimeStatus === 'SUBSCRIBED' ? 'Live' : 'Sync'}
          </span>
          <button type="button" class="btn btn--gold btn--sm" data-action="open-poster-modal" data-orient="landscape">
            ↓ Download Poster
          </button>
          <button type="button" class="btn btn--secondary btn--sm" data-action="toggle-fullscreen">
            ${isFs ? 'Exit Fullscreen' : '⛶ Full Screen'}
          </button>
          <button type="button" class="btn btn--outline btn--sm" data-action="copy-invite" data-url="${esc(inviteUrl)}">
            Share Link
          </button>
          <button type="button" class="btn btn--primary btn--sm" data-action="start-rematch">
            Rematch / New Room
          </button>
        </div>
      </header>

      <main class="final-stage">
        <div class="final-hero">
          <span class="eyebrow eyebrow--gold">DRAFT COMPLETE · ROOM ${esc(room?.room_code || '')} · ${isTvt ? 'TEAM VS TEAM' : 'ALL TEAMS VS ALL TEAMS'}</span>
          <h1>FINAL SQUAD SHOWDOWN</h1>
          <p>Custom Batting Order (No. 1–11) + Separate Impact Player · Synced Live</p>
        </div>

        ${
          !state.battingOrderSupported
            ? `<div class="alert alert--gold" role="status">
                <strong>Custom Batting Order Migration Required:</strong>
                Apply <code>supabase/migrations/20261228053200_room_scoped_draft_and_batting_order.sql</code> in Supabase SQL Editor to persist and sync custom batting positions (1–11).
              </div>`
            : ''
        }

        <div class="final-comparison">
          ${renderFinalTeamPanel(seat1, 'SEAT 1 · HOST')}
          <div class="final-vs-column" aria-hidden="true">
            <span class="final-vs-badge">VS</span>
          </div>
          ${renderFinalTeamPanel(seat2, 'SEAT 2 · CHALLENGER')}
        </div>

        <footer class="final-footer-actions">
          <button type="button" class="btn btn--gold btn--lg" data-action="open-poster-modal" data-orient="landscape">
            Download 16:9 Desktop Poster
          </button>
          <button type="button" class="btn btn--secondary btn--lg" data-action="open-poster-modal" data-orient="portrait">
            Download 9:16 Mobile Poster
          </button>
          <button type="button" class="btn btn--outline btn--lg" data-action="start-rematch">
            Play Another Draft
          </button>
        </footer>
      </main>
    </div>
  `
}
