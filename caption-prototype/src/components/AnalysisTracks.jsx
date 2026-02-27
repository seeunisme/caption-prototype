import { useEffect, useRef, useState } from 'react'
import { valenceToColor } from '../utils/mapper'

const SAMPLE_MS  = 50    // 20 samples/sec
const HISTORY_N  = 300   // 15s buffer
const WINDOW_S   = 10    // seconds visible in tempo graph

function clamp(x, a, b) { return Math.max(a, Math.min(b, x)) }

// ─── Generic 0..1 scrolling bar graph ──────────────────────────────────────
// Start with empty history → newest bars appear at right edge, scroll left.
function GraphTrack({ label, unit, value, min = 0, max = 1, color = 'rgba(255,255,255,1)' }) {
  const valueRef  = useRef(value)
  const histRef   = useRef([])          // start empty — data builds from right
  const canvasRef = useRef(null)

  valueRef.current = value

  useEffect(() => {
    const id = setInterval(() => {
      histRef.current.push(valueRef.current)
      if (histRef.current.length > HISTORY_N) histRef.current.shift()
    }, SAMPLE_MS)
    return () => clearInterval(id)
  }, [])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    let raf

    const tick = () => {
      const W = canvas.clientWidth
      const H = canvas.clientHeight
      if (!W || !H) { raf = requestAnimationFrame(tick); return }
      if (canvas.width !== W || canvas.height !== H) {
        canvas.width = W; canvas.height = H
      }
      const ctx = canvas.getContext('2d')
      ctx.clearRect(0, 0, W, H)

      // Horizontal grid at 25 / 50 / 75 %
      ;[0.25, 0.5, 0.75].forEach(t => {
        const y = Math.round(H * (1 - t))
        ctx.fillStyle = t === 0.5 ? 'rgba(255,255,255,0.10)' : 'rgba(255,255,255,0.05)'
        ctx.fillRect(0, y, W, 1)
        ctx.fillStyle = 'rgba(255,255,255,0.18)'
        ctx.font = '8px "Courier New"'
        ctx.fillText(Math.round(t * 100), 3, y - 2)
      })
      ctx.fillStyle = 'rgba(255,255,255,0.12)'
      ctx.fillRect(0, 0, W, 1)
      ctx.fillRect(0, H - 1, W, 1)

      // Bars — newest at right edge, oldest scroll left
      const BW = 2, GAP = 1
      const visible = Math.floor(W / (BW + GAP))
      const slice = histRef.current.slice(-visible)

      slice.forEach((v, i) => {
        const norm = (clamp(v, min, max) - min) / (max - min)
        const barH = Math.max(1, norm * H)
        // Right-anchored: newest bar at far right
        const x = W - (slice.length - i) * (BW + GAP)
        const y = H - barH
        const age = (i + 1) / slice.length
        ctx.globalAlpha = 0.2 + age * 0.7
        ctx.fillStyle = color
        ctx.fillRect(x, y, BW, barH)
      })
      ctx.globalAlpha = 1

      // Current-value dashed line
      const cv = clamp(valueRef.current, min, max)
      const lineY = Math.round(H * (1 - (cv - min) / (max - min)))
      ctx.save()
      ctx.setLineDash([3, 4])
      ctx.strokeStyle = color.replace(/[\d.]+\)$/, '0.45)')
      ctx.lineWidth = 1
      ctx.beginPath(); ctx.moveTo(0, lineY); ctx.lineTo(W, lineY); ctx.stroke()
      ctx.restore()

      raf = requestAnimationFrame(tick)
    }

    tick()
    return () => cancelAnimationFrame(raf)
  }, [min, max, color])

  const pct = Math.round(((clamp(value, min, max) - min) / (max - min)) * 100)

  return (
    <div className="graph-track">
      <div className="graph-track-header">
        <span className="graph-track-label">{label}</span>
        <span className="graph-track-unit">{unit}</span>
        <span className="graph-track-readout">{pct}%</span>
      </div>
      <canvas ref={canvasRef} className="graph-canvas" />
    </div>
  )
}

// ─── Valence: bidirectional from center (-1..+1) ─────────────────────────
function ValenceGraphTrack({ value }) {
  const valueRef  = useRef(value)
  const histRef   = useRef([])
  const canvasRef = useRef(null)

  valueRef.current = value

  useEffect(() => {
    const id = setInterval(() => {
      histRef.current.push(valueRef.current)
      if (histRef.current.length > HISTORY_N) histRef.current.shift()
    }, SAMPLE_MS)
    return () => clearInterval(id)
  }, [])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    let raf

    const tick = () => {
      const W = canvas.clientWidth
      const H = canvas.clientHeight
      if (!W || !H) { raf = requestAnimationFrame(tick); return }
      if (canvas.width !== W || canvas.height !== H) {
        canvas.width = W; canvas.height = H
      }
      const ctx = canvas.getContext('2d')
      ctx.clearRect(0, 0, W, H)

      const cy = Math.round(H / 2)

      ctx.fillStyle = 'rgba(255,255,255,0.12)'
      ctx.fillRect(0, 0, W, 1)
      ctx.fillRect(0, H - 1, W, 1)
      ctx.fillRect(0, cy, W, 1)

      ctx.fillStyle = 'rgba(255,255,255,0.18)'
      ctx.font = '8px "Courier New"'
      ctx.fillText('+1', 3, 10)
      ctx.fillText(' 0', 3, cy - 2)
      ctx.fillText('-1', 3, H - 3)

      const BW = 2, GAP = 1
      const visible = Math.floor(W / (BW + GAP))
      const slice = histRef.current.slice(-visible)

      slice.forEach((v, i) => {
        const norm = clamp(v, -1, 1)
        const barH = Math.max(1, Math.abs(norm) * cy)
        const x = W - (slice.length - i) * (BW + GAP)
        const y = norm >= 0 ? cy - barH : cy
        const age = (i + 1) / slice.length
        ctx.globalAlpha = 0.2 + age * 0.7
        ctx.fillStyle = valenceToColor(v)
        ctx.fillRect(x, y, BW, barH)
      })
      ctx.globalAlpha = 1

      const cv = clamp(valueRef.current, -1, 1)
      const lineY = Math.round(cy - cv * cy)
      ctx.save()
      ctx.setLineDash([3, 4])
      ctx.strokeStyle = valenceToColor(valueRef.current)
      ctx.globalAlpha = 0.5
      ctx.lineWidth = 1
      ctx.beginPath(); ctx.moveTo(0, lineY); ctx.lineTo(W, lineY); ctx.stroke()
      ctx.restore()
      ctx.globalAlpha = 1

      raf = requestAnimationFrame(tick)
    }

    tick()
    return () => cancelAnimationFrame(raf)
  }, [])

  const sign = value >= 0 ? '+' : ''
  return (
    <div className="graph-track">
      <div className="graph-track-header">
        <span className="graph-track-label">VALENCE</span>
        <span className="graph-track-unit">→ color</span>
        <span className="graph-track-readout" style={{ color: valenceToColor(value) }}>
          {sign}{value.toFixed(2)}
        </span>
      </div>
      <canvas ref={canvasRef} className="graph-canvas" />
    </div>
  )
}

// ─── Tempo: word-onset pulse display ────────────────────────────────────────
// Each word appearing in the transcript fires a pulse that decays over time.
// Scrolls right→left at a fixed pixel/ms rate, like a drum machine roll.
const TEMPO_DECAY_MS = 350   // pulse height decays to 0 over this many ms
const TEMPO_PX_PER_S = 80    // how fast time scrolls (pixels per second)

function TempoGraphTrack({ wordCount }) {
  const wordCountRef  = useRef(wordCount)
  const prevCountRef  = useRef(wordCount)
  const onsetsRef     = useRef([])   // performance.now() timestamps of word onsets
  const canvasRef     = useRef(null)
  const [wpm, setWpm] = useState(0)

  // Detect word count increases → record onset timestamps
  useEffect(() => {
    const delta = wordCount - prevCountRef.current
    if (delta > 0) {
      const now = performance.now()
      for (let i = 0; i < delta; i++) onsetsRef.current.push(now)
    }
    prevCountRef.current = wordCount
  }, [wordCount])

  // WPM readout, updated every second
  useEffect(() => {
    const id = setInterval(() => {
      const now = performance.now()
      const recent = onsetsRef.current.filter(t => now - t < 5000)
      setWpm(Math.round(recent.length / 5 * 60))
    }, 500)
    return () => clearInterval(id)
  }, [])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    let raf

    const tick = () => {
      const W = canvas.clientWidth
      const H = canvas.clientHeight
      if (!W || !H) { raf = requestAnimationFrame(tick); return }
      if (canvas.width !== W || canvas.height !== H) {
        canvas.width = W; canvas.height = H
      }
      const ctx = canvas.getContext('2d')
      ctx.clearRect(0, 0, W, H)

      const now = performance.now()
      const windowMs = (W / TEMPO_PX_PER_S) * 1000  // ms of history that fits in canvas

      // Prune old onsets
      onsetsRef.current = onsetsRef.current.filter(t => now - t < windowMs + TEMPO_DECAY_MS)

      // Borders
      ctx.fillStyle = 'rgba(255,255,255,0.12)'
      ctx.fillRect(0, 0, W, 1)
      ctx.fillRect(0, H - 1, W, 1)

      // Vertical time grid every 1 second
      const pxPerMs = TEMPO_PX_PER_S / 1000
      for (let s = 1; s * 1000 < windowMs + 1000; s++) {
        const x = Math.round(W - s * 1000 * pxPerMs)
        if (x < 0) break
        ctx.fillStyle = 'rgba(255,255,255,0.06)'
        ctx.fillRect(x, 0, 1, H)
        ctx.fillStyle = 'rgba(255,255,255,0.15)'
        ctx.font = '8px "Courier New"'
        ctx.fillText(`-${s}s`, x + 2, H - 3)
      }

      // Draw each word-onset pulse
      onsetsRef.current.forEach(t => {
        const age = now - t
        if (age > windowMs) return

        const x = Math.round(W - age * pxPerMs)
        const decay = Math.max(0, 1 - age / TEMPO_DECAY_MS)
        const barH = Math.round(decay * H)

        // Main pulse bar
        ctx.globalAlpha = 0.25 + decay * 0.65
        ctx.fillStyle = 'rgba(255,210,80,1)'
        ctx.fillRect(x - 1, H - barH, 3, barH)

        // Tail: faint extension showing the onset marker even after decay
        if (decay <= 0) {
          ctx.globalAlpha = 0.12
          ctx.fillRect(x, 0, 1, H)
        }
      })
      ctx.globalAlpha = 1

      raf = requestAnimationFrame(tick)
    }

    tick()
    return () => cancelAnimationFrame(raf)
  }, [])

  return (
    <div className="graph-track">
      <div className="graph-track-header">
        <span className="graph-track-label">RHYTHM</span>
        <span className="graph-track-unit">→ letter spacing · word onsets</span>
        <span className="graph-track-readout">{wpm} wpm</span>
      </div>
      <canvas ref={canvasRef} className="graph-canvas" />
    </div>
  )
}

// ─── Main export ───────────────────────────────────────────────────────────
export default function AnalysisTracks({ valence, arousal, loudness, rhythm, rhythmWps = 0, wordCount = 0 }) {
  return (
    <div className="analysis-tracks">
      <GraphTrack
        label="LOUDNESS"
        unit="→ font size"
        value={loudness}
        color="rgba(255,255,255,1)"
      />
      <GraphTrack
        label="AROUSAL"
        unit="→ font weight"
        value={arousal}
        color="rgba(160,170,255,1)"
      />
      <ValenceGraphTrack value={valence} />
      <TempoGraphTrack wordCount={wordCount} />
    </div>
  )
}
