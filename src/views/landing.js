import { renderFranchiseShield } from '../data/franchises.js'
import { state } from '../store/state.js'
import { esc } from '../utils/dom.js'

export function renderLandingView() {
  const resumable = (state.activeRoomsList || []).filter((r) =>
    ['waiting', 'toss', 'drafting'].includes(r.status)
  )
  const franchiseCount = state.refData?.franchises?.length || 10
  const playerCount = state.refData?.players?.length || 389

  return `
    <div class="screen screen--landing">
      <header class="site-header">
        <a href="#/" class="brand" data-action="go-landing">
          <span class="brand__mark" aria-hidden="true">
            <svg viewBox="0 0 40 40" width="34" height="34" fill="none">
              <path d="M20 2.5L35.5 8.5V19.5C35.5 29 28.8 35.4 20 38C11.2 35.4 4.5 29 4.5 19.5V8.5L20 2.5Z" fill="#111A2E" stroke="url(#bgrad)" stroke-width="2.2"/>
              <path d="M20 9.5L22.6 16.5H30L24 20.8L26.3 27.8L20 23.4L13.7 27.8L16 20.8L10 16.5H17.4L20 9.5Z" fill="#F4BD50"/>
              <defs>
                <linearGradient id="bgrad" x1="4" y1="2" x2="36" y2="38" gradientUnits="userSpaceOnUse">
                  <stop stop-color="#3478F6"/>
                  <stop offset="0.55" stop-color="#8657E8"/>
                  <stop offset="1" stop-color="#F4BD50"/>
                </linearGradient>
              </defs>
            </svg>
          </span>
          <span class="brand__text">
            <strong>IPL DRAFT</strong>
            <span>ARENA</span>
          </span>
        </a>
        <nav class="site-header__nav" aria-label="Primary actions">
          <button type="button" class="btn btn--ghost btn--sm" data-action="open-rules">How to Play</button>
          <button type="button" class="btn btn--outline btn--sm" data-action="go-join">Join Room</button>
        </nav>
      </header>

      <main class="landing-main">
        ${
          resumable.length
            ? `
          <div class="resume-banner" role="region" aria-label="Active draft room">
            <div class="resume-banner__info">
              <span class="live-dot" aria-hidden="true"></span>
              <span>
                You have an active room: <strong class="mono">${esc(resumable[0].room_code)}</strong>
                <span class="resume-banner__meta">(${esc(resumable[0].status === 'waiting' ? 'Waiting for opponent' : resumable[0].status === 'toss' ? 'Ready for toss' : 'Draft in progress')})</span>
              </span>
            </div>
            <button type="button" class="btn btn--gold btn--sm" data-action="resume-room" data-room-id="${esc(resumable[0].id)}">
              Resume Arena →
            </button>
          </div>
        `
            : ''
        }

        <section class="hero-stage" aria-labelledby="hero-heading">
          <div class="hero-badge">
            <span class="hero-badge__dot" aria-hidden="true"></span>
            <span>LIVE 1V1 MULTIPLAYER DRAFT</span>
          </div>

          <h1 id="hero-heading" class="hero-title">
            BUILD YOUR<br />
            <span class="hero-title__accent">ULTIMATE IPL XI</span>
          </h1>

          <p class="hero-subtitle">
            Go head-to-head in real time. Call the toss, out-draft your rival across
            <strong>${playerCount} eligible IPL players</strong> and <strong>${franchiseCount} franchises</strong>,
            lock in your Impact Player, and export a championship matchup poster.
          </p>

          <div class="hero-actions">
            <button type="button" class="btn btn--primary btn--lg" data-action="go-create">
              <svg viewBox="0 0 20 20" width="20" height="20" fill="none" aria-hidden="true"><path d="M10 4v12M4 10h12" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>
              Create Room
            </button>
            <button type="button" class="btn btn--secondary btn--lg" data-action="go-join">
              <svg viewBox="0 0 20 20" width="20" height="20" fill="none" aria-hidden="true"><path d="M11 4h4a1 1 0 011 1v10a1 1 0 01-1 1h-4M8 14l4-4-4-4M12 10H3" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
              Join Room
            </button>
            <button type="button" class="btn btn--ghost btn--lg" data-action="open-rules">
              How to Play
            </button>
          </div>

          <div class="hero-facts" aria-label="Draft format">
            <div class="fact-chip"><strong>2</strong><span>Players per Arena</span></div>
            <div class="fact-chip"><strong>11 + 1</strong><span>Regular XI + Impact</span></div>
            <div class="fact-chip"><strong>${playerCount}</strong><span>Eligible Players (15+ Matches)</span></div>
            <div class="fact-chip"><strong>100%</strong><span>Live Sync & Server Toss</span></div>
          </div>
        </section>

        <section class="modes-section" aria-labelledby="modes-heading">
          <div class="section-heading">
            <span class="eyebrow">CHOOSE YOUR FORMAT</span>
            <h2 id="modes-heading">Two Classic Rivalry Modes</h2>
          </div>

          <div class="modes-grid">
            <article class="mode-card mode-card--all">
              <div class="mode-card__top">
                <span class="mode-tag mode-tag--blue">MODE A</span>
                <span class="mode-card__icon" aria-hidden="true">
                  ${renderFranchiseShield({ id: 'ALL', short_name: 'ALL' }, { size: 48 })}
                </span>
              </div>
              <h3>All Teams vs All Teams</h3>
              <p>Open draft pool with zero franchise restrictions. Search and claim anyone from the entire ${playerCount}-player IPL archive before your opponent grabs them.</p>
              <ul class="mode-card__list">
                <li>Full ${playerCount}-player database access</li>
                <li>Strictly unique picks across both squads</li>
                <li>11 Regular + 1 Impact Player each</li>
              </ul>
              <button type="button" class="btn btn--outline btn--sm" data-action="go-create-mode" data-mode="all_teams">
                Host All-Teams Draft →
              </button>
            </article>

            <article class="mode-card mode-card--tvt">
              <div class="mode-card__top">
                <span class="mode-tag mode-tag--gold">MODE B</span>
                <div class="mode-card__shields" aria-hidden="true">
                  ${renderFranchiseShield({ id: 'CSK', short_name: 'CSK' }, { size: 40 })}
                  <span class="mini-vs">VS</span>
                  ${renderFranchiseShield({ id: 'MI', short_name: 'MI' }, { size: 40 })}
                </div>
              </div>
              <h3>Team vs Team</h3>
              <p>Pick your IPL franchise independently and build its all-time playing XI using historical appearances — not just the latest squad roster.</p>
              <ul class="mode-card__list">
                <li>Historical franchise eligibility (918 links)</li>
                <li>Shared legends open to either manager first</li>
                <li>Franchise-themed final poster export</li>
              </ul>
              <button type="button" class="btn btn--gold btn--sm" data-action="go-create-mode" data-mode="team_vs_team">
                Host Team vs Team →
              </button>
            </article>
          </div>
        </section>

        <section class="franchise-strip" aria-label="10 IPL Franchises">
          <div class="franchise-strip__inner">
            ${(state.refData?.franchises || [])
              .map(
                (f) => `
              <div class="franchise-pill" title="${esc(f.name)}">
                ${renderFranchiseShield(f, { size: 32 })}
                <span>${esc(f.short_name)}</span>
              </div>
            `
              )
              .join('')}
          </div>
        </section>
      </main>
    </div>
  `
}
