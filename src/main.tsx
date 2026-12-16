import { StrictMode, useEffect, useMemo, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Activity,
  AudioLines,
  Download,
  FileText,
  Mic,
  RefreshCw,
  Scissors,
  Sparkles,
  Upload,
  Volume2,
  Wand2,
} from 'lucide-react'
import './preview-workbench.css'
import {
  KOKORO_GENDER_OPTIONS,
  KOKORO_LANGUAGE_OPTIONS,
  KOKORO_VOICE_TUNE_PRESETS,
  DEFAULT_KOKORO_VOICE_ID,
  auditionKokoroVoice,
  buildKokoroRequestPayload,
  filterKokoroVoices,
  generateKokoroVoiceover,
  getKokoroAuditionSample,
  getKokoroTunePreset,
  resolveKokoroVoiceParameter,
  type KokoroGender,
  type KokoroLanguage,
  type KokoroVoiceTuneId,
} from '@/features/editor/services/kokoro-voiceover-service'
import {
  DEFAULT_AI_DIRECTOR_SETTINGS,
  extractFirstJsonObject,
  parseAiDirectorCommand,
  type AiDirectorCommand,
} from '@/features/editor/services/ai-director-service'
import {
  CAPTION_INTERVAL_MODE_OPTIONS,
  buildCaptionsFromTranscriptText,
  detectCaptionScriptFont,
  formatSrtTimestamp,
  serializeCaptionsToSrt,
  type CaptionIntervalMode,
} from '@/features/editor/utils/caption-slicer'
import {
  computeTrimmedSpeechSegments,
  decodeAudioBlobToMonoSamples,
  detectBeatPeaksFromSamples,
  detectSilenceGapsFromSamples,
  estimateSpeechDurationSec,
} from '@/features/editor/utils/audio-analysis-utils'
import {
  downloadBlobFile,
  downloadTextFile,
} from '@/features/editor/utils/capacitor-download'
import {
  checkLocalEndpointHealth,
  type LocalEndpointStatus,
} from '@/features/editor/utils/local-endpoint-health'

type StudioTab = 'kokoro' | 'captions' | 'director'

const CAPTION_SAMPLES: ReadonlyArray<{
  id: 'en' | 'hi' | 'gu'
  label: string
  text: string
}> = [
  {
    id: 'en',
    label: 'English',
    text: 'Welcome to Flow-cut studio where every two-second hook locks cleanly onto the beat and keeps viewers watching.',
  },
  {
    id: 'hi',
    label: 'Hindi (हिन्दी)',
    text: 'नमस्ते दोस्तों, आज हम फ्लो-कट में दो सेकंड वाले शॉर्ट कैप्शन और स्मार्ट बीट सिंक एडिटिंग सीखेंगे।',
  },
  {
    id: 'gu',
    label: 'Gujarati (ગુજરાતી)',
    text: 'નમસ્તે મિત્રો, આજે આપણે ફ્લો-કટમાં બે સેકન્ડના કેપ્શન અને બીટ-સિંક વિડિયો એડિટિંગ શીખીશું.',
  },
]

const DIRECTOR_PRESETS: ReadonlyArray<{ label: string; rawResponse: string }> = [
  {
    label: 'Overlay Fade 48s→50s',
    rawResponse:
      'Sure! Here is the keyframe ramp command for your overlay:\n```json\n{"action":"animateKeyframes","target":"overlay","property":"opacity","startSec":48,"endSec":50,"from":0,"to":100}\n```\nHope that helps!',
  },
  {
    label: 'Alt Zoom + Shake (100 clips)',
    rawResponse:
      '```json\n{"action":"batchArrangeMedia","clipDurationSec":2,"motionEffect":"zoom-shake","alternatingZoom":true,"scaleMultiplier":1.18,"shakeIntensity":16}\n```',
  },
  {
    label: 'Batch Zoom-Punch Cuts',
    rawResponse:
      'Applying zoom punch across all main track cuts:\n{"action":"applyCutTransition","transition":"zoom-punch","durationSec":0.25,"intensity":1.15}',
  },
  {
    label: 'Beat-Sync Overlays',
    rawResponse:
      '{"action":"beatSyncOverlays","minIntervalSec":0.35,"sensitivity":0.6,"clipDurationSec":0.45,"snapExisting":true}',
  },
]

function createSyntheticTestBeatSamples(sampleRate = 16000, durationSec = 6): Float32Array {
  const totalSamples = sampleRate * durationSec
  const samples = new Float32Array(totalSamples)
  // Place 120 BPM drum kicks (every 0.5s) in two bursts separated by a 1.0s silence gap (2.6s–3.6s)
  for (let beatSec = 0.25; beatSec < durationSec; beatSec += 0.5) {
    if (beatSec >= 2.6 && beatSec <= 3.6) continue
    const startIdx = Math.floor(beatSec * sampleRate)
    const hitLength = Math.floor(0.11 * sampleRate)
    for (let i = 0; i < hitLength && startIdx + i < totalSamples; i++) {
      const env = Math.exp(-i / (sampleRate * 0.025))
      const freq = 140 - (i / hitLength) * 80
      samples[startIdx + i] = Math.sin((2 * Math.PI * freq * i) / sampleRate) * env * 0.92
    }
  }
  return samples
}

function EndpointStatusBadge({
  status,
  onRefresh,
}: {
  status: LocalEndpointStatus
  onRefresh: () => void
}) {
  const tone =
    status === 'connected'
      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
      : status === 'checking'
        ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
        : 'border-slate-700 bg-slate-900 text-slate-300'

  const label =
    status === 'connected'
      ? 'Connected'
      : status === 'checking'
        ? 'Checking...'
        : 'Offline - File Mode'

  return (
    <button
      type="button"
      onClick={onRefresh}
      className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition hover:brightness-110 ${tone}`}
      title="Re-check local endpoint connection"
    >
      <span
        className={`h-2 w-2 rounded-full ${
          status === 'connected'
            ? 'bg-emerald-400'
            : status === 'checking'
              ? 'bg-amber-400'
              : 'bg-slate-500'
        }`}
      />
      <span>{label}</span>
      <RefreshCw className="h-3 w-3 opacity-70" />
    </button>
  )
}

function FlowCutStudioApp() {
  const [activeTab, setActiveTab] = useState<StudioTab>('kokoro')
  const [feedback, setFeedback] = useState<string | null>(null)

  // Kokoro Voiceover state
  const [kokoroEndpoint, setKokoroEndpoint] = useState('http://127.0.0.1:8880/v1/audio/speech')
  const [kokoroStatus, setKokoroStatus] = useState<LocalEndpointStatus>('offline')
  const [language, setLanguage] = useState<KokoroLanguage>('en')
  const [gender, setGender] = useState<KokoroGender>('male')
  const [voiceId, setVoiceId] = useState<string>(DEFAULT_KOKORO_VOICE_ID)
  const [tuneId, setTuneId] = useState<KokoroVoiceTuneId>('natural-storytelling')
  const [customVoiceId, setCustomVoiceId] = useState('')
  const [voiceBlend, setVoiceBlend] = useState('')
  const [speed, setSpeed] = useState(1.0)
  const [similarity, setSimilarity] = useState(0.75)
  const [stability, setStability] = useState(0.65)
  const [scriptText, setScriptText] = useState(
    'Hi, I am Adam, and this is Flow-cut with multilingual Kokoro voice tunes and two-second auto captions.',
  )
  const [isAuditioning, setIsAuditioning] = useState(false)
  const [isGenerating, setIsGenerating] = useState(false)
  const [generatedAudioFile, setGeneratedAudioFile] = useState<File | null>(null)
  const [generatedAudioUrl, setGeneratedAudioUrl] = useState<string | null>(null)

  // Transcriber.Ai Captions state
  const [transcriberEndpoint, setTranscriberEndpoint] = useState('http://127.0.0.1:8000')
  const [transcriberStatus, setTranscriberStatus] = useState<LocalEndpointStatus>('offline')
  const [captionMode, setCaptionMode] = useState<CaptionIntervalMode>('two-second')
  const [captionText, setCaptionText] = useState(CAPTION_SAMPLES[0].text)
  const [captionDurationSec, setCaptionDurationSec] = useState(6)

  // AI Director & Web Audio Beat-Sync state
  const [directorRawInput, setDirectorRawInput] = useState(DIRECTOR_PRESETS[0].rawResponse)
  const [beatPeaks, setBeatPeaks] = useState<number[]>([])
  const [silenceGaps, setSilenceGaps] = useState<Array<{ startSec: number; endSec: number }>>([])
  const [trimmedSegmentsCount, setTrimmedSegmentsCount] = useState<number | null>(null)
  const [audioSourceLabel, setAudioSourceLabel] = useState('No audio analyzed yet')

  const filteredVoices = useMemo(
    () => filterKokoroVoices(language, gender),
    [language, gender],
  )

  const activeVoiceId = useMemo(() => {
    if (filteredVoices.some((voice) => voice.id === voiceId)) {
      return voiceId
    }
    return filteredVoices[0]?.id ?? DEFAULT_KOKORO_VOICE_ID
  }, [filteredVoices, voiceId])

  const effectiveVoice = useMemo(
    () =>
      resolveKokoroVoiceParameter({
        selectedVoice: activeVoiceId,
        customVoiceId,
        voiceBlend,
      }),
    [activeVoiceId, customVoiceId, voiceBlend],
  )

  const requestPayload = useMemo(
    () =>
      buildKokoroRequestPayload({
        text: scriptText,
        voice: effectiveVoice,
        language,
        speed,
        similarity,
        stability,
      }),
    [scriptText, effectiveVoice, language, speed, similarity, stability],
  )

  const auditionSample = useMemo(
    () => getKokoroAuditionSample(effectiveVoice, language),
    [effectiveVoice, language],
  )

  const captionCues = useMemo(
    () =>
      buildCaptionsFromTranscriptText(captionText, Math.max(2, captionDurationSec), captionMode),
    [captionText, captionDurationSec, captionMode],
  )

  const captionFontFamily = useMemo(() => detectCaptionScriptFont(captionText), [captionText])
  const captionSrt = useMemo(() => serializeCaptionsToSrt(captionCues), [captionCues])

  const parsedDirectorState = useMemo(() => {
    try {
      const extracted = extractFirstJsonObject(directorRawInput)
      const command: AiDirectorCommand = parseAiDirectorCommand(directorRawInput)
      return { extracted, command, error: null }
    } catch (error) {
      return {
        extracted: '',
        command: null,
        error: error instanceof Error ? error.message : 'Invalid JSON command.',
      }
    }
  }, [directorRawInput])

  useEffect(() => {
    return () => {
      if (generatedAudioUrl) {
        URL.revokeObjectURL(generatedAudioUrl)
      }
    }
  }, [generatedAudioUrl])

  const refreshKokoroHealth = async () => {
    setKokoroStatus('checking')
    const status = await checkLocalEndpointHealth(kokoroEndpoint)
    setKokoroStatus(status)
  }

  const refreshTranscriberHealth = async () => {
    setTranscriberStatus('checking')
    const status = await checkLocalEndpointHealth(transcriberEndpoint)
    setTranscriberStatus(status)
  }

  useEffect(() => {
    void checkLocalEndpointHealth(kokoroEndpoint).then(setKokoroStatus)
  }, [kokoroEndpoint])

  useEffect(() => {
    void checkLocalEndpointHealth(transcriberEndpoint).then(setTranscriberStatus)
  }, [transcriberEndpoint])

  const handleTuneChange = (nextTune: KokoroVoiceTuneId) => {
    setTuneId(nextTune)
    const preset = getKokoroTunePreset(nextTune)
    setSpeed(preset.speed)
    setSimilarity(preset.similarity)
    setStability(preset.stability)
  }

  const handleAudition = async () => {
    setIsAuditioning(true)
    setFeedback(null)
    try {
      const result = await auditionKokoroVoice({
        endpoint: kokoroEndpoint,
        voice: effectiveVoice,
        language,
        speed,
        similarity,
        stability,
      })
      setFeedback(
        result.source === 'kokoro'
          ? `Auditioned "${effectiveVoice}" via local Kokoro engine.`
          : `Local Kokoro offline — previewed "${result.sampleText}" via browser SpeechSynthesis.`,
      )
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : 'Audition preview unavailable.')
    } finally {
      setIsAuditioning(false)
    }
  }

  const handleGenerateVoiceover = async () => {
    setIsGenerating(true)
    setFeedback(null)
    try {
      const file = await generateKokoroVoiceover({
        endpoint: kokoroEndpoint,
        text: scriptText,
        voice: effectiveVoice,
        language,
        speed,
        similarity,
        stability,
      })
      if (generatedAudioUrl) URL.revokeObjectURL(generatedAudioUrl)
      setGeneratedAudioFile(file)
      setGeneratedAudioUrl(URL.createObjectURL(file))
      setFeedback(`Generated ${file.name} (${(file.size / 1024).toFixed(1)} KB).`)
    } catch (error) {
      setFeedback(
        error instanceof Error
          ? `${error.message} (Start local Kokoro on 127.0.0.1:8880 or use Preview Voice fallback.)`
          : 'Could not reach local Kokoro server.',
      )
    } finally {
      setIsGenerating(false)
    }
  }

  const handleAutoCaptionVoiceover = () => {
    const estDuration = Math.max(2, Math.ceil(estimateSpeechDurationSec(scriptText, speed) / 2) * 2)
    setCaptionText(scriptText)
    setCaptionDurationSec(estDuration)
    setCaptionMode('two-second')
    setActiveTab('captions')
    setFeedback(`Auto-sliced voiceover into 2-second caption chunks (${estDuration}s total).`)
  }

  const handleDownloadVoice = async () => {
    if (!generatedAudioFile) {
      setFeedback('Generate a voiceover first to download its .wav/.mp3 file.')
      return
    }
    const strategy = await downloadBlobFile(
      generatedAudioFile,
      generatedAudioFile.name,
      generatedAudioFile.type,
    )
    setFeedback(`Downloaded ${generatedAudioFile.name} (${strategy} strategy).`)
  }

  const handleDownloadSrt = async () => {
    const strategy = await downloadTextFile(
      captionSrt,
      `flowcut-captions-${captionMode}.srt`,
      'text/plain;charset=utf-8',
    )
    setFeedback(`Downloaded flowcut-captions-${captionMode}.srt (${strategy} strategy).`)
  }

  const runAudioAnalysis = (samples: Float32Array, sampleRate: number, label: string) => {
    const beats = detectBeatPeaksFromSamples(samples, sampleRate, {
      minIntervalSec: 0.35,
      sensitivity: 0.55,
    })
    const gaps = detectSilenceGapsFromSamples(samples, sampleRate, {
      minGapSec: 0.4,
      thresholdDb: -36,
    })
    const trimmed = computeTrimmedSpeechSegments(samples.length / sampleRate, gaps)
    setBeatPeaks(beats)
    setSilenceGaps(gaps)
    setTrimmedSegmentsCount(trimmed.length)
    setAudioSourceLabel(label)
    setFeedback(
      `Analyzed "${label}": ${beats.length} beat peaks & ${gaps.length} silence gap(s) >0.4s detected.`,
    )
  }

  const handleAnalyzeTestBeat = () => {
    const samples = createSyntheticTestBeatSamples(16000, 6)
    runAudioAnalysis(samples, 16000, 'Synthetic 120 BPM Drum + Pause Track (6.0s)')
  }

  const handleAudioFileUpload = async (file: File | undefined) => {
    if (!file) return
    try {
      const decoded = await decodeAudioBlobToMonoSamples(file)
      runAudioAnalysis(decoded.samples, decoded.sampleRate, file.name)
    } catch (error) {
      setFeedback(
        error instanceof Error ? error.message : 'Failed to decode uploaded audio file.',
      )
    }
  }

  return (
    <div className="min-h-screen bg-[#0b0d12] text-slate-100">
      <header className="border-b border-slate-800/90 bg-[#10131b]/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-5 py-3.5">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-cyan-500/15 text-cyan-300 ring-1 ring-cyan-400/30">
              <Sparkles className="h-4 w-4" />
            </div>
            <div>
              <h1 className="text-base font-semibold tracking-tight text-white">
                Flow-cut Local AI Workbench
              </h1>
              <p className="text-xs text-slate-400">
                Kokoro 80MB Voiceover • Transcriber.Ai 40MB Captions • Gemma-3-1B AI Director • Android WebView Ready
              </p>
            </div>
          </div>

          <nav className="flex items-center gap-1 rounded-lg border border-slate-800 bg-[#0b0d12] p-1">
            <button
              type="button"
              onClick={() => setActiveTab('kokoro')}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition ${
                activeTab === 'kokoro'
                  ? 'bg-cyan-500/20 text-cyan-200 ring-1 ring-cyan-400/30'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Mic className="h-3.5 w-3.5" />
              Kokoro Voice
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('captions')}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition ${
                activeTab === 'captions'
                  ? 'bg-cyan-500/20 text-cyan-200 ring-1 ring-cyan-400/30'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <FileText className="h-3.5 w-3.5" />
              2s Captions &amp; SRT
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('director')}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition ${
                activeTab === 'director'
                  ? 'bg-cyan-500/20 text-cyan-200 ring-1 ring-cyan-400/30'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Wand2 className="h-3.5 w-3.5" />
              AI Director &amp; Beat-Sync
            </button>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-5 py-6">
        {feedback && (
          <div className="mb-5 flex items-center justify-between gap-3 rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-4 py-2.5 text-xs text-cyan-100">
            <span>{feedback}</span>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="text-cyan-300 hover:text-white"
            >
              Dismiss
            </button>
          </div>
        )}

        {activeTab === 'kokoro' && (
          <section className="grid gap-5 lg:grid-cols-12">
            <div className="space-y-4 rounded-xl border border-slate-800 bg-[#121621] p-5 lg:col-span-7">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-white">
                    Kokoro Voice Tunes, Blending &amp; 1-Tap Audition
                  </h2>
                  <p className="text-xs text-slate-400">
                    English, Hindi &amp; Gujarati voices with automatic speechSynthesis fallback when offline.
                  </p>
                </div>
                <EndpointStatusBadge status={kokoroStatus} onRefresh={() => void refreshKokoroHealth()} />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-300">Kokoro Endpoint (80MB)</span>
                  <input
                    type="text"
                    value={kokoroEndpoint}
                    onChange={(event) => setKokoroEndpoint(event.target.value)}
                    className="w-full rounded-md border border-slate-700 bg-[#0b0d12] px-3 py-1.5 text-xs text-slate-100 focus:border-cyan-400 focus:outline-none"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-300">Voice Tune / Delivery Style</span>
                  <select
                    value={tuneId}
                    onChange={(event) => handleTuneChange(event.target.value as KokoroVoiceTuneId)}
                    className="w-full rounded-md border border-slate-700 bg-[#0b0d12] px-3 py-1.5 text-xs text-slate-100 focus:border-cyan-400 focus:outline-none"
                  >
                    {KOKORO_VOICE_TUNE_PRESETS.map((preset) => (
                      <option key={preset.id} value={preset.id}>
                        {preset.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-300">Language</span>
                  <select
                    value={language}
                    onChange={(event) => setLanguage(event.target.value as KokoroLanguage)}
                    className="w-full rounded-md border border-slate-700 bg-[#0b0d12] px-3 py-1.5 text-xs text-slate-100 focus:border-cyan-400 focus:outline-none"
                  >
                    {KOKORO_LANGUAGE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-300">Gender</span>
                  <select
                    value={gender}
                    onChange={(event) => setGender(event.target.value as KokoroGender)}
                    className="w-full rounded-md border border-slate-700 bg-[#0b0d12] px-3 py-1.5 text-xs text-slate-100 focus:border-cyan-400 focus:outline-none"
                  >
                    {KOKORO_GENDER_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>

                <div className="space-y-1">
                  <span className="text-xs font-medium text-slate-300">Voice &amp; Audition</span>
                  <div className="flex gap-1.5">
                    <select
                      value={activeVoiceId}
                      onChange={(event) => setVoiceId(event.target.value)}
                      className="min-w-0 flex-1 rounded-md border border-slate-700 bg-[#0b0d12] px-2.5 py-1.5 text-xs text-slate-100 focus:border-cyan-400 focus:outline-none"
                    >
                      {filteredVoices.map((voice) => (
                        <option key={voice.id} value={voice.id}>
                          {voice.label} ({voice.id})
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => void handleAudition()}
                      disabled={isAuditioning}
                      title="Preview Voice"
                      className="inline-flex items-center justify-center rounded-md border border-cyan-500/40 bg-cyan-500/15 px-2.5 text-cyan-200 transition hover:bg-cyan-500/25 disabled:opacity-50"
                    >
                      <Volume2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-300">Custom Voice ID (Optional)</span>
                  <input
                    type="text"
                    value={customVoiceId}
                    onChange={(event) => setCustomVoiceId(event.target.value)}
                    placeholder="e.g. gm_gujarati_custom"
                    className="w-full rounded-md border border-slate-700 bg-[#0b0d12] px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-300">Voice Blend (Optional)</span>
                  <input
                    type="text"
                    value={voiceBlend}
                    onChange={(event) => setVoiceBlend(event.target.value)}
                    placeholder="am_adam:0.7,am_michael:0.3"
                    className="w-full rounded-md border border-slate-700 bg-[#0b0d12] px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
                  />
                </label>
              </div>

              <div className="grid gap-4 rounded-lg border border-slate-800 bg-[#0b0d12] p-3.5 sm:grid-cols-3">
                <label className="space-y-1.5">
                  <div className="flex justify-between text-xs">
                    <span className="text-slate-400">Speed</span>
                    <span className="font-mono text-cyan-300">{speed.toFixed(2)}x</span>
                  </div>
                  <input
                    type="range"
                    min={0.5}
                    max={2}
                    step={0.05}
                    value={speed}
                    onChange={(event) => setSpeed(Number(event.target.value))}
                    className="w-full accent-cyan-400"
                  />
                </label>

                <label className="space-y-1.5">
                  <div className="flex justify-between text-xs">
                    <span className="text-slate-400">Similarity</span>
                    <span className="font-mono text-cyan-300">{similarity.toFixed(2)}</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={similarity}
                    onChange={(event) => setSimilarity(Number(event.target.value))}
                    className="w-full accent-cyan-400"
                  />
                </label>

                <label className="space-y-1.5">
                  <div className="flex justify-between text-xs">
                    <span className="text-slate-400">Stability</span>
                    <span className="font-mono text-cyan-300">{stability.toFixed(2)}</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={stability}
                    onChange={(event) => setStability(Number(event.target.value))}
                    className="w-full accent-cyan-400"
                  />
                </label>
              </div>

              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-slate-300">Voiceover Script</span>
                <textarea
                  rows={3}
                  value={scriptText}
                  onChange={(event) => setScriptText(event.target.value)}
                  className="w-full rounded-md border border-slate-700 bg-[#0b0d12] p-3 text-sm text-slate-100 focus:border-cyan-400 focus:outline-none"
                />
              </label>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void handleGenerateVoiceover()}
                  disabled={isGenerating}
                  className="inline-flex items-center gap-1.5 rounded-md bg-cyan-500 px-3.5 py-2 text-xs font-semibold text-slate-950 transition hover:bg-cyan-400 disabled:opacity-50"
                >
                  <AudioLines className="h-3.5 w-3.5" />
                  {isGenerating ? 'Generating...' : 'Generate Voiceover'}
                </button>
                <button
                  type="button"
                  onClick={handleAutoCaptionVoiceover}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-800/80 px-3 py-2 text-xs font-medium text-slate-100 transition hover:bg-slate-700"
                >
                  <Sparkles className="h-3.5 w-3.5 text-cyan-300" />
                  Auto-Caption This Voiceover
                </button>
                <button
                  type="button"
                  onClick={() => void handleDownloadVoice()}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 transition hover:border-slate-500"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download Voice (.wav/.mp3)
                </button>
              </div>

              {generatedAudioUrl && (
                <audio controls src={generatedAudioUrl} className="w-full" />
              )}
            </div>

            <div className="space-y-4 rounded-xl border border-slate-800 bg-[#121621] p-5 lg:col-span-5">
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Audition Sample Line
                </h3>
                <p
                  className="mt-2 rounded-lg border border-slate-800 bg-[#0b0d12] p-3 text-sm leading-relaxed text-slate-200"
                  style={{ fontFamily: detectCaptionScriptFont(auditionSample.text) }}
                >
                  {auditionSample.text}
                </p>
              </div>

              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Kokoro JSON Request Payload
                </h3>
                <pre className="mt-2 overflow-x-auto whitespace-pre-wrap break-words rounded-lg border border-slate-800 bg-[#0b0d12] p-3 text-xs leading-relaxed text-cyan-200">
                  {JSON.stringify(requestPayload, null, 2)}
                </pre>
              </div>
            </div>
          </section>
        )}

        {activeTab === 'captions' && (
          <section className="grid gap-5 lg:grid-cols-12">
            <div className="space-y-4 rounded-xl border border-slate-800 bg-[#121621] p-5 lg:col-span-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-white">
                    Transcriber.Ai Short-Interval Caption Slicer
                  </h2>
                  <p className="text-xs text-slate-400">
                    Exact 0–2s, 2–4s, 4–6s slicing for English, Hindi (Devanagari), and Gujarati UTF-8 text.
                  </p>
                </div>
                <EndpointStatusBadge
                  status={transcriberStatus}
                  onRefresh={() => void refreshTranscriberHealth()}
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-300">
                    Transcriber.Ai Endpoint (40MB)
                  </span>
                  <input
                    type="text"
                    value={transcriberEndpoint}
                    onChange={(event) => setTranscriberEndpoint(event.target.value)}
                    className="w-full rounded-md border border-slate-700 bg-[#0b0d12] px-3 py-1.5 text-xs text-slate-100 focus:border-cyan-400 focus:outline-none"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-300">Caption Interval Mode</span>
                  <select
                    value={captionMode}
                    onChange={(event) => setCaptionMode(event.target.value as CaptionIntervalMode)}
                    className="w-full rounded-md border border-slate-700 bg-[#0b0d12] px-3 py-1.5 text-xs text-slate-100 focus:border-cyan-400 focus:outline-none"
                  >
                    {CAPTION_INTERVAL_MODE_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-1.5">
                  {CAPTION_SAMPLES.map((sample) => (
                    <button
                      key={sample.id}
                      type="button"
                      onClick={() => setCaptionText(sample.text)}
                      className="rounded-md border border-slate-700 bg-[#0b0d12] px-2.5 py-1 text-xs text-slate-200 transition hover:border-cyan-400"
                    >
                      Load {sample.label}
                    </button>
                  ))}
                </div>
                <label className="flex items-center gap-2 text-xs text-slate-300">
                  <span>Duration (s)</span>
                  <input
                    type="number"
                    min={2}
                    max={120}
                    step={2}
                    value={captionDurationSec}
                    onChange={(event) => setCaptionDurationSec(Number(event.target.value) || 6)}
                    className="w-16 rounded-md border border-slate-700 bg-[#0b0d12] px-2 py-1 text-xs text-slate-100"
                  />
                </label>
              </div>

              <textarea
                rows={4}
                value={captionText}
                onChange={(event) => setCaptionText(event.target.value)}
                style={{ fontFamily: captionFontFamily }}
                className="w-full rounded-md border border-slate-700 bg-[#0b0d12] p-3 text-sm leading-relaxed text-slate-100 focus:border-cyan-400 focus:outline-none"
              />

              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-slate-400">
                  Active font fallback: <code className="text-cyan-300">{captionFontFamily.split(',')[0]}</code>
                </span>
                <button
                  type="button"
                  onClick={() => void handleDownloadSrt()}
                  className="inline-flex items-center gap-1.5 rounded-md bg-cyan-500 px-3.5 py-2 text-xs font-semibold text-slate-950 transition hover:bg-cyan-400"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download .srt File
                </button>
              </div>
            </div>

            <div className="space-y-4 rounded-xl border border-slate-800 bg-[#121621] p-5 lg:col-span-6">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Generated Caption Track ({captionCues.length} cues)
                </h3>
              </div>

              <div className="max-h-64 space-y-2 overflow-y-auto pr-1">
                {captionCues.map((cue, index) => (
                  <div
                    key={`${cue.startSec}-${cue.endSec}-${index}`}
                    className="rounded-lg border border-slate-800 bg-[#0b0d12] px-3 py-2"
                  >
                    <div className="font-mono text-[11px] text-cyan-300">
                      #{index + 1} • {formatSrtTimestamp(cue.startSec)} →{' '}
                      {formatSrtTimestamp(cue.endSec)}
                    </div>
                    <div
                      className="mt-1 text-sm text-slate-100"
                      style={{ fontFamily: captionFontFamily }}
                    >
                      {cue.text}
                    </div>
                  </div>
                ))}
              </div>

              <div>
                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  SRT Export Output
                </h4>
                <pre className="mt-2 max-h-44 overflow-auto rounded-lg border border-slate-800 bg-[#0b0d12] p-3 text-xs text-slate-300">
                  {captionSrt}
                </pre>
              </div>
            </div>
          </section>
        )}

        {activeTab === 'director' && (
          <section className="grid gap-5 lg:grid-cols-12">
            <div className="space-y-4 rounded-xl border border-slate-800 bg-[#121621] p-5 lg:col-span-6">
              <div>
                <h2 className="text-sm font-semibold text-white">
                  AI Director 1B JSON Parser ({DEFAULT_AI_DIRECTOR_SETTINGS.localModel})
                </h2>
                <p className="text-xs text-slate-400">
                  Strips markdown fences and surrounding chat prose to safely validate timeline macros.
                </p>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {DIRECTOR_PRESETS.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => setDirectorRawInput(preset.rawResponse)}
                    className="rounded-md border border-slate-700 bg-[#0b0d12] px-2.5 py-1 text-xs text-slate-200 transition hover:border-cyan-400"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>

              <textarea
                rows={5}
                value={directorRawInput}
                onChange={(event) => setDirectorRawInput(event.target.value)}
                className="w-full rounded-md border border-slate-700 bg-[#0b0d12] p-3 font-mono text-xs text-slate-100 focus:border-cyan-400 focus:outline-none"
              />

              {parsedDirectorState.error ? (
                <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200">
                  {parsedDirectorState.error}
                </div>
              ) : (
                <div>
                  <div className="text-xs font-medium text-emerald-300">
                    Valid command parsed: <code>{parsedDirectorState.command?.action}</code>
                  </div>
                  <pre className="mt-2 overflow-x-auto rounded-lg border border-slate-800 bg-[#0b0d12] p-3 text-xs text-emerald-200">
                    {JSON.stringify(parsedDirectorState.command, null, 2)}
                  </pre>
                </div>
              )}
            </div>

            <div className="space-y-4 rounded-xl border border-slate-800 bg-[#121621] p-5 lg:col-span-6">
              <div>
                <h2 className="text-sm font-semibold text-white">
                  Web Audio Beat-Sync &amp; Silence Gap (&gt;0.4s) Analyzer
                </h2>
                <p className="text-xs text-slate-400">
                  Uses native browser AudioContext energy peak detection for 1-tap beat-sync overlays and silence trimming.
                </p>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleAnalyzeTestBeat}
                  className="inline-flex items-center gap-1.5 rounded-md bg-cyan-500 px-3.5 py-2 text-xs font-semibold text-slate-950 transition hover:bg-cyan-400"
                >
                  <Activity className="h-3.5 w-3.5" />
                  Analyze 120 BPM Sample Track
                </button>
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 transition hover:border-slate-500">
                  <Upload className="h-3.5 w-3.5" />
                  Analyze Audio File
                  <input
                    type="file"
                    accept="audio/*"
                    className="hidden"
                    onChange={(event) => void handleAudioFileUpload(event.target.files?.[0])}
                  />
                </label>
              </div>

              <div className="rounded-lg border border-slate-800 bg-[#0b0d12] p-3.5 text-xs">
                <div className="font-medium text-slate-200">{audioSourceLabel}</div>
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  <div>
                    <div className="flex items-center gap-1.5 text-slate-400">
                      <Activity className="h-3.5 w-3.5 text-cyan-300" />
                      Beat Peaks ({beatPeaks.length})
                    </div>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {beatPeaks.length === 0 ? (
                        <span className="text-slate-500">Run analyzer to detect peaks</span>
                      ) : (
                        beatPeaks.slice(0, 16).map((peak) => (
                          <span
                            key={peak}
                            className="rounded border border-cyan-500/30 bg-cyan-500/10 px-1.5 py-0.5 font-mono text-[11px] text-cyan-200"
                          >
                            {peak.toFixed(2)}s
                          </span>
                        ))
                      )}
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center gap-1.5 text-slate-400">
                      <Scissors className="h-3.5 w-3.5 text-amber-300" />
                      Silence Gaps &gt;0.4s ({silenceGaps.length})
                    </div>
                    <div className="mt-1.5 space-y-1">
                      {silenceGaps.length === 0 ? (
                        <span className="text-slate-500">No gaps detected yet</span>
                      ) : (
                        silenceGaps.map((gap) => (
                          <div
                            key={`${gap.startSec}-${gap.endSec}`}
                            className="font-mono text-[11px] text-amber-200"
                          >
                            {gap.startSec.toFixed(2)}s – {gap.endSec.toFixed(2)}s (
                            {(gap.endSec - gap.startSec).toFixed(2)}s)
                          </div>
                        ))
                      )}
                      {trimmedSegmentsCount !== null && (
                        <div className="pt-1 text-[11px] text-emerald-300">
                          Trimmed output: {trimmedSegmentsCount} speech segment(s)
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </section>
        )}
      </main>
    </div>
  )
}

const rootElement = document.getElementById('root')
if (rootElement) {
  createRoot(rootElement).render(
    <StrictMode>
      <FlowCutStudioApp />
    </StrictMode>,
  )
}
