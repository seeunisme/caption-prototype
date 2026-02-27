/**
 * Analyzes the emotional valence of spoken text using Claude Haiku.
 * Returns a value from -1.0 (very negative) to 1.0 (very positive).
 *
 * @param {string} text - The transcript text to analyze
 * @param {AbortSignal} [signal] - Optional AbortSignal to cancel the request
 * @returns {Promise<number>} Valence score in [-1, 1]
 */
export async function analyzeValence(text, signal) {
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    signal,
    method: 'POST',
    headers: {
      'x-api-key': import.meta.env.VITE_ANTHROPIC_API_KEY,
      'anthropic-version': '2023-06-01',
      'content-type': 'application/json',
      'anthropic-dangerous-direct-browser-access': 'true',
    },
    body: JSON.stringify({
      model: 'claude-haiku-4-5-20251001',
      max_tokens: 10,
      messages: [
        {
          role: 'user',
          content: `Rate the emotional valence of this spoken text.\nReturn ONLY a number from -1.0 (very negative) to 1.0 (very positive).\nText: "${text}"`,
        },
      ],
    }),
  })

  if (!res.ok) {
    const body = await res.json().catch(() => null)
    console.error('[Valence] API error body:', body)
    throw new Error(`Anthropic API error: ${res.status}`)
  }

  const data = await res.json()
  const v = parseFloat(data.content[0].text)
  return isNaN(v) ? 0 : Math.max(-1, Math.min(1, v))
}
