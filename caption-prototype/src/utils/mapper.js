/**
 * Maps emotion/audio scores to caption CSS.
 * Valence (-1..1) → color gradient (negative: magenta/red, neutral: white, positive: green)
 * Arousal (0..1) → fontWeight 400–900 (Inter variable)
 * Loudness (0..1) → fontSize 28px–64px
 * Rhythm (0..1, slow->fast mapped externally) → letterSpacing 0em–0.10em
 */
export function mapScoresToStyle({ valence, arousal, loudness, rhythm }) {
  const v = clamp(valence, -1, 1)
  const a = clamp(arousal, 0, 1)
  const l = clamp(loudness, 0, 1)
  const r = clamp(rhythm, 0, 1)

  const color = valenceToColor(v)
  const wght = Math.round(400 + a * 500)
  const fontSize = `${loudnessToFontSizePx(l)}px`
  const letterSpacing = `${r * 0.1}em`

  return {
    color,
    fontWeight: wght,
    fontVariationSettings: `"wght" ${wght}`,
    fontSize,
    letterSpacing,
  }
}

export function loudnessToFontSizePx(loudness) {
  const l = clamp(loudness, 0, 1)
  const loudCurve = Math.pow(l, 0.6)
  return 28 + (64 - 28) * loudCurve
}

function clamp(x, min, max) {
  return Math.max(min, Math.min(max, x))
}

/**
 * Maps valence (-1..1) to color gradient:
 * - Negative (-1): magenta/red
 * - Neutral (0): white
 * - Positive (+1): green
 * Ensures good readability with sufficient contrast
 */
export function valenceToColor(v) {
  const c = Math.max(-1, Math.min(1, v))
  if (c < 0) {
    // white → #FF2B3A
    const t = -c
    const g = Math.round(255 + (43 - 255) * t)
    const b = Math.round(255 + (58 - 255) * t)
    return `rgb(255, ${g}, ${b})`
  } else if (c > 0) {
    // white → #BFFF00
    const t = c
    const r = Math.round(255 + (191 - 255) * t)
    const b = Math.round(255 * (1 - t))
    return `rgb(${r}, 255, ${b})`
  } else {
    return '#FFFFFF'
  }
}
