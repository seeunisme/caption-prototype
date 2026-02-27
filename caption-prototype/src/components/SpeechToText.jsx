import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
} from 'react'

const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition
const WATCHDOG_TIMEOUT_MS = 4000
const WATCHDOG_INTERVAL_MS = 800
const RESTART_DELAY_MS = 150

function normalizeTranscriptText(text) {
  return (text ?? '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function pickBestAlternative(result, previousText = '') {
  if (!result || !result.length) {
    return { text: '', confidence: 0, alternativeCount: 0, wordCount: 0 }
  }

  const previousLength = previousText.length
  let best = {
    text: normalizeTranscriptText(result[0]?.transcript ?? ''),
    confidence: result[0]?.confidence ?? 0,
    score: Number.NEGATIVE_INFINITY,
    alternativeCount: result.length,
    wordCount: 0,
  }

  for (let i = 0; i < result.length; i++) {
    const alternative = result[i]
    if (!alternative) continue
    const text = normalizeTranscriptText(alternative.transcript ?? '')
    if (!text) continue

    const wordCount = text.split(' ').filter(Boolean).length
    const confidence = alternative.confidence ?? 0
    const lengthPenalty = previousLength > 0 ? Math.abs(text.length - previousLength) * 0.01 : 0
    const score = (confidence * 10) - lengthPenalty

    if (score > best.score) {
      best = {
        text,
        confidence,
        score,
        alternativeCount: result.length,
        wordCount,
      }
    }
  }

  if (best.score === Number.NEGATIVE_INFINITY) {
    const fallbackText = normalizeTranscriptText(result[0]?.transcript ?? '')
    const fallbackWordCount = fallbackText ? fallbackText.split(' ').filter(Boolean).length : 0
    return {
      text: fallbackText,
      confidence: result[0]?.confidence ?? 0,
      alternativeCount: result.length,
      wordCount: fallbackWordCount,
    }
  }

  return best
}

/**
 * SpeechToText: Web Speech API continuous recognition.
 * Reports interim and final transcripts separately for game-style overlay behavior.
 * Controlled by imperative ref API: start()/stop().
 * Auto-restarts if recognition ends while listening.
 */
const SpeechToText = forwardRef(function SpeechToText({
  lang = 'en-US',
  onInterimTranscript,
  onFinalTranscript,
  onStatusChange,
  debug = false,
}, ref) {
  const recognitionRef = useRef(null)
  const isListeningRef = useRef(false)
  const sessionIdRef = useRef(0)
  const lastResultAtRef = useRef(0)
  const restartTimerRef = useRef(null)
  const restartInFlightRef = useRef(false)
  const onInterimTranscriptRef = useRef(onInterimTranscript)
  const onFinalTranscriptRef = useRef(onFinalTranscript)
  const onStatusChangeRef = useRef(onStatusChange)
  const debugRef = useRef(debug)
  const previousTextByIndexRef = useRef(new Map())

  useEffect(() => {
    onInterimTranscriptRef.current = onInterimTranscript
    onFinalTranscriptRef.current = onFinalTranscript
    onStatusChangeRef.current = onStatusChange
    debugRef.current = debug
  }, [onInterimTranscript, onFinalTranscript, onStatusChange, debug])

  const emitStatus = useCallback((status) => {
    onStatusChangeRef.current?.(status)
  }, [])

  const debugLog = useCallback((...args) => {
    if (!debugRef.current) return
    console.info('[SpeechToText]', ...args)
  }, [])

  const clearWatchdog = useCallback(() => {
    if (restartTimerRef.current != null) {
      clearInterval(restartTimerRef.current)
      restartTimerRef.current = null
    }
  }, [])

  const teardownRecognition = useCallback(() => {
    if (!recognitionRef.current) return

    try {
      recognitionRef.current.stop()
    } catch (error) {
      debugLog('stop failed during teardown', error)
    }
    try {
      recognitionRef.current.abort()
    } catch (error) {
      debugLog('abort failed during teardown', error)
    }
    recognitionRef.current = null
  }, [debugLog])

  const restartRecognition = useCallback((reason) => {
    if (!isListeningRef.current || !recognitionRef.current || restartInFlightRef.current) {
      return
    }

    restartInFlightRef.current = true
    emitStatus({ state: 'restarting', error: null, detail: reason })
    debugLog('restart requested', reason)

    try {
      recognitionRef.current.abort()
    } catch (error) {
      debugLog('abort failed during restart', error)
    }
  }, [debugLog, emitStatus])

  const createRecognition = useCallback((sessionId) => {
    if (!SpeechRecognition) {
      console.warn('SpeechRecognition not supported (use Chrome)')
      return null
    }

    const recognition = new SpeechRecognition()
    recognition.continuous = true
    recognition.interimResults = true
    recognition.maxAlternatives = 5
    recognition.lang = lang

    recognition.onstart = () => {
      if (sessionId !== sessionIdRef.current || recognitionRef.current !== recognition) return
      restartInFlightRef.current = false
      emitStatus({ state: 'listening', error: null, detail: 'onstart' })
      debugLog('onstart')
    }

    recognition.onresult = (event) => {
      if (!isListeningRef.current) return
      if (sessionId !== sessionIdRef.current || recognitionRef.current !== recognition) return

      const preferredIdx = event.resultIndex
      const latestIdx = event.results.length - 1
      const i = preferredIdx >= 0 ? preferredIdx : latestIdx
      const result = event.results[i] || event.results[latestIdx]
      if (!result || !result[0]) return

      lastResultAtRef.current = performance.now()
      const rawText = result[0]?.transcript ?? ''
      const previousText = previousTextByIndexRef.current.get(i) ?? ''
      const picked = pickBestAlternative(result, previousText)
      const text = normalizeTranscriptText(picked.text)
      if (!text) {
        previousTextByIndexRef.current.delete(i)
        onInterimTranscriptRef.current?.({ idx: i, text: '' })
        return
      }
      previousTextByIndexRef.current.set(i, text)

      if (result.isFinal) {
        onFinalTranscriptRef.current?.({ idx: i, text })
      } else {
        onInterimTranscriptRef.current?.({ idx: i, text })
      }

      debugLog('onresult', {
        idx: i,
        isFinal: result.isFinal,
        confidence: picked.confidence,
        rawText,
        normalizedText: text,
        textLength: text.length,
        wordCount: text.split(/\s+/).length,
        alternativeCount: picked.alternativeCount,
      })
    }
    
    recognition.onerror = (event) => {
      if (sessionId !== sessionIdRef.current || recognitionRef.current !== recognition) return

      if (event.error === 'aborted') {
        debugLog('onerror aborted')
        emitStatus({
          state: isListeningRef.current ? 'restarting' : 'idle',
          error: event.error,
          detail: 'onerror',
        })
        return
      }

      console.warn('SpeechRecognition error:', event.error)
      emitStatus({
        state: 'error',
        error: event.error,
        detail: 'onerror',
      })
      debugLog('onerror', event.error)
    }

    recognition.onend = () => {
      if (sessionId !== sessionIdRef.current || recognitionRef.current !== recognition) return
      debugLog('onend', { isListening: isListeningRef.current })

      if (!isListeningRef.current) {
        emitStatus({ state: 'idle', error: null, detail: 'onend' })
        return
      }

      emitStatus({ state: 'restarting', error: null, detail: 'onend' })
      setTimeout(() => {
        if (!isListeningRef.current) return
        if (sessionId !== sessionIdRef.current || recognitionRef.current !== recognition) return
        setTimeout(() => {
          try {
            recognition.start()
          } catch (error) {
            console.warn('SpeechRecognition restart failed:', error)
            emitStatus({ state: 'error', error: 'restart-failed', detail: String(error) })
          }
        }, 0)
      }, RESTART_DELAY_MS)
    }

    return recognition
  }, [debugLog, emitStatus, lang])

  const startWatchdog = useCallback(() => {
    clearWatchdog()
    restartTimerRef.current = setInterval(() => {
      if (!isListeningRef.current) return
      if (!recognitionRef.current) return
      const elapsed = performance.now() - lastResultAtRef.current
      if (elapsed < WATCHDOG_TIMEOUT_MS) return
      lastResultAtRef.current = performance.now()
      restartRecognition('watchdog-timeout')
    }, WATCHDOG_INTERVAL_MS)
  }, [clearWatchdog, restartRecognition])

  const start = useCallback(() => {
    if (isListeningRef.current) return
    isListeningRef.current = true
    sessionIdRef.current += 1
    lastResultAtRef.current = performance.now()
    restartInFlightRef.current = false
    previousTextByIndexRef.current.clear()
    emitStatus({ state: 'starting', error: null, detail: 'start' })

    if (!recognitionRef.current) {
      recognitionRef.current = createRecognition(sessionIdRef.current)
      if (!recognitionRef.current) {
        isListeningRef.current = false
        emitStatus({ state: 'error', error: 'unsupported', detail: 'no-speech-recognition' })
        return
      }
    }

    try {
      recognitionRef.current.start()
      debugLog('start called')
      startWatchdog()
    } catch (error) {
      console.warn('Failed to start recognition:', error)
      emitStatus({ state: 'error', error: 'start-failed', detail: String(error) })
    }
  }, [createRecognition, debugLog, emitStatus, startWatchdog])

  const stop = useCallback(() => {
    isListeningRef.current = false
    restartInFlightRef.current = false
    clearWatchdog()
    teardownRecognition()
    previousTextByIndexRef.current.clear()
    onInterimTranscriptRef.current?.({ idx: -1, text: '' })
    emitStatus({ state: 'idle', error: null, detail: 'stop' })
    debugLog('stop called')
  }, [clearWatchdog, debugLog, emitStatus, teardownRecognition])

  useImperativeHandle(ref, () => ({
    start,
    stop,
  }), [start, stop])

  useEffect(() => {
    return () => {
      isListeningRef.current = false
      clearWatchdog()
      teardownRecognition()
    }
  }, [clearWatchdog, teardownRecognition])

  return null
})

export default SpeechToText
