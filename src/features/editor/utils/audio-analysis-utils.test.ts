import { describe, expect, it } from 'vite-plus/test'
import {
  computeTrimmedSpeechSegments,
  detectBeatPeaksFromSamples,
  detectSilenceGapsFromSamples,
  estimateSpeechDurationSec,
} from './audio-analysis-utils'

describe('audio-analysis-utils', () => {
  it('detects synthetic percussive beat peaks at expected timestamps', () => {
    const sampleRate = 8000
    const durationSec = 4
    const samples = new Float32Array(sampleRate * durationSec)
    const beatTimes = [0.5, 1.5, 2.5, 3.5]

    for (const beatSec of beatTimes) {
      const center = Math.floor(beatSec * sampleRate)
      for (let offset = 0; offset < Math.floor(0.06 * sampleRate); offset += 1) {
        const idx = center + offset
        if (idx < samples.length) {
          samples[idx] = 0.9 * Math.sin((2 * Math.PI * 180 * offset) / sampleRate)
        }
      }
    }

    const detected = detectBeatPeaksFromSamples(samples, sampleRate, {
      minIntervalSec: 0.4,
      sensitivity: 0.6,
    })

    expect(detected.length).toBeGreaterThanOrEqual(4)
    for (const expected of beatTimes) {
      expect(detected.some((t) => Math.abs(t - expected) < 0.08)).toBe(true)
    }
  })

  it('detects silence gaps longer than 0.4s and packs remaining speech segments tightly', () => {
    const sampleRate = 8000
    const durationSec = 4
    const samples = new Float32Array(sampleRate * durationSec)

    // Speech from 0.0s to 1.0s and from 2.2s to 3.6s (1.2s silent gap in middle)
    for (let i = 0; i < sampleRate; i += 1) {
      samples[i] = 0.5 * Math.sin((2 * Math.PI * 440 * i) / sampleRate)
    }
    for (let i = Math.floor(2.2 * sampleRate); i < Math.floor(3.6 * sampleRate); i += 1) {
      samples[i] = 0.5 * Math.sin((2 * Math.PI * 440 * i) / sampleRate)
    }

    const gaps = detectSilenceGapsFromSamples(samples, sampleRate, { minGapSec: 0.4 })
    expect(gaps.length).toBeGreaterThanOrEqual(1)
    expect(gaps[0]!.endSec - gaps[0]!.startSec).toBeGreaterThan(0.8)

    const segments = computeTrimmedSpeechSegments(durationSec, gaps, 0.04)
    expect(segments).toHaveLength(2)
    expect(segments[0]!.timelineStartSec).toBe(0)
    expect(segments[1]!.timelineStartSec).toBeLessThan(1.2)
  })

  it('estimates speech duration scaled by speed', () => {
    const normal = estimateSpeechDurationSec('one two three four five six seven eight nine ten', 1)
    const fast = estimateSpeechDurationSec('one two three four five six seven eight nine ten', 2)
    expect(normal).toBeGreaterThan(fast)
  })
})
