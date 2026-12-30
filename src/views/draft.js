import { getFranchiseMeta, getFranchiseStyleVars, renderFranchiseShield } from '../data/franchises.js'
import {
  canUndoLatestPick,
  getDraftProgress,
  getLatestSelection,
  getMeMember,
  getMemberByUserId,
  getPickedPlayerMap,
  getSeatMember,
  getSelectionsByOrder,
  getUserRoster,
  hasVerifiedPlayerEligibility,
  isMyTurn,
  isPlayerEligibleForMember,
  state,
} from '../store/state.js'
import { BATTING_SLOTS, buildBattingSlotMap, getPlayerAttributeBadges } from '../utils/battingOrder.js'
import { esc, normalizeSearchText, renderNationalityIndicator, renderPlayerAvatar } from '../utils/dom.js'

/**
 * Computes the filtered player list from the cached 389-player dataset.
 * Instant, flicker-free, and strictly respects historical franchise eligibility
 * and global room uniqueness.
 */
export function getFilteredPlayers() {
  const players = state.refData?.players || []
  const me = getMeMember()
  const pickedMap = getPickedPlayerMap()
  const q = normalizeSearchText(state.draftUI.searchQuery)
  const filter = state.draftUI.filter

  return players
    .filter((p) => {
      if (q && !p.searchKey.includes(q)) return false
      const eligible = isPlayerEligibleForMember(p, me)
      const isPicked = pickedMap.has(p.id)
      if (filter === 'eligible') return eligible
      if (filter === 'available') return eligible && !isPicked
      return true
    })
    .sort((a, b) => {
      // Sort available & eligible first, then picked/ineligible, then alphabetically
      const aElig = isPlayerEligibleForMember(a, me) ? 1 : 0
      const bElig = isPlayerEligibleForMember(b, me) ? 1 : 0
      const aAvail = aElig && !pickedMap.has(a.id) ? 1 : 0
      const bAvail = bElig && !pickedMap.has(b.id) ? 1 : 0
      if (aAvail !== bAvail) return bAvail - aAvail
      if (aElig !== bElig) return bElig - aElig
      return a.full_name.localeCompare(b.full_name)
    })
}

/**
 * Renders ONLY the search results grid markup so debounced typing updates
 * smoothly without stealing focus or flickering the rest of the arena.
 */
export function renderPlayerResultsHtml() {
  if (!state.refData?.players) {
    return Array.from({ length: 8 })
      .map(
        () => `
        <div class="player-card player-card--skeleton" aria-hidden="true">
          <div class="skel skel--avatar"></div>
          <div class="skel-lines">
            <div class="skel skel--line"></div>
            <div class="skel skel--line skel--short"></div>
          </div>
        </div>
      `
      )
      .join('')
  }

  const list = getFilteredPlayers()
  const me = getMeMember()
  const pickedMap = getPickedPlayerMap()
  const myTurn = isMyTurn()
  const pendingId = state.draftUI.pendingPlayerId
  const isImpact = state.room?.phase === 'impact'

  if (!list.length) {
    const metadataMissing =
      state.draftUI.filter !== 'all' &&
      (!state.refData.eligibilityMetadataSupported ||
        (state.refData.players.length > 0 && !state.refData.players.some(hasVerifiedPlayerEligibility)))
    return `
      <div class="empty-search" role="status">
        <div class="empty-search__icon" aria-hidden="true">⌕</div>
        <h3>${metadataMissing ? 'Verified player data is required' : 'No matching players found'}</h3>
        <p>${metadataMissing
          ? 'Player selections are paused until IPL appearances, nationality, overseas status, and wicketkeeper status have verified source records.'
          : (
          state.draftUI.searchQuery
            ? `No player matches "${esc(state.draftUI.searchQuery)}" under the current filter.`
            : 'All eligible players for this filter have already been drafted.'
          )}</p>
        ${
          state.draftUI.searchQuery || state.draftUI.filter !== 'all'
            ? `<button type="button" class="btn btn--ghost btn--sm" data-action="reset-player-search">Clear Search & Filter</button>`
            : ''
        }
      </div>
    `
  }

  return list
    .map((p) => {
      const pickedSel = pickedMap.get(p.id)
      const pickedBy = pickedSel ? getMemberByUserId(pickedSel.user_id) : null
      const eligible = isPlayerEligibleForMember(p, me)
      const isPending = pendingId === p.id
      const isDisabled = Boolean(pickedSel || !eligible || !myTurn || pendingId)
      const isMine = pickedSel?.user_id === state.userId

      const statusLabel = pickedSel
        ? `${pickedSel.selection_type === 'impact' ? 'IMPACT · ' : ''}${isMine ? 'YOUR PICK' : esc(pickedBy?.display_name || 'PICKED')}`
        : !hasVerifiedPlayerEligibility(p)
          ? 'DATA UNVERIFIED'
        : !eligible
          ? `NOT ${esc(me?.franchise_id || 'ELIGIBLE')}`
          : ''

      const franchiseBadges = p.franchises
        .slice(0, 5)
        .map((fid) => {
          const isOwn = state.room?.mode === 'team_vs_team' && me?.franchise_id === fid
          return `<span class="mini-f-badge ${isOwn ? 'is-own' : ''}" style="--fb:${getFranchiseMeta(fid).primary}">${esc(fid)}</span>`
        })
        .join('')
      const extraCount = p.franchises.length > 5 ? `<span class="mini-f-badge mini-f-badge--more">+${p.franchises.length - 5}</span>` : ''

      return `
        <article
          class="player-card ${pickedSel ? 'is-picked' : ''} ${isMine ? 'is-picked-mine' : ''} ${!eligible && !pickedSel ? 'is-ineligible' : ''} ${isImpact ? 'is-impact-mode' : ''} ${isPending ? 'is-pending' : ''}"
          data-player-id="${esc(p.id)}"
        >
          <div class="player-card__main">
            ${renderPlayerAvatar(p, { size: 46, accentColor: isImpact ? '#F4BD50' : null })}
            <div class="player-card__info">
              <h3 class="player-card__name" title="${esc(p.full_name)}"><span>${esc(p.full_name)}</span>${renderNationalityIndicator(p)}</h3>
              <div class="player-card__franchises">${franchiseBadges}${extraCount}</div>
            </div>
          </div>

          <div class="player-card__action">
            ${
              pickedSel
                ? `<span class="status-chip ${isMine ? 'status-chip--mine' : 'status-chip--taken'}">${statusLabel}</span>`
                : !eligible
                  ? `<span class="status-chip status-chip--locked">${statusLabel}</span>`
                  : `
                    <button
                      type="button"
                      class="btn ${isImpact ? 'btn--gold' : 'btn--primary'} btn--xs player-select-btn"
                      data-action="select-player"
                      data-player-id="${esc(p.id)}"
                      ${isDisabled ? 'disabled' : ''}
                    >
                      ${
                        isPending
                          ? `<span class="btn-spinner btn-spinner--sm" aria-hidden="true"></span>`
                          : !myTurn
                            ? 'Wait'
                            : isImpact
                              ? 'Pick Impact'
                              : 'Select'
                      }
                    </button>
                  `
            }
          </div>
        </article>
      `
    })
    .join('')
}

function renderAttributeBadges(player) {
  const badges = getPlayerAttributeBadges(player)
  if (!badges.length) return ''
  return badges
    .map((b) => `<span class="attr-badge attr-badge--${esc(b.kind)}">${esc(b.label)}</span>`)
    .join('')
}

function renderTeamPanel(member, isActiveTurn, { isCompact = false } = {}) {
  const roster = member ? getUserRoster(member.user_id) : { regular: [], impact: null, total: 0 }
  const franchise = member?.franchise_id ? state.refData?.franchiseById?.[member.franchise_id] : null
  const isMe = member?.user_id === state.userId
  const lastSelId = state.draftUI.lastAnimatedSelectionId
  const isImpactPhase = state.room?.phase === 'impact'
  const { slotMap, unassigned } = buildBattingSlotMap(roster.regular)
  const canEdit = isMe && state.battingOrderSupported && !state.draftUI.reorderPending
  const swapSource = state.draftUI.swapSourcePlayerId

  const slotsHtml = BATTING_SLOTS.map((pos) => {
    const sel = slotMap.get(pos)
    const player = sel ? state.refData?.playerById?.[sel.player_id] : null
    const isFresh = sel && sel.id === lastSelId
    const isSwapSrc = sel && sel.player_id === swapSource
    const isSwapTarget = Boolean(canEdit && sel && swapSource && swapSource !== sel.player_id)

    return `
      <li
        class="roster-slot ${sel ? 'is-filled' : 'is-empty'} ${isFresh ? 'just-picked' : ''} ${isSwapSrc ? 'is-swap-source' : ''} ${isSwapTarget ? 'is-swap-target' : ''}"
        ${canEdit && sel ? `draggable="true" data-drag-player="${esc(sel.player_id)}" data-drag-pos="${pos}"` : ''}
        ${canEdit ? `data-drop-pos="${pos}"` : ''}
      >
        <span class="roster-slot__num mono">${String(pos).padStart(2, '0')}</span>
        ${
          sel && player
            ? `
              ${renderPlayerAvatar(player, { size: 26 })}
              <span class="roster-slot__text">
                <span class="roster-slot__name" title="${esc(player.full_name)}"><span>${esc(player.full_name)}</span>${renderNationalityIndicator(player)}</span>
                <span class="roster-slot__sub">
                  <span class="mono pick-mini">P#${sel.pick_order}</span>
                  ${renderAttributeBadges(player)}
                </span>
              </span>
              ${
                canEdit
                  ? `
                <span class="slot-controls" aria-label="Reorder ${esc(player.full_name)}">
                  <button type="button" class="mini-ctrl-btn" data-action="move-pos" data-player-id="${esc(sel.player_id)}" data-target-pos="${pos - 1}" title="Move up" aria-label="Move ${esc(player.full_name)} up" ${pos <= 1 ? 'disabled' : ''}>↑</button>
                  <button type="button" class="mini-ctrl-btn" data-action="move-pos" data-player-id="${esc(sel.player_id)}" data-target-pos="${pos + 1}" title="Move down" aria-label="Move ${esc(player.full_name)} down" ${pos >= 11 ? 'disabled' : ''}>↓</button>
                  <button type="button" class="mini-ctrl-btn ${isSwapSrc ? 'is-active' : ''}" data-action="swap-pick" data-player-id="${esc(sel.player_id)}" title="${isSwapSrc ? 'Cancel swap' : isSwapTarget ? 'Swap with selected' : 'Swap position'}" aria-label="Swap ${esc(player.full_name)}">⇄</button>
                  <select class="mini-pos-select mono" data-action-pos-select data-player-id="${esc(sel.player_id)}" aria-label="Set batting position for ${esc(player.full_name)}">
                    ${BATTING_SLOTS.map((n) => `<option value="${n}" ${n === pos ? 'selected' : ''}>#${n}</option>`).join('')}
                  </select>
                </span>
              `
                  : `<span class="roster-slot__order mono">No.${pos}</span>`
              }
            `
            : `<span class="roster-slot__placeholder">Open batting slot</span>`
        }
      </li>
    `
  }).join('')

  const unassignedHtml = unassigned.length
    ? `
      <div class="unassigned-block">
        <span class="unassigned-block__title">Unassigned Position (Legacy Picks)</span>
        <ul class="unassigned-list">
          ${unassigned
            .map((sel) => {
              const p = state.refData?.playerById?.[sel.player_id]
              return `
                <li class="unassigned-row">
                  <span>${esc(p?.full_name || 'Player')} ${renderNationalityIndicator(p)} <small class="mono">P#${sel.pick_order}</small></span>
                  ${
                    canEdit
                      ? `
                    <select class="mini-pos-select mono" data-action-pos-select data-player-id="${esc(sel.player_id)}" aria-label="Assign batting position for ${esc(p?.full_name || 'player')}">
                      <option value="">Set…</option>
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
  const impFresh = impSel && impSel.id === lastSelId
  const impPos = Number.isInteger(Number(impSel?.batting_position)) && Number(impSel?.batting_position) >= 1 ? Number(impSel.batting_position) : null

  return `
    <aside
      class="team-panel ${isActiveTurn ? 'is-active-turn' : ''} ${isImpactPhase && isActiveTurn ? 'is-impact-turn' : ''} ${isCompact ? 'team-panel--compact' : ''}"
      style="${getFranchiseStyleVars(member?.franchise_id)}"
      aria-label="${esc(member?.display_name || 'Team')} squad"
    >
      <div class="team-panel__header">
        ${renderFranchiseShield(franchise || { id: 'ALL', short_name: 'ALL' }, { size: 44 })}
        <div class="team-panel__meta">
          <div class="team-panel__title-row">
            <h2 class="team-panel__owner">${esc(member?.display_name || 'Player')} ${isMe ? `<span class="you-tag">YOU</span>` : ''}</h2>
            ${isActiveTurn ? `<span class="turn-pip" aria-label="Currently picking">ON CLOCK</span>` : ''}
          </div>
          <span class="team-panel__franchise">${esc(franchise?.name || 'All-Time IPL XI')}</span>
        </div>
        <div class="team-panel__count mono">
          <strong>${roster.regular.length}</strong>/11
        </div>
      </div>

      ${isMe && state.battingOrderSupported && swapSource ? `<div class="swap-hint-bar">Click ⇄ on another player to swap · <button type="button" class="text-btn" data-action="cancel-swap">Cancel</button></div>` : ''}

      <div class="batting-order-caption">
        <span>BATTING ORDER (1–11)</span>
        ${canEdit ? `<span>Drag or ↑↓</span>` : `<span>Live</span>`}
      </div>

      <ol class="roster-list" data-owner-list="${isMe ? 'me' : 'opp'}">${slotsHtml}</ol>
      ${unassignedHtml}

      <div class="impact-slot ${impSel ? 'is-filled' : isImpactPhase ? 'is-awaiting' : ''} ${impFresh ? 'just-picked' : ''}">
        <div class="impact-slot__label">
          <span>★ IMPACT PLAYER</span>
          ${impSel ? `<span class="mono">P#${impSel.pick_order}</span>` : `<span>${isImpactPhase ? 'SELECTING' : 'LOCKED'}</span>`}
        </div>
        ${
          impSel && impPlayer
            ? `
              <div class="impact-slot__player">
                ${renderPlayerAvatar(impPlayer, { size: 32, accentColor: '#F4BD50' })}
                <div class="impact-slot__meta">
                  <strong>${esc(impPlayer.full_name)} ${renderNationalityIndicator(impPlayer)}</strong>
                  ${
                    canEdit
                      ? `
                    <label class="impact-plan-row">
                      <span>Plan:</span>
                      <select class="mini-pos-select mini-pos-select--gold mono" data-action-impact-pos aria-label="Planned batting position for Impact Player">
                        <option value="">Unassigned</option>
                        ${BATTING_SLOTS.map((n) => `<option value="${n}" ${impPos === n ? 'selected' : ''}>No. ${n}</option>`).join('')}
                      </select>
                    </label>
                  `
                      : impPos
                        ? `<span class="impact-plan-pill mono">Planned No. ${impPos}</span>`
                        : `<span class="impact-plan-pill">Separate Slot</span>`
                  }
                </div>
              </div>
            `
            : `<p class="impact-slot__empty">${isImpactPhase ? 'Awaiting Impact pick…' : 'Unlocks after 11 regular picks'}</p>`
        }
      </div>
    </aside>
  `
}

function renderPickHistoryHtml() {
  const ordered = [...getSelectionsByOrder()].reverse()
  if (!ordered.length) {
    return `<div class="empty-history">No picks yet. The first selection will appear here live!</div>`
  }

  return `
    <ol class="history-list">
      ${ordered
        .map((sel) => {
          const member = getMemberByUserId(sel.user_id)
          const player = state.refData?.playerById?.[sel.player_id]
          const isImpact = sel.selection_type === 'impact'
          const isMine = sel.user_id === state.userId
          return `
            <li class="history-item ${isImpact ? 'history-item--impact' : ''} ${isMine ? 'history-item--mine' : ''}" style="${getFranchiseStyleVars(member?.franchise_id)}">
              <span class="history-item__order mono">#${sel.pick_order}</span>
              ${renderPlayerAvatar(player || { full_name: '?' }, { size: 34, accentColor: isImpact ? '#F4BD50' : null })}
              <div class="history-item__info">
                <strong>${esc(player?.full_name || 'Player')} ${renderNationalityIndicator(player)}</strong>
                <span>${esc(member?.display_name || 'Player')} ${member?.franchise_id ? `(${esc(member.franchise_id)})` : ''} · ${isImpact ? `Impact Player${sel.batting_position ? ` (Plan No. ${sel.batting_position})` : ''}` : `Draft #${sel.pick_number}${sel.batting_position ? ` · Bat No. ${sel.batting_position}` : ''}`}</span>
              </div>
              ${isImpact ? `<span class="impact-mini-badge">IMPACT</span>` : ''}
            </li>
          `
        })
        .join('')}
    </ol>
  `
}

export function renderDraftView() {
  const room = state.room
  const seat1 = getSeatMember(1)
  const seat2 = getSeatMember(2)
  const me = getMeMember()
  const turnMember = getMemberByUserId(room?.current_turn_user_id)
  const myTurn = isMyTurn()
  const progress = getDraftProgress()
  const isImpact = progress.isImpact
  const canUndo = canUndoLatestPick()
  const latest = getLatestSelection()
  const latestPlayer = latest ? state.refData?.playerById?.[latest.player_id] : null
  const activeTab = state.draftUI.activeTab
  const isTvt = room?.mode === 'team_vs_team'
  const myRoster = me ? getUserRoster(me.user_id) : { regular: [], impact: null }
  const remainingRegular = Math.max(0, 11 - myRoster.regular.length)

  return `
    <div class="screen screen--draft ${isImpact ? 'is-impact-phase' : ''}">
      <header class="draft-topbar">
        <div class="draft-topbar__left">
          <button type="button" class="btn btn--ghost btn--xs" data-action="go-landing" title="Return to home">←</button>
          <span class="brand brand--xs"><strong>IPL</strong> <span>ARENA</span></span>
          <button type="button" class="room-chip mono" data-action="copy-code" data-code="${esc(room?.room_code || '')}" title="Click to copy room code">
            ${esc(room?.room_code || '')}
          </button>
        </div>

        <div class="draft-topbar__center">
          <div class="progress-summary">
            <span class="phase-badge ${isImpact ? 'phase-badge--impact' : 'phase-badge--regular'}">
              ${isImpact ? '★ IMPACT PLAYER PHASE' : 'REGULAR XI DRAFT'}
            </span>
            <span class="progress-nums mono">
              ${isImpact ? `${progress.impactCount} / 2 Impact` : `${progress.regularCount} / 22 Regular`}
            </span>
          </div>
          <div class="progress-track" role="progressbar" aria-valuenow="${progress.percent}" aria-valuemin="0" aria-valuemax="100" aria-label="Overall draft progress">
            <div class="progress-track__fill ${isImpact ? 'is-impact' : ''}" style="width:${progress.percent}%"></div>
          </div>
        </div>

        <div class="draft-topbar__right">
          <span class="sync-pill sync-pill--${state.realtimeStatus === 'SUBSCRIBED' ? 'live' : 'connecting'}">
            <span class="live-dot" aria-hidden="true"></span>
            ${state.realtimeStatus === 'SUBSCRIBED' ? 'Live' : 'Syncing'}
          </span>
          <button type="button" class="btn btn--ghost btn--xs" data-action="open-rules">Rules</button>
        </div>
      </header>

      ${
        isImpact
          ? `
        <section class="impact-banner" role="region" aria-label="Impact Player Phase">
          <div class="impact-banner__content">
            <span class="impact-banner__star" aria-hidden="true">★</span>
            <div>
              <strong>IMPACT PLAYER PHASE UNLOCKED</strong>
              <p>Both regular XIs are complete (11/11). Seat 1 selects first, Seat 2 selects second. Regular players cannot be reused.</p>
            </div>
          </div>
          <span class="impact-banner__step mono">${progress.impactCount} / 2 LOCKED</span>
        </section>
      `
          : ''
      }

      <div class="turn-strip ${myTurn ? 'is-my-turn' : 'is-opp-turn'} ${isImpact ? 'is-impact' : ''}" role="status" aria-live="polite">
        <div class="turn-strip__left">
          <span class="turn-beacon" aria-hidden="true"></span>
          <div class="turn-strip__text">
            <strong>
              ${
                myTurn
                  ? isImpact
                    ? 'YOUR TURN — SELECT YOUR IMPACT PLAYER'
                    : 'YOUR TURN — PICK A PLAYER'
                  : `WAITING FOR ${esc(turnMember?.display_name || 'OPPONENT').toUpperCase()}…`
              }
            </strong>
            <span>
              ${
                isImpact
                  ? `Seat ${turnMember?.seat || 1} picks ${progress.impactCount === 0 ? 'first' : 'second'}`
                  : `${isTvt ? `${esc(me?.franchise_id || '')} historical pool · ` : 'Open pool · '}${remainingRegular} regular slot${remainingRegular === 1 ? '' : 's'} left for you`
              }
            </span>
          </div>
        </div>

        <div class="turn-strip__right">
          ${
            canUndo
              ? `
            <button type="button" class="btn btn--danger-outline btn--sm" data-action="undo-pick" ${state.draftUI.undoPending ? 'disabled' : ''}>
              ${state.draftUI.undoPending ? `<span class="btn-spinner btn-spinner--sm" aria-hidden="true"></span> Undoing…` : `↶ Undo ${esc(latestPlayer?.full_name || 'Last Pick')}`}
            </button>
          `
              : ''
          }
        </div>
      </div>

      ${
        !state.battingOrderSupported
          ? `<div class="alert alert--gold draft-error" role="status">
              <strong>Custom Batting Order Migration Required:</strong>
              Apply <code>supabase/migrations/20261228053200_room_scoped_draft_and_batting_order.sql</code> in your Supabase SQL Editor to enable persistent custom batting positions (1–11), automatic shifting, swapping, and drag-and-drop.
            </div>`
          : ''
      }
      ${state.draftUI.error ? `<div class="alert alert--error draft-error" role="alert">${esc(state.draftUI.error)}</div>` : ''}

      <nav class="mobile-draft-tabs" aria-label="Draft workspace views">
        <button type="button" class="mobile-tab ${activeTab === 'players' ? 'is-active' : ''}" data-action="switch-draft-tab" data-tab="players">Players</button>
        <button type="button" class="mobile-tab ${activeTab === 'teams' ? 'is-active' : ''}" data-action="switch-draft-tab" data-tab="teams">Teams (${progress.totalCount}/24)</button>
        <button type="button" class="mobile-tab ${activeTab === 'history' ? 'is-active' : ''}" data-action="switch-draft-tab" data-tab="history">History</button>
      </nav>

      <main class="draft-grid" data-active-tab="${esc(activeTab)}">
        <div class="draft-col draft-col--team draft-col--left">
          ${renderTeamPanel(seat1, room?.current_turn_user_id === seat1?.user_id)}
        </div>

        <section class="draft-col draft-col--center" aria-label="Player selection desk">
          <div class="center-desk">
            <div class="desk-tabs" role="tablist">
              <button type="button" class="desk-tab ${activeTab !== 'history' ? 'is-active' : ''}" data-action="switch-draft-tab" data-tab="players" role="tab" aria-selected="${activeTab !== 'history'}">
                Player Database
              </button>
              <button type="button" class="desk-tab ${activeTab === 'history' ? 'is-active' : ''}" data-action="switch-draft-tab" data-tab="history" role="tab" aria-selected="${activeTab === 'history'}">
                Pick History <span class="tab-count mono">${progress.totalCount}</span>
              </button>
            </div>

            ${
              activeTab === 'history'
                ? `<div class="desk-history">${renderPickHistoryHtml()}</div>`
                : `
              <search class="player-search-bar">
                <div class="search-input-wrap">
                  <svg class="search-icon" viewBox="0 0 20 20" width="18" height="18" fill="none" aria-hidden="true">
                    <circle cx="9" cy="9" r="6" stroke="currentColor" stroke-width="2"/>
                    <path d="M13.5 13.5L17 17" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
                  </svg>
                  <label for="player-search-input" class="visually-hidden">Search players by name</label>
                  <input
                    type="search"
                    id="player-search-input"
                    class="search-input"
                    value="${esc(state.draftUI.searchQuery)}"
                    placeholder="Search player name (e.g. Kohli, Dhoni, Bumrah)…"
                    autocomplete="off"
                    autocorrect="off"
                    spellcheck="false"
                  />
                </div>

                <div class="filter-pills" role="group" aria-label="Player filters">
                  ${
                    isTvt
                      ? `
                    <button type="button" class="filter-pill ${state.draftUI.filter === 'eligible' ? 'is-active' : ''}" data-action="set-player-filter" data-filter="eligible">
                      ${esc(me?.franchise_id || 'My Team')} Pool
                    </button>
                    <button type="button" class="filter-pill ${state.draftUI.filter === 'available' ? 'is-active' : ''}" data-action="set-player-filter" data-filter="available">
                      Available Only
                    </button>
                    <button type="button" class="filter-pill ${state.draftUI.filter === 'all' ? 'is-active' : ''}" data-action="set-player-filter" data-filter="all">
                      All Players
                    </button>
                  `
                      : `
                    <button type="button" class="filter-pill ${state.draftUI.filter === 'eligible' ? 'is-active' : ''}" data-action="set-player-filter" data-filter="eligible">
                      All ${state.refData?.players?.length || 389} Players
                    </button>
                    <button type="button" class="filter-pill ${state.draftUI.filter === 'available' ? 'is-active' : ''}" data-action="set-player-filter" data-filter="available">
                      Available Only
                    </button>
                  `
                  }
                </div>
              </search>

              <div class="player-results-meta" id="player-results-meta">
                Showing <strong class="mono">${getFilteredPlayers().length}</strong> players
              </div>

              <div class="player-grid" id="player-results-grid">
                ${renderPlayerResultsHtml()}
              </div>
            `
            }
          </div>
        </section>

        <div class="draft-col draft-col--team draft-col--right">
          ${renderTeamPanel(seat2, room?.current_turn_user_id === seat2?.user_id)}
        </div>
      </main>
    </div>
  `
}
