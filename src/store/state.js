/**
 * Centralized application state store.
 * Keeps UI state predictable, avoids stale races, and provides derived selectors
 * for room phase, turns, eligibility, and undo availability.
 */

const STORAGE_ACTIVE_ROOM_KEY = 'ipl_draft_arena_active_room_id'
const STORAGE_DISPLAY_NAME_KEY = 'ipl_draft_arena_display_name'

export const state = {
  // Auth & catalog
  session: null,
  userId: null,
  refData: null, // { franchises, franchiseById, franchiseCounts, players, playerById }
  activeRoomsList: [], // User's known active rooms for quick resume

  // Navigation: 'landing' | 'create' | 'join' | 'waiting' | 'toss' | 'draft' | 'final'
  view: 'landing',

  // Active room data (synced from DB + Realtime)
  room: null,
  members: [],
  selections: [],
  battingOrderSupported: true,
  realtimeStatus: 'idle', // 'idle' | 'SUBSCRIBED' | 'CHANNEL_ERROR' | 'TIMED_OUT' | 'CLOSED'

  // Form states
  createForm: {
    displayName: loadSavedDisplayName(),
    mode: 'team_vs_team',
    franchiseId: 'CSK',
    submitting: false,
    error: null,
  },
  joinForm: {
    roomCode: '',
    displayName: loadSavedDisplayName(),
    franchiseId: '',
    needsFranchise: false,
    submitting: false,
    error: null,
  },

  // Toss animation state
  tossUI: {
    pendingChoice: null,
    animating: false,
    displayResult: null, // 'heads' | 'tails' once revealed
    revealed: false,
    error: null,
  },

  // Draft search & interaction state
  draftUI: {
    searchQuery: '',
    filter: 'eligible', // 'eligible' | 'available' | 'all'
    activeTab: 'players', // 'players' | 'history' | 'teams' (for mobile)
    pendingPlayerId: null,
    undoPending: false,
    reorderPending: false,
    swapSourcePlayerId: null,
    error: null,
    lastAnimatedSelectionId: null,
    lastPhaseSeen: null,
  },

  // Final screen state
  finalUI: {
    isFullscreen: false,
    posterOrientation: 'landscape', // 'landscape' | 'portrait'
    posterDataUrl: null,
    posterGenerating: false,
  },
}

export function loadSavedRoomId() {
  try {
    return localStorage.getItem(STORAGE_ACTIVE_ROOM_KEY) || null
  } catch {
    return null
  }
}

export function saveActiveRoomId(roomId) {
  try {
    if (roomId) localStorage.setItem(STORAGE_ACTIVE_ROOM_KEY, roomId)
    else localStorage.removeItem(STORAGE_ACTIVE_ROOM_KEY)
  } catch {
    // ignore storage errors
  }
}

export function loadSavedDisplayName() {
  try {
    return localStorage.getItem(STORAGE_DISPLAY_NAME_KEY) || ''
  } catch {
    return ''
  }
}

export function saveDisplayName(name) {
  try {
    if (name && name.trim()) {
      localStorage.setItem(STORAGE_DISPLAY_NAME_KEY, name.trim())
    }
  } catch {
    // ignore
  }
}

/**
 * Derived selectors — computed cleanly from actual database rows.
 */
export function getMeMember() {
  return state.members.find((m) => m.user_id === state.userId) || null
}

export function getOpponentMember() {
  return state.members.find((m) => m.user_id !== state.userId) || null
}

export function getSeatMember(seat) {
  return state.members.find((m) => m.seat === seat) || null
}

export function getMemberByUserId(userId) {
  return state.members.find((m) => m.user_id === userId) || null
}

export function isHost() {
  return Boolean(state.room && state.userId && state.room.host_user_id === state.userId)
}

export function isMyTurn() {
  return Boolean(
    state.room &&
      state.room.status === 'drafting' &&
      state.userId &&
      state.room.current_turn_user_id === state.userId
  )
}

export function getSelectionsByOrder() {
  return [...state.selections].sort((a, b) => (a.pick_order || 0) - (b.pick_order || 0))
}

export function getLatestSelection() {
  const ordered = getSelectionsByOrder()
  return ordered.length ? ordered[ordered.length - 1] : null
}

export function getPickedPlayerMap() {
  const map = new Map()
  for (const s of state.selections) {
    map.set(s.player_id, s)
  }
  return map
}

export function getUserRoster(userId) {
  const mine = state.selections
    .filter((s) => s.user_id === userId)
    .sort((a, b) => (a.pick_order || 0) - (b.pick_order || 0))
  const regular = mine
    .filter((s) => s.selection_type === 'regular')
    .sort((a, b) => (a.pick_number || 0) - (b.pick_number || 0))
  const impact = mine.find((s) => s.selection_type === 'impact') || null
  return { regular, impact, total: regular.length + (impact ? 1 : 0) }
}

/**
 * Checks whether the current user can undo the latest pick.
 * STRICT RULE (also handles the backend defect where undo succeeded after completed):
 * - Room MUST be in 'drafting' status (NEVER 'completed')
 * - Latest pick by pick_order MUST exist
 * - Latest pick MUST belong to current user
 */
export function canUndoLatestPick() {
  if (!state.room || state.room.status !== 'drafting') return false
  const latest = getLatestSelection()
  if (!latest) return false
  return latest.user_id === state.userId
}

/**
 * Determines which view corresponds to a loaded room's server status.
 */
export function resolveViewForRoom(room) {
  if (!room) return 'landing'
  if (room.status === 'waiting') return 'waiting'
  if (room.status === 'toss') return 'toss'
  if (room.status === 'drafting') return 'draft'
  if (room.status === 'completed') return 'final'
  return 'landing'
}

/**
 * Checks if a player is eligible for a given member based on room mode and
 * historical franchise appearances (player_franchises).
 */
export function hasVerifiedPlayerEligibility(player) {
  if (!player) return false
  const sources = player.eligibility_sources
  const sourceKeys = ['nationality', 'ipl_appearances', 'is_overseas', 'is_wicketkeeper']
  return Boolean(
    player.eligibility_metadata_supported &&
      typeof player.nationality === 'string' &&
      player.nationality.trim() &&
      Number.isInteger(player.ipl_appearances) &&
      player.ipl_appearances >= 15 &&
      typeof player.is_overseas === 'boolean' &&
      player.overseas_classification_status === 'verified' &&
      typeof player.overseas_classification_source_url === 'string' &&
      player.overseas_classification_source_url.startsWith('https://') &&
      typeof player.overseas_classification_evidence === 'string' &&
      player.overseas_classification_evidence.trim() &&
      typeof player.is_wicketkeeper === 'boolean' &&
      player.eligibility_verified_at &&
      sources &&
      typeof sources === 'object' &&
      sourceKeys.every((key) => typeof sources[key] === 'string' && sources[key].trim())
  )
}

export function isPlayerEligibleForMember(player, member) {
  if (!player || !state.room) return false
  if (!hasVerifiedPlayerEligibility(player)) return false
  if (state.room.mode === 'all_teams') return true
  if (!member?.franchise_id) return false
  return player.franchiseSet.has(member.franchise_id)
}

export function getDraftProgress() {
  const regularCount = state.selections.filter((s) => s.selection_type === 'regular').length
  const impactCount = state.selections.filter((s) => s.selection_type === 'impact').length
  const totalCount = regularCount + impactCount
  const isImpact = state.room?.phase === 'impact'
  const isCompleted = state.room?.status === 'completed'
  return {
    regularCount,
    regularMax: 22,
    impactCount,
    impactMax: 2,
    totalCount,
    totalMax: 24,
    isImpact,
    isCompleted,
    percent: Math.min(100, Math.round((totalCount / 24) * 100)),
  }
}
