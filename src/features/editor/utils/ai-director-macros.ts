import type { AudioItem, ImageItem, TimelineItem, TextItem, VideoItem } from '@/types/timeline'
import { DEFAULT_PROJECT_HEIGHT, DEFAULT_PROJECT_WIDTH } from '@/shared/projects/defaults'
import {
  addItems,
  addKeyframes,
  addTransition,
  moveItems,
  setTracks,
  updateItem,
  useItemsStore,
  useTimelineSettingsStore,
} from '@/features/editor/deps/timeline-store'
import {
  importMediaLibraryService,
  resolveMediaUrl,
  useMediaLibraryStore,
} from '@/features/editor/deps/media-library'
import {
  createDefaultTextItem,
  createOverlayLayerTrack,
} from '@/features/editor/deps/timeline-utils'
import { useSelectionStore } from '@/shared/state/selection'
import {
  decodeAudioBlobToMonoSamples,
  detectBeatPeaksFromSamples,
} from './audio-analysis-utils'
import { detectCaptionScriptFont } from './caption-slicer'

export interface BatchArrangeMediaOptions {
  clipDurationSec: number
  transitionType: 'none' | 'crossfade'
  zoomEffect: boolean
  shakeEffect: boolean
  alternatingZoom?: boolean
}

export interface ApplyEffectToClipsOptions {
  clipIds: string[]
  zoomIntensity: number
  shakeIntensity: number
  alternatingZoom?: boolean
}

export interface BatchAddCaptionsOptions {
  lines: string[]
  stylePreset: 'clean' | 'bold' | 'cinematic'
}

export interface AnimateKeyframesOptions {
  target: 'overlay' | 'selected' | number
  property: 'opacity' | 'scale' | 'x' | 'y'
  startSec: number
  endSec: number
  from: number
  to: number
  easing?: 'linear' | 'ease-in' | 'ease-out' | 'ease-in-out'
}

export interface ApplyCutTransitionOptions {
  transitionType: 'crossfade' | 'flash' | 'zoom-punch' | 'dissolve' | 'wipe' | 'slide'
  durationSec?: number
}

export interface BeatSyncOverlaysOptions {
  sensitivity?: number
  minIntervalSec?: number
  overlayDurationSec?: number
}

export interface BeatSyncOverlaysResult {
  beatCount: number
  syncedClipCount: number
}

function isVisualClip(
  item: TimelineItem,
): item is Extract<TimelineItem, { type: 'video' | 'image' }> {
  return item.type === 'video' || item.type === 'image'
}

function clampIntensity(value: number): number {
  return Math.min(1, Math.max(0, value))
}

function normalizeOpacityValue(value: number): number {
  const normalized = value > 1 ? value / 100 : value
  return Math.min(1, Math.max(0, normalized))
}

function normalizeScaleFactor(value: number): number {
  const normalized = value > 10 ? value / 100 : value
  return Math.min(10, Math.max(0.05, normalized))
}

export function applyEffectToClips({
  clipIds,
  zoomIntensity,
  shakeIntensity,
  alternatingZoom = false,
}: ApplyEffectToClipsOptions): number {
  const { items } = useItemsStore.getState()
  const fps = useTimelineSettingsStore.getState().fps
  const idSet = new Set(clipIds)
  const clips = items
    .filter((item) => idSet.has(item.id) && isVisualClip(item))
    .sort((left, right) => left.from - right.from || left.id.localeCompare(right.id))
  const zoom = clampIntensity(zoomIntensity)
  const shake = clampIntensity(shakeIntensity)
  if (clips.length === 0) throw new Error('Select at least one video or image clip for effects.')
  const keyframes: Parameters<typeof addKeyframes>[0] = []

  for (let clipIndex = 0; clipIndex < clips.length; clipIndex += 1) {
    const clip = clips[clipIndex]!
    const start = clip.from
    const end = Math.max(start, start + clip.durationInFrames - 1)
    if (zoom > 0) {
      const baseWidth = clip.transform?.width ?? DEFAULT_PROJECT_WIDTH
      const baseHeight = clip.transform?.height ?? DEFAULT_PROJECT_HEIGHT
      const scale = 1 + zoom * (alternatingZoom ? 0.14 : 0.12)
      const zoomKeyframes = alternatingZoom
        ? clipIndex % 2 === 0
          ? [
              { frame: start, value: 1 },
              { frame: end, value: scale },
            ]
          : [
              { frame: start, value: scale },
              { frame: end, value: 1 },
            ]
        : end - start > 1
          ? [
              { frame: start, value: 1 },
              { frame: start + Math.floor((end - start) / 2), value: scale },
              { frame: end, value: 1 },
            ]
          : [
              { frame: start, value: 1 },
              { frame: end, value: scale },
            ]
      keyframes.push(
        ...zoomKeyframes.flatMap(({ frame, value }) => [
          {
            itemId: clip.id,
            property: 'width' as const,
            frame,
            value: baseWidth * value,
            easing: 'ease-in-out' as const,
          },
          {
            itemId: clip.id,
            property: 'height' as const,
            frame,
            value: baseHeight * value,
            easing: 'ease-in-out' as const,
          },
        ]),
      )
    }

    if (shake > 0 && clip.durationInFrames > 2) {
      const originX = clip.transform?.x ?? 0
      const originY = clip.transform?.y ?? 0
      const amplitude = shake * 10
      const step = Math.max(1, Math.round(fps / 8))
      keyframes.push(
        { itemId: clip.id, property: 'x', frame: start, value: originX, easing: 'linear' },
        { itemId: clip.id, property: 'y', frame: start, value: originY, easing: 'linear' },
      )
      for (let frame = start + step; frame < end; frame += step) {
        const offset = (Math.floor((frame - start) / step) % 2 === 0 ? 1 : -1) * amplitude
        keyframes.push(
          { itemId: clip.id, property: 'x', frame, value: originX + offset, easing: 'linear' },
          { itemId: clip.id, property: 'y', frame, value: originY - offset, easing: 'linear' },
        )
      }
      keyframes.push(
        { itemId: clip.id, property: 'x', frame: end, value: originX, easing: 'ease-in-out' },
        { itemId: clip.id, property: 'y', frame: end, value: originY, easing: 'ease-in-out' },
      )
    }
  }

  addKeyframes(keyframes)
  return clips.length
}

export async function batchArrangeMedia({
  clipDurationSec,
  transitionType,
  zoomEffect,
  shakeEffect,
  alternatingZoom = false,
}: BatchArrangeMediaOptions): Promise<number> {
  if (!Number.isFinite(clipDurationSec) || clipDurationSec <= 0) {
    throw new Error('Clip duration must be greater than zero.')
  }
  const state = useItemsStore.getState()
  const selection = new Set(useSelectionStore.getState().selectedItemIds)
  const selectedClips = state.items.filter(
    (item): item is VideoItem | ImageItem => selection.has(item.id) && isVisualClip(item),
  )
  const mainTrack = state.tracks
    .filter((track) => track.kind === 'video' && !track.isGroup)
    .sort((left, right) => left.order - right.order)[0]
  if (!mainTrack) {
    throw new Error('The timeline does not have a video track.')
  }

  const fps = useTimelineSettingsStore.getState().fps
  const durationInFrames = Math.max(1, Math.round(clipDurationSec * fps))
  let clips: Array<VideoItem | ImageItem> =
    selectedClips.length > 0
      ? selectedClips
      : state.items.filter((item): item is VideoItem | ImageItem => isVisualClip(item))
  let createdFromLibrary = false
  if (clips.length === 0) {
    const library = useMediaLibraryStore.getState()
    const selectedMediaIds = new Set(library.selectedMediaIds)
    const availableMedia = library.mediaItems.filter(
      (media) => media.mimeType.startsWith('video/') || media.mimeType.startsWith('image/'),
    )
    const selectedMedia = availableMedia.filter((media) => selectedMediaIds.has(media.id))
    const sourceMedia = selectedMedia.length > 0 ? selectedMedia : availableMedia
    if (sourceMedia.length === 0) {
      throw new Error('Import video or image media before arranging the timeline.')
    }

    clips = await Promise.all(
      sourceMedia.map(async (media): Promise<VideoItem | ImageItem> => {
        const src = await resolveMediaUrl(media.id)
        if (!src) throw new Error(`Could not load imported media "${media.fileName}".`)
        const base = {
          id: crypto.randomUUID(),
          trackId: mainTrack.id,
          from: 0,
          durationInFrames,
          label: media.fileName,
          src,
          mediaId: media.id,
          sourceWidth: media.width,
          sourceHeight: media.height,
        }
        if (media.mimeType.startsWith('video/')) {
          const sourceFps = media.fps > 0 ? media.fps : fps
          const sourceDuration = Math.max(
            1,
            Math.round((media.duration || clipDurationSec) * sourceFps),
          )
          return {
            ...base,
            type: 'video',
            sourceStart: 0,
            sourceEnd: sourceDuration,
            sourceDuration,
            sourceFps,
          }
        }
        return { ...base, type: 'image' }
      }),
    )
    createdFromLibrary = true
  }
  clips = clips
    .slice()
    .sort((left, right) => left.from - right.from || left.id.localeCompare(right.id))
  const updates = clips.map((clip, index) => ({
    id: clip.id,
    from: index * durationInFrames,
    trackId: mainTrack.id,
  }))
  if (createdFromLibrary) addItems(clips)
  else for (const clip of clips) updateItem(clip.id, { durationInFrames })
  moveItems(updates)

  if (zoomEffect || shakeEffect || alternatingZoom) {
    applyEffectToClips({
      clipIds: clips.map((clip) => clip.id),
      zoomIntensity: zoomEffect || alternatingZoom ? 0.55 : 0,
      shakeIntensity: shakeEffect ? 0.25 : 0,
      alternatingZoom,
    })
  }
  if (transitionType === 'crossfade') {
    for (let index = 0; index < clips.length - 1; index += 1) {
      addTransition(
        clips[index]!.id,
        clips[index + 1]!.id,
        'crossfade',
        Math.max(1, Math.round(fps / 2)),
      )
    }
  }
  return clips.length
}

export function batchAddCaptions({ lines, stylePreset }: BatchAddCaptionsOptions): number {
  const cleanLines = lines.map((line) => line.trim()).filter(Boolean)
  if (cleanLines.length === 0) throw new Error('Provide at least one caption line.')

  const state = useItemsStore.getState()
  const tracks = state.tracks
  const mainTrack = tracks
    .filter((candidate) => candidate.kind === 'video' && !candidate.isGroup)
    .sort((left, right) => left.order - right.order)[0]
  if (!mainTrack) throw new Error('The timeline does not have a video track for captions.')
  const overlay = createOverlayLayerTrack({ tracks, activeTrackId: mainTrack.id })
  if (!overlay) throw new Error('Could not create a caption track.')
  setTracks(overlay.tracks)

  const fps = useTimelineSettingsStore.getState().fps
  const captions: TextItem[] = cleanLines.map((text, index) => {
    const item = createDefaultTextItem({
      trackId: overlay.trackId,
      from: index * fps * 3,
      durationInFrames: fps * 3,
      canvasWidth: DEFAULT_PROJECT_WIDTH,
      canvasHeight: DEFAULT_PROJECT_HEIGHT,
      fps,
      text,
      label: 'AI Caption',
    })
    const scriptFont = detectCaptionScriptFont(text)
    const presetStyle =
      stylePreset === 'cinematic'
        ? { fontFamily: scriptFont.includes('Noto Sans Devanagari') || scriptFont.includes('Noto Sans Gujarati') ? scriptFont : 'Georgia', fontSize: 64, color: '#fff3d6' }
        : stylePreset === 'bold'
          ? { fontFamily: scriptFont, fontWeight: 'bold' as const, fontSize: 68, color: '#ffffff' }
          : { fontFamily: scriptFont, fontWeight: 'bold' as const, fontSize: 58, color: '#ffffff' }
    return {
      ...item,
      ...presetStyle,
      textRole: 'caption',
      transform: {
        ...item.transform,
        y: DEFAULT_PROJECT_HEIGHT * 0.32,
      },
    }
  })
  addItems(captions)
  return captions.length
}

/**
 * Animates opacity, scale, or x/y position on an overlay, selected clip(s), or
 * indexed clip between exact timeline timestamps (`startSec` -> `endSec`).
 */
export function animateKeyframes({
  target,
  property,
  startSec,
  endSec,
  from,
  to,
  easing = 'ease-in-out',
}: AnimateKeyframesOptions): number {
  const state = useItemsStore.getState()
  const fps = useTimelineSettingsStore.getState().fps
  const selection = new Set(useSelectionStore.getState().selectedItemIds)

  const videoTracks = state.tracks
    .filter((track) => track.kind === 'video' && !track.isGroup)
    .sort((left, right) => left.order - right.order)
  const mainTrackId = videoTracks[0]?.id

  let targets: TimelineItem[] = []
  if (target === 'selected') {
    targets = state.items.filter((item) => selection.has(item.id) && item.type !== 'audio')
  } else if (target === 'overlay') {
    const overlayTrackIds = new Set(
      state.tracks
        .filter((track) => track.kind !== 'audio' && !track.isGroup && track.id !== mainTrackId)
        .map((track) => track.id),
    )
    targets = state.items.filter(
      (item) => item.type !== 'audio' && overlayTrackIds.has(item.trackId),
    )
    if (targets.length === 0) {
      targets = state.items.filter((item) => selection.has(item.id) && item.type !== 'audio')
    }
    if (targets.length === 0) {
      const visual = state.items.filter((item) => item.type !== 'audio')
      if (visual.length > 0) targets = [visual[visual.length - 1]!]
    }
  } else {
    const orderedClips = state.items
      .filter((item) => item.type !== 'audio')
      .sort((left, right) => left.from - right.from || left.id.localeCompare(right.id))
    const indexed = orderedClips[target]
    if (indexed) targets = [indexed]
  }

  if (targets.length === 0) {
    throw new Error(`No matching timeline clip found for target "${String(target)}".`)
  }

  const startFrame = Math.max(0, Math.round(startSec * fps))
  const endFrame = Math.max(startFrame, Math.round(endSec * fps))
  const keyframes: Parameters<typeof addKeyframes>[0] = []

  for (const clip of targets) {
    if (property === 'opacity') {
      const fromOpacity = normalizeOpacityValue(from)
      const toOpacity = normalizeOpacityValue(to)
      keyframes.push(
        { itemId: clip.id, property: 'opacity', frame: startFrame, value: fromOpacity, easing },
        { itemId: clip.id, property: 'opacity', frame: endFrame, value: toOpacity, easing },
      )
    } else if (property === 'scale') {
      const baseWidth = clip.transform?.width ?? DEFAULT_PROJECT_WIDTH
      const baseHeight = clip.transform?.height ?? DEFAULT_PROJECT_HEIGHT
      const fromScale = normalizeScaleFactor(from)
      const toScale = normalizeScaleFactor(to)
      keyframes.push(
        {
          itemId: clip.id,
          property: 'width',
          frame: startFrame,
          value: baseWidth * fromScale,
          easing,
        },
        {
          itemId: clip.id,
          property: 'height',
          frame: startFrame,
          value: baseHeight * fromScale,
          easing,
        },
        {
          itemId: clip.id,
          property: 'width',
          frame: endFrame,
          value: baseWidth * toScale,
          easing,
        },
        {
          itemId: clip.id,
          property: 'height',
          frame: endFrame,
          value: baseHeight * toScale,
          easing,
        },
      )
    } else {
      keyframes.push(
        { itemId: clip.id, property, frame: startFrame, value: from, easing },
        { itemId: clip.id, property, frame: endFrame, value: to, easing },
      )
    }
  }

  addKeyframes(keyframes)
  return targets.length
}

/**
 * Applies a batch transition or cut effect (`crossfade`, `flash`, `zoom-punch`,
 * `dissolve`, `wipe`, `slide`) across all adjacent clips on the main video track.
 */
export function applyCutTransition({
  transitionType,
  durationSec,
}: ApplyCutTransitionOptions): number {
  const state = useItemsStore.getState()
  const fps = useTimelineSettingsStore.getState().fps
  const mainTrack = state.tracks
    .filter((track) => track.kind === 'video' && !track.isGroup)
    .sort((left, right) => left.order - right.order)[0]

  if (!mainTrack) {
    throw new Error('The timeline does not have a main video track.')
  }

  const trackClips = state.items
    .filter((item): item is VideoItem | ImageItem => item.trackId === mainTrack.id && isVisualClip(item))
    .sort((left, right) => left.from - right.from || left.id.localeCompare(right.id))

  if (trackClips.length < 2) {
    throw new Error('Add at least two clips on the main track before applying cut transitions.')
  }

  const defaultDurSec =
    transitionType === 'flash' || transitionType === 'zoom-punch' ? 0.25 : 0.5
  const durationFrames = Math.max(2, Math.round((durationSec ?? defaultDurSec) * fps))
  const halfFrames = Math.max(1, Math.round(durationFrames / 2))

  let appliedCuts = 0
  const keyframes: Parameters<typeof addKeyframes>[0] = []

  for (let i = 0; i < trackClips.length - 1; i += 1) {
    const left = trackClips[i]!
    const right = trackClips[i + 1]!
    const leftEnd = left.from + left.durationInFrames
    // Apply across adjacent or near-adjacent cuts
    if (Math.abs(right.from - leftEnd) > Math.max(2, Math.round(fps * 0.1))) continue

    appliedCuts += 1

    if (transitionType === 'flash') {
      const dipStart = Math.max(left.from, leftEnd - halfFrames)
      const dipEnd = Math.min(right.from + right.durationInFrames - 1, right.from + halfFrames)
      keyframes.push(
        { itemId: left.id, property: 'opacity', frame: dipStart, value: 1, easing: 'ease-in' },
        { itemId: left.id, property: 'opacity', frame: Math.max(left.from, leftEnd - 1), value: 0.12, easing: 'ease-out' },
        { itemId: right.id, property: 'opacity', frame: right.from, value: 0.12, easing: 'ease-in' },
        { itemId: right.id, property: 'opacity', frame: dipEnd, value: 1, easing: 'ease-out' },
      )
    } else if (transitionType === 'zoom-punch') {
      const leftWidth = left.transform?.width ?? DEFAULT_PROJECT_WIDTH
      const leftHeight = left.transform?.height ?? DEFAULT_PROJECT_HEIGHT
      const rightWidth = right.transform?.width ?? DEFAULT_PROJECT_WIDTH
      const rightHeight = right.transform?.height ?? DEFAULT_PROJECT_HEIGHT
      const punchScale = 1.18
      const punchInStart = Math.max(left.from, leftEnd - halfFrames)
      const punchOutEnd = Math.min(right.from + right.durationInFrames - 1, right.from + halfFrames)
      keyframes.push(
        { itemId: left.id, property: 'width', frame: punchInStart, value: leftWidth, easing: 'ease-in' },
        { itemId: left.id, property: 'height', frame: punchInStart, value: leftHeight, easing: 'ease-in' },
        { itemId: left.id, property: 'width', frame: Math.max(left.from, leftEnd - 1), value: leftWidth * punchScale, easing: 'ease-in' },
        { itemId: left.id, property: 'height', frame: Math.max(left.from, leftEnd - 1), value: leftHeight * punchScale, easing: 'ease-in' },
        { itemId: right.id, property: 'width', frame: right.from, value: rightWidth * punchScale, easing: 'ease-out' },
        { itemId: right.id, property: 'height', frame: right.from, value: rightHeight * punchScale, easing: 'ease-out' },
        { itemId: right.id, property: 'width', frame: punchOutEnd, value: rightWidth, easing: 'ease-out' },
        { itemId: right.id, property: 'height', frame: punchOutEnd, value: rightHeight, easing: 'ease-out' },
      )
    } else {
      const presentation =
        transitionType === 'dissolve' ? 'fade' : transitionType
      addTransition(left.id, right.id, presentation as Parameters<typeof addTransition>[2], durationFrames)
    }
  }

  if (keyframes.length > 0) {
    addKeyframes(keyframes)
  }

  if (appliedCuts === 0) {
    throw new Error('No adjacent clip cuts were found on the main video track.')
  }

  return appliedCuts
}

async function loadMediaBlobForBeatSync(item: AudioItem | VideoItem): Promise<Blob | null> {
  if (item.mediaId) {
    try {
      const { mediaLibraryService } = await importMediaLibraryService()
      const file = await mediaLibraryService.getMediaFile(item.mediaId)
      if (file) return file
    } catch {
      // Fallback to fetching item.src
    }
  }
  if (item.src) {
    const response = await fetch(item.src)
    if (response.ok) return await response.blob()
  }
  return null
}

/**
 * Analyzes the active audio/music track with the browser's Web Audio API
 * (`OfflineAudioContext` / `AudioContext`) to detect energy/beat peaks and
 * snaps or places overlay clips onto those exact beat timestamps.
 */
export async function beatSyncOverlays({
  sensitivity = 0.55,
  minIntervalSec = 0.35,
  overlayDurationSec,
}: BeatSyncOverlaysOptions = {}): Promise<BeatSyncOverlaysResult> {
  const state = useItemsStore.getState()
  const fps = useTimelineSettingsStore.getState().fps
  const selection = new Set(useSelectionStore.getState().selectedItemIds)

  const selectedAudio = state.items.find(
    (item): item is AudioItem => item.type === 'audio' && selection.has(item.id),
  )
  const audioSource: AudioItem | VideoItem | undefined =
    selectedAudio ??
    state.items.find((item): item is AudioItem => item.type === 'audio') ??
    state.items.find((item): item is VideoItem => item.type === 'video' && Boolean(item.mediaId || item.src))

  if (!audioSource) {
    throw new Error('Add an audio or music track to the timeline before running Beat-Sync.')
  }

  const blob = await loadMediaBlobForBeatSync(audioSource)
  if (!blob) {
    throw new Error('Could not load audio data from the active track for beat detection.')
  }

  const decoded = await decodeAudioBlobToMonoSamples(blob)
  const rawBeats = detectBeatPeaksFromSamples(decoded.samples, decoded.sampleRate, {
    sensitivity,
    minIntervalSec,
  })
  if (rawBeats.length === 0) {
    throw new Error('No clear beat peaks were detected in the audio track.')
  }

  const sourceFps =
    'sourceFps' in audioSource && audioSource.sourceFps && audioSource.sourceFps > 0
      ? audioSource.sourceFps
      : fps
  const sourceStartSec =
    'sourceStart' in audioSource && typeof audioSource.sourceStart === 'number'
      ? audioSource.sourceStart / sourceFps
      : 0
  const clipDurationSec = audioSource.durationInFrames / fps
  const clipStartSec = audioSource.from / fps

  const timelineBeatFrames = rawBeats
    .filter((beatSec) => beatSec >= sourceStartSec && beatSec <= sourceStartSec + clipDurationSec)
    .map((beatSec) => Math.max(0, Math.round((clipStartSec + (beatSec - sourceStartSec)) * fps)))

  if (timelineBeatFrames.length === 0) {
    throw new Error('Detected beats fell outside the trimmed audio clip bounds.')
  }

  const videoTracks = state.tracks
    .filter((track) => track.kind === 'video' && !track.isGroup)
    .sort((left, right) => left.order - right.order)
  const mainTrack = videoTracks[0]
  if (!mainTrack) {
    throw new Error('The timeline does not have a video track for overlays.')
  }

  const overlayTrackIds = new Set(
    state.tracks
      .filter((track) => track.kind !== 'audio' && !track.isGroup && track.id !== mainTrack.id)
      .map((track) => track.id),
  )

  const existingOverlays = state.items
    .filter((item) => item.type !== 'audio' && overlayTrackIds.has(item.trackId))
    .sort((left, right) => left.from - right.from || left.id.localeCompare(right.id))

  if (existingOverlays.length > 0) {
    const syncCount = Math.min(existingOverlays.length, timelineBeatFrames.length)
    const moves: Array<{ id: string; from: number; trackId: string }> = []
    for (let i = 0; i < syncCount; i += 1) {
      const clip = existingOverlays[i]!
      const beatFrame = timelineBeatFrames[i]!
      const nextBeatFrame = timelineBeatFrames[i + 1]
      const targetDuration = overlayDurationSec
        ? Math.max(1, Math.round(overlayDurationSec * fps))
        : nextBeatFrame && nextBeatFrame > beatFrame
          ? Math.min(clip.durationInFrames, nextBeatFrame - beatFrame)
          : clip.durationInFrames
      if (targetDuration !== clip.durationInFrames) {
        updateItem(clip.id, { durationInFrames: Math.max(1, targetDuration) })
      }
      moves.push({ id: clip.id, from: beatFrame, trackId: clip.trackId })
    }
    moveItems(moves)
    return { beatCount: timelineBeatFrames.length, syncedClipCount: syncCount }
  }

  // No overlay clips yet — place selected/available visual media onto a fresh overlay track at beats.
  const library = useMediaLibraryStore.getState()
  const visualMedia = library.mediaItems.filter(
    (media) => media.mimeType.startsWith('image/') || media.mimeType.startsWith('video/'),
  )
  const selectedVisualMedia = visualMedia.filter((media) =>
    library.selectedMediaIds.includes(media.id),
  )
  const sourcePool = selectedVisualMedia.length > 0 ? selectedVisualMedia : visualMedia
  if (sourcePool.length === 0) {
    throw new Error(
      'Place overlay clips on an upper track or import visual media to beat-sync overlays.',
    )
  }

  const overlayTrackResult = createOverlayLayerTrack({
    tracks: state.tracks,
    activeTrackId: mainTrack.id,
  })
  if (!overlayTrackResult) {
    throw new Error('Could not create an overlay track for beat-synced clips.')
  }
  setTracks(overlayTrackResult.tracks)

  const placementCount = Math.min(timelineBeatFrames.length, Math.max(sourcePool.length, 16))
  const newItems: Array<VideoItem | ImageItem> = []
  for (let i = 0; i < placementCount; i += 1) {
    const media = sourcePool[i % sourcePool.length]!
    const src = await resolveMediaUrl(media.id)
    if (!src) continue
    const beatFrame = timelineBeatFrames[i]!
    const nextBeatFrame = timelineBeatFrames[i + 1]
    const defaultFrames = Math.max(
      1,
      Math.round((overlayDurationSec ?? 0.6) * fps),
    )
    const durationInFrames =
      nextBeatFrame && nextBeatFrame > beatFrame
        ? Math.max(1, Math.min(defaultFrames, nextBeatFrame - beatFrame))
        : defaultFrames
    const base = {
      id: crypto.randomUUID(),
      trackId: overlayTrackResult.trackId,
      from: beatFrame,
      durationInFrames,
      label: `${media.fileName} (Beat ${i + 1})`,
      src,
      mediaId: media.id,
      sourceWidth: media.width,
      sourceHeight: media.height,
    }
    if (media.mimeType.startsWith('video/')) {
      const mediaFps = media.fps > 0 ? media.fps : fps
      const sourceDuration = Math.max(1, Math.round((media.duration || 1) * mediaFps))
      newItems.push({
        ...base,
        type: 'video',
        sourceStart: 0,
        sourceEnd: sourceDuration,
        sourceDuration,
        sourceFps: mediaFps,
      })
    } else {
      newItems.push({ ...base, type: 'image' })
    }
  }

  if (newItems.length === 0) {
    throw new Error('Could not resolve media URLs for beat-synced overlay clips.')
  }

  addItems(newItems)
  return { beatCount: timelineBeatFrames.length, syncedClipCount: newItems.length }
}
