import { drawFranchiseShieldOnCanvas, getFranchiseMeta } from '../data/franchises.js'
import { getPlayerAttributeBadges, getRegularLineupInBattingOrder } from './battingOrder.js'
import { getAvatarColors, getInitials } from './dom.js'

/**
 * Generates a high-resolution PNG poster directly on an HTML5 Canvas 2D surface.
 * Uses ONLY actual database-backed team names, franchises, owners, regular players,
 * and Impact Players.
 *
 * Supported formats:
 * - 'landscape': 1920 × 1080 (16:9 desktop poster)
 * - 'portrait':  1080 × 1920 (9:16 mobile story/share poster)
 */
export async function generateMatchupPoster({ room, seat1, seat2, roster1, roster2, refData, orientation = 'landscape' }) {
  // Wait briefly for web fonts so typography matches the live UI
  if (document.fonts?.ready) {
    await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 1200))])
  }

  const isPortrait = orientation === 'portrait'
  const W = isPortrait ? 1080 : 1920
  const H = isPortrait ? 1920 : 1080

  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')

  const f1 = seat1?.franchise_id ? refData.franchiseById[seat1.franchise_id] : null
  const f2 = seat2?.franchise_id ? refData.franchiseById[seat2.franchise_id] : null
  const m1 = getFranchiseMeta(seat1?.franchise_id)
  const m2 = getFranchiseMeta(seat2?.franchise_id)

  // Preload any genuine image_urls (only if DB provides them) with safe CORS fallback
  const imgCache = new Map()
  const allSels = [...(roster1?.regular || []), roster1?.impact, ...(roster2?.regular || []), roster2?.impact].filter(Boolean)
  const urlsToLoad = allSels
    .map((s) => refData.playerById[s.player_id]?.image_url)
    .filter(Boolean)
  await Promise.all(
    [...new Set(urlsToLoad)].map(
      (url) =>
        new Promise((resolve) => {
          const img = new Image()
          img.crossOrigin = 'anonymous'
          const timer = setTimeout(resolve, 2500)
          img.onload = () => {
            clearTimeout(timer)
            imgCache.set(url, img)
            resolve()
          }
          img.onerror = () => {
            clearTimeout(timer)
            resolve()
          }
          img.src = url
        })
    )
  )

  // ── 1. Stadium Background ──
  drawStadiumBackdrop(ctx, W, H, m1.primary, m2.primary)

  // ── 2. Outer Broadcast Frame ──
  ctx.save()
  ctx.strokeStyle = 'rgba(244, 189, 80, 0.24)'
  ctx.lineWidth = 2
  roundRect(ctx, 26, 26, W - 52, H - 52, 24)
  ctx.stroke()
  ctx.restore()

  // ── 3. Header Brand Bar ──
  const modeLabel = room?.mode === 'team_vs_team' ? 'TEAM VS TEAM DRAFT' : 'ALL TEAMS VS ALL TEAMS'
  const headerY = isPortrait ? 88 : 74

  // Small gold eyebrow badge
  ctx.save()
  const badgeText = `${modeLabel}  •  ROOM ${room?.room_code || ''}`
  ctx.font = `700 ${isPortrait ? 18 : 16}px "JetBrains Mono", monospace`
  const bw = ctx.measureText(badgeText).width + 40
  ctx.fillStyle = 'rgba(244, 189, 80, 0.14)'
  ctx.strokeStyle = 'rgba(244, 189, 80, 0.45)'
  ctx.lineWidth = 1.5
  roundRect(ctx, W / 2 - bw / 2, headerY - 36, bw, 32, 16)
  ctx.fill()
  ctx.stroke()
  ctx.fillStyle = '#F4BD50'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(badgeText, W / 2, headerY - 20)
  ctx.restore()

  // Title
  ctx.save()
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = '#F3F6FC'
  ctx.font = `800 ${isPortrait ? 66 : 58}px "Barlow Condensed", "Segoe UI", sans-serif`
  ctx.fillText('IPL DRAFT ARENA', W / 2, headerY + (isPortrait ? 38 : 30))
  ctx.restore()

  // ── 4. Team Panels ──
  if (isPortrait) {
    const padX = 52
    const panelW = W - padX * 2
    const panelH = 770
    const topY1 = 195
    const topY2 = topY1 + panelH + 66

    drawTeamPanel({
      ctx,
      x: padX,
      y: topY1,
      w: panelW,
      h: panelH,
      member: seat1,
      franchise: f1,
      meta: m1,
      roster: roster1,
      refData,
      imgCache,
      portrait: true,
    })

    // VS Pill between stacked panels
    drawVsEmblem(ctx, W / 2, topY1 + panelH + 33, 56)

    drawTeamPanel({
      ctx,
      x: padX,
      y: topY2,
      w: panelW,
      h: panelH,
      member: seat2,
      franchise: f2,
      meta: m2,
      roster: roster2,
      refData,
      imgCache,
      portrait: true,
    })
  } else {
    const padX = 64
    const gap = 88
    const panelW = (W - padX * 2 - gap) / 2
    const panelY = 160
    const panelH = H - panelY - 82

    drawTeamPanel({
      ctx,
      x: padX,
      y: panelY,
      w: panelW,
      h: panelH,
      member: seat1,
      franchise: f1,
      meta: m1,
      roster: roster1,
      refData,
      imgCache,
      portrait: false,
    })

    // Center VS badge & vertical divider
    const cx = W / 2
    const gradLine = ctx.createLinearGradient(cx, panelY + 40, cx, panelY + panelH - 40)
    gradLine.addColorStop(0, 'rgba(244, 189, 80, 0)')
    gradLine.addColorStop(0.5, 'rgba(244, 189, 80, 0.45)')
    gradLine.addColorStop(1, 'rgba(244, 189, 80, 0)')
    ctx.strokeStyle = gradLine
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.moveTo(cx, panelY + 30)
    ctx.lineTo(cx, panelY + panelH - 30)
    ctx.stroke()

    drawVsEmblem(ctx, cx, panelY + panelH / 2, 74)

    drawTeamPanel({
      ctx,
      x: padX + panelW + gap,
      y: panelY,
      w: panelW,
      h: panelH,
      member: seat2,
      franchise: f2,
      meta: m2,
      roster: roster2,
      refData,
      imgCache,
      portrait: false,
    })
  }

  // ── 5. Footer Watermark ──
  ctx.save()
  ctx.fillStyle = 'rgba(243, 246, 252, 0.55)'
  ctx.font = `500 ${isPortrait ? 18 : 15}px "Inter", "Segoe UI", sans-serif`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText('11 Regular Players  +  1 Impact Player  •  Generated by IPL Draft Arena', W / 2, H - 52)
  ctx.restore()

  return canvas.toDataURL('image/png')
}

function drawStadiumBackdrop(ctx, W, H, cLeft, cRight) {
  ctx.fillStyle = '#080D1B'
  ctx.fillRect(0, 0, W, H)

  // Subtle left/right team floodlight glows
  const g1 = ctx.createRadialGradient(W * 0.14, H * 0.12, 0, W * 0.14, H * 0.12, W * 0.52)
  g1.addColorStop(0, hexWithAlpha(cLeft, 0.24))
  g1.addColorStop(0.55, 'rgba(52, 120, 246, 0.08)')
  g1.addColorStop(1, 'rgba(8, 13, 27, 0)')
  ctx.fillStyle = g1
  ctx.fillRect(0, 0, W, H)

  const g2 = ctx.createRadialGradient(W * 0.86, H * 0.12, 0, W * 0.86, H * 0.12, W * 0.52)
  g2.addColorStop(0, hexWithAlpha(cRight, 0.24))
  g2.addColorStop(0.55, 'rgba(134, 87, 232, 0.09)')
  g2.addColorStop(1, 'rgba(8, 13, 27, 0)')
  ctx.fillStyle = g2
  ctx.fillRect(0, 0, W, H)

  // Championship gold center aura
  const gGold = ctx.createRadialGradient(W * 0.5, H * 0.06, 0, W * 0.5, H * 0.06, W * 0.34)
  gGold.addColorStop(0, 'rgba(244, 189, 80, 0.14)')
  gGold.addColorStop(1, 'rgba(8, 13, 27, 0)')
  ctx.fillStyle = gGold
  ctx.fillRect(0, 0, W, H)

  // Subtle diagonal stadium pitch lines
  ctx.save()
  ctx.strokeStyle = 'rgba(243, 246, 252, 0.03)'
  ctx.lineWidth = 1.5
  for (let i = -H; i < W + H; i += 72) {
    ctx.beginPath()
    ctx.moveTo(i, 0)
    ctx.lineTo(i - H * 0.35, H)
    ctx.stroke()
  }
  ctx.restore()
}

function drawVsEmblem(ctx, cx, cy, size) {
  ctx.save()
  ctx.beginPath()
  ctx.arc(cx, cy, size / 2, 0, Math.PI * 2)
  ctx.fillStyle = '#0B1325'
  ctx.fill()
  ctx.lineWidth = 2.5
  ctx.strokeStyle = '#F4BD50'
  ctx.stroke()

  ctx.fillStyle = '#F4BD50'
  ctx.font = `800 ${Math.round(size * 0.42)}px "Barlow Condensed", sans-serif`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText('VS', cx, cy + 2)
  ctx.restore()
}

function drawTeamPanel({ ctx, x, y, w, h, member, franchise, meta, roster, refData, imgCache, portrait }) {
  // Panel surface
  ctx.save()
  roundRect(ctx, x, y, w, h, 24)
  ctx.fillStyle = 'rgba(17, 26, 46, 0.90)'
  ctx.fill()
  ctx.lineWidth = 2
  ctx.strokeStyle = hexWithAlpha(meta.primary, 0.55)
  ctx.stroke()

  // Clip inside panel for header wash
  ctx.clip()
  const hdrH = portrait ? 116 : 122
  const hdrGrad = ctx.createLinearGradient(x, y, x + w, y + hdrH)
  hdrGrad.addColorStop(0, hexWithAlpha(meta.primary, 0.28))
  hdrGrad.addColorStop(1, 'rgba(17, 26, 46, 0.1)')
  ctx.fillStyle = hdrGrad
  ctx.fillRect(x, y, w, hdrH)

  // Top accent bar
  ctx.fillStyle = meta.primary
  ctx.fillRect(x, y, w, 6)
  ctx.restore()

  // Franchise Shield
  const shieldSize = portrait ? 72 : 76
  drawFranchiseShieldOnCanvas(
    ctx,
    x + 30 + shieldSize / 2,
    y + (portrait ? 60 : 64),
    shieldSize,
    franchise?.id || 'ALL',
    franchise?.short_name || 'ALL'
  )

  // Team Name & Owner
  const titleX = x + 30 + shieldSize + 20
  const maxTitleW = w - (titleX - x) - 24
  ctx.save()
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'

  ctx.fillStyle = '#F3F6FC'
  ctx.font = `800 ${portrait ? 34 : 33}px "Barlow Condensed", "Segoe UI", sans-serif`
  ctx.fillText(truncateText(ctx, (franchise?.name || 'All-Time IPL XI').toUpperCase(), maxTitleW), titleX, y + 46)

  ctx.fillStyle = 'rgba(243, 246, 252, 0.78)'
  ctx.font = `600 ${portrait ? 20 : 18}px "Inter", "Segoe UI", sans-serif`
  ctx.fillText(truncateText(ctx, `Manager: ${member?.display_name || 'Player'}`, maxTitleW), titleX, y + 80)

  ctx.fillStyle = '#F4BD50'
  ctx.font = `700 ${portrait ? 13 : 12}px "JetBrains Mono", monospace`
  ctx.fillText('11 REGULAR  +  1 IMPACT', x + w - 28 - ctx.measureText('11 REGULAR  +  1 IMPACT').width, y + 26)
  ctx.restore()

  // Divider below header
  const listTop = y + (portrait ? 126 : 134)
  ctx.strokeStyle = 'rgba(243, 246, 252, 0.1)'
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(x + 24, listTop - 6)
  ctx.lineTo(x + w - 24, listTop - 6)
  ctx.stroke()

  // Regular XI Grid ordered strictly by CUSTOM BATTING POSITION (1–11),
  // NOT draft selection order! Unassigned legacy rows appear after positioned rows.
  const orderedRegular = getRegularLineupInBattingOrder(roster?.regular || [])
  const impactH = portrait ? 104 : 96
  const availH = h - (listTop - y) - impactH - 36
  const cols = 2
  const rows = 6
  const gapX = 16
  const gapY = 12
  const cellW = (w - 48 - gapX) / cols
  const cellH = Math.floor((availH - gapY * (rows - 1)) / rows)

  for (let i = 0; i < 11; i++) {
    const entry = orderedRegular[i]
    const sel = entry?.sel || null
    const batPos = entry?.pos ?? i + 1
    const player = sel ? refData.playerById[sel.player_id] : null
    const col = i < 6 ? 0 : 1
    const row = i < 6 ? i : i - 6
    const cx = x + 24 + col * (cellW + gapX)
    const cy = listTop + 8 + row * (cellH + gapY)

    ctx.save()
    roundRect(ctx, cx, cy, cellW, cellH, 12)
    ctx.fillStyle = 'rgba(8, 13, 27, 0.62)'
    ctx.fill()
    ctx.strokeStyle = 'rgba(243, 246, 252, 0.08)'
    ctx.lineWidth = 1
    ctx.stroke()

    // Batting position number chip (e.g. #1..#11)
    ctx.fillStyle = hexWithAlpha(meta.primary, 0.24)
    roundRect(ctx, cx + 10, cy + cellH / 2 - 14, 34, 28, 8)
    ctx.fill()
    ctx.fillStyle = '#F3F6FC'
    ctx.font = `700 13px "JetBrains Mono", monospace`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(entry?.pos ? `N${batPos}` : '--', cx + 27, cy + cellH / 2)

    // Avatar
    const avSize = Math.min(cellH - 18, 42)
    drawCanvasAvatar(ctx, cx + 56 + avSize / 2, cy + cellH / 2, avSize, player, imgCache, meta.primary)

    // Name
    const nameX = cx + 66 + avSize
    const maxNameW = cellW - (nameX - cx) - 14
    ctx.fillStyle = '#F3F6FC'
    ctx.font = `600 ${portrait ? 20 : 19}px "Inter", "Segoe UI", sans-serif`
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    ctx.fillText(truncateText(ctx, player?.full_name || '—', maxNameW), nameX, cy + cellH / 2 - 6)

    // Separate draft pick order + real DB role/WK/OS flags if available
    const attrLabels = getPlayerAttributeBadges(player).map((b) => b.label).join(' · ')
    const subMeta = [
      entry?.pos ? `BAT NO.${batPos}` : 'UNASSIGNED',
      sel?.pick_order ? `PICK #${sel.pick_order}` : '',
      attrLabels,
    ].filter(Boolean).join('  •  ')
    ctx.fillStyle = 'rgba(243, 246, 252, 0.48)'
    ctx.font = `600 10.5px "JetBrains Mono", monospace`
    ctx.fillText(truncateText(ctx, subMeta, maxNameW), nameX, cy + cellH / 2 + 15)
    ctx.restore()
  }

  // Slot 12 position hint (empty visual balance in 2nd column row 6)
  const balX = x + 24 + (cellW + gapX)
  const balY = listTop + 8 + 5 * (cellH + gapY)
  ctx.save()
  roundRect(ctx, balX, balY, cellW, cellH, 12)
  ctx.fillStyle = 'rgba(244, 189, 80, 0.06)'
  ctx.fill()
  ctx.setLineDash([5, 5])
  ctx.strokeStyle = 'rgba(244, 189, 80, 0.3)'
  ctx.lineWidth = 1.2
  ctx.stroke()
  ctx.setLineDash([])
  ctx.fillStyle = 'rgba(244, 189, 80, 0.85)'
  ctx.font = `700 12.5px "JetBrains Mono", monospace`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText('CUSTOM BATTING ORDER (1–11)', balX + cellW / 2, balY + cellH / 2)
  ctx.restore()

  // ── Impact Player Showcase Bar ──
  const impSel = roster?.impact
  const impPlayer = impSel ? refData.playerById[impSel.player_id] : null
  const impPos = Number.isInteger(Number(impSel?.batting_position)) && Number(impSel?.batting_position) >= 1 ? Number(impSel.batting_position) : null
  const impY = y + h - impactH - 20
  const impX = x + 24
  const impW = w - 48

  ctx.save()
  const impGrad = ctx.createLinearGradient(impX, impY, impX + impW, impY + impactH)
  impGrad.addColorStop(0, 'rgba(244, 189, 80, 0.22)')
  impGrad.addColorStop(0.5, 'rgba(134, 87, 232, 0.16)')
  impGrad.addColorStop(1, 'rgba(244, 189, 80, 0.10)')
  roundRect(ctx, impX, impY, impW, impactH, 16)
  ctx.fillStyle = impGrad
  ctx.fill()
  ctx.strokeStyle = '#F4BD50'
  ctx.lineWidth = 2
  ctx.stroke()

  drawCanvasAvatar(ctx, impX + 48, impY + impactH / 2, 58, impPlayer, imgCache, '#F4BD50')

  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = '#F4BD50'
  ctx.font = `700 ${portrait ? 13.5 : 12.5}px "JetBrains Mono", monospace`
  ctx.fillText(
    impPos ? `★  IMPACT PLAYER  •  PLANNED NO. ${impPos}` : '★  IMPACT PLAYER  •  SEPARATE SLOT',
    impX + 94,
    impY + impactH / 2 - 18
  )

  ctx.fillStyle = '#F3F6FC'
  ctx.font = `800 ${portrait ? 31 : 29}px "Barlow Condensed", "Segoe UI", sans-serif`
  ctx.fillText(truncateText(ctx, impPlayer?.full_name || 'Not selected', impW - 180), impX + 94, impY + impactH / 2 + 12)

  ctx.fillStyle = 'rgba(243, 246, 252, 0.55)'
  ctx.font = `700 13px "JetBrains Mono", monospace`
  ctx.textAlign = 'right'
  ctx.fillText(impSel?.pick_order ? `PICK #${impSel.pick_order}` : '12 / 12', impX + impW - 24, impY + impactH / 2)
  ctx.restore()
}

function drawCanvasAvatar(ctx, cx, cy, size, player, imgCache, accent) {
  const r = size / 2
  const url = player?.image_url
  const img = url ? imgCache.get(url) : null
  const [c1] = getAvatarColors(player?.id || player?.full_name)

  ctx.save()
  ctx.beginPath()
  ctx.arc(cx, cy, r, 0, Math.PI * 2)
  ctx.closePath()
  ctx.fillStyle = c1
  ctx.fill()
  ctx.lineWidth = 2
  ctx.strokeStyle = hexWithAlpha(accent, 0.85)
  ctx.stroke()

  if (img) {
    ctx.clip()
    ctx.drawImage(img, cx - r, cy - r, size, size)
  } else {
    ctx.fillStyle = '#F3F6FC'
    ctx.font = `800 ${Math.round(size * 0.36)}px "Barlow Condensed", sans-serif`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(getInitials(player?.full_name || '?'), cx, cy + 1)
  }
  ctx.restore()
}

function roundRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + radius, y)
  ctx.arcTo(x + w, y, x + w, y + h, radius)
  ctx.arcTo(x + w, y + h, x, y + h, radius)
  ctx.arcTo(x, y + h, x, y, radius)
  ctx.arcTo(x, y, x + w, y, radius)
  ctx.closePath()
}

function truncateText(ctx, text, maxWidth) {
  const str = String(text || '')
  if (ctx.measureText(str).width <= maxWidth) return str
  let out = str
  while (out.length > 1 && ctx.measureText(`${out}…`).width > maxWidth) {
    out = out.slice(0, -1)
  }
  return `${out}…`
}

function hexWithAlpha(hex, alpha) {
  const clean = String(hex || '#3478F6').replace('#', '')
  if (clean.length !== 6) return `rgba(52, 120, 246, ${alpha})`
  const r = parseInt(clean.slice(0, 2), 16)
  const g = parseInt(clean.slice(2, 4), 16)
  const b = parseInt(clean.slice(4, 6), 16)
  return `rgba(${r}, ${g}, ${b}, ${alpha})`
}
