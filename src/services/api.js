import { hasSupabaseClientConfig, supabase } from './supabase.js'
import { normalizeSearchText } from '../utils/dom.js'

const REFERENCE_CACHE_TTL_MS = 15 * 60 * 1000
const CONFIGURATION_ERROR =
  'Supabase client configuration is missing. Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in the hosting environment.'

let referenceCache = null
let referencePromise = null

/**
 * Ensures there is a valid Supabase Auth session (using anonymous auth).
 * Never stores or leaks any service-role credentials.
 */
export async function ensureSession() {
  if (!hasSupabaseClientConfig()) throw new Error(CONFIGURATION_ERROR)
  const { data: existing, error: sessionError } = await supabase.auth.getSession()
  if (sessionError) throw new Error(humanizeError(sessionError))
  if (existing?.session?.user) return existing.session

  const { data, error } = await supabase.auth.signInAnonymously()
  if (error) throw new Error(humanizeError(error))
  if (!data?.session?.user) {
    throw new Error('Could not establish an anonymous player session. Please try again.')
  }
  return data.session
}

export function getCurrentUserId(session) {
  return session?.user?.id || null
}

let battingOrderSupported = null // null = unknown, true = migrated, false = missing column/RPC

export function isBattingOrderSupported() {
  return battingOrderSupported
}

/**
 * Fetches and caches the static reference catalog ONCE:
 * - 10 franchises
 * - 389 players (including optional role/batting_style/bowling_style if present)
 * - 918 historical player_franchises relationships
 * Eliminates repeated DB downloads during live debounced search!
 */
export async function loadReferenceData(force = false) {
  if (!hasSupabaseClientConfig()) throw new Error(CONFIGURATION_ERROR)
  if (!force && referenceCache && Date.now() - referenceCache.loadedAt < REFERENCE_CACHE_TTL_MS) {
    return referenceCache
  }
  if (!force && referencePromise) return referencePromise

  referencePromise = (async () => {
    const [franchisesRes, playersRes, metadataRes, relsRes] = await Promise.all([
      supabase.from('franchises').select('id, name, short_name, logo_url').order('name'),
      supabase
        .from('players')
        .select('id, full_name, image_url, role, batting_style, bowling_style')
        .order('full_name', { ascending: true })
        .range(0, 999),
      supabase
        .from('players')
      .select('id, nationality, ipl_appearances, is_overseas, is_overseas_season, overseas_classification_status, overseas_classification_source_url, overseas_classification_evidence, is_wicketkeeper, eligibility_sources, eligibility_confidence, eligibility_verified_at')
        .range(0, 999),
      supabase
        .from('player_franchises')
        .select('player_id, franchise_id')
        .range(0, 2999),
    ])

    if (franchisesRes.error) throw new Error(humanizeError(franchisesRes.error))
    if (playersRes.error) throw new Error(humanizeError(playersRes.error))
    if (relsRes.error) throw new Error(humanizeError(relsRes.error))
    const metadataSupported = !metadataRes.error
    if (
      metadataRes.error &&
      !/column .* does not exist|could not find the .* column|schema cache/i.test(metadataRes.error.message || '')
    ) {
      throw new Error(humanizeError(metadataRes.error))
    }
    const eligibilityById = new Map((metadataRes.data || []).map((row) => [row.id, row]))

    const franchises = franchisesRes.data || []
    const franchiseById = Object.fromEntries(franchises.map((f) => [f.id, f]))

    const playerFranchises = new Map()
    const franchisePlayers = new Map()
    for (const rel of relsRes.data || []) {
      if (!playerFranchises.has(rel.player_id)) playerFranchises.set(rel.player_id, [])
      playerFranchises.get(rel.player_id).push(rel.franchise_id)

      if (!franchisePlayers.has(rel.franchise_id)) franchisePlayers.set(rel.franchise_id, new Set())
      franchisePlayers.get(rel.franchise_id).add(rel.player_id)
    }

    const players = (playersRes.data || []).map((p) => {
      const fids = [...new Set(playerFranchises.get(p.id) || [])].sort()
      const roleStr = p.role ? String(p.role) : null
      const eligibility = eligibilityById.get(p.id) || {}
      return {
        id: p.id,
        full_name: p.full_name,
        image_url: p.image_url || null,
        role: roleStr,
        batting_style: p.batting_style || null,
        bowling_style: p.bowling_style || null,
        nationality: eligibility.nationality || null,
        ipl_appearances: Number.isInteger(eligibility.ipl_appearances) ? eligibility.ipl_appearances : null,
        is_wicketkeeper: typeof eligibility.is_wicketkeeper === 'boolean' ? eligibility.is_wicketkeeper : null,
        is_overseas: typeof eligibility.is_overseas === 'boolean' ? eligibility.is_overseas : null,
        is_overseas_season: Number.isInteger(eligibility.is_overseas_season) ? eligibility.is_overseas_season : null,
        overseas_classification_status: eligibility.overseas_classification_status || null,
        overseas_classification_source_url: eligibility.overseas_classification_source_url || null,
        overseas_classification_evidence: eligibility.overseas_classification_evidence || null,
        eligibility_sources: eligibility.eligibility_sources || null,
        eligibility_confidence: eligibility.eligibility_confidence || null,
        eligibility_verified_at: eligibility.eligibility_verified_at || null,
        eligibility_metadata_supported: metadataSupported,
        franchises: fids,
        franchiseSet: new Set(fids),
        searchKey: normalizeSearchText(p.full_name),
      }
    })

    const playerById = Object.fromEntries(players.map((p) => [p.id, p]))

    // Pre-compute eligible counts for franchise cards
    const franchiseCounts = {}
    for (const f of franchises) {
      franchiseCounts[f.id] = franchisePlayers.get(f.id)?.size || 0
    }

    referenceCache = {
      franchises,
      franchiseById,
      franchiseCounts,
      players,
      playerById,
      eligibilityMetadataSupported: metadataSupported,
      loadedAt: Date.now(),
    }
    referencePromise = null
    return referenceCache
  })().catch((err) => {
    referencePromise = null
    throw err
  })

  return referencePromise
}

/**
 * Fetches full state for a specific room (room + members + selections).
 */
export async function fetchRoomSnapshot(roomId) {
  const [roomRes, membersRes] = await Promise.all([
    supabase
      .from('rooms')
      .select(
        'id, room_code, mode, status, phase, host_user_id, toss_choice, toss_result, first_picker_user_id, current_turn_user_id, created_at, updated_at'
      )
      .eq('id', roomId)
      .maybeSingle(),
    supabase
      .from('room_members')
      .select('id, room_id, user_id, seat, display_name, franchise_id, joined_at')
      .eq('room_id', roomId)
      .order('seat', { ascending: true }),
  ])

  let selectionsRes = await supabase
    .from('team_selections')
    .select('id, room_id, user_id, player_id, selection_type, pick_number, pick_order, batting_position, created_at')
    .eq('room_id', roomId)
    .order('pick_order', { ascending: true })

  if (selectionsRes.error && /batting_position.*does not exist/i.test(selectionsRes.error.message || '')) {
    battingOrderSupported = false
    selectionsRes = await supabase
      .from('team_selections')
      .select('id, room_id, user_id, player_id, selection_type, pick_number, pick_order, created_at')
      .eq('room_id', roomId)
      .order('pick_order', { ascending: true })
  } else if (!selectionsRes.error) {
    battingOrderSupported = true
  }

  if (roomRes.error) throw new Error(humanizeError(roomRes.error))
  if (membersRes.error) throw new Error(humanizeError(membersRes.error))
  if (selectionsRes.error) throw new Error(humanizeError(selectionsRes.error))

  if (!roomRes.data) return null

  return {
    room: roomRes.data,
    members: membersRes.data || [],
    selections: selectionsRes.data || [],
    battingOrderSupported: battingOrderSupported !== false,
  }
}

/**
 * Looks up the current authenticated user's most recent room memberships.
 * Used to detect active rooms and restore refreshes seamlessly without re-calling join_draft_room.
 */
export async function fetchUserRooms(userId) {
  const { data: memberships, error: mErr } = await supabase
    .from('room_members')
    .select('room_id, seat, display_name, franchise_id, joined_at')
    .eq('user_id', userId)
    .order('joined_at', { ascending: false })
    .limit(10)

  if (mErr) throw new Error(humanizeError(mErr))
  if (!memberships?.length) return []

  const roomIds = memberships.map((m) => m.room_id)
  const { data: rooms, error: rErr } = await supabase
    .from('rooms')
    .select('id, room_code, mode, status, phase, host_user_id, current_turn_user_id, created_at, updated_at')
    .in('id', roomIds)
    .order('updated_at', { ascending: false })

  if (rErr) throw new Error(humanizeError(rErr))
  return rooms || []
}

/**
 * Attempts to locate a room the user is ALREADY a member of by room code.
 */
export async function findMyRoomByCode(roomCode) {
  const normalized = String(roomCode || '').trim().toUpperCase()
  if (!normalized) return null

  const { data, error } = await supabase
    .from('rooms')
    .select('id, room_code, status')
    .eq('room_code', normalized)
    .maybeSingle()

  if (error) return null
  return data || null
}

/**
 * RPC: create_draft_room(p_display_name, p_mode, p_franchise_id)
 * Returns: { room_id, room_code }
 */
export async function rpcCreateDraftRoom({ displayName, mode, franchiseId }) {
  const { data, error } = await supabase.rpc('create_draft_room', {
    p_display_name: displayName.trim(),
    p_mode: mode,
    p_franchise_id: mode === 'team_vs_team' ? franchiseId : null,
  })
  if (error) throw new Error(humanizeError(error))
  const row = Array.isArray(data) ? data[0] : data
  if (!row?.room_id) throw new Error('Room was created, but the server did not return a room ID.')
  return row
}

/**
 * RPC: join_draft_room(p_room_code, p_display_name, p_franchise_id)
 * Returns: room_id (string)
 */
export async function rpcJoinDraftRoom({ roomCode, displayName, franchiseId }) {
  const { data, error } = await supabase.rpc('join_draft_room', {
    p_room_code: String(roomCode || '').trim().toUpperCase(),
    p_display_name: displayName.trim(),
    p_franchise_id: franchiseId || null,
  })
  if (error) {
    const err = new Error(humanizeError(error))
    err.rawMessage = error.message || ''
    err.needsFranchise = /choose your franchise|select.*franchise|franchise.*required/i.test(err.rawMessage)
    throw err
  }
  const roomId = typeof data === 'string' ? data : data?.room_id || data?.[0]?.room_id
  if (!roomId) throw new Error('Could not join the room. Please check the room code and try again.')
  return roomId
}

/**
 * RPC: resolve_draft_toss_in_room(p_room_id, p_choice)
 * Returns: { result, first_picker_user_id }
 */
export async function rpcResolveToss(roomId, choice) {
  const { data, error } = await supabase.rpc('resolve_draft_toss_in_room', {
    p_room_id: roomId,
    p_choice: choice,
  })
  if (error) throw new Error(humanizeError(error))
  return data
}

/**
 * RPC: select_draft_player_with_position_in_room(p_room_id, p_player_id, p_batting_position, p_strategy)
 * Atomically selects the player AND assigns their batting position (1–11) on Supabase.
 */
export async function rpcSelectPlayerWithPosition({ roomId, playerId, battingPosition, strategy = 'shift' }) {
  const { data, error } = await supabase.rpc('select_draft_player_with_position_in_room', {
    p_room_id: roomId,
    p_player_id: playerId,
    p_batting_position: battingPosition ?? null,
    p_strategy: strategy,
  })
  if (error) {
    const err = new Error(humanizeError(error))
    err.migrationMissing = error.code === 'PGRST202' || /could not find the function/i.test(error.message || '')
    throw err
  }
  battingOrderSupported = true
  return data
}

/**
 * Read-only join preflight. The join RPC repeats all checks under a room lock.
 */
export async function rpcGetRoomJoinPreview(roomCode) {
  const { data, error } = await supabase.rpc('get_room_join_preview', {
    p_room_code: String(roomCode || '').trim().toUpperCase(),
  })
  if (error) throw new Error(humanizeError(error))
  return data
}

/**
 * RPC: move_batting_position(p_room_id, p_player_id, p_target_position, p_strategy)
 * Moves/inserts (with automatic shifting) or swaps a player on the caller's own team.
 */
export async function rpcMoveBattingPosition({ roomId, playerId, targetPosition, strategy = 'shift' }) {
  const { data, error } = await supabase.rpc('move_batting_position', {
    p_room_id: roomId,
    p_player_id: playerId,
    p_target_position: targetPosition,
    p_strategy: strategy,
  })
  if (error) {
    const err = new Error(humanizeError(error))
    err.migrationMissing = error.code === 'PGRST202' || /could not find the function/i.test(error.message || '')
    throw err
  }
  return data
}

/**
 * RPC: swap_batting_positions(p_room_id, p_player_a_id, p_player_b_id)
 */
export async function rpcSwapBattingPositions({ roomId, playerAId, playerBId }) {
  const { data, error } = await supabase.rpc('swap_batting_positions', {
    p_room_id: roomId,
    p_player_a_id: playerAId,
    p_player_b_id: playerBId,
  })
  if (error) throw new Error(humanizeError(error))
  return data
}

/**
 * RPC: set_impact_batting_position(p_room_id, p_batting_position)
 */
export async function rpcSetImpactBattingPosition({ roomId, battingPosition }) {
  const { data, error } = await supabase.rpc('set_impact_batting_position', {
    p_room_id: roomId,
    p_batting_position: battingPosition ?? null,
  })
  if (error) throw new Error(humanizeError(error))
  return data
}

/**
 * RPC: reorder_batting_order(p_room_id, p_order)
 * Atomically saves a full regular XI order (e.g. from drag-and-drop).
 */
export async function rpcReorderBattingOrder({ roomId, order }) {
  const { data, error } = await supabase.rpc('reorder_batting_order', {
    p_room_id: roomId,
    p_order: order,
  })
  if (error) throw new Error(humanizeError(error))
  return data
}

/**
 * RPC: undo_latest_draft_pick_in_room(p_room_id)
 * Returns: { undone, selection_type, impact_picks_made, regular_picks_remaining }
 */
export async function rpcUndoLatestPick(roomId) {
  const { data, error } = await supabase.rpc('undo_latest_draft_pick_in_room', {
    p_room_id: roomId,
  })
  if (error) throw new Error(humanizeError(error))
  return data
}

/**
 * Subscribes to live Supabase Realtime changes for a single draft room.
 * Returns an unsubscribe cleanup function.
 */
export function subscribeToRoom(roomId, { onChange, onStatus }) {
  const channel = supabase
    .channel(`room-live-${roomId}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'rooms', filter: `id=eq.${roomId}` },
      (payload) => onChange({ table: 'rooms', payload })
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'room_members', filter: `room_id=eq.${roomId}` },
      (payload) => onChange({ table: 'room_members', payload })
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'team_selections', filter: `room_id=eq.${roomId}` },
      (payload) => onChange({ table: 'team_selections', payload })
    )
    .subscribe((status) => {
      onStatus?.(status)
    })

  return () => {
    supabase.removeChannel(channel)
  }
}

/**
 * Converts PostgREST / PostgreSQL / network error messages into clear, user-friendly text.
 */
export function humanizeError(error) {
  const msg = String(error?.message || error || '').trim()
  if (!msg) return 'Something went wrong. Please try again.'

  if (/failed to fetch|networkerror|load failed/i.test(msg)) {
    return 'Network connection lost. Please check your internet and try again.'
  }
  if (/room code not found/i.test(msg)) {
    return 'Room code not found. Double-check the 6-character code and try again.'
  }
  if (/different franchise from the host/i.test(msg)) {
    return 'Choose a different IPL franchise from the host to join this Team vs Team room.'
  }
  if (/no longer waiting for a player/i.test(msg)) {
    return 'This room is already full or has moved past the lobby phase.'
  }
  if (/expired/i.test(msg)) {
    return 'This draft room has expired. Create a new room to play.'
  }
  if (/choose your franchise/i.test(msg)) {
    return 'This is a Team vs Team room — please choose your IPL franchise below to join.'
  }
  if (/not your turn/i.test(msg)) {
    return 'Wait for your turn before selecting a player.'
  }
  if (/has not represented your selected franchise/i.test(msg)) {
    return 'That player has never represented your selected franchise in IPL history.'
  }
  if (/already been selected|slot is occupied/i.test(msg)) {
    return 'That player has already been drafted in this room.'
  }
  if (/eligibility data is not verified/i.test(msg)) {
    return 'This player’s eligibility details are not verified yet.'
  }
  if (/at least 15 IPL appearances/i.test(msg)) {
    return 'This player does not meet the 15 IPL appearances minimum.'
  }
  if (/at most four overseas players/i.test(msg)) {
    return 'A team can include at most four overseas players, including its Impact Player.'
  }
  if (/must include at least one wicketkeeper/i.test(msg)) {
    return 'Your regular XI needs a wicketkeeper before it can be completed.'
  }
  if (/undo only your latest pick/i.test(msg)) {
    return 'You can only undo your own latest pick before your opponent selects.'
  }
  if (/only the host can call the toss/i.test(msg)) {
    return 'Only the room host can call the toss.'
  }
  if (/no room is ready for the toss/i.test(msg)) {
    return 'The toss has already been resolved or the opponent has not joined yet.'
  }
  if (/enter a display name/i.test(msg)) {
    return 'Please enter your display name.'
  }
  if (/invalid game mode/i.test(msg)) {
    return 'Please choose a valid game mode.'
  }
  if (/not in an active draft|no active draft found/i.test(msg)) {
    return 'This draft is no longer active.'
  }
  if (/could not find the function.*(get_room_join_preview|resolve_draft_toss_in_room|select_draft_player_with_position(_in_room)?|move_batting_position|swap_batting_positions|set_impact_batting_position|reorder_batting_order|undo_latest_draft_pick_in_room)/i.test(msg)) {
    return 'The room-scoped batting-order migration has not been applied in Supabase yet: 20261228053200_room_scoped_draft_and_batting_order.sql.'
  }
  if (/cannot insert at no\./i.test(msg) || /beyond no\. 11/i.test(msg)) {
    return msg
  }
  return msg
}
