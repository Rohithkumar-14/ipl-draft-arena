/**
 * Pure client-side helpers for computing custom batting-order slots (1–11),
 * live shift previews, overflow detection, and swap alternatives.
 *
 * IMPORTANT: Draft order (`pick_number` / `pick_order`) and batting position
 * (`batting_position`) are strictly separate concepts. Never substitute
 * `pick_number` as the batting position.
 */

export const BATTING_SLOTS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]

/**
 * Returns a Map<number, selection> of regular XI selections keyed by batting_position (1–11).
 * Any legacy rows with `batting_position == null` are returned separately in `unassigned`
 * so zero players are ever hidden or lost.
 */
export function buildBattingSlotMap(regularSelections = []) {
  const slotMap = new Map()
  const unassigned = []

  for (const sel of regularSelections) {
    const pos = Number(sel.batting_position)
    if (Number.isInteger(pos) && pos >= 1 && pos <= 11 && !slotMap.has(pos)) {
      slotMap.set(pos, sel)
    } else {
      unassigned.push(sel)
    }
  }

  return { slotMap, unassigned }
}

/**
 * Finds the first empty regular slot (1–11), or null if all 11 are occupied.
 */
export function getFirstEmptySlot(regularSelections = []) {
  const { slotMap } = buildBattingSlotMap(regularSelections)
  for (const n of BATTING_SLOTS) {
    if (!slotMap.has(n)) return n
  }
  return null
}

/**
 * Simulates inserting a NEW regular player at `targetPos` with strategy 'shift' or 'swap'
 * so the confirmation modal can show an exact preview before calling the backend RPC.
 *
 * Returns:
 * - ok: boolean
 * - reason: string | null (set when shift would overflow No. 11)
 * - shifted: Array<{ playerId, from, to }>
 * - displacedTo: number | null (for swap strategy)
 * - canSwapAlternative: boolean
 * - suggestedEmpty: number | null
 */
export function previewInsertAtPosition(regularSelections = [], targetPos, strategy = 'shift') {
  const pos = Number(targetPos)
  if (!Number.isInteger(pos) || pos < 1 || pos > 11) {
    return {
      ok: false,
      reason: 'Choose a batting position between No. 1 and No. 11.',
      shifted: [],
      displacedTo: null,
      canSwapAlternative: false,
      suggestedEmpty: getFirstEmptySlot(regularSelections),
    }
  }

  const { slotMap } = buildBattingSlotMap(regularSelections)
  const occupant = slotMap.get(pos)
  const suggestedEmpty = getFirstEmptySlot(regularSelections)

  // Empty slot: direct placement
  if (!occupant) {
    return {
      ok: true,
      reason: null,
      occupied: false,
      shifted: [],
      displacedTo: null,
      canSwapAlternative: false,
      suggestedEmpty,
    }
  }

  // Occupied slot with explicit SWAP strategy
  if (strategy === 'swap') {
    if (suggestedEmpty === null) {
      return {
        ok: false,
        reason: 'All 11 regular batting positions are already filled.',
        occupied: true,
        shifted: [],
        displacedTo: null,
        canSwapAlternative: false,
        suggestedEmpty: null,
      }
    }
    return {
      ok: true,
      reason: null,
      occupied: true,
      occupant,
      shifted: [{ playerId: occupant.player_id, from: pos, to: suggestedEmpty }],
      displacedTo: suggestedEmpty,
      canSwapAlternative: false,
      suggestedEmpty,
    }
  }

  // Occupied slot with automatic SHIFT strategy
  let blockEnd = pos
  while (blockEnd < 11 && slotMap.has(blockEnd + 1)) {
    blockEnd++
  }

  if (blockEnd === 11) {
    return {
      ok: false,
      reason: `Cannot shift into No. ${pos} because No. 11 is already occupied and shifting would push a player beyond No. 11.`,
      occupied: true,
      occupant,
      shifted: [],
      displacedTo: null,
      canSwapAlternative: suggestedEmpty !== null,
      suggestedEmpty,
    }
  }

  const shifted = []
  for (let p = pos; p <= blockEnd; p++) {
    const sel = slotMap.get(p)
    if (sel) shifted.push({ playerId: sel.player_id, from: p, to: p + 1 })
  }

  return {
    ok: true,
    reason: null,
    occupied: true,
    occupant,
    shifted,
    displacedTo: null,
    canSwapAlternative: suggestedEmpty !== null,
    suggestedEmpty,
  }
}

/**
 * Returns regular XI ordered strictly by batting_position (1–11).
 * Unassigned legacy rows (if any) are appended at the end so they remain visible.
 */
export function getRegularLineupInBattingOrder(regularSelections = []) {
  const { slotMap, unassigned } = buildBattingSlotMap(regularSelections)
  const ordered = []
  for (const pos of BATTING_SLOTS) {
    const sel = slotMap.get(pos)
    if (sel) ordered.push({ pos, sel })
  }
  for (const sel of unassigned) {
    ordered.push({ pos: null, sel })
  }
  return ordered
}

/**
 * Returns compact role/status tags ONLY when backed by real database fields.
 * Never fabricates roles, overseas flags, or wicketkeeper flags.
 */
export function getPlayerAttributeBadges(player) {
  if (!player) return []
  const badges = []
  if (player.role) {
    badges.push({ label: String(player.role).toUpperCase(), kind: 'role' })
  }
  if (player.is_wicketkeeper === true) {
    badges.push({ label: 'WK', kind: 'wk' })
  }
  if (player.is_overseas === true) {
    badges.push({ label: 'OS', kind: 'os' })
  }
  return badges
}
