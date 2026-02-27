import { useState, useEffect, useRef, useCallback } from 'react'
import AudioMeter from './components/AudioMeter'
import SpeechToText from './components/SpeechToText'
import AnalysisTracks from './components/AnalysisTracks'
import CaptionStage from './components/CaptionStage'
import { loudnessToFontSizePx, mapScoresToStyle, valenceToColor } from './utils/mapper'
import { analyzeValence } from './utils/analyzeValence'
import './App.css'

const MAX_TOKENS = 16
const SPACING_MAX_EM = 0.1
const WPS_SLOW = 1.5
const WPS_FAST = 3.5
const SHOW_DEBUG_HUD = true

function calculateDisplayDuration(text) {
  if (!text) return 0
  const words = text.trim().split(/\s+/).length

  if (words <= 2) return 1000 + (words - 1) * 250
  if (words <= 8) return 2000
  return Math.min(3000, 2000 + (words - 8) * 100)
}

function splitWords(text) {
  const normalized = (text ?? '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  if (!normalized) return []
  return normalized.split(' ').filter(Boolean)
}

function clamp(x, min, max) {
  return Math.max(min, Math.min(max, x))
}

function rhythmFromWps(wps) {
  if (wps <= WPS_SLOW) return 1
  if (wps >= WPS_FAST) return 0
  return clamp(1 - (wps - WPS_SLOW) / (WPS_FAST - WPS_SLOW), 0, 1)
}

function App() {
  const [isListening, setIsListening] = useState(false)
  const [sttStatus, setSttStatus] = useState('idle')
  const [sttError, setSttError] = useState('')
  const [loudness, setLoudness] = useState(0)
  const [tokens, setTokens] = useState([])
  const [isInterim, setIsInterim] = useState(false)
  const [valence, setValence] = useState(0)
  const [arousal, setArousal] = useState(0)
  const [rhythm, setRhythm] = useState(0)
  const [latestWps, setLatestWps] = useState(0)
  const [noiseFloor, setNoiseFloor] = useState(0)
  const [peak, setPeak] = useState(0)
  const [meanRmsShort, setMeanRmsShort] = useState(0)
  const [debugLoudNorm, setDebugLoudNorm] = useState(0)
  const [silence, setSilence] = useState(true)
  const [isCalibrating, setIsCalibrating] = useState(false)

  const clearTimerRef = useRef(null)
  const valenceAbortRef = useRef(null)
  const speechRef = useRef(null)
  const activeChunkIndexRef = useRef(-1)
  const tokenIdRef = useRef(0)
  const utteranceStartRef = useRef(null)
  const liveStyleRef = useRef({
    color: '#fff',
    wght: 600,
    fontSizePx: 36,
    letterSpacingEm: 0,
  })
  const loudNormRef = useRef(0)
  const arousalRef = useRef(0)
  const loudNormHistoryRef = useRef([]) // [{t: timestamp, v: loudNorm}] rolling 2s buffer
  const wordFirstSeenRef = useRef({})   // {wordIndex: timestamp} - when each word position first appeared

  const isDev = import.meta.env.DEV

  const handleSignalChange = useCallback((signal) => {
    loudNormRef.current = signal.loudNorm
    arousalRef.current = signal.arousal
    // Maintain rolling 2s loudNorm history for per-word timing lookup
    const now = performance.now()
    loudNormHistoryRef.current.push({ t: now, v: signal.loudNorm })
    const cutoff = now - 2000
    while (loudNormHistoryRef.current.length > 1 && loudNormHistoryRef.current[0].t < cutoff) {
      loudNormHistoryRef.current.shift()
    }
    setLoudness(signal.loudNorm)
    setDebugLoudNorm(signal.loudNorm)
    setArousal(signal.arousal)
    setMeanRmsShort(signal.meanRmsShort)
    setNoiseFloor(signal.noiseFloor)
    setPeak(signal.peak)
    setSilence(Boolean(signal.silence))
    setIsCalibrating(signal.isCalibrating)
  }, [])

  const mappedStyle = mapScoresToStyle({
    valence,
    arousal,
    loudness,
    rhythm: 0,
  })

  useEffect(() => {
    liveStyleRef.current = {
      color: mappedStyle.color,
      wght: mappedStyle.fontWeight ?? 600,
      fontSizePx: Number.parseFloat(mappedStyle.fontSize) || 36,
      letterSpacingEm: 0,
    }
  }, [mappedStyle.color, mappedStyle.fontWeight, mappedStyle.fontSize])

  const clearCaption = useCallback(() => {
    setTokens([])
    setIsInterim(false)
  }, [])

  const cancelClearTimer = useCallback(() => {
    if (!clearTimerRef.current) return
    clearTimeout(clearTimerRef.current)
    clearTimerRef.current = null
  }, [])

  const applyChunk = useCallback(({ idx, text, isFinal }) => {
    const normalizedIdx = Number.isInteger(idx) ? idx : activeChunkIndexRef.current
    const normalizedText = (typeof text === 'string' ? text : '')
      .replace(/[\u200B-\u200D\uFEFF]/g, '')
      .replace(/\s+/g, ' ')
      .trim()

    if (
      Number.isInteger(normalizedIdx) &&
      normalizedIdx >= 0 &&
      normalizedIdx !== activeChunkIndexRef.current
    ) {
      activeChunkIndexRef.current = normalizedIdx
      utteranceStartRef.current = null
      wordFirstSeenRef.current = {}
      cancelClearTimer()
      setTokens([])
    }

    if (!normalizedText) {
      if (!isFinal) {
        setIsInterim(false)
        setTokens([])
      }
      return
    }

    const words = splitWords(normalizedText)

    if (!words.length) return

    if (!isFinal && utteranceStartRef.current == null) {
      utteranceStartRef.current = performance.now()
    }

    setIsInterim(!isFinal)

    // Capture current time before setTokens (used for final-only word fallback)
    const capturedNow = performance.now()

    setTokens((prevTokens) => {
      const live = liveStyleRef.current
      const nextTokens = []
      let wordsReplaced = 0
      let appendedIdx = 0

      for (let i = 0; i < words.length; i++) {
        const prev = prevTokens[i]
        if (prev) {
          if (prev.text === words[i]) {
            // Same word at same position — preserve style as-is
            nextTokens.push({ ...prev })
          } else {
            // Text changed — keep style snapshot, replace text only
            nextTokens.push({ ...prev, text: words[i] })
            wordsReplaced += 1
          }
        } else {
          // Record first time this word position is seen
          if (wordFirstSeenRef.current[i] === undefined) {
            // Final-only word (e.g. last word never appeared in interim):
            // scan backward in history for the last moment speech was audible.
            // Avoids placing the window in the post-speech silence that STT adds.
            const hist = loudNormHistoryRef.current
            let refTime = capturedNow
            for (let j = hist.length - 1; j >= 0; j--) {
              if (hist[j].v > 0.05) { refTime = hist[j].t; break }
            }
            wordFirstSeenRef.current[i] = refTime
          }
          // Peak loudNorm over 300ms window ending at first-seen time
          // Peak (not avg) preserves contrast between quiet and loud words
          const wordTime = wordFirstSeenRef.current[i]
          const from = wordTime - 300
          const history = loudNormHistoryRef.current
          let peak = 0
          for (const entry of history) {
            if (entry.t >= from && entry.t <= wordTime && entry.v > peak) peak = entry.v
          }
          const wordLoudNorm = peak > 0 ? peak : loudNormRef.current
          const fontSizePx = loudnessToFontSizePx(wordLoudNorm)
          const wght = Math.round(400 + arousalRef.current * 500)
          // Per-word letterSpacing: compute local WPS at moment this word appeared
          const uttStart = utteranceStartRef.current ?? wordTime
          const wordElapsed = Math.max(0.2, (wordTime - uttStart) / 1000)
          const localWps = (i + 1) / wordElapsed
          const letterSpacingEm = rhythmFromWps(localWps) * SPACING_MAX_EM
          if (isDev) console.info('[Token]', words[i], { wordLoudNorm: wordLoudNorm.toFixed(3), fontSizePx: fontSizePx.toFixed(1), wght, letterSpacingEm: letterSpacingEm.toFixed(3) })
          nextTokens.push({
            id: tokenIdRef.current++,
            text: words[i],
            color: live.color,
            wght,
            fontSizePx,
            letterSpacingEm,
          })
          appendedIdx += 1
        }
      }

      if (isDev) {
        console.info('[App]', {
          incomingWordCount: words.length,
          tokenCount: nextTokens.length,
          replacedWordCount: wordsReplaced,
        })
      }

      return nextTokens
    })

    if (!isFinal) {
      setRhythm(0)
      setLatestWps(0)
      cancelClearTimer()
      return
    }

    const now = performance.now()
    const start = utteranceStartRef.current ?? now
    const durationSec = Math.max(0.2, (now - start) / 1000)
    const wps = words.length / (durationSec + 1e-6)
    const rhythmNorm = rhythmFromWps(wps)
    setLatestWps(wps)
    setRhythm(rhythmNorm)
    utteranceStartRef.current = null

    cancelClearTimer()
    const duration = calculateDisplayDuration(normalizedText)
    clearTimerRef.current = setTimeout(() => {
      clearCaption()
      clearTimerRef.current = null
    }, duration)
  }, [cancelClearTimer, clearCaption, isDev])

  const handleInterimTranscript = useCallback((payload) => {
    applyChunk({
      idx: payload?.idx,
      text: payload?.text ?? '',
      isFinal: false,
    })
  }, [applyChunk])

  const handleFinalTranscript = useCallback((payload) => {
    const text = payload?.text ?? ''
    applyChunk({ idx: payload?.idx, text, isFinal: true })

    if (!text.trim()) return

    valenceAbortRef.current?.abort()
    const controller = new AbortController()
    valenceAbortRef.current = controller

    analyzeValence(text, controller.signal)
      .then((v) => {
        setValence(v)
        // 이미 화면에 있는 토큰들의 색도 소급 업데이트
        const color = valenceToColor(v)
        setTokens((prev) => prev.map((t) => ({ ...t, color })))
      })
      .catch((err) => {
        if (err?.name !== 'AbortError') console.error('[Valence]', err)
      })
  }, [applyChunk])

  const handleSttStatusChange = useCallback(({ state, error }) => {
    setSttStatus(state ?? 'idle')
    setSttError(error || '')
  }, [])

  const handleStart = () => {
    speechRef.current?.start()
    setSttStatus('starting')
    setSttError('')
    activeChunkIndexRef.current = -1
    utteranceStartRef.current = null
    tokenIdRef.current = 0
    clearCaption()
    setRhythm(0)
    setLatestWps(0)
    setIsListening(true)
  }

  const handleStop = () => {
    speechRef.current?.stop()
    setSttStatus('idle')
    setSttError('')
    setIsListening(false)
    valenceAbortRef.current?.abort()
    setValence(0)
    clearCaption()
    setLoudness(0)
    setArousal(0)
    setRhythm(0)
    setLatestWps(0)
    activeChunkIndexRef.current = -1
    utteranceStartRef.current = null
    cancelClearTimer()
  }

  useEffect(() => {
    return () => cancelClearTimer()
  }, [cancelClearTimer])

  const captionStyle = mapScoresToStyle({
    valence: isListening ? valence : 0,
    arousal,
    loudness,
    rhythm: isInterim ? 0 : rhythm,
  })

  const visibleTokens = tokens.slice(-MAX_TOKENS)
  const showLeadingEllipsis = tokens.length > MAX_TOKENS
  const mappedFontSizePx = Number.parseFloat(mappedStyle.fontSize) || 28

  return (
    <>
      {isDev && SHOW_DEBUG_HUD && (
        <aside className="debug-hud" aria-label="Audio debug HUD">
          <div className="debug-hud-title">Audio HUD</div>
          <div>noiseFloor: {noiseFloor.toFixed(5)}</div>
          <div>meanRmsShort: {meanRmsShort.toFixed(5)}</div>
          <div>peak: {peak.toFixed(5)}</div>
          <div>loudNorm: {debugLoudNorm.toFixed(3)}</div>
          <div>silence: {String(silence)}</div>
          <div>fontSize: {mappedFontSizePx.toFixed(1)}px</div>
        </aside>
      )}
      <div className="controls">
        <button onClick={handleStart} disabled={isListening}>
          Start
        </button>
        <button onClick={handleStop} disabled={!isListening}>
          Stop
        </button>
      </div>

      <AudioMeter isListening={isListening} onSignalChange={handleSignalChange} />
      <SpeechToText
        ref={speechRef}
        lang="en-US"
        onInterimTranscript={handleInterimTranscript}
        onFinalTranscript={handleFinalTranscript}
        onStatusChange={handleSttStatusChange}
        debug={import.meta.env.DEV}
      />

      <section className="analysis-panel" aria-label="Analysis tracks">
        <h2 className="panel-title">Analysis Tracks</h2>
        <div className="analysis-debug">
          {isCalibrating ? 'Calibrating...' : 'Live'}
          <span className={`stt-status stt-status-${sttStatus}`}>
            STT: {sttStatus}{sttError ? ` (${sttError})` : ''}
          </span>
          <span>noiseFloor: {noiseFloor.toFixed(5)}</span>
          <span>peak: {peak.toFixed(5)}</span>
        </div>
        <AnalysisTracks
          valence={valence}
          arousal={arousal}
          loudness={loudness}
          rhythm={rhythm}
          rhythmWps={latestWps}
          wordCount={tokens.length}
        />
      </section>

      <section className="caption-panel" aria-label="Caption">
        <h2 className="panel-title">Caption Stage</h2>
        <CaptionStage
          tokens={visibleTokens}
          isInterim={isInterim}
          showLeadingEllipsis={showLeadingEllipsis}
          fallbackStyle={captionStyle}
        />
      </section>
    </>
  )
}

export default App
