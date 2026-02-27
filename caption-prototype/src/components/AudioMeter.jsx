import { useEffect, useRef } from 'react'
import {
  getWindowSamples,
  meanRms,
  normalizedDelta,
} from './audioMeterMath'

const EPS = 1e-6
const CALIBRATION_MS = 1000
const SHORT_WINDOW_MS = 250
const AROUSAL_WINDOW_MS = 700
const HISTORY_MS = 2000
const ATTACK_ALPHA = 0.35
const RELEASE_ALPHA = 0.12
const TRIM_RATIO = 0.1
const NOISE_FLOOR_MAX = 0.02
const PEAK_DECAY = 0.995

function clamp(x, min, max) {
  return Math.max(min, Math.min(max, x))
}

function trimmedMean(values, trimRatio = TRIM_RATIO) {
  if (!values.length) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const trim = Math.floor(sorted.length * trimRatio)
  const start = clamp(trim, 0, sorted.length - 1)
  const end = clamp(sorted.length - trim, start + 1, sorted.length)
  const slice = sorted.slice(start, end)
  const sum = slice.reduce((acc, v) => acc + v, 0)
  return sum / Math.max(1, slice.length)
}

/**
 * AudioMeter:
 * - Samples RMS with getFloatTimeDomainData in RAF.
 * - Calibrates noise floor for 1s on start.
 * - Emits normalized loudness + variability-based arousal.
 */
export default function AudioMeter({ isListening, onSignalChange }) {
  const rafIdRef = useRef(null)
  const streamRef = useRef(null)
  const audioContextRef = useRef(null)
  const samplesRef = useRef([])
  const calibrationSamplesRef = useRef([])
  const calibrationStartRef = useRef(0)
  const isCalibratingRef = useRef(false)
  const noiseFloorRef = useRef(0.0005)
  const arousalRef = useRef(0)
  const peakRef = useRef(0.0008)

  useEffect(() => {
    if (!isListening) {
      if (rafIdRef.current != null) {
        cancelAnimationFrame(rafIdRef.current)
        rafIdRef.current = null
      }
      if (audioContextRef.current) {
        audioContextRef.current.close()
        audioContextRef.current = null
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop())
        streamRef.current = null
      }

      samplesRef.current = []
      calibrationSamplesRef.current = []
      isCalibratingRef.current = false
      arousalRef.current = 0

      onSignalChange({
        loudNorm: 0,
        arousal: 0,
        meanRmsShort: 0,
        noiseFloor: noiseFloorRef.current,
        peak: 0,
        silence: true,
        isCalibrating: false,
      })
      return
    }

    let cancelled = false

    async function start() {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop())
          return
        }
        streamRef.current = stream

        const audioContext = new (window.AudioContext || window.webkitAudioContext)()
        audioContextRef.current = audioContext

        const source = audioContext.createMediaStreamSource(stream)
        const analyser = audioContext.createAnalyser()
        analyser.fftSize = 1024
        analyser.smoothingTimeConstant = 0.1
        source.connect(analyser)

        const dataArray = new Float32Array(analyser.fftSize)
        calibrationStartRef.current = performance.now()
        calibrationSamplesRef.current = []
        isCalibratingRef.current = true
        console.info('[AudioMeter] calibration started')

        function computeRms() {
          if (cancelled || !isListening) return

          const now = performance.now()
          analyser.getFloatTimeDomainData(dataArray)

          let sumSq = 0
          for (let i = 0; i < dataArray.length; i++) {
            const n = dataArray[i]
            sumSq += n * n
          }
          const rms = Math.sqrt(sumSq / dataArray.length)

          samplesRef.current.push({ t: now, rms })
          const cutoff = now - HISTORY_MS
          while (samplesRef.current.length && samplesRef.current[0].t < cutoff) {
            samplesRef.current.shift()
          }

          if (isCalibratingRef.current) {
            calibrationSamplesRef.current.push(rms)
            if (now - calibrationStartRef.current >= CALIBRATION_MS) {
              const robustFloor = trimmedMean(calibrationSamplesRef.current, TRIM_RATIO)
              noiseFloorRef.current = clamp(robustFloor, 0.0001, NOISE_FLOOR_MAX)
              isCalibratingRef.current = false
              console.info('[AudioMeter] calibration completed', {
                samples: calibrationSamplesRef.current.length,
                noiseFloor: noiseFloorRef.current,
              })
            }
          }

          const shortSamples = getWindowSamples(samplesRef.current, SHORT_WINDOW_MS, now)
          const longSamples = getWindowSamples(samplesRef.current, AROUSAL_WINDOW_MS, now)
          const meanRmsShort = meanRms(shortSamples)
          const noiseFloor = noiseFloorRef.current
          const silence = meanRmsShort < noiseFloor * 1.5

          const recentLoud = samplesRef.current.map((s) => s.rms)
          const rollingPeakRaw = recentLoud.length ? Math.max(...recentLoud) : noiseFloor * 1.6
          peakRef.current = Math.max(
            peakRef.current * PEAK_DECAY,
            rollingPeakRaw,
            meanRmsShort,
            noiseFloor * 1.6,
          )
          const peak = Math.max(peakRef.current, noiseFloor * 1.6)

          let loudNorm = clamp(
            (meanRmsShort - noiseFloor) / (peak - noiseFloor + EPS),
            0,
            1,
          )
          if (silence) loudNorm *= 0.5

          const varRaw = normalizedDelta(longSamples)
          const targetArousal = silence ? 0 : clamp(varRaw * 8.0, 0, 1)
          const alpha = targetArousal > arousalRef.current ? ATTACK_ALPHA : RELEASE_ALPHA
          arousalRef.current += (targetArousal - arousalRef.current) * alpha

          onSignalChange({
            loudNorm,
            arousal: arousalRef.current,
            meanRmsShort,
            noiseFloor,
            peak,
            silence,
            isCalibrating: isCalibratingRef.current,
          })

          rafIdRef.current = requestAnimationFrame(computeRms)
        }

        rafIdRef.current = requestAnimationFrame(computeRms)
      } catch (err) {
        if (!cancelled) console.error('AudioMeter:', err)
      }
    }

    start()

    return () => {
      cancelled = true
      if (rafIdRef.current != null) {
        cancelAnimationFrame(rafIdRef.current)
        rafIdRef.current = null
      }
      if (audioContextRef.current) {
        audioContextRef.current.close()
        audioContextRef.current = null
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop())
        streamRef.current = null
      }
      samplesRef.current = []
      calibrationSamplesRef.current = []
      isCalibratingRef.current = false
    }
  }, [isListening, onSignalChange])

  return null
}
