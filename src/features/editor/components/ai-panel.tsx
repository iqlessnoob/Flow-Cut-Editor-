import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from 'react'
import { useTranslation } from 'react-i18next'
import {
  Captions,
  CheckCircle2,
  ChevronDown,
  Download,
  Info,
  ListPlus,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  Trash2,
  Upload,
  Volume2,
  WandSparkles,
  X,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Slider } from '@/components/ui/slider'
import { Textarea } from '@/components/ui/textarea'
import { getMusicgenModelDefinition } from '@/shared/utils/musicgen-models'
import { useMediaPlaybackControls } from '@/shared/media/use-media-playback-controls'
import {
  getStoredTtsEngine,
  setStoredTtsEngine,
  type StoredTtsEngine,
} from '@/shared/utils/tts-settings'
import { SliderInput } from '@/shared/ui/property-controls'
import { cn } from '@/shared/ui/cn'
import { i18n } from '@/i18n'
import {
  buildCaptionTrack,
  buildTranscriberCaptionItems,
  importMediaLibraryService,
  useMediaLibraryStore,
} from '@/features/editor/deps/media-library'
import { useProjectStore } from '@/features/editor/deps/projects'
import {
  addItemsOnNewTracks,
  useItemsStore,
  useTimelineSettingsStore,
} from '@/features/editor/deps/timeline-store'
import { usePlaybackStore } from '@/shared/state/playback'
import { useSelectionStore } from '@/shared/state/selection'
import {
  KOKORO_VOICEOVER_SPEED_RANGE,
  useKokoroVoiceoverStore,
} from '@/shared/state/kokoro-voiceover-store'
import type { MediaMetadata } from '@/types/storage'
import {
  KOKORO_TTS_BEST_MODEL,
  KOKORO_TTS_VOICE_OPTIONS,
  getKokoroTtsModelOption,
  getKokoroTtsVoiceOption,
  kokoroTtsService,
  type KokoroTtsModel,
  type KokoroTtsVoice,
} from '../services/kokoro-tts-service'
import {
  MOSS_TTS_VOICE_OPTIONS,
  getMossTtsVoiceOption,
  mossTtsService,
  type MossTtsVoice,
} from '../services/moss-tts-service'
import {
  SUPERTONIC_TTS_EXPRESSIVE_TAG_OPTIONS,
  SUPERTONIC_TTS_LANGUAGE_OPTIONS,
  SUPERTONIC_TTS_VOICE_OPTIONS,
  supertonicTtsService,
  type SupertonicTtsLanguageSelection,
  type SupertonicTtsVoice,
} from '../services/supertonic-tts-service'
import {
  DEFAULT_MUSICGEN_MODEL,
  MUSICGEN_MODEL_OPTIONS,
  musicgenService,
  type MusicgenModelId,
} from '../services/musicgen-service'
import {
  DEFAULT_KOKORO_VOICE_ID,
  KOKORO_GENDER_OPTIONS,
  KOKORO_LANGUAGE_OPTIONS,
  KOKORO_SIMILARITY_RANGE,
  KOKORO_STABILITY_RANGE,
  KOKORO_VOICE_TUNE_PRESETS,
  auditionKokoroVoice,
  filterKokoroVoices,
  findKokoroVoicePreset,
  generateKokoroVoiceover,
  getKokoroTunePreset,
  resolveKokoroVoiceParameter,
  type KokoroGender,
  type KokoroLanguage,
  type KokoroVoiceTuneId,
} from '../services/kokoro-voiceover-service'
import { insertGeneratedAudioOnNewTrack } from '../utils/insert-generated-audio'
import { getLanguageDisplayName, insertTextAtCursor } from '../utils/tts-ui-helpers'
import { downloadBlobFile, downloadTextFile } from '../utils/capacitor-download'
import {
  checkLocalEndpointHealth,
  type LocalEndpointStatus,
} from '../utils/local-endpoint-health'
import {
  CAPTION_INTERVAL_MODE_OPTIONS,
  buildCaptionsFromTranscriptText,
  detectCaptionScriptFont,
  serializeCaptionsToSrt,
  type CaptionIntervalMode,
} from '../utils/caption-slicer'
import { estimateSpeechDurationSec } from '../utils/audio-analysis-utils'

const MUSIC_PROMPT_PRESETS = [
  {
    labelKey: 'editor.aiPanel.musicPresets.lofiChillLabel',
    promptKey: 'editor.aiPanel.musicPresets.lofiChillPrompt',
  },
  {
    labelKey: 'editor.aiPanel.musicPresets.pop80sLabel',
    promptKey: 'editor.aiPanel.musicPresets.pop80sPrompt',
  },
  {
    labelKey: 'editor.aiPanel.musicPresets.rock90sLabel',
    promptKey: 'editor.aiPanel.musicPresets.rock90sPrompt',
  },
  {
    labelKey: 'editor.aiPanel.musicPresets.upbeatEdmLabel',
    promptKey: 'editor.aiPanel.musicPresets.upbeatEdmPrompt',
  },
  {
    labelKey: 'editor.aiPanel.musicPresets.countryLabel',
    promptKey: 'editor.aiPanel.musicPresets.countryPrompt',
  },
  {
    labelKey: 'editor.aiPanel.musicPresets.lofiElectroLabel',
    promptKey: 'editor.aiPanel.musicPresets.lofiElectroPrompt',
  },
]

interface AudioGeneration {
  id: string
  file: File
  objectUrl: string
  byteSize: number
  duration: number
  textSnippet: string
  voice: string
  model: string
  summary: string
  details: string
  tags: string[]
  /** null = unsaved, string = saved media ID */
  savedMediaId: string | null
  saving: boolean
}

interface LastVoiceoverRecord {
  file: File
  objectUrl: string
  text: string
  durationSec: number
  startFrame: number
  language: KokoroLanguage
}

interface StoredKokoroPrefs {
  language: KokoroLanguage
  gender: KokoroGender
  tune: KokoroVoiceTuneId
  customVoiceId: string
  voiceBlend: string
  similarity: number
  stability: number
  captionMode: CaptionIntervalMode
}

const KOKORO_PREFS_STORAGE_KEY = 'freecut:kokoro-voiceover:prefs.v1'

const DEFAULT_KOKORO_PREFS: StoredKokoroPrefs = {
  language: 'en',
  gender: 'male',
  tune: 'natural-storytelling',
  customVoiceId: '',
  voiceBlend: '',
  similarity: 0.75,
  stability: 0.65,
  captionMode: 'two-second',
}

function readKokoroPrefs(): StoredKokoroPrefs {
  try {
    const raw = window.localStorage.getItem(KOKORO_PREFS_STORAGE_KEY)
    if (!raw) return DEFAULT_KOKORO_PREFS
    const parsed = JSON.parse(raw) as Partial<StoredKokoroPrefs>
    return {
      language:
        parsed.language === 'en' ||
        parsed.language === 'hi' ||
        parsed.language === 'gu' ||
        parsed.language === 'auto'
          ? parsed.language
          : DEFAULT_KOKORO_PREFS.language,
      gender: parsed.gender === 'male' || parsed.gender === 'female' ? parsed.gender : 'male',
      tune:
        parsed.tune === 'natural-storytelling' ||
        parsed.tune === 'energetic-hook' ||
        parsed.tune === 'calm-documentary' ||
        parsed.tune === 'clear-explainer'
          ? parsed.tune
          : DEFAULT_KOKORO_PREFS.tune,
      customVoiceId: typeof parsed.customVoiceId === 'string' ? parsed.customVoiceId : '',
      voiceBlend: typeof parsed.voiceBlend === 'string' ? parsed.voiceBlend : '',
      similarity:
        typeof parsed.similarity === 'number' && Number.isFinite(parsed.similarity)
          ? Math.min(1, Math.max(0, parsed.similarity))
          : DEFAULT_KOKORO_PREFS.similarity,
      stability:
        typeof parsed.stability === 'number' && Number.isFinite(parsed.stability)
          ? Math.min(1, Math.max(0, parsed.stability))
          : DEFAULT_KOKORO_PREFS.stability,
      captionMode:
        parsed.captionMode === 'two-second' ||
        parsed.captionMode === 'viral-word-burst' ||
        parsed.captionMode === 'original'
          ? parsed.captionMode
          : DEFAULT_KOKORO_PREFS.captionMode,
    }
  } catch {
    return DEFAULT_KOKORO_PREFS
  }
}

type Generation = AudioGeneration

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  const kb = bytes / 1024
  if (kb < 1024) return `${kb.toFixed(1)} KB`
  return `${(kb / 1024).toFixed(1)} MB`
}

function formatTime(seconds: number): string {
  const m = Math.floor(seconds / 60)
  const s = Math.floor(seconds % 60)
  return `${m}:${s.toString().padStart(2, '0')}`
}

const MiniAudioPlayer = memo(function MiniAudioPlayer({ src }: { src: string }) {
  const audioRef = useRef<HTMLAudioElement>(null)
  const [isPlaying, setIsPlaying] = useState(false)
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [isSeeking, setIsSeeking] = useState(false)
  const isSeekingRef = useRef(false)
  isSeekingRef.current = isSeeking

  useEffect(() => {
    const el = audioRef.current
    if (!el) return

    const onPlay = () => setIsPlaying(true)
    const onPause = () => setIsPlaying(false)
    const onTimeUpdate = () => {
      if (!isSeekingRef.current) setCurrentTime(el.currentTime)
    }
    const onLoaded = () => setDuration(el.duration)
    const onEnded = () => {
      setIsPlaying(false)
      setCurrentTime(0)
    }

    el.addEventListener('play', onPlay)
    el.addEventListener('pause', onPause)
    el.addEventListener('timeupdate', onTimeUpdate)
    el.addEventListener('loadedmetadata', onLoaded)
    el.addEventListener('ended', onEnded)

    return () => {
      el.pause()
      el.removeEventListener('play', onPlay)
      el.removeEventListener('pause', onPause)
      el.removeEventListener('timeupdate', onTimeUpdate)
      el.removeEventListener('loadedmetadata', onLoaded)
      el.removeEventListener('ended', onEnded)
    }
  }, [])

  const { togglePlay, seekToPercent } = useMediaPlaybackControls(audioRef, duration, setCurrentTime)

  const progressPercent = duration > 0 ? (currentTime / duration) * 100 : 0

  return (
    <div className="flex items-center gap-1.5 rounded-lg border border-border bg-secondary/30 px-1.5 py-1">
      <audio ref={audioRef} src={src} preload="metadata" />
      <button
        type="button"
        className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-sm glow-primary-sm transition-colors hover:bg-primary/90"
        onClick={togglePlay}
        aria-label={isPlaying ? i18n.t('preview.player.pause') : i18n.t('preview.player.play')}
      >
        {isPlaying ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3 ml-px" />}
      </button>
      <Slider
        value={[progressPercent]}
        onValueChange={(values) => {
          setIsSeeking(true)
          seekToPercent(values)
        }}
        onValueCommit={() => setIsSeeking(false)}
        max={100}
        step={0.1}
        className="min-w-0 flex-1"
        aria-label={i18n.t('editor.tts.seek')}
      />
      <span className="shrink-0 select-none font-mono text-[10px] tabular-nums text-muted-foreground">
        {formatTime(currentTime)}
        <span className="text-muted-foreground/40"> / </span>
        {formatTime(duration)}
      </span>
    </div>
  )
})

export const AiPanel = memo(function AiPanel() {
  const { t } = useTranslation()
  const currentProjectId = useMediaLibraryStore((state) => state.currentProjectId)
  const loadMediaItems = useMediaLibraryStore((state) => state.loadMediaItems)
  const selectMedia = useMediaLibraryStore((state) => state.selectMedia)
  const showNotification = useMediaLibraryStore((state) => state.showNotification)
  const kokoroEndpoint = useKokoroVoiceoverStore((state) => state.endpoint)
  const kokoroVoice = useKokoroVoiceoverStore((state) => state.voice)
  const kokoroSpeed = useKokoroVoiceoverStore((state) => state.speed)
  const setKokoroVoice = useKokoroVoiceoverStore((state) => state.setVoice)
  const setKokoroSpeed = useKokoroVoiceoverStore((state) => state.setSpeed)

  const [kokoroPrefs, setKokoroPrefs] = useState<StoredKokoroPrefs>(readKokoroPrefs)
  const [kokoroStatus, setKokoroStatus] = useState<LocalEndpointStatus>('checking')
  const [isVoiceoverAuditioning, setIsVoiceoverAuditioning] = useState(false)
  const [lastVoiceover, setLastVoiceover] = useState<LastVoiceoverRecord | null>(null)
  const [voiceoverText, setVoiceoverText] = useState('')
  const [isVoiceoverGenerating, setIsVoiceoverGenerating] = useState(false)
  const [isVoiceoverImporting, setIsVoiceoverImporting] = useState(false)
  const [voiceoverError, setVoiceoverError] = useState<string | null>(null)
  const [ttsText, setTtsText] = useState(() => t('editor.aiPanel.defaultTtsPrompt'))
  const [ttsEngine, setTtsEngine] = useState<StoredTtsEngine>(() => getStoredTtsEngine())
  const [ttsKokoroVoice, setTtsKokoroVoice] = useState<KokoroTtsVoice>('af_heart')
  const [ttsMossVoice, setTtsMossVoice] = useState<MossTtsVoice>('Xiaoyu')
  const [ttsSupertonicVoice, setTtsSupertonicVoice] = useState<SupertonicTtsVoice>('M3')
  const [ttsSupertonicLanguage, setTtsSupertonicLanguage] =
    useState<SupertonicTtsLanguageSelection>('auto')
  const ttsModel: KokoroTtsModel = KOKORO_TTS_BEST_MODEL
  const [ttsSpeed, setTtsSpeed] = useState(1)
  const [isTtsGenerating, setIsTtsGenerating] = useState(false)
  const [ttsProgress, setTtsProgress] = useState<string | null>(null)
  const [ttsError, setTtsError] = useState<string | null>(null)
  const [ttsGenerations, setTtsGenerations] = useState<AudioGeneration[]>([])
  const [ttsSectionOpen, setTtsSectionOpen] = useState(true)

  const [musicPrompt, setMusicPrompt] = useState(() => t(MUSIC_PROMPT_PRESETS[0]!.promptKey))
  const [musicModel] = useState<MusicgenModelId>(DEFAULT_MUSICGEN_MODEL)
  const currentMusicModel = useMemo(() => getMusicgenModelDefinition(musicModel), [musicModel])
  const [musicDuration, setMusicDuration] = useState(currentMusicModel.defaultDurationSeconds)
  const [isMusicGenerating, setIsMusicGenerating] = useState(false)
  const [musicProgress, setMusicProgress] = useState<string | null>(null)
  const [musicError, setMusicError] = useState<string | null>(null)
  const [musicGenerations, setMusicGenerations] = useState<AudioGeneration[]>([])
  const [musicProgressPct, setMusicProgressPct] = useState<number | null>(null)
  const [musicInfoOpen, setMusicInfoOpen] = useState(false)
  const [musicSectionOpen, setMusicSectionOpen] = useState(true)

  const musicAbortRef = useRef<AbortController | null>(null)
  const ttsTextareaRef = useRef<HTMLTextAreaElement>(null)
  const voiceoverFileInputRef = useRef<HTMLInputElement>(null)
  const generationUrlsRef = useRef<Set<string>>(new Set())

  // Revoke all blob URLs on unmount
  useEffect(() => {
    setMusicDuration((previous) =>
      Math.min(
        currentMusicModel.maxDurationSeconds,
        Math.max(currentMusicModel.minDurationSeconds, previous),
      ),
    )
  }, [currentMusicModel.maxDurationSeconds, currentMusicModel.minDurationSeconds])

  // Abort in-flight generation and revoke all blob URLs on unmount
  useEffect(() => {
    const urls = generationUrlsRef.current
    return () => {
      musicAbortRef.current?.abort()
      musicAbortRef.current = null
      for (const url of urls) {
        URL.revokeObjectURL(url)
      }
    }
  }, [])

  useEffect(() => {
    setStoredTtsEngine(ttsEngine)
  }, [ttsEngine])

  useEffect(() => {
    try {
      window.localStorage.setItem(KOKORO_PREFS_STORAGE_KEY, JSON.stringify(kokoroPrefs))
    } catch {
      /* noop */
    }
  }, [kokoroPrefs])

  const refreshKokoroHealth = useCallback(async () => {
    setKokoroStatus('checking')
    const status = await checkLocalEndpointHealth(kokoroEndpoint)
    setKokoroStatus(status)
  }, [kokoroEndpoint])

  useEffect(() => {
    let active = true
    setKokoroStatus('checking')
    void checkLocalEndpointHealth(kokoroEndpoint).then((status) => {
      if (active) setKokoroStatus(status)
    })
    return () => {
      active = false
    }
  }, [kokoroEndpoint])

  const filteredKokoroVoices = useMemo(
    () => filterKokoroVoices(kokoroPrefs.language, kokoroPrefs.gender),
    [kokoroPrefs.gender, kokoroPrefs.language],
  )

  const selectedKokoroVoiceId = useMemo(() => {
    if (filteredKokoroVoices.some((entry) => entry.id === kokoroVoice)) {
      return kokoroVoice
    }
    const defaultMatch =
      filteredKokoroVoices.find((entry) => entry.id === DEFAULT_KOKORO_VOICE_ID) ??
      filteredKokoroVoices[0]
    return defaultMatch?.id ?? DEFAULT_KOKORO_VOICE_ID
  }, [filteredKokoroVoices, kokoroVoice])

  const effectiveKokoroVoice = useMemo(
    () =>
      resolveKokoroVoiceParameter({
        selectedVoice: selectedKokoroVoiceId,
        customVoiceId: kokoroPrefs.customVoiceId,
        voiceBlend: kokoroPrefs.voiceBlend,
      }),
    [kokoroPrefs.customVoiceId, kokoroPrefs.voiceBlend, selectedKokoroVoiceId],
  )

  const updateKokoroPrefs = useCallback((patch: Partial<StoredKokoroPrefs>) => {
    setKokoroPrefs((prev) => ({ ...prev, ...patch }))
  }, [])

  const handleKokoroLanguageChange = useCallback(
    (language: KokoroLanguage) => {
      const nextVoices = filterKokoroVoices(language, kokoroPrefs.gender)
      const nextVoice =
        nextVoices.find((entry) => entry.id === DEFAULT_KOKORO_VOICE_ID) ?? nextVoices[0]
      updateKokoroPrefs({ language })
      if (nextVoice) setKokoroVoice(nextVoice.id)
    },
    [kokoroPrefs.gender, setKokoroVoice, updateKokoroPrefs],
  )

  const handleKokoroGenderChange = useCallback(
    (gender: KokoroGender) => {
      const nextVoices = filterKokoroVoices(kokoroPrefs.language, gender)
      const nextVoice =
        nextVoices.find((entry) => entry.id === DEFAULT_KOKORO_VOICE_ID) ?? nextVoices[0]
      updateKokoroPrefs({ gender })
      if (nextVoice) setKokoroVoice(nextVoice.id)
    },
    [kokoroPrefs.language, setKokoroVoice, updateKokoroPrefs],
  )

  const handleKokoroTuneChange = useCallback(
    (tuneId: KokoroVoiceTuneId) => {
      const tunePreset = getKokoroTunePreset(tuneId)
      updateKokoroPrefs({
        tune: tuneId,
        similarity: tunePreset.similarity,
        stability: tunePreset.stability,
      })
      setKokoroSpeed(tunePreset.speed)
    },
    [setKokoroSpeed, updateKokoroPrefs],
  )

  const handleAuditionKokoroVoice = useCallback(async () => {
    setVoiceoverError(null)
    setIsVoiceoverAuditioning(true)
    try {
      const result = await auditionKokoroVoice({
        endpoint: kokoroEndpoint,
        voice: effectiveKokoroVoice,
        language: kokoroPrefs.language,
        speed: kokoroSpeed,
        similarity: kokoroPrefs.similarity,
        stability: kokoroPrefs.stability,
      })
      if (result.source === 'kokoro') {
        setKokoroStatus('connected')
        showNotification({
          type: 'success',
          message: `Previewed ${effectiveKokoroVoice} via Kokoro.`,
        })
      } else {
        setKokoroStatus('offline')
        showNotification({
          type: 'info',
          message: 'Local Kokoro offline — played preview with device voice.',
        })
      }
    } catch (auditionError) {
      const message =
        auditionError instanceof Error
          ? auditionError.message
          : 'Could not play voice preview.'
      setVoiceoverError(message)
    } finally {
      setIsVoiceoverAuditioning(false)
    }
  }, [
    effectiveKokoroVoice,
    kokoroEndpoint,
    kokoroPrefs.language,
    kokoroPrefs.similarity,
    kokoroPrefs.stability,
    kokoroSpeed,
    showNotification,
  ])

  const handleDownloadLastVoiceover = useCallback(async () => {
    if (!lastVoiceover) return
    try {
      await downloadBlobFile(lastVoiceover.file, lastVoiceover.file.name)
      showNotification({
        type: 'success',
        message: `Downloaded ${lastVoiceover.file.name}.`,
      })
    } catch (downloadError) {
      showNotification({
        type: 'error',
        message:
          downloadError instanceof Error
            ? downloadError.message
            : 'Failed to download voiceover file.',
      })
    }
  }, [lastVoiceover, showNotification])

  const handleAutoCaptionVoiceover = useCallback(() => {
    const scriptText = (lastVoiceover?.text || voiceoverText).trim()
    if (!scriptText) {
      setVoiceoverError('Enter a voiceover script first to auto-generate captions.')
      return
    }
    const { fps } = useTimelineSettingsStore.getState()
    const project = useProjectStore.getState().currentProject
    const canvasWidth = project?.metadata.width ?? 1920
    const canvasHeight = project?.metadata.height ?? 1080
    const durationSec =
      lastVoiceover && lastVoiceover.durationSec > 0
        ? lastVoiceover.durationSec
        : estimateSpeechDurationSec(scriptText, kokoroSpeed)
    const startOffsetSec = lastVoiceover ? lastVoiceover.startFrame / Math.max(1, fps) : 0
    const sliced = buildCaptionsFromTranscriptText(
      scriptText,
      durationSec,
      kokoroPrefs.captionMode,
    ).map((segment) => ({
      startSec: Math.round((segment.startSec + startOffsetSec) * 1000) / 1000,
      endSec: Math.round((segment.endSec + startOffsetSec) * 1000) / 1000,
      text: segment.text,
    }))

    if (sliced.length === 0) {
      setVoiceoverError('No caption cues could be generated from this script.')
      return
    }

    const currentTracks = useItemsStore.getState().tracks
    const captionTrack = {
      ...buildCaptionTrack(currentTracks),
      id: `track-captions-${crypto.randomUUID()}`,
    }
    const captionItems = buildTranscriberCaptionItems({
      captions: sliced,
      trackId: captionTrack.id,
      fps,
      canvasWidth,
      canvasHeight,
    }).map((item) => ({
      ...item,
      fontFamily: detectCaptionScriptFont(item.text),
    }))

    if (captionItems.length === 0) {
      setVoiceoverError('No valid caption segments were generated.')
      return
    }

    addItemsOnNewTracks(captionItems, [...currentTracks, captionTrack])
    useSelectionStore.getState().setActiveTrack(captionTrack.id)
    useSelectionStore.getState().selectItems(captionItems.map((item) => item.id))
    showNotification({
      type: 'success',
      message: `Added ${captionItems.length} auto-synced captions to the Caption Track.`,
    })
  }, [kokoroPrefs.captionMode, kokoroSpeed, lastVoiceover, showNotification, voiceoverText])

  const handleDownloadVoiceoverSrt = useCallback(async () => {
    const scriptText = (lastVoiceover?.text || voiceoverText).trim()
    if (!scriptText) return
    const durationSec =
      lastVoiceover && lastVoiceover.durationSec > 0
        ? lastVoiceover.durationSec
        : estimateSpeechDurationSec(scriptText, kokoroSpeed)
    const segments = buildCaptionsFromTranscriptText(
      scriptText,
      durationSec,
      kokoroPrefs.captionMode,
    )
    const srt = serializeCaptionsToSrt(segments)
    if (!srt) return
    await downloadTextFile(srt, `voiceover-captions-${Date.now()}.srt`, 'application/x-subrip;charset=utf-8')
    showNotification({
      type: 'success',
      message: `Downloaded .srt (${segments.length} cues).`,
    })
  }, [kokoroPrefs.captionMode, kokoroSpeed, lastVoiceover, showNotification, voiceoverText])

  const isKokoroSupported = kokoroTtsService.isSupported()
  const isMossSupported = mossTtsService.isSupported()
  const isSupertonicSupported = supertonicTtsService.isSupported()
  const supportsNativeTtsSpeed = ttsEngine === 'kokoro' || ttsEngine === 'supertonic'
  const ttsSpeedMin = ttsEngine === 'supertonic' ? 0.8 : 0.5
  const ttsSpeedMax = ttsEngine === 'supertonic' ? 1.3 : 2

  useEffect(() => {
    setTtsSpeed((current) => Math.min(ttsSpeedMax, Math.max(ttsSpeedMin, current)))
  }, [ttsSpeedMax, ttsSpeedMin])

  const effectiveTtsSpeed = supportsNativeTtsSpeed ? ttsSpeed : 1
  const isTtsSupported =
    ttsEngine === 'kokoro'
      ? isKokoroSupported
      : ttsEngine === 'moss'
        ? isMossSupported
        : isSupertonicSupported
  const isMusicSupported = musicgenService.isSupported()
  const trimmedTtsText = ttsText.trim()
  const trimmedMusicPrompt = musicPrompt.trim()

  const totalTtsBytes = useMemo(
    () => ttsGenerations.reduce((sum, generation) => sum + generation.byteSize, 0),
    [ttsGenerations],
  )

  const totalMusicBytes = useMemo(
    () => musicGenerations.reduce((sum, generation) => sum + generation.byteSize, 0),
    [musicGenerations],
  )

  const anyTtsSaving = ttsGenerations.some((generation) => generation.saving)
  const anyMusicSaving = musicGenerations.some((generation) => generation.saving)
  const text = ttsText
  const setText = setTtsText
  const voice =
    ttsEngine === 'kokoro'
      ? ttsKokoroVoice
      : ttsEngine === 'moss'
        ? ttsMossVoice
        : ttsSupertonicVoice
  const speed = ttsSpeed
  const setSpeed = setTtsSpeed
  const isGenerating = isTtsGenerating
  const progress = ttsProgress
  const error = ttsError
  const generations = ttsGenerations
  const totalBytes = totalTtsBytes
  const anySaving = anyTtsSaving
  const trimmedText = trimmedTtsText
  const currentTtsBackendLabel =
    ttsEngine === 'kokoro' ? 'WebGPU' : ttsEngine === 'moss' ? 'CPU' : 'WebGPU/WASM'
  const currentTtsRuntimeLabel =
    ttsEngine === 'kokoro' ? 'Kokoro TTS Best' : ttsEngine === 'moss' ? 'MOSS Nano' : 'Supertonic 3'

  // --- actions ---

  const handleTtsGenerate = useCallback(async () => {
    if (!currentProjectId) {
      setTtsError(t('editor.tts.errors.openProject'))
      return
    }
    if (!trimmedTtsText) {
      setTtsError(t('editor.tts.errors.enterText'))
      return
    }
    if (!isTtsSupported) {
      setTtsError(
        ttsEngine === 'kokoro'
          ? t('editor.tts.errors.kokoroUnsupported')
          : ttsEngine === 'moss'
            ? t('editor.tts.errors.mossUnsupported')
            : t('editor.tts.errors.supertonicUnsupported', {
                defaultValue:
                  'This browser cannot run the local Supertonic TTS runtime. Try a recent Chrome or Edge browser.',
              }),
      )
      return
    }

    setTtsError(null)
    setIsTtsGenerating(true)
    setTtsProgress(t('editor.tts.progressPreparing'))

    try {
      const result =
        ttsEngine === 'kokoro'
          ? await kokoroTtsService.generateSpeechFile({
              text: trimmedTtsText,
              voice: ttsKokoroVoice,
              speed: effectiveTtsSpeed,
              model: ttsModel,
              onProgress: setTtsProgress,
            })
          : ttsEngine === 'moss'
            ? await mossTtsService.generateSpeechFile({
                text: trimmedTtsText,
                voice: ttsMossVoice,
                speed: effectiveTtsSpeed,
                onProgress: setTtsProgress,
              })
            : await supertonicTtsService.generateSpeechFile({
                text: trimmedTtsText,
                voice: ttsSupertonicVoice,
                language: ttsSupertonicLanguage,
                speed: effectiveTtsSpeed,
                onProgress: setTtsProgress,
              })

      const { blob, file, duration } = result

      const objectUrl = URL.createObjectURL(blob)
      generationUrlsRef.current.add(objectUrl)
      const voiceLabel =
        ttsEngine === 'kokoro'
          ? getKokoroTtsVoiceOption(ttsKokoroVoice).label
          : ttsEngine === 'moss'
            ? getMossTtsVoiceOption(ttsMossVoice).label
            : (SUPERTONIC_TTS_VOICE_OPTIONS.find((option) => option.value === ttsSupertonicVoice)
                ?.label ?? ttsSupertonicVoice)
      const modelLabel =
        ttsEngine === 'kokoro'
          ? getKokoroTtsModelOption(ttsModel).label
          : ttsEngine === 'moss'
            ? 'Multilingual Nano'
            : 'Supertonic 3'
      const engineTags =
        ttsEngine === 'kokoro'
          ? [
              'ai-generated',
              'kokoro-tts',
              'tts-engine:kokoro',
              `kokoro-quality:${ttsModel}`,
              `kokoro-voice:${ttsKokoroVoice}`,
            ]
          : ttsEngine === 'moss'
            ? ['ai-generated', 'moss-tts', 'tts-engine:moss', `moss-voice:${ttsMossVoice}`]
            : [
                'ai-generated',
                'supertonic-tts',
                'tts-engine:supertonic',
                `supertonic-voice:${ttsSupertonicVoice}`,
              ]

      const generation: AudioGeneration = {
        id: crypto.randomUUID(),
        file,
        objectUrl,
        byteSize: blob.size,
        duration,
        textSnippet: trimmedTtsText,
        voice: voiceLabel,
        model: modelLabel,
        summary: trimmedTtsText,
        details: `${voiceLabel} / ${modelLabel} / ${duration > 0 ? `${duration.toFixed(1)}s` : '-'} / ${formatBytes(blob.size)}`,
        tags: engineTags,
        savedMediaId: null,
        saving: false,
      }

      setTtsGenerations((prev) => [generation, ...prev])
      setTtsProgress(null)
    } catch (generationError) {
      setTtsError(
        generationError instanceof Error
          ? generationError.message
          : t('editor.tts.errors.generateFailed'),
      )
      setTtsProgress(null)
    } finally {
      setIsTtsGenerating(false)
    }
  }, [
    currentProjectId,
    effectiveTtsSpeed,
    isTtsSupported,
    trimmedTtsText,
    ttsEngine,
    ttsKokoroVoice,
    ttsModel,
    ttsMossVoice,
    ttsSupertonicLanguage,
    ttsSupertonicVoice,
    t,
  ])

  const handleMusicGenerate = useCallback(async () => {
    if (!currentProjectId) return null
    if (!trimmedMusicPrompt) {
      setMusicError(t('editor.aiPanel.errors.describeMusic'))
      return null
    }
    if (!isMusicSupported) {
      setMusicError(t('editor.aiPanel.errors.musicgenUnsupported'))
      return null
    }

    const abortController = new AbortController()
    musicAbortRef.current = abortController

    setMusicError(null)
    setIsMusicGenerating(true)
    setMusicProgress(t('editor.aiPanel.progressPreparingMusic'))
    setMusicProgressPct(null)

    try {
      const { blob, file, duration } = await musicgenService.generateMusicFile({
        prompt: trimmedMusicPrompt,
        model: musicModel,
        durationSeconds: musicDuration,
        onProgress: (stage, fraction) => {
          setMusicProgress(stage)
          setMusicProgressPct(fraction ?? null)
        },
        signal: abortController.signal,
      })

      const objectUrl = URL.createObjectURL(blob)
      generationUrlsRef.current.add(objectUrl)

      const modelLabel =
        MUSICGEN_MODEL_OPTIONS.find((option) => option.value === musicModel)?.label ?? musicModel
      const generation: AudioGeneration = {
        id: crypto.randomUUID(),
        file,
        objectUrl,
        byteSize: blob.size,
        duration,
        textSnippet: trimmedMusicPrompt,
        voice: modelLabel,
        model: `target ${musicDuration}s`,
        summary: trimmedMusicPrompt,
        details: `${modelLabel} / target ${musicDuration}s / ${duration > 0 ? `${duration.toFixed(1)}s` : '-'} / ${formatBytes(blob.size)}`,
        tags: [
          'ai-generated',
          'musicgen',
          `musicgen-model:${musicModel}`,
          `musicgen-target:${musicDuration}s`,
        ],
        savedMediaId: null,
        saving: false,
      }

      setMusicGenerations((prev) => [generation, ...prev])
    } catch (generationError) {
      if (generationError instanceof DOMException && generationError.name === 'AbortError') {
        // Intentional cancellation — no error shown.
      } else {
        setMusicError(
          generationError instanceof Error
            ? generationError.message
            : t('editor.aiPanel.errors.generateMusicFailed'),
        )
      }
    } finally {
      musicAbortRef.current = null
      setIsMusicGenerating(false)
      setMusicProgress(null)
      setMusicProgressPct(null)
    }
  }, [currentProjectId, trimmedMusicPrompt, isMusicSupported, musicModel, musicDuration, t])

  const handleMusicCancel = useCallback(() => {
    musicAbortRef.current?.abort()
  }, [])

  const updateGenerationInList = useCallback(
    (
      setGenerations: Dispatch<SetStateAction<AudioGeneration[]>>,
      id: string,
      patch: Partial<AudioGeneration>,
    ) => {
      setGenerations((prev) =>
        prev.map((generation) => (generation.id === id ? { ...generation, ...patch } : generation)),
      )
    },
    [],
  )

  const saveGeneration = useCallback(
    async (
      generation: AudioGeneration,
      setGenerations: Dispatch<SetStateAction<AudioGeneration[]>>,
      setError: Dispatch<SetStateAction<string | null>>,
    ): Promise<MediaMetadata | null> => {
      if (!currentProjectId) return null
      updateGenerationInList(setGenerations, generation.id, { saving: true })

      try {
        const { mediaLibraryService } = await importMediaLibraryService()
        const media = await mediaLibraryService.importGeneratedAudio(
          generation.file,
          currentProjectId,
          {
            tags: generation.tags,
          },
        )

        await loadMediaItems()
        selectMedia([media.id])
        // Remove from tracked URLs so unmount cleanup won't revoke a URL
        // that may be referenced by a timeline item's src
        generationUrlsRef.current.delete(generation.objectUrl)
        updateGenerationInList(setGenerations, generation.id, {
          saving: false,
          savedMediaId: media.id,
        })
        return media
      } catch (saveError) {
        setError(
          saveError instanceof Error
            ? saveError.message
            : t('editor.aiPanel.errors.saveAudioFailed'),
        )
        updateGenerationInList(setGenerations, generation.id, { saving: false })
        return null
      }
    },
    [currentProjectId, loadMediaItems, selectMedia, t, updateGenerationInList],
  )

  const handleSave = useCallback(
    async (
      generation: AudioGeneration,
      setGenerations: Dispatch<SetStateAction<AudioGeneration[]>>,
      setError: Dispatch<SetStateAction<string | null>>,
    ) => {
      const media = await saveGeneration(generation, setGenerations, setError)
      if (media) {
        showNotification({
          type: 'success',
          message: t('editor.aiPanel.notifications.savedToLibrary', {
            fileName: media.fileName,
          }),
        })
      }
    },
    [saveGeneration, showNotification, t],
  )

  const handleSaveAndInsert = useCallback(
    async (
      generation: AudioGeneration,
      setGenerations: Dispatch<SetStateAction<AudioGeneration[]>>,
      setError: Dispatch<SetStateAction<string | null>>,
    ) => {
      // Saving is asynchronous, so capture the user's intended insertion point
      // when they click rather than after the media import finishes.
      const insertionFrame = usePlaybackStore.getState().currentFrame
      const media = await saveGeneration(generation, setGenerations, setError)
      if (!media) return

      const inserted = insertGeneratedAudioOnNewTrack(media, generation.objectUrl, insertionFrame)
      showNotification({
        type: inserted ? 'success' : 'warning',
        message: inserted
          ? t('editor.aiPanel.notifications.savedAndAdded', { fileName: media.fileName })
          : t('editor.tts.notifications.savedNoTrack', { fileName: media.fileName }),
      })
    },
    [saveGeneration, showNotification, t],
  )

  const removeGenerationFromList = useCallback(
    (setGenerations: Dispatch<SetStateAction<AudioGeneration[]>>, id: string) => {
      setGenerations((prev) => {
        const generation = prev.find((entry) => entry.id === id)
        if (generation) {
          // Only revoke the blob URL if it has not been saved; saved items may
          // have their blob URL referenced by a timeline audio item's `src`.
          if (!generation.savedMediaId) {
            URL.revokeObjectURL(generation.objectUrl)
            generationUrlsRef.current.delete(generation.objectUrl)
          }
        }
        return prev.filter((entry) => entry.id !== id)
      })
    },
    [],
  )

  const clearGenerationList = useCallback(
    (setGenerations: Dispatch<SetStateAction<AudioGeneration[]>>) => {
      // Only revoke blob URLs for unsaved generations; saved ones may be
      // referenced by timeline items.
      setGenerations((prev) => {
        for (const generation of prev) {
          if (!generation.savedMediaId) {
            URL.revokeObjectURL(generation.objectUrl)
            generationUrlsRef.current.delete(generation.objectUrl)
          }
        }
        return []
      })
    },
    [],
  )

  const handleSaveTtsGeneration = useCallback(
    (generation: AudioGeneration) => handleSave(generation, setTtsGenerations, setTtsError),
    [handleSave],
  )
  const handleSaveAndInsertTtsGeneration = useCallback(
    (generation: AudioGeneration) =>
      handleSaveAndInsert(generation, setTtsGenerations, setTtsError),
    [handleSaveAndInsert],
  )
  const handleGenerate = handleTtsGenerate
  const handleClearAll = () => clearGenerationList(setTtsGenerations)
  const handleRemoveGeneration = (id: string) => removeGenerationFromList(setTtsGenerations, id)

  const handleGenerateVoiceover = useCallback(async () => {
    if (!currentProjectId) {
      setVoiceoverError(
        t('editor.kokoroVoiceover.errors.openProject', {
          defaultValue: 'Open a project before generating a voiceover.',
        }),
      )
      return
    }

    const text = voiceoverText.trim()
    if (!text) {
      setVoiceoverError(
        t('editor.kokoroVoiceover.errors.enterText', {
          defaultValue: 'Enter a script to generate a voiceover.',
        }),
      )
      return
    }

    const insertionFrame = usePlaybackStore.getState().currentFrame
    setVoiceoverError(null)
    setIsVoiceoverGenerating(true)
    let objectUrl: string | null = null
    try {
      const file = await generateKokoroVoiceover({
        endpoint: kokoroEndpoint,
        text,
        voice: effectiveKokoroVoice,
        language: kokoroPrefs.language,
        speed: kokoroSpeed,
        similarity: kokoroPrefs.similarity,
        stability: kokoroPrefs.stability,
      })
      setKokoroStatus('connected')
      const { mediaLibraryService } = await importMediaLibraryService()
      const media = await mediaLibraryService.importGeneratedAudio(file, currentProjectId, {
        tags: ['voiceover', 'kokoro', `kokoro-lang:${kokoroPrefs.language}`],
      })
      await loadMediaItems()

      objectUrl = URL.createObjectURL(file)
      generationUrlsRef.current.add(objectUrl)
      const inserted = insertGeneratedAudioOnNewTrack(media, objectUrl, insertionFrame)
      setLastVoiceover({
        file,
        objectUrl,
        text,
        durationSec:
          media.duration > 0 ? media.duration : estimateSpeechDurationSec(text, kokoroSpeed),
        startFrame: insertionFrame,
        language: kokoroPrefs.language,
      })
      if (inserted) {
        generationUrlsRef.current.delete(objectUrl)
      }
      objectUrl = null
      showNotification({
        type: inserted ? 'success' : 'warning',
        message: inserted
          ? t('editor.kokoroVoiceover.notifications.added', {
              defaultValue: 'Voiceover added to the timeline.',
            })
          : t('editor.kokoroVoiceover.notifications.notAdded', {
              defaultValue: 'Voiceover was generated but could not be added to a track.',
            }),
      })
    } catch (error) {
      if (objectUrl) URL.revokeObjectURL(objectUrl)
      setKokoroStatus('offline')
      const message =
        error instanceof Error
          ? error.message
          : t('editor.kokoroVoiceover.errors.generateFailed', {
              defaultValue: 'Failed to generate or insert the voiceover.',
            })
      setVoiceoverError(message)
      showNotification({ type: 'error', message })
    } finally {
      setIsVoiceoverGenerating(false)
    }
  }, [
    currentProjectId,
    effectiveKokoroVoice,
    kokoroEndpoint,
    kokoroPrefs.language,
    kokoroPrefs.similarity,
    kokoroPrefs.stability,
    kokoroSpeed,
    loadMediaItems,
    showNotification,
    t,
    voiceoverText,
  ])

  const handleImportExternalVoiceover = useCallback(
    async (file: File) => {
      const hasSupportedExtension = /\.(wav|mp3)$/i.test(file.name)
      const hasSupportedMimeType = ['audio/wav', 'audio/x-wav', 'audio/mpeg'].includes(file.type)
      if (!hasSupportedExtension && !hasSupportedMimeType) {
        setVoiceoverError(
          t('editor.kokoroVoiceover.errors.unsupportedFile', {
            defaultValue: 'Choose a .wav or .mp3 voiceover file.',
          }),
        )
        return
      }
      if (!currentProjectId) {
        setVoiceoverError(
          t('editor.kokoroVoiceover.errors.openProject', {
            defaultValue: 'Open a project before importing a voiceover.',
          }),
        )
        return
      }

      const insertionFrame = usePlaybackStore.getState().currentFrame
      setVoiceoverError(null)
      setIsVoiceoverImporting(true)
      let objectUrl: string | null = null
      try {
        const { mediaLibraryService } = await importMediaLibraryService()
        const media = await mediaLibraryService.importGeneratedAudio(file, currentProjectId, {
          tags: ['voiceover', 'external'],
        })
        await loadMediaItems()

        objectUrl = URL.createObjectURL(file)
        generationUrlsRef.current.add(objectUrl)
        const inserted = insertGeneratedAudioOnNewTrack(media, objectUrl, insertionFrame)
        setLastVoiceover({
          file,
          objectUrl,
          text: voiceoverText.trim(),
          durationSec:
            media.duration > 0
              ? media.duration
              : estimateSpeechDurationSec(voiceoverText, kokoroSpeed),
          startFrame: insertionFrame,
          language: kokoroPrefs.language,
        })
        if (inserted) {
          generationUrlsRef.current.delete(objectUrl)
        }
        objectUrl = null
        showNotification({
          type: inserted ? 'success' : 'warning',
          message: inserted
            ? t('editor.kokoroVoiceover.notifications.imported', {
                defaultValue: 'External voiceover added to the timeline.',
              })
            : t('editor.kokoroVoiceover.notifications.notAdded', {
                defaultValue: 'Voiceover was imported but could not be added to a track.',
              }),
        })
      } catch (error) {
        if (objectUrl) URL.revokeObjectURL(objectUrl)
        const message =
          error instanceof Error
            ? error.message
            : t('editor.kokoroVoiceover.errors.importFailed', {
                defaultValue: 'Failed to import the voiceover.',
              })
        setVoiceoverError(message)
        showNotification({ type: 'error', message })
      } finally {
        setIsVoiceoverImporting(false)
      }
    },
    [currentProjectId, kokoroPrefs.language, kokoroSpeed, loadMediaItems, showNotification, t, voiceoverText],
  )

  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-3">
      <div className="space-y-3">
        <section className="space-y-3 rounded-lg border border-border p-3">
          <div className="flex items-start justify-between gap-2">
            <div className="space-y-0.5">
              <h2 className="text-sm font-medium">
                {t('editor.kokoroVoiceover.generatorTitle', {
                  defaultValue: 'Kokoro Voiceover (80MB)',
                })}
              </h2>
              <p className="text-[11px] text-muted-foreground">
                {t('editor.kokoroVoiceover.generatorDescription', {
                  defaultValue: 'English, Hindi & Gujarati voices with tunes, blending, and preview.',
                })}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void refreshKokoroHealth()}
              className={cn(
                'inline-flex shrink-0 items-center gap-1.5 rounded border px-2 py-0.5 text-[10px] font-medium transition-colors',
                kokoroStatus === 'connected'
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-400'
                  : 'border-amber-500/40 bg-amber-500/10 text-amber-300',
              )}
              title="Click to re-check local Kokoro server connection"
            >
              <span
                className={cn(
                  'h-1.5 w-1.5 rounded-full',
                  kokoroStatus === 'connected'
                    ? 'bg-emerald-400'
                    : kokoroStatus === 'checking'
                      ? 'animate-pulse bg-muted-foreground'
                      : 'bg-amber-400',
                )}
              />
              {kokoroStatus === 'connected'
                ? 'Connected'
                : kokoroStatus === 'checking'
                  ? 'Checking...'
                  : 'Offline - File Mode'}
              <RefreshCw className="h-2.5 w-2.5 opacity-75" />
            </button>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="kokoro-voiceover-script">
              {t('editor.kokoroVoiceover.script', { defaultValue: 'Script' })}
            </Label>
            <Textarea
              id="kokoro-voiceover-script"
              value={voiceoverText}
              onChange={(event) => setVoiceoverText(event.target.value)}
              placeholder={t('editor.kokoroVoiceover.scriptPlaceholder', {
                defaultValue: 'Type or paste English, Hindi (हिन्दी), or Gujarati (ગુજરાતી) script...',
              })}
              className="min-h-24 resize-y bg-secondary/30 text-sm"
              disabled={isVoiceoverGenerating || isVoiceoverImporting}
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <Label className="text-xs">Language</Label>
              <Select
                value={kokoroPrefs.language}
                onValueChange={(value) => handleKokoroLanguageChange(value as KokoroLanguage)}
                disabled={isVoiceoverGenerating || isVoiceoverImporting}
              >
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {KOKORO_LANGUAGE_OPTIONS.map((option) => (
                    <SelectItem key={option.value} value={option.value} className="text-xs">
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Gender</Label>
              <Select
                value={kokoroPrefs.gender}
                onValueChange={(value) => handleKokoroGenderChange(value as KokoroGender)}
                disabled={isVoiceoverGenerating || isVoiceoverImporting}
              >
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {KOKORO_GENDER_OPTIONS.map((option) => (
                    <SelectItem key={option.value} value={option.value} className="text-xs">
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label>{t('editor.kokoroVoiceover.voice', { defaultValue: 'Kokoro Voice' })}</Label>
            <div className="flex items-center gap-1.5">
              <Select
                value={selectedKokoroVoiceId}
                onValueChange={(value) => {
                  setKokoroVoice(value)
                  const preset = findKokoroVoicePreset(value)
                  if (preset && kokoroPrefs.language !== 'auto') {
                    updateKokoroPrefs({ language: preset.language, gender: preset.gender })
                  }
                }}
                disabled={isVoiceoverGenerating || isVoiceoverImporting}
              >
                <SelectTrigger className="h-8 flex-1 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="max-h-72">
                  {filteredKokoroVoices.map((option) => (
                    <SelectItem key={option.id} value={option.id} className="text-xs">
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-8 shrink-0 gap-1 px-2.5 text-xs"
                onClick={() => void handleAuditionKokoroVoice()}
                disabled={isVoiceoverAuditioning || isVoiceoverGenerating}
                title="Preview selected voice sample"
                aria-label="Preview Voice"
              >
                {isVoiceoverAuditioning ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Volume2 className="h-3.5 w-3.5" />
                )}
                Preview
              </Button>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs">Voice Tune / Delivery Style</Label>
            <Select
              value={kokoroPrefs.tune}
              onValueChange={(value) => handleKokoroTuneChange(value as KokoroVoiceTuneId)}
              disabled={isVoiceoverGenerating || isVoiceoverImporting}
            >
              <SelectTrigger className="h-8 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {KOKORO_VOICE_TUNE_PRESETS.map((preset) => (
                  <SelectItem key={preset.id} value={preset.id} className="text-xs">
                    {preset.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="kokoro-custom-voice-id" className="text-xs">
                Custom Voice ID (80MB local)
              </Label>
              <Input
                id="kokoro-custom-voice-id"
                value={kokoroPrefs.customVoiceId}
                onChange={(event) => updateKokoroPrefs({ customVoiceId: event.target.value })}
                placeholder="e.g. gm_gujarati_v2"
                className="h-8 text-xs"
                disabled={isVoiceoverGenerating || isVoiceoverImporting}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="kokoro-voice-blend" className="text-xs">
                Voice Blend (optional)
              </Label>
              <Input
                id="kokoro-voice-blend"
                value={kokoroPrefs.voiceBlend}
                onChange={(event) => updateKokoroPrefs({ voiceBlend: event.target.value })}
                placeholder="am_adam:0.7,am_michael:0.3"
                className="h-8 text-xs"
                disabled={isVoiceoverGenerating || isVoiceoverImporting}
              />
            </div>
          </div>

          <div className="space-y-2">
            <SliderInput
              label={t('editor.tts.speed')}
              value={kokoroSpeed}
              onChange={setKokoroSpeed}
              min={KOKORO_VOICEOVER_SPEED_RANGE.min}
              max={KOKORO_VOICEOVER_SPEED_RANGE.max}
              step={0.05}
              unit="x"
              disabled={isVoiceoverGenerating || isVoiceoverImporting}
            />
            <SliderInput
              label="Similarity"
              value={kokoroPrefs.similarity}
              onChange={(value) => updateKokoroPrefs({ similarity: value })}
              min={KOKORO_SIMILARITY_RANGE.min}
              max={KOKORO_SIMILARITY_RANGE.max}
              step={0.05}
              disabled={isVoiceoverGenerating || isVoiceoverImporting}
            />
            <SliderInput
              label="Stability"
              value={kokoroPrefs.stability}
              onChange={(value) => updateKokoroPrefs({ stability: value })}
              min={KOKORO_STABILITY_RANGE.min}
              max={KOKORO_STABILITY_RANGE.max}
              step={0.05}
              disabled={isVoiceoverGenerating || isVoiceoverImporting}
            />
          </div>

          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              onClick={() => void handleGenerateVoiceover()}
              disabled={
                isVoiceoverGenerating ||
                isVoiceoverImporting ||
                !voiceoverText.trim() ||
                !currentProjectId
              }
              className="h-8 gap-1.5"
            >
              {isVoiceoverGenerating ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <WandSparkles className="h-3.5 w-3.5" />
              )}
              {isVoiceoverGenerating
                ? t('editor.kokoroVoiceover.generating', { defaultValue: 'Generating...' })
                : t('editor.kokoroVoiceover.generate', { defaultValue: 'Generate Voice' })}
            </Button>
            <input
              ref={voiceoverFileInputRef}
              type="file"
              accept=".wav,.mp3,audio/wav,audio/mpeg"
              className="hidden"
              onChange={(event) => {
                const file = event.target.files?.[0]
                event.target.value = ''
                if (file) void handleImportExternalVoiceover(file)
              }}
            />
            <Button
              type="button"
              size="sm"
              variant="secondary"
              className="h-8 gap-1.5"
              disabled={!currentProjectId || isVoiceoverGenerating || isVoiceoverImporting}
              onClick={() => voiceoverFileInputRef.current?.click()}
            >
              <Upload className="h-3.5 w-3.5" />
              {t('editor.kokoroVoiceover.importExternal', {
                defaultValue: 'Import External Voiceover',
              })}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8 gap-1.5"
              disabled={!lastVoiceover}
              onClick={() => void handleDownloadLastVoiceover()}
            >
              <Download className="h-3.5 w-3.5" />
              Download Voice File
            </Button>
          </div>

          {lastVoiceover && (
            <div className="space-y-2 rounded-md border border-border/70 bg-secondary/20 p-2">
              <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                <span className="truncate font-medium text-foreground">
                  {lastVoiceover.file.name}
                </span>
                <span className="shrink-0">{lastVoiceover.durationSec.toFixed(1)}s</span>
              </div>
              <MiniAudioPlayer src={lastVoiceover.objectUrl} />
            </div>
          )}

          <div className="space-y-2 rounded-md border border-border/70 bg-secondary/15 p-2.5">
            <div className="space-y-1">
              <Label className="text-xs">Caption Interval Mode</Label>
              <Select
                value={kokoroPrefs.captionMode}
                onValueChange={(value) =>
                  updateKokoroPrefs({ captionMode: value as CaptionIntervalMode })
                }
              >
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CAPTION_INTERVAL_MODE_OPTIONS.map((option) => (
                    <SelectItem key={option.value} value={option.value} className="text-xs">
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <Button
                type="button"
                size="sm"
                variant="secondary"
                className="h-8 gap-1.5"
                disabled={!(lastVoiceover?.text || voiceoverText.trim())}
                onClick={handleAutoCaptionVoiceover}
              >
                <Captions className="h-3.5 w-3.5" />
                Auto-Caption This Voiceover
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-8 gap-1.5"
                disabled={!(lastVoiceover?.text || voiceoverText.trim())}
                onClick={() => void handleDownloadVoiceoverSrt()}
              >
                <Download className="h-3.5 w-3.5" />
                Download .srt
              </Button>
            </div>
          </div>

          {voiceoverError && (
            <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-2 text-xs text-destructive">
              {voiceoverError}
            </div>
          )}
        </section>

        <Collapsible open={ttsSectionOpen} onOpenChange={setTtsSectionOpen}>
          <div className="-mx-3 -mt-3 bg-secondary/50 px-3 py-2">
            <CollapsibleTrigger asChild>
              <button
                type="button"
                className="flex w-full items-center justify-between gap-2 text-left"
                aria-label={
                  ttsSectionOpen
                    ? t('editor.aiPanel.collapseTextToSpeech')
                    : t('editor.aiPanel.expandTextToSpeech')
                }
              >
                <h2 className="text-sm font-medium">{t('editor.aiPanel.textToSpeech')}</h2>
                <ChevronDown
                  className={cn(
                    'h-4 w-4 text-muted-foreground transition-transform',
                    ttsSectionOpen && 'rotate-180',
                  )}
                />
              </button>
            </CollapsibleTrigger>
          </div>

          <CollapsibleContent className="space-y-4 pt-3">
            {!isTtsSupported && (
              <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-100">
                {ttsEngine === 'kokoro'
                  ? t('editor.tts.kokoroUnsupported')
                  : ttsEngine === 'moss'
                    ? t('editor.tts.mossUnsupported')
                    : t('editor.tts.supertonicUnsupported', {
                        defaultValue:
                          'This browser cannot run the local Supertonic TTS runtime. Try a recent Chrome or Edge browser.',
                      })}
              </div>
            )}

            <div className="space-y-2">
              <Label htmlFor="ai-tts-text">{t('editor.tts.text')}</Label>
              <Textarea
                ref={ttsTextareaRef}
                id="ai-tts-text"
                value={text}
                onChange={(event) => setText(event.target.value)}
                placeholder={t('editor.tts.textPlaceholder')}
                className="min-h-24 resize-y bg-secondary/30 text-sm"
                disabled={isGenerating}
              />
              {ttsEngine === 'supertonic' && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] text-muted-foreground">
                    {t('editor.tts.expressiveTags', { defaultValue: 'Expressive tags' })}
                  </span>
                  {SUPERTONIC_TTS_EXPRESSIVE_TAG_OPTIONS.map((tag) => (
                    <Button
                      key={tag.value}
                      type="button"
                      size="sm"
                      variant="secondary"
                      className="h-6 px-2 text-[11px]"
                      onClick={() =>
                        insertTextAtCursor({
                          input: ttsTextareaRef.current,
                          insertText: tag.value,
                          setText,
                          text,
                        })
                      }
                      disabled={isGenerating}
                    >
                      {tag.label}
                    </Button>
                  ))}
                </div>
              )}
            </div>

            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label>{t('editor.tts.engine')}</Label>
                <Select
                  value={ttsEngine}
                  onValueChange={(value) => setTtsEngine(value as StoredTtsEngine)}
                  disabled={isGenerating}
                >
                  <SelectTrigger className="h-8 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="kokoro" className="text-xs">
                      {t('editor.tts.kokoroOption')}
                    </SelectItem>
                    <SelectItem value="moss" className="text-xs">
                      {t('editor.tts.mossOption')}
                    </SelectItem>
                    <SelectItem value="supertonic" className="text-xs">
                      {t('editor.tts.supertonicOption', {
                        defaultValue: 'Supertonic 3 (31 languages, local ONNX)',
                      })}
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="grid grid-cols-1 gap-3">
                <div className="space-y-1.5">
                  <Label>{t('editor.tts.voice')}</Label>
                  <Select
                    value={voice}
                    onValueChange={(value) => {
                      if (ttsEngine === 'kokoro') {
                        setTtsKokoroVoice(value as KokoroTtsVoice)
                      } else if (ttsEngine === 'moss') {
                        setTtsMossVoice(value as MossTtsVoice)
                      } else {
                        setTtsSupertonicVoice(value as SupertonicTtsVoice)
                      }
                    }}
                    disabled={isGenerating}
                  >
                    <SelectTrigger className="h-8 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="max-h-72">
                      {(ttsEngine === 'kokoro'
                        ? KOKORO_TTS_VOICE_OPTIONS
                        : ttsEngine === 'moss'
                          ? MOSS_TTS_VOICE_OPTIONS
                          : SUPERTONIC_TTS_VOICE_OPTIONS
                      ).map((option) => (
                        <SelectItem key={option.value} value={option.value} className="text-xs">
                          {option.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                {ttsEngine === 'supertonic' && (
                  <div className="space-y-1.5">
                    <Label>{t('editor.tts.language', { defaultValue: 'Language' })}</Label>
                    <Select
                      value={ttsSupertonicLanguage}
                      onValueChange={(value) =>
                        setTtsSupertonicLanguage(value as SupertonicTtsLanguageSelection)
                      }
                      disabled={isGenerating}
                    >
                      <SelectTrigger className="h-8 text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent className="max-h-72">
                        {SUPERTONIC_TTS_LANGUAGE_OPTIONS.map((option) => (
                          <SelectItem key={option.value} value={option.value} className="text-xs">
                            {getLanguageDisplayName(
                              option.value,
                              option.label,
                              i18n.language,
                              t('editor.tts.autoDetectLanguage', {
                                defaultValue: 'Auto detect',
                              }),
                            )}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2">
              {supportsNativeTtsSpeed && (
                <SliderInput
                  label={t('editor.tts.speed')}
                  value={speed}
                  onChange={setSpeed}
                  min={ttsSpeedMin}
                  max={ttsSpeedMax}
                  step={0.05}
                  unit="x"
                  disabled={isGenerating}
                />
              )}
              <Button
                size="sm"
                onClick={() => {
                  void handleGenerate()
                }}
                disabled={isGenerating || !trimmedText || !currentProjectId || !isTtsSupported}
                className="h-7 shrink-0 gap-1.5"
              >
                {isGenerating ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <WandSparkles className="h-3.5 w-3.5" />
                )}
                {isGenerating ? t('editor.tts.generating') : t('editor.tts.generate')}
              </Button>
            </div>
            <p className="text-[11px] text-muted-foreground">
              {t('editor.aiPanel.runsLocally', {
                runtime: currentTtsRuntimeLabel,
                backend: currentTtsBackendLabel,
              })}
            </p>

            {progress && (
              <div className="rounded-lg border border-border bg-secondary/20 p-3 text-xs text-muted-foreground">
                {progress}
              </div>
            )}

            {error && (
              <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive">
                {error}
              </div>
            )}

            {generations.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-muted-foreground">
                    {t('editor.aiPanel.history', {
                      count: generations.length,
                      size: formatBytes(totalBytes),
                    })}
                  </span>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-6 gap-1 px-2 text-[11px] text-muted-foreground"
                    onClick={handleClearAll}
                    disabled={anySaving}
                  >
                    <Trash2 className="h-3 w-3" />
                    {t('editor.aiPanel.clearAll')}
                  </Button>
                </div>

                <div className="space-y-2">
                  {generations.map((gen) => (
                    <GenerationRow
                      key={gen.id}
                      generation={gen}
                      onSave={handleSaveTtsGeneration}
                      onSaveAndInsert={handleSaveAndInsertTtsGeneration}
                      onRemove={handleRemoveGeneration}
                    />
                  ))}
                </div>
              </div>
            )}
          </CollapsibleContent>
        </Collapsible>

        <Collapsible open={musicSectionOpen} onOpenChange={setMusicSectionOpen}>
          <div className="-mx-3 bg-secondary/50 px-3 py-2">
            <div className="flex items-center gap-2">
              <CollapsibleTrigger asChild>
                <button
                  type="button"
                  className="flex flex-1 items-center justify-between gap-2 text-left"
                  aria-label={
                    musicSectionOpen
                      ? t('editor.aiPanel.collapseMusicGeneration')
                      : t('editor.aiPanel.expandMusicGeneration')
                  }
                >
                  <h2 className="text-sm font-medium">{t('editor.aiPanel.musicGeneration')}</h2>
                  <ChevronDown
                    className={cn(
                      'h-4 w-4 text-muted-foreground transition-transform',
                      musicSectionOpen && 'rotate-180',
                    )}
                  />
                </button>
              </CollapsibleTrigger>
              <Popover open={musicInfoOpen} onOpenChange={setMusicInfoOpen}>
                <PopoverTrigger asChild>
                  <button
                    type="button"
                    className="rounded-full p-0.5 text-muted-foreground hover:text-foreground"
                    aria-label={t('editor.aiPanel.musicGenerationInfo')}
                    onMouseEnter={() => setMusicInfoOpen(true)}
                    onMouseLeave={() => setMusicInfoOpen(false)}
                  >
                    <Info className="h-3.5 w-3.5" />
                  </button>
                </PopoverTrigger>
                <PopoverContent
                  side="bottom"
                  align="start"
                  className="w-72 space-y-2 p-3 text-xs"
                  onMouseEnter={() => setMusicInfoOpen(true)}
                  onMouseLeave={() => setMusicInfoOpen(false)}
                  onOpenAutoFocus={(e) => e.preventDefault()}
                >
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="rounded-full border border-border bg-background px-2 py-0.5 text-[10px] uppercase tracking-wide text-muted-foreground">
                      WebGPU
                    </span>
                    <span className="rounded-full border border-border bg-background px-2 py-0.5 text-[10px] uppercase tracking-wide text-muted-foreground">
                      Local
                    </span>
                  </div>
                  <p className="leading-relaxed text-muted-foreground">
                    {t('editor.aiPanel.musicgenDescription')}
                  </p>
                  <table className="w-full text-[11px]">
                    <tbody>
                      {MUSICGEN_MODEL_OPTIONS.map((option) => (
                        <tr key={option.value} className="border-t border-border/50">
                          <td className="py-1 pr-2 font-medium text-foreground">{option.label}</td>
                          <td className="py-1 text-right text-muted-foreground">
                            {option.downloadLabel}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <p className="leading-relaxed text-muted-foreground">
                    {t('editor.aiPanel.musicgenPromptHint')}
                  </p>
                </PopoverContent>
              </Popover>
            </div>
          </div>

          <CollapsibleContent className="space-y-4 pt-3">
            {!isMusicSupported && (
              <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-100">
                {t('editor.aiPanel.musicgenUnsupported')}
              </div>
            )}

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label htmlFor="ai-music-prompt">{t('editor.aiPanel.prompt')}</Label>
                <Select
                  value=""
                  onValueChange={(value) => setMusicPrompt(value)}
                  disabled={isMusicGenerating}
                >
                  <SelectTrigger className="h-6 w-auto gap-1 border-none bg-transparent px-1.5 text-[11px] text-muted-foreground shadow-none hover:text-foreground">
                    <SelectValue placeholder={t('editor.aiPanel.presets')} />
                  </SelectTrigger>
                  <SelectContent align="end">
                    {MUSIC_PROMPT_PRESETS.map((preset) => (
                      <SelectItem
                        key={preset.labelKey}
                        value={t(preset.promptKey)}
                        className="text-xs"
                      >
                        {t(preset.labelKey)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <Textarea
                id="ai-music-prompt"
                value={musicPrompt}
                onChange={(event) => setMusicPrompt(event.target.value)}
                placeholder={t('editor.aiPanel.musicPromptPlaceholder')}
                className="min-h-24 resize-y bg-secondary/30 text-sm"
                disabled={isMusicGenerating}
              />
            </div>

            <div className="flex items-center gap-2">
              <SliderInput
                label={t('editor.aiPanel.length')}
                value={musicDuration}
                onChange={(value) => setMusicDuration(Math.round(value))}
                min={currentMusicModel.minDurationSeconds}
                max={currentMusicModel.maxDurationSeconds}
                step={1}
                unit="s"
                disabled={isMusicGenerating}
              />
              {isMusicGenerating && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={handleMusicCancel}
                  className="h-7 shrink-0 gap-1.5 text-muted-foreground"
                >
                  <X className="h-3.5 w-3.5" />
                  {t('common.cancel')}
                </Button>
              )}
              <Button
                size="sm"
                onClick={() => {
                  void handleMusicGenerate()
                }}
                disabled={
                  isMusicGenerating || !trimmedMusicPrompt || !currentProjectId || !isMusicSupported
                }
                className="h-7 shrink-0 gap-1.5"
              >
                {isMusicGenerating ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <WandSparkles className="h-3.5 w-3.5" />
                )}
                {isMusicGenerating ? t('editor.tts.generating') : t('editor.tts.generate')}
              </Button>
            </div>

            {musicProgress && (
              <div className="space-y-2 rounded-lg border border-border bg-secondary/20 p-3">
                <p className="text-xs text-muted-foreground">{musicProgress}</p>
                {musicProgressPct != null && (
                  <div className="h-1.5 overflow-hidden rounded-full bg-secondary">
                    <div
                      className="h-full rounded-full bg-primary transition-[width] duration-300 ease-linear"
                      style={{ width: `${Math.round(musicProgressPct * 100)}%` }}
                    />
                  </div>
                )}
              </div>
            )}

            {musicError && (
              <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive">
                {musicError}
              </div>
            )}

            {musicGenerations.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-muted-foreground">
                    {t('editor.aiPanel.musicHistory', {
                      count: musicGenerations.length,
                      size: formatBytes(totalMusicBytes),
                    })}
                  </span>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-6 gap-1 px-2 text-[11px] text-muted-foreground"
                    onClick={() => clearGenerationList(setMusicGenerations)}
                    disabled={anyMusicSaving}
                  >
                    <Trash2 className="h-3 w-3" />
                    {t('editor.aiPanel.clearAll')}
                  </Button>
                </div>

                <div className="space-y-2">
                  {musicGenerations.map((generation) => (
                    <GenerationRow
                      key={generation.id}
                      generation={generation}
                      onSave={(entry) => handleSave(entry, setMusicGenerations, setMusicError)}
                      onSaveAndInsert={(entry) =>
                        handleSaveAndInsert(entry, setMusicGenerations, setMusicError)
                      }
                      onRemove={(id) => removeGenerationFromList(setMusicGenerations, id)}
                    />
                  ))}
                </div>
              </div>
            )}
          </CollapsibleContent>
        </Collapsible>
      </div>
    </div>
  )
})

// --- Row component ---

const GenerationRow = memo(function GenerationRow({
  generation: gen,
  onSave,
  onSaveAndInsert,
  onRemove,
}: {
  generation: Generation
  onSave: (gen: Generation) => Promise<void>
  onSaveAndInsert: (gen: Generation) => Promise<void>
  onRemove: (id: string) => void
}) {
  const { t } = useTranslation()
  const saved = gen.savedMediaId !== null

  return (
    <div
      className={`rounded-lg border p-3 space-y-2 ${
        saved ? 'border-emerald-500/25 bg-emerald-500/5' : 'border-border bg-secondary/20'
      }`}
    >
      {/* Meta row */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 space-y-0.5">
          <p className="line-clamp-3 text-xs leading-relaxed" title={gen.textSnippet}>
            {gen.textSnippet}
          </p>
          <p className="text-[11px] text-muted-foreground">
            {gen.voice} / {gen.model} / {gen.duration > 0 ? `${gen.duration.toFixed(1)}s` : '-'} /{' '}
            {formatBytes(gen.byteSize)}
          </p>
        </div>
        {!gen.saving && (
          <button
            type="button"
            className="shrink-0 rounded p-0.5 text-muted-foreground hover:text-foreground"
            onClick={() => onRemove(gen.id)}
            aria-label={t('editor.aiPanel.remove')}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {/* Audio player */}
      <MiniAudioPlayer src={gen.objectUrl} />

      {/* Actions */}
      <div className="flex flex-wrap items-center gap-1.5">
        {saved ? (
          <span className="flex items-center gap-1 text-[11px] text-emerald-400">
            <CheckCircle2 className="h-3 w-3" />
            {t('editor.aiPanel.saved')}
          </span>
        ) : (
          <>
            <Button
              variant="secondary"
              size="sm"
              className="h-7 gap-1 px-2 text-[11px]"
              onClick={() => {
                void onSaveAndInsert(gen)
              }}
              disabled={gen.saving}
            >
              {gen.saving ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <ListPlus className="h-3 w-3" />
              )}
              {gen.saving ? t('editor.aiPanel.saving') : t('editor.aiPanel.saveAndInsert')}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="h-7 gap-1 px-2 text-[11px]"
              onClick={() => {
                void onSave(gen)
              }}
              disabled={gen.saving}
            >
              <Download className="h-3 w-3" />
              {t('editor.aiPanel.saveToLibrary')}
            </Button>
          </>
        )}
        <Button
          variant="outline"
          size="sm"
          className="h-7 gap-1 px-2 text-[11px]"
          onClick={() => {
            void downloadBlobFile(gen.file, gen.file.name)
          }}
          disabled={gen.saving}
        >
          <Download className="h-3 w-3" />
          Download File
        </Button>
      </div>
    </div>
  )
})
