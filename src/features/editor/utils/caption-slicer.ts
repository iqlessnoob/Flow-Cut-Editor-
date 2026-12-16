export type CaptionIntervalMode = 'two-second' | 'viral-word-burst' | 'original'

export interface CaptionSegment {
  startSec: number
  endSec: number
  text: string
}

export const CAPTION_INTERVAL_MODE_OPTIONS: ReadonlyArray<{
  value: CaptionIntervalMode
  label: string
}> = [
  { value: 'two-second', label: '2-Second Chunks (0–2s, 2–4s, 4–6s...)' },
  { value: 'viral-word-burst', label: 'Viral Word-Burst (2–3 words per cue)' },
  { value: 'original', label: 'Original Timestamps' },
]

export const CAPTION_FONT_DEVANAGARI =
  "'Noto Sans Devanagari', 'Noto Sans Gujarati', 'IBM Plex Sans', sans-serif"
export const CAPTION_FONT_GUJARATI =
  "'Noto Sans Gujarati', 'Noto Sans Devanagari', 'IBM Plex Sans', sans-serif"
export const CAPTION_FONT_MULTILINGUAL =
  "'IBM Plex Sans', 'Noto Sans Devanagari', 'Noto Sans Gujarati', sans-serif"

const DEVANAGARI_RE = /[\u0900-\u097F]/
const GUJARATI_RE = /[\u0A80-\u0AFF]/

export function detectCaptionScriptFont(text: string): string {
  if (GUJARATI_RE.test(text)) return CAPTION_FONT_GUJARATI
  if (DEVANAGARI_RE.test(text)) return CAPTION_FONT_DEVANAGARI
  return CAPTION_FONT_MULTILINGUAL
}

function roundMs(seconds: number): number {
  return Math.max(0, Math.round(seconds * 1000) / 1000)
}

/**
 * Splits text into Unicode-safe words (preserving Devanagari and Gujarati
 * combining vowel marks/viramas cleanly).
 */
export function splitUnicodeWords(text: string): string[] {
  return text
    .trim()
    .split(/\s+/u)
    .map((word) => word.trim())
    .filter(Boolean)
}

function distributeWordsAcrossBins(
  words: readonly string[],
  binCount: number,
  binDurationSec: number,
  startOffsetSec = 0,
): CaptionSegment[] {
  if (words.length === 0 || binCount <= 0) return []

  const effectiveBins = Math.min(binCount, words.length)
  const weights = words.map((word) => Math.max(1, [...word].length))
  const totalWeight = weights.reduce((sum, weight) => sum + weight, 0)
  const segments: CaptionSegment[] = []

  let wordIndex = 0
  let cumulativeWeight = 0

  for (let bin = 0; bin < effectiveBins; bin += 1) {
    const remainingBins = effectiveBins - bin
    const targetWeight = ((bin + 1) / effectiveBins) * totalWeight
    const binWords: string[] = []

    while (wordIndex < words.length) {
      const remainingWords = words.length - wordIndex
      if (remainingWords <= remainingBins - 1 && binWords.length > 0) {
        break
      }
      binWords.push(words[wordIndex]!)
      cumulativeWeight += weights[wordIndex]!
      wordIndex += 1

      if (bin < effectiveBins - 1 && cumulativeWeight >= targetWeight) {
        break
      }
    }

    if (binWords.length > 0) {
      const startSec = roundMs(startOffsetSec + bin * binDurationSec)
      const endSec = roundMs(startOffsetSec + (bin + 1) * binDurationSec)
      segments.push({
        startSec,
        endSec,
        text: binWords.join(' '),
      })
    }
  }

  return segments
}

function sliceSegmentIntoWordBursts(segment: CaptionSegment, maxWordsPerCue = 3): CaptionSegment[] {
  const words = splitUnicodeWords(segment.text)
  if (words.length === 0) return []
  const duration = Math.max(0.2, segment.endSec - segment.startSec)

  if (words.length <= maxWordsPerCue) {
    return [
      {
        startSec: roundMs(segment.startSec),
        endSec: roundMs(segment.startSec + duration),
        text: words.join(' '),
      },
    ]
  }

  // Group into balanced 2-3 word bursts (never leaving a stray 1-word tail when >= 4 words).
  const chunks: string[][] = []
  let index = 0
  while (index < words.length) {
    const remaining = words.length - index
    const take = remaining === 4 ? 2 : Math.min(maxWordsPerCue, remaining)
    chunks.push(words.slice(index, index + take))
    index += take
  }

  const chunkWeights = chunks.map((chunk) =>
    chunk.reduce((sum, word) => sum + Math.max(1, [...word].length), 0),
  )
  const totalWeight = chunkWeights.reduce((sum, weight) => sum + weight, 0) || 1

  const result: CaptionSegment[] = []
  let cursor = segment.startSec
  for (let i = 0; i < chunks.length; i += 1) {
    const span =
      i === chunks.length - 1
        ? Math.max(0.1, segment.startSec + duration - cursor)
        : Math.max(0.1, (chunkWeights[i]! / totalWeight) * duration)
    const startSec = roundMs(cursor)
    const endSec = roundMs(i === chunks.length - 1 ? segment.startSec + duration : cursor + span)
    result.push({
      startSec,
      endSec: Math.max(roundMs(startSec + 0.05), endSec),
      text: chunks[i]!.join(' '),
    })
    cursor = endSec
  }
  return result
}

/**
 * Slices caption segments according to the chosen interval mode:
 * - `two-second`: exact 2-second intervals (`0–2s`, `2–4s`, `4–6s`, ...)
 * - `viral-word-burst`: 2–3 words per cue with proportional timing
 * - `original`: retains source timestamps
 */
export function sliceCaptionsByMode(
  segments: readonly CaptionSegment[],
  mode: CaptionIntervalMode,
  totalDurationSec?: number,
): CaptionSegment[] {
  const sanitized = segments
    .map((segment) => ({
      startSec: Math.max(0, Number.isFinite(segment.startSec) ? segment.startSec : 0),
      endSec: Math.max(0, Number.isFinite(segment.endSec) ? segment.endSec : 0),
      text: segment.text.trim(),
    }))
    .filter((segment) => segment.text.length > 0 && segment.endSec > segment.startSec)
    .sort((left, right) => left.startSec - right.startSec || left.endSec - right.endSec)

  if (sanitized.length === 0) return []

  if (mode === 'original') {
    return sanitized.map((segment) => ({
      startSec: roundMs(segment.startSec),
      endSec: roundMs(segment.endSec),
      text: segment.text,
    }))
  }

  if (mode === 'viral-word-burst') {
    return sanitized.flatMap((segment) => sliceSegmentIntoWordBursts(segment, 3))
  }

  // two-second mode: exact 0–2s, 2–4s, 4–6s... bins
  const maxEnd = sanitized.reduce((max, segment) => Math.max(max, segment.endSec), 0)
  const effectiveDuration =
    typeof totalDurationSec === 'number' && Number.isFinite(totalDurationSec) && totalDurationSec > 0
      ? Math.max(totalDurationSec, maxEnd)
      : maxEnd

  const binCount = Math.max(1, Math.ceil(effectiveDuration / 2))
  const allWords = sanitized.flatMap((segment) => splitUnicodeWords(segment.text))
  return distributeWordsAcrossBins(allWords, binCount, 2, 0)
}

/**
 * Builds timed captions directly from a raw script (English, Hindi, or Gujarati)
 * and total audio duration.
 */
export function buildCaptionsFromTranscriptText(
  text: string,
  durationSec: number,
  mode: CaptionIntervalMode,
): CaptionSegment[] {
  const words = splitUnicodeWords(text)
  if (words.length === 0) return []
  const safeDuration =
    Number.isFinite(durationSec) && durationSec > 0 ? durationSec : Math.max(2, words.length * 0.45)

  if (mode === 'two-second') {
    const binCount = Math.max(1, Math.ceil(safeDuration / 2))
    return distributeWordsAcrossBins(words, binCount, 2, 0)
  }

  if (mode === 'viral-word-burst') {
    return sliceSegmentIntoWordBursts(
      {
        startSec: 0,
        endSec: safeDuration,
        text: words.join(' '),
      },
      3,
    )
  }

  // Original mode from raw script: split by sentence/punctuation boundaries (including Devanagari danda '।')
  const sentences = text
    .trim()
    .split(/(?<=[.!?।])\s+|\n+/u)
    .map((part) => part.trim())
    .filter(Boolean)
  if (sentences.length <= 1) {
    return [{ startSec: 0, endSec: roundMs(safeDuration), text: words.join(' ') }]
  }

  const weights = sentences.map((sentence) => Math.max(1, [...sentence].length))
  const totalWeight = weights.reduce((sum, weight) => sum + weight, 0) || 1
  const result: CaptionSegment[] = []
  let cursor = 0
  for (let i = 0; i < sentences.length; i += 1) {
    const span =
      i === sentences.length - 1
        ? Math.max(0.2, safeDuration - cursor)
        : Math.max(0.2, (weights[i]! / totalWeight) * safeDuration)
    const startSec = roundMs(cursor)
    const endSec = roundMs(i === sentences.length - 1 ? safeDuration : cursor + span)
    result.push({
      startSec,
      endSec: Math.max(roundMs(startSec + 0.1), endSec),
      text: sentences[i]!,
    })
    cursor = endSec
  }
  return result
}

export function formatSrtTimestamp(seconds: number): string {
  const clampedMs = Math.max(0, Math.round(seconds * 1000))
  const hours = Math.floor(clampedMs / 3_600_000)
  const minutes = Math.floor((clampedMs % 3_600_000) / 60_000)
  const secs = Math.floor((clampedMs % 60_000) / 1000)
  const millis = clampedMs % 1000
  return (
    `${String(hours).padStart(2, '0')}:` +
    `${String(minutes).padStart(2, '0')}:` +
    `${String(secs).padStart(2, '0')},` +
    `${String(millis).padStart(3, '0')}`
  )
}

export function serializeCaptionsToSrt(segments: readonly CaptionSegment[]): string {
  return segments
    .filter((segment) => segment.text.trim().length > 0 && segment.endSec > segment.startSec)
    .map(
      (segment, index) =>
        `${index + 1}\n${formatSrtTimestamp(segment.startSec)} --> ${formatSrtTimestamp(segment.endSec)}\n${segment.text.trim()}`,
    )
    .join('\n\n')
    .concat(segments.length > 0 ? '\n' : '')
}
