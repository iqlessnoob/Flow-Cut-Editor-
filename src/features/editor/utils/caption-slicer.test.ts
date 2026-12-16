import { describe, expect, it } from 'vite-plus/test'
import {
  CAPTION_FONT_DEVANAGARI,
  CAPTION_FONT_GUJARATI,
  CAPTION_FONT_MULTILINGUAL,
  buildCaptionsFromTranscriptText,
  detectCaptionScriptFont,
  formatSrtTimestamp,
  serializeCaptionsToSrt,
  sliceCaptionsByMode,
} from './caption-slicer'

describe('caption-slicer', () => {
  it('slices English, Hindi, and Gujarati scripts into exact 0-2s, 2-4s, 4-6s intervals', () => {
    const english = buildCaptionsFromTranscriptText(
      'One two three four five six seven eight nine',
      6,
      'two-second',
    )
    expect(english).toHaveLength(3)
    expect(english.map((c) => [c.startSec, c.endSec])).toEqual([
      [0, 2],
      [2, 4],
      [4, 6],
    ])

    const hindi = buildCaptionsFromTranscriptText(
      'नमस्ते दोस्तों आज हम एक शानदार वीडियो बना रहे हैं',
      6,
      'two-second',
    )
    expect(hindi).toHaveLength(3)
    expect(hindi[0]?.startSec).toBe(0)
    expect(hindi[0]?.endSec).toBe(2)
    expect(hindi.map((c) => c.text).join(' ')).toContain('नमस्ते')
    expect(detectCaptionScriptFont(hindi[0]!.text)).toBe(CAPTION_FONT_DEVANAGARI)

    const gujarati = buildCaptionsFromTranscriptText(
      'નમસ્તે મિત્રો આજે આપણે સરસ વિડિયો બનાવી રહ્યા છીએ',
      6,
      'two-second',
    )
    expect(gujarati).toHaveLength(3)
    expect(gujarati.map((c) => [c.startSec, c.endSec])).toEqual([
      [0, 2],
      [2, 4],
      [4, 6],
    ])
    expect(detectCaptionScriptFont(gujarati[0]!.text)).toBe(CAPTION_FONT_GUJARATI)
    expect(detectCaptionScriptFont('Hello world')).toBe(CAPTION_FONT_MULTILINGUAL)
  })

  it('supports viral word-burst (2-3 words per cue) and original timestamp modes', () => {
    const source = [{ startSec: 0, endSec: 6, text: 'Build fast mobile videos with local AI tools' }]
    const burst = sliceCaptionsByMode(source, 'viral-word-burst')
    expect(burst.length).toBeGreaterThanOrEqual(3)
    for (const cue of burst) {
      const words = cue.text.split(/\s+/)
      expect(words.length).toBeGreaterThanOrEqual(2)
      expect(words.length).toBeLessThanOrEqual(3)
    }

    const original = sliceCaptionsByMode(source, 'original')
    expect(original).toEqual(source)
  })

  it('formats exact SRT timestamps and serializes UTF-8 Hindi & Gujarati subtitles', () => {
    expect(formatSrtTimestamp(0)).toBe('00:00:00,000')
    expect(formatSrtTimestamp(2)).toBe('00:00:02,000')
    expect(formatSrtTimestamp(3661.5)).toBe('01:01:01,500')

    const srt = serializeCaptionsToSrt([
      { startSec: 0, endSec: 2, text: 'नमस्ते भारत' },
      { startSec: 2, endSec: 4, text: 'નમસ્તે ગુજરાત' },
    ])
    expect(srt).toContain('00:00:00,000 --> 00:00:02,000\nनमस्ते भारत')
    expect(srt).toContain('00:00:02,000 --> 00:00:04,000\nનમસ્તે ગુજરાત')
  })
})
