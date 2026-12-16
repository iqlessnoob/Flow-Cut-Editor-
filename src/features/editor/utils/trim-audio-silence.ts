import type { AudioItem } from '@/types/timeline'
import {
  addItems,
  removeItems,
  useItemsStore,
  useTimelineSettingsStore,
} from '@/features/editor/deps/timeline-store'
import { importMediaLibraryService } from '@/features/editor/deps/media-library'
import { useSelectionStore } from '@/shared/state/selection'
import {
  computeTrimmedSpeechSegments,
  decodeAudioBlobToMonoSamples,
  detectSilenceGapsFromSamples,
} from './audio-analysis-utils'

export interface TrimSilenceOptions {
  /** Minimum contiguous silence duration in seconds to trim. Default: 0.4s. */
  minGapSec?: number
  /** Silence threshold in dBFS. Default: -36 dB. */
  thresholdDb?: number
  /** Optional explicit audio item IDs to process. Falls back to selected or active audio track. */
  itemIds?: readonly string[]
}

export interface TrimSilenceResult {
  processedClips: number
  gapsRemoved: number
  segmentsCreated: number
  secondsTrimmed: number
}

async function loadAudioBlobForItem(item: AudioItem): Promise<Blob | null> {
  if (item.mediaId) {
    try {
      const { mediaLibraryService } = await importMediaLibraryService()
      const file = await mediaLibraryService.getMediaFile(item.mediaId)
      if (file) return file
    } catch {
      // Fall through to src fetch
    }
  }
  if (item.src) {
    const response = await fetch(item.src)
    if (response.ok) {
      return await response.blob()
    }
  }
  return null
}

/**
 * 1-tap silence gap trimmer (>0.4s by default) for audio tracks.
 * Analyzes selected audio clips (or all audio clips on the active/first audio track),
 * removes dead-air gaps longer than `minGapSec`, and packs the kept speech segments
 * tightly on the same audio track.
 */
export async function trimSilenceGapsOnAudioTrack({
  minGapSec = 0.4,
  thresholdDb = -36,
  itemIds,
}: TrimSilenceOptions = {}): Promise<TrimSilenceResult> {
  const { items, tracks } = useItemsStore.getState()
  const { fps } = useTimelineSettingsStore.getState()
  const selection = useSelectionStore.getState()

  let targets: AudioItem[] = []
  if (itemIds && itemIds.length > 0) {
    const idSet = new Set(itemIds)
    targets = items.filter((item): item is AudioItem => item.type === 'audio' && idSet.has(item.id))
  } else {
    const selectedSet = new Set(selection.selectedItemIds)
    const selectedAudio = items.filter(
      (item): item is AudioItem => item.type === 'audio' && selectedSet.has(item.id),
    )
    if (selectedAudio.length > 0) {
      targets = selectedAudio
    } else {
      const audioTrack =
        tracks.find((track) => track.id === selection.activeTrackId && track.kind === 'audio') ??
        tracks.find((track) => track.kind === 'audio' && !track.isGroup)
      if (audioTrack) {
        targets = items.filter(
          (item): item is AudioItem => item.type === 'audio' && item.trackId === audioTrack.id,
        )
      } else {
        targets = items.filter((item): item is AudioItem => item.type === 'audio')
      }
    }
  }

  targets = targets.slice().sort((left, right) => left.from - right.from)

  if (targets.length === 0) {
    throw new Error('No audio clip found on the timeline to trim silence.')
  }

  const idsToRemove: string[] = []
  const replacementItems: AudioItem[] = []
  let gapsRemoved = 0
  let secondsTrimmed = 0

  for (const clip of targets) {
    const blob = await loadAudioBlobForItem(clip)
    if (!blob) continue

    const decoded = await decodeAudioBlobToMonoSamples(blob)
    const sourceFps = clip.sourceFps && clip.sourceFps > 0 ? clip.sourceFps : fps
    const clipOffsetSec = (clip.sourceStart ?? 0) / sourceFps
    const clipDurationSec = Math.min(
      Math.max(0.1, decoded.durationSec - clipOffsetSec),
      clip.durationInFrames / fps,
    )

    const startSample = Math.max(0, Math.min(decoded.samples.length, Math.floor(clipOffsetSec * decoded.sampleRate)))
    const endSample = Math.max(
      startSample,
      Math.min(decoded.samples.length, Math.floor((clipOffsetSec + clipDurationSec) * decoded.sampleRate)),
    )
    const clipSamples = decoded.samples.subarray(startSample, endSample)
    const sliceDurationSec = clipSamples.length / decoded.sampleRate

    const gaps = detectSilenceGapsFromSamples(clipSamples, decoded.sampleRate, {
      minGapSec,
      thresholdDb,
    })
    if (gaps.length === 0) continue

    const segments = computeTrimmedSpeechSegments(sliceDurationSec, gaps, 0.04)
    if (segments.length === 0) continue

    const keptDurationSec = segments.reduce(
      (sum, segment) => sum + (segment.sourceEndSec - segment.sourceStartSec),
      0,
    )
    const trimmedSec = Math.max(0, sliceDurationSec - keptDurationSec)
    if (trimmedSec < 0.05) continue

    gapsRemoved += gaps.length
    secondsTrimmed += trimmedSec
    idsToRemove.push(clip.id)

    let timelineCursorFrame = clip.from
    for (const segment of segments) {
      const segDurationFrames = Math.max(
        1,
        Math.round((segment.sourceEndSec - segment.sourceStartSec) * fps),
      )
      const segSourceStart = Math.round((clipOffsetSec + segment.sourceStartSec) * sourceFps)
      const segSourceEnd = Math.max(
        segSourceStart + 1,
        Math.round((clipOffsetSec + segment.sourceEndSec) * sourceFps),
      )
      replacementItems.push({
        ...clip,
        id: crypto.randomUUID(),
        from: timelineCursorFrame,
        durationInFrames: segDurationFrames,
        sourceStart: segSourceStart,
        sourceEnd: segSourceEnd,
      })
      timelineCursorFrame += segDurationFrames
    }
  }

  if (idsToRemove.length > 0 && replacementItems.length > 0) {
    removeItems(idsToRemove)
    addItems(replacementItems)
    useSelectionStore.getState().selectItems(replacementItems.map((item) => item.id))
  }

  return {
    processedClips: targets.length,
    gapsRemoved,
    segmentsCreated: replacementItems.length,
    secondsTrimmed: Math.round(secondsTrimmed * 100) / 100,
  }
}
