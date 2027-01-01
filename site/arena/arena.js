'use strict'

const THEME_KEY = 'gugu.site.appearance.v3'
const PALETTE = ['#175a4d', '#c43c35', '#2a6f97', '#b56b1d']
const PALETTE_DARK = ['#a1d4b6', '#f0766e', '#7cc0e8', '#e5b54f']

const state = {
  data: null,
  track: 'futures',
  futMode: 'all',
  futBoard: 'settled',
  futSort: 'score',
  futQuery: '',
  futRange: 0,
  futSelected: new Set(),
  facPrivacy: 'all',
  facSort: 'points',
  facQuery: '',
  facRange: 0,
  facSelected: new Set(),
  drawerEntry: null,
  drawerTab: 'positions',
}

/* ---------- Theme Sync ---------- */
const themeSelect = document.querySelector('.theme-picker select')
function applyTheme(value) {
  const next = ['light', 'dark'].includes(value) ? value : 'auto'
  if (themeSelect) themeSelect.value = next
  if (next === 'auto') delete document.documentElement.dataset.theme
  else document.documentElement.dataset.theme = next
  if (state.data) {
    renderFuturesTable()
    renderFactorTable()
  }
}
try { applyTheme(localStorage.getItem(THEME_KEY)) } catch { applyTheme('auto') }
themeSelect?.addEventListener('change', () => {
  applyTheme(themeSelect.value)
  try { localStorage.setItem(THEME_KEY, themeSelect.value) } catch { /* ignore */ }
})

function isDarkMode() {
  const attr = document.documentElement.dataset.theme
  if (attr === 'dark') return true
  if (attr === 'light') return false
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches
}

/* ---------- Formatting & Safety ---------- */
function esc(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

function fmtSignedPct(n, digits = 2, withArrow = false) {
  const v = Number(n)
  if (!Number.isFinite(v)) return '--'
  const arrow = withArrow ? (v > 0.0001 ? '↗ ' : v < -0.0001 ? '↘ ' : '') : ''
  const sign = v > 0 ? '+' : ''
  return `${arrow}${sign}${v.toFixed(digits)}%`
}

function fmtNum(n, digits = 2) {
  const v = Number(n)
  if (!Number.isFinite(v)) return '--'
  return v.toFixed(digits)
}

function fmtInt(n) {
  const v = Number(n)
  if (!Number.isFinite(v)) return '--'
  return Math.round(v).toLocaleString('zh-CN')
}

function fmtMoney(n) {
  const v = Number(n)
  if (!Number.isFinite(v)) return '--'
  return v.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

function valClass(n) {
  const v = Number(n)
  if (!Number.isFinite(v) || Math.abs(v) < 1e-9) return 'val-flat'
  return v > 0 ? 'val-up' : 'val-down'
}

let toastTimer = null
function showToast(msg) {
  const el = document.getElementById('arena-toast')
  if (!el) return
  el.textContent = msg
  el.hidden = false
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => { el.hidden = true }, 2400)
}

async function copyText(text, label = '已复制到剪贴板') {
  try {
    await navigator.clipboard.writeText(text)
    showToast(label)
  } catch {
    const area = document.createElement('textarea')
    area.value = text
    area.style.position = 'fixed'
    area.style.opacity = '0'
    document.body.appendChild(area)
    area.select()
    document.execCommand('copy')
    area.remove()
    showToast(label)
  }
}

/* ---------- Inline Row Sparkline SVG (Coinbase Explore inspired) ---------- */
function renderSparklineSvg(points, positive) {
  const pts = Array.isArray(points) ? points.slice(-60) : []
  if (pts.length < 2) return '<span class="cell-sub">--</span>'
  const vals = pts.map((p) => Number(p.nav)).filter(Number.isFinite)
  if (vals.length < 2) return '<span class="cell-sub">--</span>'
  const minV = Math.min(...vals)
  const maxV = Math.max(...vals)
  const span = maxV - minV || 0.02
  const W = 96
  const H = 28
  const padY = 3
  const stroke = positive ? 'var(--up)' : 'var(--down)'
  const coords = vals.map((v, i) => {
    const x = (i / (vals.length - 1)) * W
    const y = padY + (1 - (v - minV) / span) * (H - padY * 2)
    return `${x.toFixed(1)},${y.toFixed(1)}`
  })
  const d = `M${coords.join(' L')}`
  const last = coords[coords.length - 1].split(',')
  return `<svg class="spark-svg" viewBox="0 0 ${W} ${H}" aria-hidden="true"><path d="${d}" fill="none" stroke="${stroke}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/><circle cx="${last[0]}" cy="${last[1]}" r="2.2" fill="${stroke}"/></svg>`
}

/* ---------- Interactive Multi-Line + Area Chart with Crosshair (TradingView inspired) ---------- */
function sliceByRange(points, rangeCount) {
  if (!Array.isArray(points)) return []
  if (!rangeCount || points.length <= rangeCount) return points
  return points.slice(-rangeCount)
}

function renderInteractiveChart(containerEl, legendEl, readoutEl, seriesList, rangeCount, gradId) {
  const colors = isDarkMode() ? PALETTE_DARK : PALETTE
  const trimmed = seriesList
    .map((s) => ({ ...s, points: sliceByRange(s.points, rangeCount) }))
    .filter((s) => s.points.length >= 2)

  if (!trimmed.length) {
    containerEl.innerHTML = '<div class="empty-cell">请在下方榜单勾选至少 1 个参赛项目进行曲线对比。</div>'
    if (legendEl) legendEl.innerHTML = ''
    if (readoutEl) readoutEl.innerHTML = '<span class="readout-hint">未选中对比曲线</span>'
    return
  }

  const allDates = [...new Set(trimmed.flatMap((s) => s.points.map((p) => p.date)))].sort()
  const dateIdx = new Map(allDates.map((d, i) => [d, i]))
  const allVals = trimmed.flatMap((s) => s.points.map((p) => Number(p.value))).filter(Number.isFinite)
  allVals.push(1)
  let minV = Math.min(...allVals)
  let maxV = Math.max(...allVals)
  if (Math.abs(maxV - minV) < 0.03) {
    minV -= 0.04
    maxV += 0.04
  } else {
    const pad = (maxV - minV) * 0.1
    minV -= pad
    maxV += pad
  }

  const W = 980
  const H = 204
  const padL = 14
  const padR = 64
  const padT = 14
  const padB = 28
  const plotW = W - padL - padR
  const plotH = H - padT - padB

  const xOfIndex = (idx) => padL + (allDates.length > 1 ? (idx / (allDates.length - 1)) * plotW : plotW / 2)
  const xOfDate = (date) => xOfIndex(dateIdx.get(date) ?? 0)
  const yOf = (val) => padT + (1 - (val - minV) / (maxV - minV)) * plotH

  // Right-aligned Y-axis ticks (TradingView layout)
  const gridLines = []
  const yTicks = 4
  for (let i = 0; i <= yTicks; i++) {
    const v = minV + ((maxV - minV) * i) / yTicks
    const y = yOf(v)
    gridLines.push(
      `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="var(--line)" stroke-opacity="0.5" stroke-width="1"/>` +
      `<text x="${W - padR + 8}" y="${(y + 4).toFixed(1)}" text-anchor="start" fill="var(--sub)" font-size="11" class="mono">${v.toFixed(2)}</text>`,
    )
  }

  const baseY = yOf(1)
  const baseLine = (baseY >= padT && baseY <= H - padB)
    ? `<line x1="${padL}" y1="${baseY.toFixed(1)}" x2="${W - padR}" y2="${baseY.toFixed(1)}" stroke="var(--rule)" stroke-dasharray="4 4" stroke-width="1.2"/>`
    : ''

  const xTickIndices = [...new Set([0, Math.floor((allDates.length - 1) * 0.33), Math.floor((allDates.length - 1) * 0.66), allDates.length - 1])]
  const xLabels = xTickIndices.map((idx) => {
    const d = allDates[idx]
    const x = xOfIndex(idx)
    const anchor = idx === 0 ? 'start' : idx === allDates.length - 1 ? 'end' : 'middle'
    return `<text x="${x.toFixed(1)}" y="${H - 7}" text-anchor="${anchor}" fill="var(--sub)" font-size="11" class="mono">${esc(d)}</text>`
  }).join('')

  let colorIdx = 0
  const legendItems = []
  const paintedSeries = []
  let primaryArea = ''
  let primaryPill = ''

  const paths = trimmed.map((s) => {
    const isBench = Boolean(s.dashed)
    const stroke = isBench ? 'var(--sub)' : colors[colorIdx++ % colors.length]
    const byDate = new Map(s.points.map((p) => [p.date, Number(p.value)]))
    paintedSeries.push({ label: s.label, stroke, isBench, byDate })

    const pts = s.points.map((p) => [xOfDate(p.date), yOf(Number(p.value))])
    const dStr = pts.map(([x, y], idx) => `${idx === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ')
    const lastPt = s.points[s.points.length - 1]
    const lastVal = Number(lastPt.value)
    const lastRet = (lastVal - 1) * 100

    // Soft area fill & TradingView right-edge latest NAV badge for primary leading curve
    if (!isBench && !primaryArea) {
      const firstX = pts[0][0].toFixed(1)
      const lastX = pts[pts.length - 1][0].toFixed(1)
      const bottomY = (H - padB).toFixed(1)
      primaryArea = `
        <defs>
          <linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="${stroke}" stop-opacity="0.22"/>
            <stop offset="100%" stop-color="${stroke}" stop-opacity="0.01"/>
          </linearGradient>
        </defs>
        <path d="${dStr} L${lastX},${bottomY} L${firstX},${bottomY} Z" fill="url(#${gradId})"/>
      `
      const py = Math.max(padT + 9, Math.min(H - padB - 9, yOf(lastVal)))
      primaryPill = `
        <g aria-hidden="true">
          <rect x="${W - padR + 4}" y="${(py - 9).toFixed(1)}" width="56" height="18" rx="4" fill="${stroke}"/>
          <text x="${W - padR + 32}" y="${(py + 3.5).toFixed(1)}" text-anchor="middle" fill="var(--on-accent)" font-size="10.5" font-weight="700" class="mono">${lastVal.toFixed(3)}</text>
        </g>
      `
    }

    legendItems.push(
      isBench
        ? `<span class="legend-item"><i class="legend-dash"></i>${esc(s.label)} <span class="mono">${fmtSignedPct(lastRet, 1)}</span></span>`
        : `<span class="legend-item"><i class="legend-dot" style="background:${stroke}"></i>${esc(s.label)} <span class="mono ${valClass(lastRet)}">${fmtSignedPct(lastRet, 1)}</span></span>`,
    )
    return `<path d="${dStr}" fill="none" stroke="${stroke}" stroke-width="${isBench ? 1.5 : 2.2}" ${isBench ? 'stroke-dasharray="5 4" opacity="0.8"' : ''} stroke-linejoin="round" stroke-linecap="round"/>`
  }).join('')

  containerEl.innerHTML = `
    <svg class="chart-svg interactive" viewBox="0 0 ${W} ${H}" role="img" aria-label="净值走势对比图（支持悬停查看逐日净值）">
      ${gridLines.join('')}
      ${baseLine}
      ${primaryArea}
      ${paths}
      ${primaryPill}
      <line class="chart-crosshair" x1="0" y1="${padT}" x2="0" y2="${H - padB}" stroke="var(--accent)" stroke-dasharray="3 3" stroke-width="1.2" opacity="0"/>
      <g class="chart-dots"></g>
      ${xLabels}
      <rect class="chart-hit" x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="transparent"/>
    </svg>
  `
  if (legendEl) legendEl.innerHTML = legendItems.join('')

  const defaultReadout = `<span class="readout-hint">移动鼠标到曲线上查看任意交易日净值 · 共 ${allDates.length} 个交易日</span>`
  if (readoutEl) readoutEl.innerHTML = defaultReadout

  const svg = containerEl.querySelector('svg')
  const hit = containerEl.querySelector('.chart-hit')
  const crosshair = containerEl.querySelector('.chart-crosshair')
  const dotsGroup = containerEl.querySelector('.chart-dots')

  function showAtIndex(idx) {
    const clamped = Math.max(0, Math.min(allDates.length - 1, idx))
    const date = allDates[clamped]
    const cx = xOfIndex(clamped)
    crosshair.setAttribute('x1', cx.toFixed(1))
    crosshair.setAttribute('x2', cx.toFixed(1))
    crosshair.setAttribute('opacity', '0.85')

    const dots = []
    const items = []
    for (const ps of paintedSeries) {
      const val = ps.byDate.get(date)
      if (!Number.isFinite(val)) continue
      const cy = yOf(val)
      dots.push(`<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="3.6" fill="${ps.stroke}" stroke="var(--card)" stroke-width="1.5"/>`)
      const ret = (val - 1) * 100
      items.push(`<span class="readout-pair"><i class="legend-dot" style="background:${ps.stroke}"></i>${esc(ps.label)} <span class="mono">${val.toFixed(4)} (${fmtSignedPct(ret, 1)})</span></span>`)
    }
    dotsGroup.innerHTML = dots.join('')
    if (readoutEl) {
      readoutEl.innerHTML = `<span class="readout-date mono">${esc(date)}</span>${items.join('')}`
    }
  }

  function clearCrosshair() {
    crosshair.setAttribute('opacity', '0')
    dotsGroup.innerHTML = ''
    if (readoutEl) readoutEl.innerHTML = defaultReadout
  }

  hit?.addEventListener('pointermove', (ev) => {
    const rect = svg.getBoundingClientRect()
    if (!rect.width) return
    const svgX = ((ev.clientX - rect.left) / rect.width) * W
    const ratio = Math.max(0, Math.min(1, (svgX - padL) / plotW))
    showAtIndex(Math.round(ratio * (allDates.length - 1)))
  })
  hit?.addEventListener('pointerleave', clearCrosshair)
}

/* ---------- Factor RankIC Bar Timeline (History vs OOS) ---------- */
function renderIcTimelineSvg(timeline) {
  if (!Array.isArray(timeline) || !timeline.length) {
    return '<div class="empty-cell">暂无逐期 RankIC 记录</div>'
  }
  const W = 700
  const H = 184
  const padL = 44
  const padR = 16
  const padT = 18
  const padB = 28
  const plotW = W - padL - padR
  const plotH = H - padT - padB
  const maxAbs = Math.max(0.25, ...timeline.map((p) => Math.abs(Number(p.rankIc || 0))))
  const zeroY = padT + plotH / 2
  const barStep = plotW / timeline.length
  const barW = Math.max(4, Math.min(20, barStep * 0.68))

  const firstOosIdx = timeline.findIndex((p) => p.phase === 'oos')
  const bars = timeline.map((p, i) => {
    const v = Number(p.rankIc || 0)
    const h = (Math.abs(v) / maxAbs) * (plotH / 2 - 4)
    const x = padL + i * barStep + (barStep - barW) / 2
    const y = v >= 0 ? zeroY - h : zeroY
    const fill = p.phase === 'oos'
      ? (v >= 0 ? 'var(--accent)' : 'var(--up)')
      : 'var(--rule)'
    const opacity = p.phase === 'oos' ? '0.92' : '0.52'
    return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${Math.max(1.5, h).toFixed(1)}" rx="2" fill="${fill}" opacity="${opacity}"><title>${esc(p.date)} (${p.phase === 'oos' ? '样本外' : '历史'}): RankIC ${fmtNum(v, 4)}</title></rect>`
  }).join('')

  let splitLine = ''
  if (firstOosIdx > 0) {
    const sx = padL + firstOosIdx * barStep
    splitLine = `
      <line x1="${sx.toFixed(1)}" y1="${padT}" x2="${sx.toFixed(1)}" y2="${H - padB}" stroke="var(--accent)" stroke-dasharray="3 3" stroke-width="1.4"/>
      <text x="${Math.min(W - padR - 4, sx + 5).toFixed(1)}" y="${padT + 10}" fill="var(--accent)" font-size="10.5" font-weight="700">样本外锁定线 →</text>
    `
  }

  return `
    <svg class="chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="逐期 RankIC 柱状图">
      <line x1="${padL}" y1="${zeroY.toFixed(1)}" x2="${W - padR}" y2="${zeroY.toFixed(1)}" stroke="var(--line)" stroke-width="1.2"/>
      <text x="${padL - 6}" y="${padT + 8}" text-anchor="end" fill="var(--sub)" font-size="10.5" class="mono">+${maxAbs.toFixed(2)}</text>
      <text x="${padL - 6}" y="${zeroY + 4}" text-anchor="end" fill="var(--sub)" font-size="10.5" class="mono">0.00</text>
      <text x="${padL - 6}" y="${H - padB}" text-anchor="end" fill="var(--sub)" font-size="10.5" class="mono">-${maxAbs.toFixed(2)}</text>
      ${bars}
      ${splitLine}
      <text x="${padL}" y="${H - 7}" text-anchor="start" fill="var(--sub)" font-size="10.5" class="mono">${esc(timeline[0].date)}</text>
      <text x="${W - padR}" y="${H - 7}" text-anchor="end" fill="var(--sub)" font-size="10.5" class="mono">${esc(timeline[timeline.length - 1].date)}</text>
    </svg>
  `
}

/* ---------- Futures Track Rendering ---------- */
function getFilteredFutures() {
  const list = [...(state.data?.futuresLeaderboard || [])]
  const q = state.futQuery.trim().toLowerCase()
  const filtered = list.filter((e) => {
    if (state.futMode !== 'all' && e.mode !== state.futMode) return false
    if (!q) return true
    return `${e.codeName} ${e.author} ${e.codeHash || ''} ${(e.symbols || []).join(' ')}`.toLowerCase().includes(q)
  })
  filtered.sort((a, b) => {
    if (state.futSort === 'return') return (b.metrics.totalReturnPercent || 0) - (a.metrics.totalReturnPercent || 0)
    if (state.futSort === 'drawdown') return (a.metrics.maxDrawdownPercent || 0) - (b.metrics.maxDrawdownPercent || 0)
    if (state.futSort === 'sharpe') return (b.metrics.sharpe || 0) - (a.metrics.sharpe || 0)
    if (state.futBoard === 'live') return (a.liveRank || a.rank) - (b.liveRank || b.rank)
    return (b.scores.total || 0) - (a.scores.total || 0)
  })
  return filtered
}

function renderFuturesChart() {
  const wrap = document.getElementById('fut-chart-wrap')
  const legend = document.getElementById('fut-chart-legend')
  const readout = document.getElementById('fut-chart-readout')
  const all = state.data?.futuresLeaderboard || []
  const picked = all.filter((e) => state.futSelected.has(e.id))
  const series = picked.map((e) => ({
    label: e.codeName.split('·')[0].trim(),
    points: (e.equityCurve || []).map((p) => ({ date: p.date, value: p.nav })),
  }))
  renderInteractiveChart(wrap, legend, readout, series, state.futRange, 'futAreaGrad')
}

function syncSortIndicators() {
  const futSelect = document.getElementById('fut-sort')
  if (futSelect) futSelect.value = state.futSort
  document.querySelectorAll('[data-fut-sort-col]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.futSortCol === state.futSort)
  })
  const facSelect = document.getElementById('fac-sort')
  if (facSelect) facSelect.value = state.facSort
  document.querySelectorAll('[data-fac-sort-col]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.facSortCol === state.facSort)
  })
}

function renderFuturesTable() {
  const tbody = document.getElementById('fut-table-body')
  const mobileList = document.getElementById('fut-mobile-list')
  const navHead = document.getElementById('fut-nav-col-head')
  const note = document.getElementById('futures-board-note')
  const countEl = document.getElementById('fut-result-count')
  const rows = getFilteredFutures()
  const totalCount = (state.data?.futuresLeaderboard || []).length

  syncSortIndicators()
  if (navHead) navHead.textContent = state.futBoard === 'live' ? '盘中估算净值' : '收盘结算净值'
  if (countEl) countEl.textContent = `显示 ${rows.length} / ${totalCount} 个账户`
  if (note) {
    note.textContent = state.futBoard === 'live'
      ? '盘中估算榜（live）：交易时段按最新快照估算浮盈；收盘后自动与正式结算榜对齐，不替代最终逐日盯市。'
      : '收盘正式结算榜（settled）：每日 15:30 按真实国内期货主力合约结算价逐日盯市，含保证金、双向手续费与移仓校验。'
  }

  if (!rows.length) {
    const empty = '没有匹配的期货参赛账户，可清空搜索词或切换模式筛选。'
    tbody.innerHTML = `<tr><td colspan="11" class="empty-cell">${empty}</td></tr>`
    mobileList.innerHTML = `<div class="empty-cell">${empty}</div>`
    renderFuturesChart()
    return
  }

  tbody.innerHTML = rows.map((entry) => {
    const rankNum = state.futBoard === 'live' ? (entry.liveRank || entry.rank) : entry.rank
    const rankCls = rankNum <= 3 ? `r${rankNum}` : ''
    const navVal = state.futBoard === 'live' ? entry.metrics.liveNav : entry.metrics.settledNav
    const modeTag = entry.mode === 'hosted_strategy'
      ? '<span class="tag tag-hosted">策略托管</span>'
      : '<span class="tag tag-manual">委托报单</span>'
    const privacyTag = entry.mode === 'hosted_strategy'
      ? (entry.discloseCode
          ? '<span class="tag tag-open"><svg class="icon" viewBox="0 0 24 24"><use href="#i-unlock"></use></svg>源码开源</span>'
          : '<span class="tag tag-private"><svg class="icon" viewBox="0 0 24 24"><use href="#i-lock"></use></svg>源码私有</span>')
      : '<span class="tag tag-private">逐笔委托</span>'
    const isCompared = state.futSelected.has(entry.id)
    const scorePct = Math.max(0, Math.min(100, Number(entry.scores.total || 0)))
    const hashShort = String(entry.codeHash || 'ledger').slice(0, 8)
    const spark = renderSparklineSvg(entry.equityCurve, Number(entry.metrics.totalReturnPercent) >= 0)

    return `
      <tr class="${isCompared ? 'is-compared' : ''}">
        <td class="col-check">
          <input class="compare-cb" type="checkbox" data-compare-fut="${esc(entry.id)}" ${isCompared ? 'checked' : ''} aria-label="对比 ${esc(entry.codeName)} 净值">
        </td>
        <td class="col-rank"><span class="rank-badge ${rankCls}">#${rankNum}</span></td>
        <td>
          <button class="entry-name-btn" type="button" data-open-fut="${esc(entry.id)}">
            <span class="entry-title">${esc(entry.codeName)}</span>
            <span class="entry-meta">
              <span>${esc(entry.author)}</span>
              <span>·</span>
              <span>${(entry.symbols || []).length} 个品种</span>
              <span>·</span>
              <span class="mono">#${esc(hashShort)}</span>
            </span>
          </button>
        </td>
        <td><div class="entry-meta">${modeTag}${privacyTag}</div></td>
        <td class="col-spark">${spark}</td>
        <td class="num">
          <span class="${valClass(entry.metrics.totalReturnPercent)}">${fmtSignedPct(entry.metrics.totalReturnPercent, 2, true)}</span>
          <span class="cell-sub">${entry.metrics.netProfit >= 0 ? '+' : ''}${fmtMoney(entry.metrics.netProfit)} 元</span>
        </td>
        <td class="num">
          <strong class="mono">${fmtNum(navVal, 4)}</strong>
          <span class="cell-sub">保证金 ${fmtNum(entry.metrics.marginUtilizationPercent, 1)}%</span>
        </td>
        <td class="num">
          <span class="val-flat">${fmtNum(entry.metrics.maxDrawdownPercent, 2)}%</span>
          <span class="cell-sub">${entry.metrics.tradeCount} 笔成交</span>
        </td>
        <td class="num">
          <span class="mono">${fmtNum(entry.metrics.sharpe, 2)}</span>
          <span class="cell-sub">盈亏比 ${fmtNum(entry.metrics.profitFactor, 2)}</span>
        </td>
        <td class="num">
          <div class="score-meter">
            <span class="score-meter-bg" style="width:${scorePct.toFixed(1)}%"></span>
            <strong class="mono">${fmtNum(entry.scores.total, 2)}</strong>
            <small>/ 100</small>
          </div>
        </td>
        <td class="col-act">
          <button class="detail-btn" type="button" data-open-fut="${esc(entry.id)}">账本<svg class="icon" viewBox="0 0 24 24"><use href="#i-chevron"></use></svg></button>
        </td>
      </tr>
    `
  }).join('')

  // Structural mobile cards (zero horizontal scroll on phones)
  mobileList.innerHTML = rows.map((entry) => {
    const rankNum = state.futBoard === 'live' ? (entry.liveRank || entry.rank) : entry.rank
    const rankCls = rankNum <= 3 ? `r${rankNum}` : ''
    const modeTag = entry.mode === 'hosted_strategy'
      ? '<span class="tag tag-hosted">策略托管</span>'
      : '<span class="tag tag-manual">委托报单</span>'
    const spark = renderSparklineSvg(entry.equityCurve, Number(entry.metrics.totalReturnPercent) >= 0)
    return `
      <article class="m-card">
        <div class="m-card-head">
          <div class="m-card-title-row">
            <span class="rank-badge ${rankCls}">#${rankNum}</span>
            <div style="min-width:0">
              <strong class="entry-title">${esc(entry.codeName)}</strong>
              <div class="entry-meta">${modeTag}<span>${esc(entry.author)}</span></div>
            </div>
          </div>
          ${spark}
        </div>
        <div class="m-card-metrics">
          <div class="m-metric"><span>累计收益</span><strong class="${valClass(entry.metrics.totalReturnPercent)}">${fmtSignedPct(entry.metrics.totalReturnPercent, 1, true)}</strong></div>
          <div class="m-metric"><span>最大回撤</span><strong>${fmtNum(entry.metrics.maxDrawdownPercent, 1)}%</strong></div>
          <div class="m-metric"><span>五维综合分</span><strong style="color:var(--accent)">${fmtNum(entry.scores.total, 2)}</strong></div>
        </div>
        <div class="m-card-foot">
          <span class="entry-meta mono">净值 ${fmtNum(entry.metrics.settledNav, 4)} · #${esc(String(entry.codeHash || 'ledger').slice(0, 8))}</span>
          <button class="m-card-btn" type="button" data-open-fut="${esc(entry.id)}">查看账本<svg class="icon" viewBox="0 0 24 24"><use href="#i-chevron"></use></svg></button>
        </div>
      </article>
    `
  }).join('')

  renderFuturesChart()
}

/* ---------- Factor Track Rendering ---------- */
function getFilteredFactors() {
  const list = [...(state.data?.factorLeaderboard || [])]
  const q = state.facQuery.trim().toLowerCase()
  const filtered = list.filter((e) => {
    if (state.facPrivacy === 'open' && !e.discloseFormula) return false
    if (state.facPrivacy === 'private' && e.discloseFormula) return false
    if (!q) return true
    return `${e.codeName} ${e.author} ${e.poolHash || ''}`.toLowerCase().includes(q)
  })
  filtered.sort((a, b) => {
    if (state.facSort === 'nb') return (b.scores.nb || 0) - (a.scores.nb || 0)
    if (state.facSort === 'nc') return (b.scores.nc || 0) - (a.scores.nc || 0)
    if (state.facSort === 'na') return (b.scores.na || 0) - (a.scores.na || 0)
    return (b.scores.monthlyPoints || 0) - (a.scores.monthlyPoints || 0)
  })
  return filtered
}

function renderFactorChart() {
  const wrap = document.getElementById('fac-chart-wrap')
  const legend = document.getElementById('fac-chart-legend')
  const readout = document.getElementById('fac-chart-readout')
  const all = state.data?.factorLeaderboard || []
  const picked = all.filter((e) => state.facSelected.has(e.id))
  const series = picked.map((e) => ({
    label: e.codeName.split('·')[0].trim(),
    points: (e.equityCurve || []).map((p) => ({ date: p.date, value: p.nav })),
  }))
  const benchSource = picked[0] || all[0]
  if (benchSource?.equityCurve?.length >= 2) {
    series.push({
      label: '等权基准指数',
      dashed: true,
      points: benchSource.equityCurve.map((p) => ({ date: p.date, value: p.benchmark })),
    })
  }
  renderInteractiveChart(wrap, legend, readout, series, state.facRange, 'facAreaGrad')
}

function renderFactorTable() {
  const tbody = document.getElementById('fac-table-body')
  const mobileList = document.getElementById('fac-mobile-list')
  const countEl = document.getElementById('fac-result-count')
  const rows = getFilteredFactors()
  const totalCount = (state.data?.factorLeaderboard || []).length

  syncSortIndicators()
  if (countEl) countEl.textContent = `显示 ${rows.length} / ${totalCount} 个因子池`

  if (!rows.length) {
    const empty = '没有匹配的参赛因子池，可清空搜索词或切换隐私筛选。'
    tbody.innerHTML = `<tr><td colspan="11" class="empty-cell">${empty}</td></tr>`
    mobileList.innerHTML = `<div class="empty-cell">${empty}</div>`
    renderFactorChart()
    return
  }

  tbody.innerHTML = rows.map((entry) => {
    const rankCls = entry.rank <= 3 ? `r${entry.rank}` : ''
    const privacyTag = entry.discloseFormula
      ? '<span class="tag tag-open"><svg class="icon" viewBox="0 0 24 24"><use href="#i-unlock"></use></svg>开源复现</span>'
      : '<span class="tag tag-private"><svg class="icon" viewBox="0 0 24 24"><use href="#i-lock"></use></svg>公式私有</span>'
    const poolSpec = entry.poolComplete
      ? `${entry.factorCount}/5 满池`
      : `${entry.factorCount}/5 折算 ${Math.round((entry.scores.poolScale || 1) * 100)}%`
    const isCompared = state.facSelected.has(entry.id)
    const ptsPct = Math.max(0, Math.min(100, (Number(entry.scores.monthlyPoints || 0) / 40000) * 100))
    const spark = renderSparklineSvg(entry.equityCurve, Number(entry.diagnostics.totalReturnPercent) >= 0)

    return `
      <tr class="${isCompared ? 'is-compared' : ''}">
        <td class="col-check">
          <input class="compare-cb" type="checkbox" data-compare-fac="${esc(entry.id)}" ${isCompared ? 'checked' : ''} aria-label="对比 ${esc(entry.codeName)} 净值">
        </td>
        <td class="col-rank"><span class="rank-badge ${rankCls}">#${entry.rank}</span></td>
        <td>
          <button class="entry-name-btn" type="button" data-open-fac="${esc(entry.id)}">
            <span class="entry-title">${esc(entry.codeName)}</span>
            <span class="entry-meta">
              <span>${esc(entry.author)}</span>
              <span>·</span>
              <span>${entry.rebalanceCycle}日调仓</span>
              <span>·</span>
              <span class="mono">#${esc(String(entry.poolHash || '').slice(0, 10))}</span>
            </span>
          </button>
        </td>
        <td>
          <div class="entry-meta">${privacyTag}</div>
          <span class="cell-sub">${esc(poolSpec)}</span>
        </td>
        <td class="col-spark">${spark}</td>
        <td class="num">
          <span class="mono">${fmtNum((entry.scores.na || 0) * 100, 1)}</span>
          <span class="cell-sub">IC ${fmtNum(entry.diagnostics.historyRankIc, 3)}</span>
        </td>
        <td class="num">
          <strong class="mono">${fmtNum((entry.scores.nb || 0) * 100, 1)}</strong>
          <span class="cell-sub">OOS ${fmtNum(entry.diagnostics.oosRankIc, 3)}</span>
        </td>
        <td class="num">
          <span class="mono">${fmtNum((entry.scores.nc || 0) * 100, 1)}</span>
          <span class="cell-sub ${valClass(entry.diagnostics.annualExcessReturn)}">${fmtSignedPct(entry.diagnostics.annualExcessReturn, 1, true)}</span>
        </td>
        <td class="num">
          <span class="mono">${entry.oosPeriods} 期</span>
          <span class="cell-sub">自 ${esc(entry.effectiveDate)}</span>
        </td>
        <td class="num">
          <div class="score-meter">
            <span class="score-meter-bg" style="width:${ptsPct.toFixed(1)}%"></span>
            <strong class="mono">${fmtInt(entry.scores.monthlyPoints)}</strong>
            <small>/ 40,000</small>
          </div>
        </td>
        <td class="col-act">
          <button class="detail-btn" type="button" data-open-fac="${esc(entry.id)}">核验<svg class="icon" viewBox="0 0 24 24"><use href="#i-chevron"></use></svg></button>
        </td>
      </tr>
    `
  }).join('')

  mobileList.innerHTML = rows.map((entry) => {
    const rankCls = entry.rank <= 3 ? `r${entry.rank}` : ''
    const privacyTag = entry.discloseFormula
      ? '<span class="tag tag-open">开源复现</span>'
      : '<span class="tag tag-private">公式私有</span>'
    const spark = renderSparklineSvg(entry.equityCurve, Number(entry.diagnostics.totalReturnPercent) >= 0)
    return `
      <article class="m-card">
        <div class="m-card-head">
          <div class="m-card-title-row">
            <span class="rank-badge ${rankCls}">#${entry.rank}</span>
            <div style="min-width:0">
              <strong class="entry-title">${esc(entry.codeName)}</strong>
              <div class="entry-meta">${privacyTag}<span>${entry.factorCount}/5 因子 · ${entry.rebalanceCycle}日调仓</span></div>
            </div>
          </div>
          ${spark}
        </div>
        <div class="m-card-metrics">
          <div class="m-metric"><span>B 样本外分</span><strong>${fmtNum((entry.scores.nb || 0) * 100, 1)}</strong></div>
          <div class="m-metric"><span>OOS RankIC</span><strong class="${valClass(entry.diagnostics.oosRankIc)}">${fmtNum(entry.diagnostics.oosRankIc, 3)}</strong></div>
          <div class="m-metric"><span>月度总积分</span><strong style="color:var(--accent)">${fmtInt(entry.scores.monthlyPoints)}</strong></div>
        </div>
        <div class="m-card-foot">
          <span class="entry-meta mono">锁仓自 ${esc(entry.effectiveDate)} · #${esc(String(entry.poolHash || '').slice(0, 8))}</span>
          <button class="m-card-btn" type="button" data-open-fac="${esc(entry.id)}">核验详情<svg class="icon" viewBox="0 0 24 24"><use href="#i-chevron"></use></svg></button>
        </div>
      </article>
    `
  }).join('')

  renderFactorChart()
}

/* ---------- Audit Drawer ---------- */
const drawer = document.getElementById('detail-drawer')
const drawerBody = document.getElementById('drawer-body')

function openFuturesDrawer(entry, subTab = 'positions') {
  state.drawerEntry = entry
  state.drawerTab = subTab
  const hashShort = String(entry.codeHash || 'ledger').slice(0, 12)
  document.getElementById('drawer-kicker').textContent = `期货仿真大赛 · 第 ${entry.rank} 名 · ${entry.modeLabel}`
  document.getElementById('drawer-title').textContent = entry.codeName
  document.getElementById('drawer-sub').textContent = `${entry.author} · 结算日 ${entry.settledDate} · 指纹 #${hashShort}`

  const dims = [
    ['累计收益分 (30)', entry.scores.returnScore, 30],
    ['风险调整夏普 (25)', entry.scores.sharpeScore, 25],
    ['最大回撤控制 (20)', entry.scores.drawdownScore, 20],
    ['卡玛比率 (15)', entry.scores.calmarScore, 15],
    ['胜率一致性 (10)', entry.scores.consistencyScore, 10],
  ]

  let tabContent = ''
  if (subTab === 'positions') {
    const pos = entry.positions || []
    tabContent = pos.length
      ? `<div class="table-scroll"><table class="compact-table"><thead><tr><th>合约</th><th>方向</th><th class="num">手数</th><th class="num">开仓均价</th><th class="num">结算价</th><th class="num">开仓市值</th><th class="num">持仓盈亏</th><th class="num">盈亏率</th></tr></thead><tbody>${
        pos.map((p) => `<tr><td><strong>${esc(p.contractName)}</strong><span class="cell-sub mono">${esc(p.contractCode)}</span></td><td>${esc(p.sideText)}</td><td class="num mono">${p.volume}</td><td class="num mono">${fmtNum(p.openPrice, 2)}</td><td class="num mono">${fmtNum(p.settlePrice, 2)}</td><td class="num mono">${fmtMoney(p.openMarketValue)}</td><td class="num ${valClass(p.floatingPnl)}">${p.floatingPnl >= 0 ? '+' : ''}${fmtMoney(p.floatingPnl)}</td><td class="num ${valClass(p.holdingPnlRate)}">${fmtSignedPct((p.holdingPnlRate || 0) * 100, 2, true)}</td></tr>`).join('')
      }</tbody></table></div>`
      : '<div class="empty-cell">当前收盘无持仓（空仓避险）。</div>'
  } else if (subTab === 'settlements') {
    const rows = entry.settlements || []
    tabContent = rows.length
      ? `<div class="table-scroll"><table class="compact-table"><thead><tr><th>结算日</th><th class="num">当日盈亏</th><th class="num">日收益率</th><th class="num">结算净值</th><th class="num">账户权益</th><th class="num">占用保证金</th></tr></thead><tbody>${
        rows.slice(0, 15).map((s) => `<tr><td class="mono">${esc(s.settleDate)}</td><td class="num ${valClass(s.dayPnl)}">${s.dayPnl >= 0 ? '+' : ''}${fmtMoney(s.dayPnl)}</td><td class="num ${valClass(s.dayReturnPercent)}">${fmtSignedPct(s.dayReturnPercent, 2, true)}</td><td class="num mono">${fmtNum(s.nav, 4)}</td><td class="num mono">${fmtMoney(s.equity)}</td><td class="num mono">${fmtMoney(s.usedMargin)}</td></tr>`).join('')
      }</tbody></table></div>`
      : '<div class="empty-cell">暂无收盘日结记录。</div>'
  } else if (subTab === 'trades') {
    const receipts = entry.orderReceipts || []
    const trades = entry.recentTrades || []
    tabContent = `
      ${receipts.length ? `<h4 style="margin:0 0 8px;font-size:13px">委托回执（时间戳防前视核验）</h4><div class="table-scroll" style="margin-bottom:14px"><table class="compact-table"><thead><tr><th>提交时间</th><th>合约</th><th>类型</th><th class="num">手数</th><th>状态与说明</th></tr></thead><tbody>${
        receipts.map((r) => `<tr><td class="mono">${esc(String(r.orderTime || '').replace('T', ' ').slice(0, 16))}</td><td class="mono">${esc(r.contractCode)}</td><td>${esc(r.orderType)}${r.limitPrice ? ` @${r.limitPrice}` : ''}</td><td class="num mono">${r.volume}</td><td>${esc(r.status)} · ${esc(r.reason)}</td></tr>`).join('')
      }</tbody></table></div>` : ''}
      <h4 style="margin:0 0 8px;font-size:13px">最近成交明细</h4>
      ${trades.length ? `<div class="table-scroll"><table class="compact-table"><thead><tr><th>成交时间</th><th>合约</th><th>动作</th><th class="num">手数</th><th class="num">成交价</th><th class="num">手续费</th></tr></thead><tbody>${
        trades.map((t) => `<tr><td class="mono">${esc(t.tradeTime)}</td><td>${esc(t.contractName)}</td><td>${esc(t.tradeDirectionText)}</td><td class="num mono">${t.volume}</td><td class="num mono">${fmtNum(t.price, 2)}</td><td class="num mono">${fmtMoney(t.fee)}</td></tr>`).join('')
      }</tbody></table></div>` : '<div class="empty-cell">暂无成交记录。</div>'}
    `
  } else {
    if (entry.mode === 'hosted_strategy' && entry.discloseCode && entry.code) {
      tabContent = `
        <div class="code-panel">
          <div class="snippet-head">
            <span>开源托管 QuickJS 策略代码 · 指纹 #${esc(hashShort)}</span>
            <button class="copy-btn" type="button" id="copy-drawer-code"><svg class="icon" viewBox="0 0 24 24"><use href="#i-copy"></use></svg><span>复制代码</span></button>
          </div>
          <pre><code>${esc(entry.code)}</code></pre>
        </div>
      `
    } else if (entry.mode === 'hosted_strategy') {
      tabContent = `<div class="privacy-shield"><svg class="icon" viewBox="0 0 24 24"><use href="#i-lock"></use></svg><span>选手已选择策略源码私有保护，公开榜不展示实现代码。清算指纹 <strong class="mono">#${esc(hashShort)}</strong> 已校验。</span></div>`
    } else {
      tabContent = `<div class="privacy-shield"><svg class="icon" viewBox="0 0 24 24"><use href="#i-lock"></use></svg><span>本账户采用「委托报单」模式，每笔下单指令按提交时间戳锁仓撮合，无托管源码。委托账本指纹 <strong class="mono">#${esc(hashShort)}</strong>。</span></div>`
    }
  }

  drawerBody.innerHTML = `
    <p style="margin:0 0 14px;font-size:13.5px;color:var(--sub)">${esc(entry.tagline || '真实国内期货合约逐日盯市模拟账户')}</p>
    <div class="drawer-kpi-row">
      <div class="d-kpi"><span>累计收益率</span><strong class="${valClass(entry.metrics.totalReturnPercent)}">${fmtSignedPct(entry.metrics.totalReturnPercent, 2, true)}</strong></div>
      <div class="d-kpi"><span>收盘结算净值</span><strong class="mono">${fmtNum(entry.metrics.settledNav, 4)}</strong></div>
      <div class="d-kpi"><span>最大回撤</span><strong class="mono">${fmtNum(entry.metrics.maxDrawdownPercent, 2)}%</strong></div>
      <div class="d-kpi"><span>五维综合分</span><strong class="mono" style="color:var(--accent)">${fmtNum(entry.scores.total, 2)} / 100</strong></div>
    </div>

    <div class="drawer-section">
      <h3>五维百制评分拆解</h3>
      <div class="dim-bars">
        ${dims.map(([label, score, max]) => `
          <div class="dim-row">
            <span>${esc(label)}</span>
            <div class="dim-track"><div class="dim-fill" style="width:${Math.min(100, (Number(score || 0) / max) * 100).toFixed(1)}%"></div></div>
            <span class="dim-val">${fmtNum(score, 2)} / ${max}</span>
          </div>
        `).join('')}
      </div>
    </div>

    <div class="drawer-section">
      <div class="sub-tabs" role="tablist">
        <button class="sub-tab ${subTab === 'positions' ? 'active' : ''}" type="button" data-drawer-tab="positions">当前持仓 (${(entry.positions || []).length})</button>
        <button class="sub-tab ${subTab === 'settlements' ? 'active' : ''}" type="button" data-drawer-tab="settlements">收盘日结</button>
        <button class="sub-tab ${subTab === 'trades' ? 'active' : ''}" type="button" data-drawer-tab="trades">成交与委托</button>
        <button class="sub-tab ${subTab === 'code' ? 'active' : ''}" type="button" data-drawer-tab="code">代码与指纹</button>
      </div>
      ${tabContent}
    </div>
  `

  drawerBody.querySelectorAll('[data-drawer-tab]').forEach((btn) => {
    btn.addEventListener('click', () => openFuturesDrawer(entry, btn.dataset.drawerTab))
  })
  drawerBody.querySelector('#copy-drawer-code')?.addEventListener('click', () => {
    copyText(entry.code || '', '已复制 QuickJS 期货策略代码')
  })

  if (!drawer.open && drawer.showModal) drawer.showModal()
}

function openFactorDrawer(entry) {
  state.drawerEntry = entry
  document.getElementById('drawer-kicker').textContent = `因子挖掘大赛 · 第 ${entry.rank} 名 · ${entry.rebalanceCycle} 日调仓`
  document.getElementById('drawer-title').textContent = entry.codeName
  document.getElementById('drawer-sub').textContent = `${entry.author} · 样本外锁定自 ${entry.effectiveDate} · 池指纹 #${String(entry.poolHash || '').slice(0, 12)}`

  const dims = [
    ['A · 入池前历史分 (权重 20%)', (entry.scores.na || 0) * 100, 100],
    ['B · 提交后样本外分 (权重 35%)', (entry.scores.nb || 0) * 100, 100],
    ['C · 扣费多头实战分 (权重 45%)', (entry.scores.nc || 0) * 100, 100],
  ]

  const factorRows = (entry.factors || []).map((f, idx) => {
    const dirTag = f.direction < 0
      ? '<span class="tag tag-manual">反向 (-1)</span>'
      : '<span class="tag tag-hosted">正向 (+1)</span>'
    const body = entry.discloseFormula && f.formula
      ? `<div class="formula-box">${esc(f.formula)}</div>`
      : `<div class="privacy-shield"><svg class="icon" viewBox="0 0 24 24"><use href="#i-lock"></use></svg><span>公式已设为私有保护（不在公开榜披露），仅公开 SHA-256 指纹用于防篡改核验。</span></div>`
    const copyBtn = entry.discloseFormula && f.formula
      ? `<button class="copy-btn" type="button" data-copy-formula="${idx}"><svg class="icon" viewBox="0 0 24 24"><use href="#i-copy"></use></svg><span>复制公式</span></button>`
      : ''
    return `
      <div class="factor-item">
        <div class="factor-item-top">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
            <strong>#${idx + 1} ${esc(f.name)}</strong>
            ${dirTag}
            <span class="hash-chip">SHA256:${esc(f.formulaHash)}</span>
          </div>
          ${copyBtn}
        </div>
        ${body}
      </div>
    `
  }).join('')

  drawerBody.innerHTML = `
    <p style="margin:0 0 14px;font-size:13.5px;color:var(--sub)">${esc(entry.tagline || '')}</p>
    <div class="drawer-kpi-row">
      <div class="d-kpi"><span>月度总积分</span><strong class="mono" style="color:var(--accent)">${fmtInt(entry.scores.monthlyPoints)} / 40,000</strong></div>
      <div class="d-kpi"><span>样本外 RankIC</span><strong class="${valClass(entry.diagnostics.oosRankIc)}">${fmtNum(entry.diagnostics.oosRankIc, 4)}</strong></div>
      <div class="d-kpi"><span>样本外胜率</span><strong class="mono">${fmtNum((entry.diagnostics.oosWinRate || 0) * 100, 1)}%</strong></div>
      <div class="d-kpi"><span>扣费多头总收益</span><strong class="${valClass(entry.diagnostics.totalReturnPercent)}">${fmtSignedPct(entry.diagnostics.totalReturnPercent, 2, true)}</strong></div>
    </div>

    <div class="drawer-section">
      <h3>0811 三维评分拆解（因子数 ${entry.factorCount}/5 · 系数 ${Math.round((entry.scores.poolScale || 1) * 100)}%）</h3>
      <div class="dim-bars">
        ${dims.map(([label, score, max]) => `
          <div class="dim-row">
            <span>${esc(label)}</span>
            <div class="dim-track"><div class="dim-fill" style="width:${Math.min(100, (Number(score || 0) / max) * 100).toFixed(1)}%"></div></div>
            <span class="dim-val">${fmtNum(score, 1)} / 100</span>
          </div>
        `).join('')}
      </div>
    </div>

    <div class="drawer-section">
      <h3>历史 vs 真样本外诊断对照（锁定起始日：${esc(entry.effectiveDate)} · 已跑 ${entry.oosPeriods} 期 / ${entry.oosTradingDays} 交易日）</h3>
      <div class="table-scroll" style="display:block">
        <table class="compact-table">
          <thead><tr><th>统计维度</th><th class="num">入池前历史 (A)</th><th class="num">提交后样本外 (B)</th><th class="num">扣费多头实盘 (C)</th></tr></thead>
          <tbody>
            <tr><td>RankIC / 扣费年化超额</td><td class="num mono">${fmtNum(entry.diagnostics.historyRankIc, 4)}</td><td class="num mono">${fmtNum(entry.diagnostics.oosRankIc, 4)}</td><td class="num ${valClass(entry.diagnostics.annualExcessReturn)}">${fmtSignedPct(entry.diagnostics.annualExcessReturn, 2, true)}</td></tr>
            <tr><td>ICIR / 扣费夏普</td><td class="num mono">${fmtNum(entry.diagnostics.historyIcIr, 3)}</td><td class="num mono">${fmtNum(entry.diagnostics.oosIcIr, 3)}</td><td class="num mono">${fmtNum(entry.diagnostics.sharpe, 2)}</td></tr>
            <tr><td>期胜率 / 最大回撤</td><td class="num mono">${fmtNum((entry.diagnostics.historyWinRate || 0) * 100, 1)}%</td><td class="num mono">${fmtNum((entry.diagnostics.oosWinRate || 0) * 100, 1)}%</td><td class="num mono">${fmtNum(entry.diagnostics.maxDrawdownPercent, 2)}%</td></tr>
            <tr><td>月换手率（扣单边 0.3%）</td><td class="num">--</td><td class="num">--</td><td class="num mono">${fmtNum(entry.diagnostics.monthlyTurnoverPercent, 1)}%</td></tr>
          </tbody>
        </table>
      </div>
    </div>

    <div class="drawer-section">
      <h3>逐期 RankIC 时间轴（灰色为历史，主题色/红色为提交后真样本外）</h3>
      <div class="chart-canvas">${renderIcTimelineSvg(entry.icTimeline)}</div>
    </div>

    <div class="drawer-section">
      <h3>因子池构成与隐私核验</h3>
      <div class="factor-list">${factorRows}</div>
    </div>
  `

  drawerBody.querySelectorAll('[data-copy-formula]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const f = entry.factors[Number(btn.dataset.copyFormula)]
      if (f?.formula) copyText(f.formula, `已复制公式：${f.name}`)
    })
  })

  if (!drawer.open && drawer.showModal) drawer.showModal()
}

/* ---------- Track Switching & Interactive Controls ---------- */
function switchTrack(track) {
  state.track = track === 'factor' ? 'factor' : 'futures'
  const isFut = state.track === 'futures'
  document.getElementById('tab-futures').setAttribute('aria-selected', String(isFut))
  document.getElementById('tab-factor').setAttribute('aria-selected', String(!isFut))
  document.getElementById('panel-futures').hidden = !isFut
  document.getElementById('panel-factor').hidden = isFut
  document.querySelectorAll('[data-nav-track]').forEach((a) => {
    a.classList.toggle('active', a.dataset.navTrack === state.track)
  })
  if (state.data) {
    if (isFut) renderFuturesChart()
    else renderFactorChart()
  }
}

document.querySelectorAll('[data-track]').forEach((btn) => {
  btn.addEventListener('click', () => switchTrack(btn.dataset.track))
})
document.querySelectorAll('[data-nav-track]').forEach((link) => {
  link.addEventListener('click', (ev) => {
    ev.preventDefault()
    switchTrack(link.dataset.navTrack)
    document.getElementById(`panel-${link.dataset.navTrack}`)?.scrollIntoView({ behavior: 'auto', block: 'start' })
  })
})

document.querySelectorAll('[data-fut-range]').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.futRange = Number(btn.dataset.futRange) || 0
    document.querySelectorAll('[data-fut-range]').forEach((b) => b.classList.toggle('active', b === btn))
    renderFuturesChart()
  })
})
document.querySelectorAll('[data-fac-range]').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.facRange = Number(btn.dataset.facRange) || 0
    document.querySelectorAll('[data-fac-range]').forEach((b) => b.classList.toggle('active', b === btn))
    renderFactorChart()
  })
})

document.querySelectorAll('[data-fut-mode]').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.futMode = btn.dataset.futMode
    document.querySelectorAll('[data-fut-mode]').forEach((b) => b.classList.toggle('active', b === btn))
    renderFuturesTable()
  })
})
document.querySelectorAll('[data-fut-board]').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.futBoard = btn.dataset.futBoard
    document.querySelectorAll('[data-fut-board]').forEach((b) => b.classList.toggle('active', b === btn))
    renderFuturesTable()
  })
})
document.getElementById('fut-sort')?.addEventListener('change', (ev) => {
  state.futSort = ev.target.value
  renderFuturesTable()
})
document.getElementById('fut-search')?.addEventListener('input', (ev) => {
  state.futQuery = ev.target.value
  renderFuturesTable()
})
document.querySelectorAll('[data-fut-sort-col]').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.futSort = btn.dataset.futSortCol
    renderFuturesTable()
  })
})

document.querySelectorAll('[data-fac-privacy]').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.facPrivacy = btn.dataset.facPrivacy
    document.querySelectorAll('[data-fac-privacy]').forEach((b) => b.classList.toggle('active', b === btn))
    renderFactorTable()
  })
})
document.getElementById('fac-sort')?.addEventListener('change', (ev) => {
  state.facSort = ev.target.value
  renderFactorTable()
})
document.getElementById('fac-search')?.addEventListener('input', (ev) => {
  state.facQuery = ev.target.value
  renderFactorTable()
})
document.querySelectorAll('[data-fac-sort-col]').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.facSort = btn.dataset.facSortCol
    renderFactorTable()
  })
})

/* Delegated Table & Mobile Card Actions */
function wireFuturesDelegation(el) {
  el?.addEventListener('change', (ev) => {
    const cb = ev.target.closest('[data-compare-fut]')
    if (!cb) return
    const id = cb.dataset.compareFut
    if (cb.checked) {
      if (state.futSelected.size >= 4) {
        cb.checked = false
        showToast('最多同时对比 4 个账户曲线')
        return
      }
      state.futSelected.add(id)
    } else {
      state.futSelected.delete(id)
    }
    renderFuturesTable()
  })
  el?.addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-open-fut]')
    if (!btn) return
    const entry = (state.data?.futuresLeaderboard || []).find((e) => e.id === btn.dataset.openFut)
    if (entry) openFuturesDrawer(entry)
  })
}
wireFuturesDelegation(document.getElementById('fut-table-body'))
wireFuturesDelegation(document.getElementById('fut-mobile-list'))

function wireFactorDelegation(el) {
  el?.addEventListener('change', (ev) => {
    const cb = ev.target.closest('[data-compare-fac]')
    if (!cb) return
    const id = cb.dataset.compareFac
    if (cb.checked) {
      if (state.facSelected.size >= 4) {
        cb.checked = false
        showToast('最多同时对比 4 个因子池曲线')
        return
      }
      state.facSelected.add(id)
    } else {
      state.facSelected.delete(id)
    }
    renderFactorTable()
  })
  el?.addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-open-fac]')
    if (!btn) return
    const entry = (state.data?.factorLeaderboard || []).find((e) => e.id === btn.dataset.openFac)
    if (entry) openFactorDrawer(entry)
  })
}
wireFactorDelegation(document.getElementById('fac-table-body'))
wireFactorDelegation(document.getElementById('fac-mobile-list'))

/* Dialogs Close & Participate Modal */
function wireDialogBackdropClose(dlg) {
  dlg?.addEventListener('click', (ev) => {
    if (ev.target !== dlg) return
    const r = dlg.getBoundingClientRect()
    if (ev.clientX < r.left || ev.clientX > r.right || ev.clientY < r.top || ev.clientY > r.bottom) dlg.close()
  })
}
wireDialogBackdropClose(drawer)
document.getElementById('drawer-close')?.addEventListener('click', () => drawer.close())

const participateDlg = document.getElementById('participate-dialog')
wireDialogBackdropClose(participateDlg)
const openParticipate = () => participateDlg?.showModal?.()
document.getElementById('open-participate-btn')?.addEventListener('click', openParticipate)
document.getElementById('rules-participate-btn')?.addEventListener('click', openParticipate)
document.getElementById('participate-close')?.addEventListener('click', () => participateDlg.close())
document.getElementById('copy-sample-json')?.addEventListener('click', () => {
  const code = document.getElementById('sample-json-code')?.textContent || ''
  copyText(code, '已复制标准参赛 JSON 模板')
})

/* ---------- Bootstrap Leaderboard ---------- */
async function init() {
  if (location.hash === '#panel-factor' || location.hash === '#track-factor' || location.hash === '#factor') switchTrack('factor')
  try {
    const res = await fetch('./data/leaderboard.json', { cache: 'no-cache' })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const data = await res.json()
    state.data = data

    document.getElementById('season-title').textContent = data.season || 'GuGu 量化公开赛'
    document.getElementById('market-source-badge').textContent = data.marketSource || '真实公开收盘行情驱动'
    document.getElementById('kpi-trade-date').textContent = data.asOfTradeDate || '--'
    const upd = data.updatedAt ? new Date(data.updatedAt).toLocaleString('zh-CN', { hour12: false }) : '--'
    document.getElementById('kpi-updated-at').textContent = `最近自动清算：${upd}`

    document.getElementById('count-futures').textContent = `${(data.futuresLeaderboard || []).length}`
    document.getElementById('count-factor').textContent = `${(data.factorLeaderboard || []).length}`

    const topFut = data.futuresLeaderboard?.[0]
    if (topFut) {
      document.getElementById('kpi-futures-top').textContent = `${fmtNum(topFut.scores.total, 1)} 分`
      const deltaEl = document.getElementById('kpi-futures-delta')
      deltaEl.textContent = fmtSignedPct(topFut.metrics.totalReturnPercent, 1, true)
      deltaEl.className = `kpi-chip mono ${topFut.metrics.totalReturnPercent >= 0 ? 'up' : 'down'}`
      document.getElementById('kpi-futures-sub').textContent = `领跑：${topFut.codeName.split('·')[0].trim()} · ${topFut.modeLabel}`
    }

    const topFac = data.factorLeaderboard?.[0]
    if (topFac) {
      document.getElementById('kpi-factor-top').textContent = `${fmtInt(topFac.scores.monthlyPoints)} 积分`
      document.getElementById('kpi-factor-oos').textContent = `OOS IC ${fmtNum(topFac.diagnostics.oosRankIc, 3)}`
      document.getElementById('kpi-factor-sub').textContent = `领跑：${topFac.codeName.split('·')[0].trim()} · 锁仓 ${topFac.oosPeriods} 期`
    }

    ;(data.futuresLeaderboard || []).slice(0, 3).forEach((e) => state.futSelected.add(e.id))
    ;(data.factorLeaderboard || []).slice(0, 3).forEach((e) => state.facSelected.add(e.id))

    renderFuturesTable()
    renderFactorTable()
  } catch (err) {
    const banner = document.getElementById('arena-error-banner')
    banner.textContent = `加载公开赛清算快照失败：${err.message || err}。请先执行 node scripts/arena-settle.mjs 生成 site/arena/data/leaderboard.json。`
    banner.hidden = false
  }
}

init()
