import './styles/tokens.css'
import './styles/base.css'
import './styles/views.css'

import {
  openBattingPositionModal,
  openConfirmModal,
  openHowToPlayModal,
  openPosterModal,
} from './components/modals.js'
import { showToast } from './components/toasts.js'
import {
  ensureSession,
  fetchRoomSnapshot,
  fetchUserRooms,
  findMyRoomByCode,
  getCurrentUserId,
  loadReferenceData,
  rpcCreateDraftRoom,
  rpcGetRoomJoinPreview,
  rpcJoinDraftRoom,
  rpcMoveBattingPosition,
  rpcResolveToss,
  rpcSelectPlayerWithPosition,
  rpcSetImpactBattingPosition,
  rpcSwapBattingPositions,
  rpcUndoLatestPick,
  subscribeToRoom,
} from './services/api.js'
import {
  canUndoLatestPick,
  getLatestSelection,
  getMemberByUserId,
  getSeatMember,
  getUserRoster,
  loadSavedRoomId,
  resolveViewForRoom,
  saveActiveRoomId,
  saveDisplayName,
  state,
} from './store/state.js'
import {
  buildInviteUrl,
  copyToClipboard,
  debounce,
  esc,
  installImageFallbackHandler,
  prefersReducedMotion,
} from './utils/dom.js'
import { generateMatchupPoster } from './utils/poster.js'
import { renderCreateRoomView, renderWaitingLobbyView } from './views/createRoom.js'
import { getFilteredPlayers, renderDraftView, renderPlayerResultsHtml } from './views/draft.js'
import { renderFinalView } from './views/final.js'
import { renderJoinRoomView } from './views/joinRoom.js'
import { renderLandingView } from './views/landing.js'
import { renderTossView } from './views/toss.js'

const appRoot = document.getElementById('app')
let unsubscribeRealtime = null
let subscribedRoomId = null
let refreshInFlight = false
let pendingRoomRefresh = null
let tossTransitionTimer = null

const debouncedRefreshRoom = debounce(async () => {
  if (!state.room?.id) return
  await syncRoomSnapshot(state.room.id, { announceChanges: true })
}, 90)

const debouncedSearchUpdate = debounce(() => {
  const grid = document.getElementById('player-results-grid')
  const meta = document.getElementById('player-results-meta')
  if (!grid) return
  grid.innerHTML = renderPlayerResultsHtml()
  if (meta) {
    meta.innerHTML = `Showing <strong class="mono">${getFilteredPlayers().length}</strong> players`
  }
}, 140)

// ── RENDERING ─────────────────────────────────────────────────────────────
function render() {
  if (!appRoot) return

  let html = ''
  switch (state.view) {
    case 'create':
      html = renderCreateRoomView()
      break
    case 'join':
      html = renderJoinRoomView()
      break
    case 'waiting':
      html = renderWaitingLobbyView()
      break
    case 'toss':
      html = renderTossView()
      break
    case 'draft':
      html = renderDraftView()
      break
    case 'final':
      html = renderFinalView()
      break
    case 'landing':
    default:
      html = renderLandingView()
      break
  }

  // Preserve draft player search input focus & caret across full re-renders
  const activeEl = document.activeElement
  const hadSearchFocus = activeEl?.id === 'player-search-input'
  const caretPos = hadSearchFocus ? activeEl.selectionStart : null

  appRoot.innerHTML = html

  if (hadSearchFocus) {
    const nextSearch = document.getElementById('player-search-input')
    if (nextSearch) {
      nextSearch.focus()
      if (typeof caretPos === 'number') {
        nextSearch.setSelectionRange(caretPos, caretPos)
      }
    }
  }
}

// ── REALTIME & ROOM SYNC ──────────────────────────────────────────────────
function attachRealtime(roomId) {
  if (subscribedRoomId === roomId && unsubscribeRealtime) return
  detachRealtime()
  subscribedRoomId = roomId
  state.realtimeStatus = 'connecting'
  let subscriptionEstablished = false
  let wasSubscribed = false

  unsubscribeRealtime = subscribeToRoom(roomId, {
    onChange: () => {
      debouncedRefreshRoom()
    },
    onStatus: (status) => {
      if (subscribedRoomId !== roomId) return
      const resyncAfterReconnect = status === 'SUBSCRIBED' && subscriptionEstablished && !wasSubscribed
      if (status === 'SUBSCRIBED') subscriptionEstablished = true
      wasSubscribed = status === 'SUBSCRIBED'
      state.realtimeStatus = status
      // Update live pill cleanly without disrupting typing/forms
      document.querySelectorAll('.sync-pill').forEach((pill) => {
        const isLive = status === 'SUBSCRIBED'
        pill.classList.toggle('sync-pill--live', isLive)
        pill.classList.toggle('sync-pill--connecting', !isLive)
      })
      if (resyncAfterReconnect) debouncedRefreshRoom()
    },
  })
}

function detachRealtime() {
  if (unsubscribeRealtime) {
    unsubscribeRealtime()
    unsubscribeRealtime = null
  }
  subscribedRoomId = null
  state.realtimeStatus = 'idle'
}

async function syncRoomSnapshot(roomId, { announceChanges = false, forceView = false } = {}) {
  if (refreshInFlight) {
    if (pendingRoomRefresh?.roomId === roomId) {
      pendingRoomRefresh.announceChanges ||= announceChanges
      pendingRoomRefresh.forceView ||= forceView
    } else {
      pendingRoomRefresh = { roomId, announceChanges, forceView }
    }
    return
  }
  refreshInFlight = true
  try {
    const prevRoom = state.room
    const prevSelIds = new Set(state.selections.map((s) => s.id))
    const prevSelCount = state.selections.length

    const snap = await fetchRoomSnapshot(roomId)
    if (!snap) {
      saveActiveRoomId(null)
      detachRealtime()
      state.room = null
      state.members = []
      state.selections = []
      state.view = 'landing'
      render()
      return
    }

    state.room = snap.room
    state.members = snap.members
    state.selections = snap.selections
    state.battingOrderSupported = snap.battingOrderSupported !== false
    saveActiveRoomId(snap.room.id)
    attachRealtime(snap.room.id)

    // Detect newly added pick for animation & notification
    const added = snap.selections.filter((s) => !prevSelIds.has(s.id))
    if (announceChanges && added.length > 0) {
      const latest = added.sort((a, b) => (b.pick_order || 0) - (a.pick_order || 0))[0]
      state.draftUI.lastAnimatedSelectionId = latest.id
      const player = state.refData?.playerById?.[latest.player_id]
      const picker = getMemberByUserId(latest.user_id)
      if (latest.user_id !== state.userId && player) {
        showToast(
          `${picker?.display_name || 'Opponent'} drafted ${player.full_name}${latest.selection_type === 'impact' ? ' (Impact Player)' : ''}`,
          latest.selection_type === 'impact' ? 'gold' : 'info',
          { title: latest.selection_type === 'impact' ? 'Impact Pick Locked' : 'Opponent Pick' }
        )
      }
      setTimeout(() => {
        if (state.draftUI.lastAnimatedSelectionId === latest.id) {
          state.draftUI.lastAnimatedSelectionId = null
        }
      }, 900)
    } else if (announceChanges && snap.selections.length < prevSelCount) {
      showToast('Latest pick was undone.', 'info')
    }

    // Transition announcement: regular -> impact
    if (
      announceChanges &&
      prevRoom?.phase === 'regular' &&
      snap.room.phase === 'impact' &&
      state.draftUI.lastPhaseSeen !== 'impact'
    ) {
      state.draftUI.lastPhaseSeen = 'impact'
      showToast('Regular XI complete! Seat 1 picks Impact Player first.', 'gold', {
        title: 'Impact Player Phase',
        duration: 5000,
      })
    }

    // Handle Toss reveal gracefully when both clients receive toss result
    if (
      prevRoom?.status === 'toss' &&
      snap.room.status === 'drafting' &&
      snap.room.toss_result &&
      !state.tossUI.revealed
    ) {
      triggerTossReveal(snap.room.toss_result)
      return
    }

    // Handle opponent joining waiting room
    if (announceChanges && prevRoom?.status === 'waiting' && snap.room.status === 'toss') {
      const opp = snap.members.find((m) => m.user_id !== state.userId)
      showToast(`${opp?.display_name || 'Opponent'} joined the arena! Ready for the toss.`, 'success', {
        title: 'Matchup Locked',
      })
    }

    // Update URL cleanly for sharing/refresh
    if (snap.room.room_code) {
      const url = new URL(window.location.href)
      url.searchParams.set('room', snap.room.room_code)
      window.history.replaceState({}, '', url.toString())
    }

    const nextView = resolveViewForRoom(snap.room)
    if (forceView || state.view !== 'toss' || !state.tossUI.animating) {
      state.view = nextView
    }
    if (nextView === 'draft' && snap.room.phase === 'impact') {
      state.draftUI.lastPhaseSeen = 'impact'
    }
    render()
  } catch (err) {
    showToast(err.message, 'error', { title: 'Sync Error' })
  } finally {
    refreshInFlight = false
    const pending = pendingRoomRefresh
    pendingRoomRefresh = null
    if (pending) {
      void syncRoomSnapshot(pending.roomId, pending)
    }
  }
}

function triggerTossReveal(result) {
  state.tossUI.animating = true
  state.tossUI.displayResult = result
  state.tossUI.error = null
  state.view = 'toss'
  render()

  const flipMs = prefersReducedMotion() ? 250 : 1250
  clearTimeout(tossTransitionTimer)
  setTimeout(() => {
    state.tossUI.animating = false
    state.tossUI.revealed = true
    render()

    const winner = getMemberByUserId(state.room?.first_picker_user_id)
    showToast(`${winner?.display_name || 'Toss winner'} picks first!`, 'gold', {
      title: `Result: ${String(result).toUpperCase()}`,
    })

    // Auto-enter draft after short celebratory pause (user can also click button immediately)
    tossTransitionTimer = setTimeout(() => {
      if (state.view === 'toss' && state.room?.status === 'drafting') {
        state.view = 'draft'
        render()
      }
    }, prefersReducedMotion() ? 1600 : 2800)
  }, flipMs)
}

function resetRoomUrlToHome() {
  const url = new URL(window.location.href)
  url.searchParams.delete('room')
  window.history.replaceState({}, '', url.toString())
}

// ── ACTIONS ───────────────────────────────────────────────────────────────
async function handleCreateRoomSubmit(form) {
  if (state.createForm.submitting) return
  const displayName = String(form.elements.displayName?.value || '').trim()
  const mode = state.createForm.mode
  const franchiseId = state.createForm.franchiseId

  state.createForm.displayName = displayName
  state.createForm.error = null

  if (!displayName) {
    state.createForm.error = 'Please enter your display name.'
    render()
    document.getElementById('create-name')?.focus()
    return
  }

  if (mode === 'team_vs_team' && !franchiseId) {
    state.createForm.error = 'Please choose your IPL franchise.'
    render()
    return
  }

  // Warn before creating another room; toss, pick, and undo use the selected room ID.
  const existingActive = (state.activeRoomsList || []).find((r) =>
    ['waiting', 'toss', 'drafting'].includes(r.status)
  )
  if (existingActive) {
    const proceed = await openConfirmModal({
      title: 'Create Another Room?',
      message: `You already have an active room (${existingActive.room_code}). Creating a new room will switch your controls to the new arena.`,
      confirmLabel: 'Create New Room',
      cancelLabel: 'Stay & Cancel',
    })
    if (!proceed) return
  }

  state.createForm.submitting = true
  render()

  try {
    const session = await ensureSession()
    state.session = session
    state.userId = getCurrentUserId(session)
    saveDisplayName(displayName)
    const created = await rpcCreateDraftRoom({
      displayName,
      mode,
      franchiseId: mode === 'team_vs_team' ? franchiseId : null,
    })

    state.tossUI = { pendingChoice: null, animating: false, displayResult: null, revealed: false, error: null }
    state.draftUI.lastPhaseSeen = null
    state.draftUI.searchQuery = ''
    state.draftUI.filter = mode === 'team_vs_team' ? 'eligible' : 'eligible'
    state.draftUI.activeTab = 'players'
    state.draftUI.error = null

    await syncRoomSnapshot(created.room_id, { forceView: true })
    showToast(`Room ${created.room_code} created! Share the code with your opponent.`, 'success', {
      title: 'Arena Ready',
    })
  } catch (err) {
    state.createForm.error = err.message
    render()
  } finally {
    state.createForm.submitting = false
    if (state.view === 'create') render()
  }
}

async function handleJoinRoomSubmit(form) {
  if (state.joinForm.submitting) return
  const roomCode = String(form.elements.roomCode?.value || '').trim().toUpperCase()
  const displayName = String(form.elements.displayName?.value || '').trim()
  const franchiseId = state.joinForm.franchiseId

  state.joinForm.roomCode = roomCode
  state.joinForm.displayName = displayName
  state.joinForm.error = null

  if (!roomCode) {
    state.joinForm.error = 'Please enter the 6-character room code.'
    render()
    document.getElementById('join-code')?.focus()
    return
  }

  if (!displayName) {
    state.joinForm.error = 'Please enter your display name.'
    render()
    document.getElementById('join-name')?.focus()
    return
  }

  if (state.joinForm.needsFranchise && !franchiseId) {
    state.joinForm.error = 'Please select your IPL franchise before joining.'
    render()
    return
  }

  state.joinForm.submitting = true
  render()

  try {
    const session = await ensureSession()
    state.session = session
    state.userId = getCurrentUserId(session)
    saveDisplayName(displayName)

    // First check if this user is ALREADY a member of that room (e.g. reopened invite link)
    const alreadyMine = await findMyRoomByCode(roomCode)
    if (alreadyMine?.id) {
      await syncRoomSnapshot(alreadyMine.id, { forceView: true })
      showToast(`Welcome back to room ${alreadyMine.room_code}!`, 'success')
      return
    }

    const joinInfo = await rpcGetRoomJoinPreview(roomCode)
    if (joinInfo?.mode === 'team_vs_team') {
      if (!franchiseId) {
        state.joinForm.needsFranchise = true
        state.joinForm.error = 'Choose your IPL franchise before joining this Team vs Team room.'
        render()
        return
      }
      if (franchiseId === joinInfo.host_franchise_id) {
        throw new Error('Choose a different franchise from the host.')
      }
    }

    const roomId = await rpcJoinDraftRoom({
      roomCode,
      displayName,
      franchiseId: franchiseId || null,
    })

    state.joinForm.needsFranchise = false
    state.tossUI = { pendingChoice: null, animating: false, displayResult: null, revealed: false, error: null }
    state.draftUI.lastPhaseSeen = null
    state.draftUI.searchQuery = ''
    state.draftUI.filter = 'eligible'
    state.draftUI.activeTab = 'players'
    state.draftUI.error = null

    await syncRoomSnapshot(roomId, { forceView: true })
    showToast(`Joined room ${roomCode}! Get ready for the toss.`, 'success', {
      title: 'Entered Arena',
    })
  } catch (err) {
    state.joinForm.error = err.message
    if (err.needsFranchise) {
      state.joinForm.needsFranchise = true
    }
    render()
    if (err.needsFranchise) {
      document.querySelector('.franchise-section')?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }
  } finally {
    state.joinForm.submitting = false
    if (state.view === 'join') render()
  }
}

async function handleCallToss(choice) {
  if (state.tossUI.animating || state.tossUI.revealed) return
  state.tossUI.pendingChoice = choice
  state.tossUI.animating = true
  state.tossUI.error = null
  render()

  try {
    const res = await rpcResolveToss(state.room.id, choice)
    const result = res?.result || res?.toss_result || choice
    // Refresh room snapshot immediately so winner/turn are database-backed
    const snap = await fetchRoomSnapshot(state.room.id)
    if (snap) {
      state.room = snap.room
      state.members = snap.members
      state.selections = snap.selections
    }
    triggerTossReveal(result)
  } catch (err) {
    state.tossUI.animating = false
    state.tossUI.pendingChoice = null
    state.tossUI.error = err.message
    showToast(err.message, 'error', { title: 'Toss Error' })
    render()
  }
}

async function handleSelectPlayer(playerId) {
  if (state.draftUI.pendingPlayerId || !playerId) return
  const player = state.refData?.playerById?.[playerId]
  if (!player) return

  // Require the Supabase batting-order migration so we NEVER fake persistence
  // or silently fall back to draft-order placement!
  if (!state.battingOrderSupported) {
    const msg =
      'Apply supabase/migrations/20261228053200_room_scoped_draft_and_batting_order.sql before drafting.'
    state.draftUI.error = msg
    showToast(msg, 'error', { title: 'Migration Required', duration: 6000 })
    render()
    return
  }

  const isImpact = state.room?.phase === 'impact'
  const myRoster = getUserRoster(state.userId)

  // Step 1: Open Batting Position Selection Modal BEFORE calling backend!
  const choice = await openBattingPositionModal({
    player,
    regularSelections: myRoster.regular,
    playerById: state.refData?.playerById || {},
    isImpact,
  })
  if (!choice) return // Cancelled by user

  state.draftUI.pendingPlayerId = playerId
  state.draftUI.error = null

  // Update clicked button for responsive loading feedback
  const btn = document.querySelector(`.player-select-btn[data-player-id="${CSS.escape(playerId)}"]`)
  if (btn) {
    btn.disabled = true
    btn.innerHTML = `<span class="btn-spinner btn-spinner--sm" aria-hidden="true"></span>`
  }

  try {
    const res = await rpcSelectPlayerWithPosition({
      roomId: state.room.id,
      playerId,
      battingPosition: choice.battingPosition,
      strategy: choice.strategy,
    })

    // Only animate & confirm AFTER backend confirms success!
    await syncRoomSnapshot(state.room.id, { announceChanges: true })
    if (res?.selection_type === 'impact') {
      showToast(
        `${player.full_name} locked in as Impact Player${choice.battingPosition ? ` (Planned No. ${choice.battingPosition})` : ''}!`,
        'gold',
        { title: 'Impact Player Locked' }
      )
    } else {
      showToast(
        `${player.full_name} confirmed at batting position No. ${choice.battingPosition}!`,
        'success',
        { title: choice.strategy === 'swap' ? 'Picked & Swapped' : 'Pick & Position Saved' }
      )
    }
  } catch (err) {
    if (err.migrationMissing) state.battingOrderSupported = false
    state.draftUI.error = err.message
    showToast(err.message, 'error', { title: 'Pick Rejected', duration: 5000 })
    await syncRoomSnapshot(state.room.id)
  } finally {
    state.draftUI.pendingPlayerId = null
    if (state.view === 'draft') {
      const grid = document.getElementById('player-results-grid')
      if (grid) grid.innerHTML = renderPlayerResultsHtml()
    }
  }
}

async function handleMoveBattingPosition(playerId, targetPos, strategy = 'shift') {
  if (!state.room?.id || !playerId || state.draftUI.reorderPending) return
  const pos = Number(targetPos)
  if (!Number.isInteger(pos) || pos < 1 || pos > 11) return

  state.draftUI.reorderPending = true
  state.draftUI.error = null
  state.draftUI.swapSourcePlayerId = null
  render()

  try {
    await rpcMoveBattingPosition({
      roomId: state.room.id,
      playerId,
      targetPosition: pos,
      strategy,
    })
    await syncRoomSnapshot(state.room.id)
    const p = state.refData?.playerById?.[playerId]
    showToast(`${p?.full_name || 'Player'} moved to No. ${pos}.`, 'success', {
      title: 'Batting Order Updated',
      duration: 2400,
    })
  } catch (err) {
    state.draftUI.error = err.message
    showToast(err.message, 'error', { title: 'Position Update Failed', duration: 4500 })
  } finally {
    state.draftUI.reorderPending = false
    render()
  }
}

async function handleSwapPick(playerId) {
  if (!state.room?.id || !playerId || state.draftUI.reorderPending) return
  const src = state.draftUI.swapSourcePlayerId

  if (!src) {
    state.draftUI.swapSourcePlayerId = playerId
    render()
    return
  }

  if (src === playerId) {
    state.draftUI.swapSourcePlayerId = null
    render()
    return
  }

  state.draftUI.reorderPending = true
  state.draftUI.swapSourcePlayerId = null
  state.draftUI.error = null
  render()

  try {
    await rpcSwapBattingPositions({
      roomId: state.room.id,
      playerAId: src,
      playerBId: playerId,
    })
    await syncRoomSnapshot(state.room.id)
    const pA = state.refData?.playerById?.[src]
    const pB = state.refData?.playerById?.[playerId]
    showToast(`Swapped ${pA?.full_name || 'Player A'} ⇄ ${pB?.full_name || 'Player B'}.`, 'success', {
      title: 'Positions Swapped',
      duration: 2600,
    })
  } catch (err) {
    state.draftUI.error = err.message
    showToast(err.message, 'error', { title: 'Swap Failed' })
  } finally {
    state.draftUI.reorderPending = false
    render()
  }
}

async function handleSetImpactBattingPosition(rawValue) {
  if (!state.room?.id || state.draftUI.reorderPending) return
  const pos = rawValue ? Number(rawValue) : null
  state.draftUI.reorderPending = true
  state.draftUI.error = null
  render()

  try {
    await rpcSetImpactBattingPosition({
      roomId: state.room.id,
      battingPosition: pos,
    })
    await syncRoomSnapshot(state.room.id)
    showToast(
      pos ? `Impact Player planned at No. ${pos}. Regular XI unchanged.` : 'Impact Player planned position cleared.',
      'gold',
      { title: 'Impact Slot Updated', duration: 2800 }
    )
  } catch (err) {
    state.draftUI.error = err.message
    showToast(err.message, 'error', { title: 'Impact Position Failed' })
  } finally {
    state.draftUI.reorderPending = false
    render()
  }
}

async function handleUndoPick() {
  if (!canUndoLatestPick() || state.draftUI.undoPending) return
  const latest = getLatestSelection()
  const latestPlayer = latest ? state.refData?.playerById?.[latest.player_id] : null
  state.draftUI.undoPending = true
  state.draftUI.error = null
  render()

  try {
    await rpcUndoLatestPick(state.room.id)
    showToast(`Undid ${latestPlayer?.full_name || 'your latest pick'}. Pick again!`, 'info', {
      title: 'Pick Undone',
    })
    await syncRoomSnapshot(state.room.id)
  } catch (err) {
    state.draftUI.error = err.message
    showToast(err.message, 'error', { title: 'Undo Failed' })
  } finally {
    state.draftUI.undoPending = false
    if (state.view === 'draft') render()
  }
}

async function handleToggleFullscreen() {
  const el = document.getElementById('final-presentation') || document.documentElement
  try {
    if (!document.fullscreenElement) {
      if (el.requestFullscreen) {
        await el.requestFullscreen()
      } else {
        state.finalUI.isFullscreen = !state.finalUI.isFullscreen
        render()
      }
    } else {
      await document.exitFullscreen()
    }
  } catch {
    state.finalUI.isFullscreen = !state.finalUI.isFullscreen
    render()
  }
}

function handleOpenPosterModal(initialOrientation = 'landscape') {
  const seat1 = getSeatMember(1)
  const seat2 = getSeatMember(2)
  const roster1 = seat1 ? getUserRoster(seat1.user_id) : { regular: [], impact: null }
  const roster2 = seat2 ? getUserRoster(seat2.user_id) : { regular: [], impact: null }

  openPosterModal({
    initialOrientation,
    roomCode: state.room?.room_code,
    generateFn: (orientation) =>
      generateMatchupPoster({
        room: state.room,
        seat1,
        seat2,
        roster1,
        roster2,
        refData: state.refData,
        orientation,
      }),
  })
}

// ── EVENT DELEGATION ──────────────────────────────────────────────────────
document.addEventListener('click', async (event) => {
  const target = event.target.closest('[data-action]')
  if (!target) return
  const action = target.dataset.action

  if (action === 'reload-page') {
    window.location.reload()
    return
  }

  if (action === 'go-landing') {
    event.preventDefault()
    if (state.userId) {
      fetchUserRooms(state.userId)
        .then((rooms) => {
          state.activeRoomsList = rooms
          if (state.view === 'landing') render()
        })
        .catch(() => {})
    }
    state.view = 'landing'
    resetRoomUrlToHome()
    render()
    return
  }

  if (action === 'go-create') {
    state.createForm.error = null
    state.view = 'create'
    render()
    document.getElementById('create-name')?.focus()
    return
  }

  if (action === 'go-create-mode') {
    state.createForm.mode = target.dataset.mode === 'all_teams' ? 'all_teams' : 'team_vs_team'
    state.createForm.error = null
    state.view = 'create'
    render()
    document.getElementById('create-name')?.focus()
    return
  }

  if (action === 'go-join') {
    state.joinForm.error = null
    state.view = 'join'
    render()
    const focusEl = state.joinForm.roomCode
      ? document.getElementById('join-name')
      : document.getElementById('join-code')
    focusEl?.focus()
    return
  }

  if (action === 'open-rules') {
    openHowToPlayModal()
    return
  }

  if (action === 'resume-room') {
    const rid = target.dataset.roomId
    if (rid) await syncRoomSnapshot(rid, { forceView: true })
    return
  }

  if (action === 'pick-create-franchise') {
    state.createForm.franchiseId = target.dataset.franchiseId
    state.createForm.error = null
    render()
    return
  }

  if (action === 'pick-join-franchise') {
    state.joinForm.franchiseId = target.dataset.franchiseId
    state.joinForm.error = null
    render()
    return
  }

  if (action === 'clear-join-franchise') {
    state.joinForm.franchiseId = ''
    render()
    return
  }

  if (action === 'copy-code') {
    const ok = await copyToClipboard(target.dataset.code || state.room?.room_code || '')
    showToast(ok ? 'Room code copied to clipboard.' : 'Could not copy code.', ok ? 'success' : 'error')
    return
  }

  if (action === 'copy-invite') {
    const url = target.dataset.url || buildInviteUrl(state.room?.room_code)
    const ok = await copyToClipboard(url)
    showToast(ok ? 'Invitation link copied! Share it with your opponent.' : 'Could not copy link.', ok ? 'success' : 'error')
    return
  }

  if (action === 'refresh-room') {
    if (state.room?.id) await syncRoomSnapshot(state.room.id, { announceChanges: true })
    return
  }

  if (action === 'call-toss') {
    await handleCallToss(target.dataset.choice)
    return
  }

  if (action === 'enter-draft-now') {
    clearTimeout(tossTransitionTimer)
    state.view = 'draft'
    render()
    return
  }

  if (action === 'select-player') {
    await handleSelectPlayer(target.dataset.playerId)
    return
  }

  if (action === 'move-pos') {
    await handleMoveBattingPosition(target.dataset.playerId, target.dataset.targetPos, 'shift')
    return
  }

  if (action === 'swap-pick') {
    await handleSwapPick(target.dataset.playerId)
    return
  }

  if (action === 'cancel-swap') {
    state.draftUI.swapSourcePlayerId = null
    render()
    return
  }

  if (action === 'undo-pick') {
    await handleUndoPick()
    return
  }

  if (action === 'switch-draft-tab') {
    state.draftUI.activeTab = target.dataset.tab || 'players'
    render()
    return
  }

  if (action === 'set-player-filter') {
    state.draftUI.filter = target.dataset.filter || 'eligible'
    render()
    return
  }

  if (action === 'reset-player-search') {
    state.draftUI.searchQuery = ''
    state.draftUI.filter = 'eligible'
    render()
    return
  }

  if (action === 'open-poster-modal') {
    handleOpenPosterModal(target.dataset.orient || 'landscape')
    return
  }

  if (action === 'toggle-fullscreen') {
    await handleToggleFullscreen()
    return
  }

  if (action === 'start-rematch') {
    clearTimeout(tossTransitionTimer)
    detachRealtime()
    saveActiveRoomId(null)
    resetRoomUrlToHome()
    state.createForm.mode = state.room?.mode || 'team_vs_team'
    state.createForm.error = null
    state.room = null
    state.members = []
    state.selections = []
    state.view = 'create'
    render()
    return
  }
})

document.addEventListener('change', async (event) => {
  const input = event.target
  if (input.name === 'mode' && input.closest('#form-create-room')) {
    state.createForm.mode = input.value
    render()
    return
  }
  if (input.hasAttribute('data-action-pos-select')) {
    const val = Number(input.value)
    if (Number.isInteger(val) && val >= 1 && val <= 11) {
      await handleMoveBattingPosition(input.dataset.playerId, val, 'shift')
    }
    return
  }
  if (input.hasAttribute('data-action-impact-pos')) {
    await handleSetImpactBattingPosition(input.value)
  }
})

// ── DRAG-AND-DROP BATTING ORDER REORDERING ────────────────────────────────
let draggedPlayerId = null

document.addEventListener('dragstart', (event) => {
  const el = event.target.closest?.('[data-drag-player]')
  if (!el) return
  draggedPlayerId = el.dataset.dragPlayer
  el.classList.add('is-dragging')
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', draggedPlayerId)
  }
})

document.addEventListener('dragend', () => {
  draggedPlayerId = null
  document.querySelectorAll('.is-dragging, .is-drop-over').forEach((node) => {
    node.classList.remove('is-dragging', 'is-drop-over')
  })
})

document.addEventListener('dragover', (event) => {
  if (!draggedPlayerId) return
  const target = event.target.closest?.('[data-drop-pos]')
  if (!target) return
  event.preventDefault()
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'move'
  document.querySelectorAll('.is-drop-over').forEach((n) => {
    if (n !== target) n.classList.remove('is-drop-over')
  })
  target.classList.add('is-drop-over')
})

document.addEventListener('drop', async (event) => {
  if (!draggedPlayerId) return
  const target = event.target.closest?.('[data-drop-pos]')
  if (!target) return
  event.preventDefault()
  const pid = draggedPlayerId
  const targetPos = Number(target.dataset.dropPos)
  draggedPlayerId = null
  target.classList.remove('is-drop-over')
  await handleMoveBattingPosition(pid, targetPos, 'shift')
})

document.addEventListener('input', (event) => {
  const input = event.target
  if (input.id === 'create-name') {
    state.createForm.displayName = input.value
  } else if (input.id === 'join-name') {
    state.joinForm.displayName = input.value
  } else if (input.id === 'join-code') {
    state.joinForm.roomCode = input.value.toUpperCase()
  } else if (input.id === 'player-search-input') {
    state.draftUI.searchQuery = input.value
    debouncedSearchUpdate()
  }
})

document.addEventListener('submit', async (event) => {
  const form = event.target
  if (form.id === 'form-create-room') {
    event.preventDefault()
    await handleCreateRoomSubmit(form)
  } else if (form.id === 'form-join-room') {
    event.preventDefault()
    await handleJoinRoomSubmit(form)
  }
})

document.addEventListener('fullscreenchange', () => {
  state.finalUI.isFullscreen = Boolean(document.fullscreenElement)
  if (state.view === 'final') render()
})

// ── BOOTSTRAP ─────────────────────────────────────────────────────────────
async function bootstrap() {
  installImageFallbackHandler()

  // Parse invite link query param (?room=CODE)
  const params = new URLSearchParams(window.location.search)
  const urlRoomCode = (params.get('room') || '').trim().toUpperCase()

  try {
    // Load reference catalog & ensure anonymous session in parallel
    const [session, refData] = await Promise.all([ensureSession(), loadReferenceData()])
    state.session = session
    state.userId = getCurrentUserId(session)
    state.refData = refData

    // Load user's existing rooms to detect active rooms / restore refreshes
    try {
      state.activeRoomsList = await fetchUserRooms(state.userId)
    } catch {
      state.activeRoomsList = []
    }

    if (urlRoomCode) {
      // Check if user is ALREADY a member of this room
      const mine = await findMyRoomByCode(urlRoomCode)
      if (mine?.id) {
        await syncRoomSnapshot(mine.id, { forceView: true })
        return
      }
      // Otherwise pre-fill Join Room form!
      state.joinForm.roomCode = urlRoomCode
      state.view = 'join'
      render()
      return
    }

    // If user had a saved active room in localStorage, restore cleanly if still active/completed
    const savedId = loadSavedRoomId()
    if (savedId) {
      const stillMine = state.activeRoomsList.find((r) => r.id === savedId)
      if (stillMine && ['waiting', 'toss', 'drafting'].includes(stillMine.status)) {
        await syncRoomSnapshot(savedId, { forceView: true })
        return
      }
    }

    state.view = 'landing'
    render()
  } catch (err) {
    if (appRoot) {
      appRoot.innerHTML = `
        <div class="boot-screen">
          <h1 style="font-family:var(--font-display);font-size:2.4rem;">Connection Error</h1>
          <p class="boot-label" style="max-width:420px;text-align:center;">${esc(err?.message || 'Could not connect to IPL Draft Arena.')}</p>
          <button type="button" class="btn btn--primary" data-action="reload-page">Retry</button>
        </div>
      `
    }
  }
}

bootstrap()
