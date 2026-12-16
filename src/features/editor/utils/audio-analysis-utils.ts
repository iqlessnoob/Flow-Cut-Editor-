/**
 * Web Audio energy/beat peak detection and silence gap analysis utilities.
 * Pure DSP helpers accept Float32Array PCM samples so they are deterministic
 * and unit-testable without a browser audio device.
 */

export interface BeatDetectionOptions {
  /** Minimum spacing between detected beats in seconds. Default: 0.35s. */
  minIntervalSec?: number
  /** Detection sensitivity in [0, 1] (higher = more beats). Default: 0.55. */
  sensitivity?: number
  /** Maximum number of beat timestamps returned. Default: 200. */
  maxBeats?: number
}

export interface SilenceGap {
  startSec: number
  endSec: number
}

export interface SilenceDetectionOptions {
  /** Minimum contiguous silence duration in seconds. Default: 0.4s. */
  minGapSec?: number
  /** Silence threshold in dBFS (negative). Default: -36 dB. */
  thresholdDb?: number
}

export interface TrimmedSpeechSegment {
  sourceStartSec: number
  sourceEndSec: number
  timelineStartSec: number
}

export function estimateSpeechDurationSec(text: string, speed = 1): number {
  const words = text.trim().split(/\s+/u).filter(Boolean).length
  if (words === 0) return 2
  const safeSpeed = Number.isFinite(speed) && speed > 0 ? speed : 1
  // ~145 words per minute baseline at 1.0x speed
  return Math.max(2, Math.round(((words / 2.4) / safeSpeed) * 10) / 10)
}

function computeRmsEnvelope(
  samples: Float32Array,
  sampleRate: number,
  hopSec = 0.02,
  windowSec = 0.04,
): { rms: Float32Array; hopSec: number } {
  if (samples.length === 0 || sampleRate <= 0) {
    return { rms: new Float32Array(0), hopSec }
  }
  const hopSamples = Math.max(1, Math.round(sampleRate * hopSec))
  const windowSamples = Math.max(hopSamples, Math.round(sampleRate * windowSec))
  const frameCount = Math.max(1, Math.floor((samples.length - windowSamples) / hopSamples) + 1)
  const rms = new Float32Array(frameCount)

  for (let frame = 0; frame < frameCount; frame += 1) {
    const start = frame * hopSamples
    const end = Math.min(samples.length, start + windowSamples)
    let sumSquares = 0
    for (let index = start; index < end; index += 1) {
      const value = samples[index]!
      sumSquares += value * value
    }
    rms[frame] = Math.sqrt(sumSquares / Math.max(1, end - start))
  }

  return { rms, hopSec: hopSamples / sampleRate }
}

/**
 * Detects beat/energy peak timestamps (in seconds) from mono PCM audio samples.
 */
export function detectBeatPeaksFromSamples(
  samples: Float32Array,
  sampleRate: number,
  options: BeatDetectionOptions = {},
): number[] {
  const minIntervalSec = Math.max(0.1, options.minIntervalSec ?? 0.35)
  const sensitivity = Math.min(1, Math.max(0, options.sensitivity ?? 0.55))
  const maxBeats = Math.max(1, options.maxBeats ?? 200)

  const { rms, hopSec } = computeRmsEnvelope(samples, sampleRate, 0.02, 0.04)
  if (rms.length < 3) return []

  // Positive onset energy delta highlights percussive attacks and vocal/drum hits.
  const onset = new Float32Array(rms.length)
  let globalMaxRms = 0
  for (let i = 0; i < rms.length; i += 1) {
    if (rms[i]! > globalMaxRms) globalMaxRms = rms[i]!
    const prev = i > 0 ? rms[i - 1]! : 0
    onset[i] = Math.max(0, rms[i]! - prev * 0.85)
  }
  if (globalMaxRms < 1e-4) return []

  // Local moving average window (~0.5s on each side)
  const halfWindow = Math.max(2, Math.round(0.5 / hopSec))
  // Higher sensitivity lowers multiplier from 1.9 down to 1.15
  const multiplier = 1.9 - sensitivity * 0.75
  const minRmsFloor = globalMaxRms * (0.28 - sensitivity * 0.16)
  const peaks: number[] = []
  let lastBeatSec = -Infinity

  for (let i = 1; i < rms.length - 1; i += 1) {
    const score = rms[i]! * 0.5 + onset[i]! * 1.2
    const prevScore = rms[i - 1]! * 0.5 + onset[i - 1]! * 1.2
    const nextScore = rms[i + 1]! * 0.5 + onset[i + 1]! * 1.2

    if (score < prevScore || score < nextScore || rms[i]! < minRmsFloor) continue

    const winStart = Math.max(0, i - halfWindow)
    const winEnd = Math.min(rms.length - 1, i + halfWindow)
    let localSum = 0
    for (let j = winStart; j <= winEnd; j += 1) {
      localSum += rms[j]! * 0.5 + onset[j]! * 1.2
    }
    const localAvg = localSum / (winEnd - winStart + 1)

    if (score >= localAvg * multiplier) {
      const timeSec = Math.round(i * hopSec * 1000) / 1000
      if (timeSec - lastBeatSec >= minIntervalSec) {
        peaks.push(timeSec)
        lastBeatSec = timeSec
        if (peaks.length >= maxBeats) break
      }
    }
  }

  return peaks
}

/**
 * Detects contiguous silence gaps longer than `minGapSec` (default >0.4s).
 */
export function detectSilenceGapsFromSamples(
  samples: Float32Array,
  sampleRate: number,
  options: SilenceDetectionOptions = {},
): SilenceGap[] {
  const minGapSec = Math.max(0.05, options.minGapSec ?? 0.4)
  const thresholdDb = options.thresholdDb ?? -36
  const thresholdAmplitude = Math.pow(10, thresholdDb / 20)
  const { rms, hopSec } = computeRmsEnvelope(samples, sampleRate, 0.02, 0.04)
  if (rms.length === 0) return []

  const totalDurationSec = samples.length / sampleRate
  const gaps: SilenceGap[] = []
  let gapStartFrame: number | null = null

  for (let i = 0; i < rms.length; i += 1) {
    const isSilent = rms[i]! < thresholdAmplitude
    if (isSilent && gapStartFrame === null) {
      gapStartFrame = i
    } else if (!isSilent && gapStartFrame !== null) {
      const startSec = Math.round(gapStartFrame * hopSec * 1000) / 1000
      const endSec = Math.round(i * hopSec * 1000) / 1000
      if (endSec - startSec > minGapSec) {
        gaps.push({ startSec, endSec })
      }
      gapStartFrame = null
    }
  }

  if (gapStartFrame !== null) {
    const startSec = Math.round(gapStartFrame * hopSec * 1000) / 1000
    const endSec = Math.round(totalDurationSec * 1000) / 1000
    if (endSec - startSec > minGapSec) {
      gaps.push({ startSec, endSec })
    }
  }

  return gaps
}

/**
 * Converts detected silence gaps into tightly-packed speech/sound segments
 * ready to be placed sequentially on the audio track.
 */
export function computeTrimmedSpeechSegments(
  totalDurationSec: number,
  silenceGaps: readonly SilenceGap[],
  paddingSec = 0.04,
): TrimmedSpeechSegment[] {
  if (!Number.isFinite(totalDurationSec) || totalDurationSec <= 0) return []
  if (silenceGaps.length === 0) {
    return [{ sourceStartSec: 0, sourceEndSec: totalDurationSec, timelineStartSec: 0 }]
  }

  const ordered = silenceGaps
    .slice()
    .sort((left, right) => left.startSec - right.startSec)
    .map((gap) => ({
      startSec: Math.min(totalDurationSec, Math.max(0, gap.startSec + paddingSec)),
      endSec: Math.min(totalDurationSec, Math.max(0, gap.endSec - paddingSec)),
    }))
    .filter((gap) => gap.endSec > gap.startSec)

  const segments: TrimmedSpeechSegment[] = []
  let sourceCursor = 0
  let timelineCursor = 0

  for (const gap of ordered) {
    if (gap.startSec > sourceCursor + 0.05) {
      const duration = gap.startSec - sourceCursor
      segments.push({
        sourceStartSec: Math.round(sourceCursor * 1000) / 1000,
        sourceEndSec: Math.round(gap.startSec * 1000) / 1000,
        timelineStartSec: Math.round(timelineCursor * 1000) / 1000,
      })
      timelineCursor += duration
    }
    sourceCursor = Math.max(sourceCursor, gap.endSec)
  }

  if (totalDurationSec > sourceCursor + 0.05) {
    segments.push({
      sourceStartSec: Math.round(sourceCursor * 1000) / 1000,
      sourceEndSec: Math.round(totalDurationSec * 1000) / 1000,
      timelineStartSec: Math.round(timelineCursor * 1000) / 1000,
    })
  }

  return segments
}

/**
 * Decodes an audio Blob using the browser's native OfflineAudioContext / AudioContext
 * and mixes channels down to mono Float32Array samples.
 */
export async function decodeAudioBlobToMonoSamples(
  blob: Blob,
): Promise<{ samples: Float32Array; sampleRate: number; durationSec: number }> {
  const arrayBuffer = await blob.arrayBuffer()
  const OfflineCtor =
    typeof OfflineAudioContext !== 'undefined'
      ? OfflineAudioContext
      : (globalThis as { webkitOfflineAudioContext?: typeof OfflineAudioContext })
          .webkitOfflineAudioContext
  const AudioCtxCtor =
    typeof AudioContext !== 'undefined'
      ? AudioContext
      : (globalThis as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext

  let audioBuffer: AudioBuffer
  if (OfflineCtor) {
    const offline = new OfflineCtor(1, 44100, 44100)
    audioBuffer = await offline.decodeAudioData(arrayBuffer.slice(0))
  } else if (AudioCtxCtor) {
    const context = new AudioCtxCtor()
    try {
      audioBuffer = await context.decodeAudioData(arrayBuffer.slice(0))
    } finally {
      await context.close().catch(() => {})
    }
  } else {
    throw new Error('Web Audio decoding is unavailable in this environment.')
  }

  const channelCount = audioBuffer.numberOfChannels
  const length = audioBuffer.length
  const mono = new Float32Array(length)
  if (channelCount === 1) {
    mono.set(audioBuffer.getChannelData(0))
  } else {
    for (let ch = 0; ch < channelCount; ch += 1) {
      const data = audioBuffer.getChannelData(ch)
      for (let i = 0; i < length; i += 1) {
        mono[i] = mono[i]! + data[i]! / channelCount
      }
    }
  }

  return {
    samples: mono,
    sampleRate: audioBuffer.sampleRate,
    durationSec: audioBuffer.duration,
  }
}
