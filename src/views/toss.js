import { getFranchiseStyleVars, renderFranchiseShield } from '../data/franchises.js'
import { getMemberByUserId, getSeatMember, isHost, state } from '../store/state.js'
import { esc } from '../utils/dom.js'

export function renderTossView() {
  const room = state.room
  const seat1 = getSeatMember(1)
  const seat2 = getSeatMember(2)
  const f1 = seat1?.franchise_id ? state.refData?.franchiseById?.[seat1.franchise_id] : null
  const f2 = seat2?.franchise_id ? state.refData?.franchiseById?.[seat2.franchise_id] : null
  const amHost = isHost()
  const { pendingChoice, animating, displayResult, revealed, error } = state.tossUI

  const actualResult = displayResult || room?.toss_result
  const winnerMember =
    revealed && room?.first_picker_user_id ? getMemberByUserId(room.first_picker_user_id) : null
  const isTvt = room?.mode === 'team_vs_team'

  return `
    <div class="screen screen--toss">
      <header class="site-header site-header--compact">
        <button type="button" class="btn btn--ghost btn--sm" data-action="go-landing">← Home</button>
        <div class="header-room-pill">
          <span class="mono">ROOM ${esc(room?.room_code || '')}</span>
          <span class="pill-sep">·</span>
          <span>${isTvt ? 'Team vs Team' : 'All Teams'}</span>
        </div>
        <span class="sync-pill sync-pill--${state.realtimeStatus === 'SUBSCRIBED' ? 'live' : 'connecting'}">
          <span class="live-dot" aria-hidden="true"></span>
          Live
        </span>
      </header>

      <main class="toss-stage">
        <div class="toss-header">
          <span class="eyebrow eyebrow--gold">OFFICIAL COIN TOSS</span>
          <h1>${revealed ? `${esc(winnerMember?.display_name || 'Winner')} Wins the Toss` : 'Who Drafts First?'}</h1>
          <p class="panel-subtitle">
            ${
              revealed
                ? `${esc(winnerMember?.display_name || 'Toss winner')} gets the first draft pick. Entering the draft arena…`
                : amHost
                  ? 'You are the host — call Heads or Tails. The server securely resolves the toss.'
                  : `Waiting for ${esc(seat1?.display_name || 'the host')} to call Heads or Tails…`
            }
          </p>
        </div>

        ${error ? `<div class="alert alert--error toss-error" role="alert">${esc(error)}</div>` : ''}

        <div class="toss-matchup">
          <article class="toss-player-card ${winnerMember?.user_id === seat1?.user_id ? 'is-winner' : ''}" style="${getFranchiseStyleVars(seat1?.franchise_id)}">
            ${renderFranchiseShield(f1 || { id: 'ALL', short_name: 'ALL' }, { size: 64 })}
            <span class="eyebrow">SEAT 1 · HOST</span>
            <h2>${esc(seat1?.display_name || 'Host')}</h2>
            <p>${esc(isTvt ? f1?.name || seat1?.franchise_id || '' : 'All-Time IPL Pool')}</p>
            ${
              room?.toss_choice || pendingChoice
                ? `<span class="toss-call-chip">Called: <strong>${esc((room?.toss_choice || pendingChoice).toUpperCase())}</strong></span>`
                : ''
            }
            ${winnerMember?.user_id === seat1?.user_id ? `<span class="winner-badge">★ FIRST PICK</span>` : ''}
          </article>

          <div class="coin-arena">
            <div class="coin ${animating ? 'is-flipping' : ''} ${revealed && actualResult === 'tails' ? 'is-tails' : ''} ${revealed && actualResult === 'heads' ? 'is-heads' : ''}" aria-live="polite">
              <div class="coin__face coin__face--heads">
                <span class="coin__ring">
                  <span class="coin__sym">H</span>
                  <span class="coin__txt">HEADS</span>
                </span>
              </div>
              <div class="coin__face coin__face--tails">
                <span class="coin__ring">
                  <span class="coin__sym">T</span>
                  <span class="coin__txt">TAILS</span>
                </span>
              </div>
            </div>
            ${
              revealed && actualResult
                ? `<div class="coin-result-label">RESULT: <strong>${esc(actualResult.toUpperCase())}</strong></div>`
                : animating
                  ? `<div class="coin-result-label">Flipping securely on server…</div>`
                  : `<div class="coin-result-label">Server-Verified Toss</div>`
            }
          </div>

          <article class="toss-player-card ${winnerMember?.user_id === seat2?.user_id ? 'is-winner' : ''}" style="${getFranchiseStyleVars(seat2?.franchise_id)}">
            ${renderFranchiseShield(f2 || { id: 'ALL', short_name: 'ALL' }, { size: 64 })}
            <span class="eyebrow">SEAT 2 · CHALLENGER</span>
            <h2>${esc(seat2?.display_name || 'Challenger')}</h2>
            <p>${esc(isTvt ? f2?.name || seat2?.franchise_id || '' : 'All-Time IPL Pool')}</p>
            ${winnerMember?.user_id === seat2?.user_id ? `<span class="winner-badge">★ FIRST PICK</span>` : ''}
          </article>
        </div>

        <div class="toss-controls">
          ${
            revealed
              ? `
            <button type="button" class="btn btn--gold btn--lg" data-action="enter-draft-now">
              Enter Draft Arena Now →
            </button>
          `
              : amHost
                ? `
            <div class="toss-choice-buttons">
              <button type="button" class="btn toss-btn ${pendingChoice === 'heads' ? 'is-chosen' : ''}" data-action="call-toss" data-choice="heads" ${animating ? 'disabled' : ''}>
                <span class="toss-btn__icon">H</span>
                <span>Call Heads</span>
              </button>
              <button type="button" class="btn toss-btn ${pendingChoice === 'tails' ? 'is-chosen' : ''}" data-action="call-toss" data-choice="tails" ${animating ? 'disabled' : ''}>
                <span class="toss-btn__icon">T</span>
                <span>Call Tails</span>
              </button>
            </div>
          `
                : `
            <div class="waiting-inline">
              <span class="btn-spinner" aria-hidden="true"></span>
              <span>Waiting for host to flip the coin…</span>
            </div>
          `
          }
        </div>
      </main>
    </div>
  `
}
