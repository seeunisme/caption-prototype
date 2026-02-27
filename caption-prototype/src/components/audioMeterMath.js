const EPS = 1e-6

export function getWindowSamples(buffer, windowMs, now) {
  const cutoff = now - windowMs
  return buffer.filter((s) => s.t >= cutoff)
}

export function meanRms(samples) {
  if (!samples.length) return 0
  let sum = 0
  for (const s of samples) sum += s.rms
  return sum / samples.length
}

export function meanAbsDelta(samples) {
  if (samples.length < 2) return 0
  let sum = 0
  for (let i = 1; i < samples.length; i++) {
    sum += Math.abs(samples[i].rms - samples[i - 1].rms)
  }
  return sum / (samples.length - 1)
}

export function normalizedDelta(samples) {
  const mean = meanRms(samples)
  return meanAbsDelta(samples) / (mean + EPS)
}
