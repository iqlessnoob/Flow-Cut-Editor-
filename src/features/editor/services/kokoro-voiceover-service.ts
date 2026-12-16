export type KokoroLanguage = 'en' | 'hi' | 'gu' | 'auto'
export type KokoroGender = 'male' | 'female'
export type KokoroVoiceTuneId =
  | 'natural-storytelling'
  | 'energetic-hook'
  | 'calm-documentary'
  | 'clear-explainer'

export interface KokoroVoicePreset {
  id: string
  name: string
  label: string
  language: Exclude<KokoroLanguage, 'auto'>
  gender: KokoroGender
  isDefault?: boolean
  sampleText: string
}

export interface KokoroVoiceTunePreset {
  id: KokoroVoiceTuneId
  label: string
  description: string
  speed: number
  similarity: number
  stability: number
}

export const KOKORO_LANGUAGE_OPTIONS: ReadonlyArray<{ value: KokoroLanguage; label: string }> = [
  { value: 'en', label: 'English' },
  { value: 'hi', label: 'Hindi' },
  { value: 'gu', label: 'Gujarati' },
  { value: 'auto', label: 'Auto' },
]

export const KOKORO_GENDER_OPTIONS: ReadonlyArray<{ value: KokoroGender; label: string }> = [
  { value: 'male', label: 'Male' },
  { value: 'female', label: 'Female' },
]

export const KOKORO_VOICE_CATALOG: ReadonlyArray<KokoroVoicePreset> = [
  // English Male
  {
    id: 'am_adam',
    name: 'Adam',
    label: 'Adam — am_adam (Natural Default)',
    language: 'en',
    gender: 'male',
    isDefault: true,
    sampleText: 'Hi, I am Adam, and this is my voice—I hope you like it.',
  },
  {
    id: 'am_michael',
    name: 'Michael',
    label: 'Michael — am_michael',
    language: 'en',
    gender: 'male',
    sampleText: 'Hi, I am Michael, and this is my voice—I hope you like it.',
  },
  {
    id: 'am_fenrir',
    name: 'Fenrir',
    label: 'Fenrir — am_fenrir',
    language: 'en',
    gender: 'male',
    sampleText: 'Hi, I am Fenrir, and this is my voice—I hope you like it.',
  },
  {
    id: 'bm_george',
    name: 'George',
    label: 'George — bm_george (UK)',
    language: 'en',
    gender: 'male',
    sampleText: 'Hello, I am George, and this is my voice—I hope you like it.',
  },
  // English Female
  {
    id: 'af_heart',
    name: 'Heart',
    label: 'Heart — af_heart',
    language: 'en',
    gender: 'female',
    sampleText: 'Hi, I am Heart, and this is my voice—I hope you like it.',
  },
  {
    id: 'af_bella',
    name: 'Bella',
    label: 'Bella — af_bella',
    language: 'en',
    gender: 'female',
    sampleText: 'Hi, I am Bella, and this is my voice—I hope you like it.',
  },
  {
    id: 'af_sky',
    name: 'Sky',
    label: 'Sky — af_sky',
    language: 'en',
    gender: 'female',
    sampleText: 'Hi, I am Sky, and this is my voice—I hope you like it.',
  },
  {
    id: 'bf_emma',
    name: 'Emma',
    label: 'Emma — bf_emma (UK)',
    language: 'en',
    gender: 'female',
    sampleText: 'Hello, I am Emma, and this is my voice—I hope you like it.',
  },
  // Hindi Male & Female
  {
    id: 'hm_omega',
    name: 'Omega',
    label: 'Omega — hm_omega (Hindi M)',
    language: 'hi',
    gender: 'male',
    sampleText: 'नमस्ते, मैं ओमेगा हूँ, और यह मेरी आवाज़ है—उम्मीद है आपको पसंद आएगी।',
  },
  {
    id: 'hm_psi',
    name: 'Psi',
    label: 'Psi — hm_psi (Hindi M)',
    language: 'hi',
    gender: 'male',
    sampleText: 'नमस्ते, मैं साई हूँ, और यह मेरी आवाज़ है—उम्मीद है आपको पसंद आएगी।',
  },
  {
    id: 'hf_alpha',
    name: 'Alpha',
    label: 'Alpha — hf_alpha (Hindi F)',
    language: 'hi',
    gender: 'female',
    sampleText: 'नमस्ते, मैं अल्फ़ा हूँ, और यह मेरी आवाज़ है—उम्मीद है आपको पसंद आएगी।',
  },
  {
    id: 'hf_beta',
    name: 'Beta',
    label: 'Beta — hf_beta (Hindi F)',
    language: 'hi',
    gender: 'female',
    sampleText: 'नमस्ते, मैं बीटा हूँ, और यह मेरी आवाज़ है—उम्मीद है आपको पसंद आएगी।',
  },
  // Gujarati Male & Female
  {
    id: 'gm_default',
    name: 'Gujarati Male',
    label: 'Gujarati Male — gm_default',
    language: 'gu',
    gender: 'male',
    sampleText: 'નમસ્તે, આ મારો ગુજરાતી અવાજ છે—આશા છે કે તમને પસંદ આવશે.',
  },
  {
    id: 'gf_default',
    name: 'Gujarati Female',
    label: 'Gujarati Female — gf_default',
    language: 'gu',
    gender: 'female',
    sampleText: 'નમસ્તે, આ મારો ગુજરાતી અવાજ છે—આશા છે કે તમને પસંદ આવશે.',
  },
]

export const KOKORO_VOICE_TUNE_PRESETS: ReadonlyArray<KokoroVoiceTunePreset> = [
  {
    id: 'natural-storytelling',
    label: 'Natural Storytelling',
    description: 'Balanced cadence and warm inflection for narratives',
    speed: 1.0,
    similarity: 0.75,
    stability: 0.65,
  },
  {
    id: 'energetic-hook',
    label: 'Energetic Hook',
    description: 'Punchy, fast-paced opening delivery for shorts and reels',
    speed: 1.15,
    similarity: 0.85,
    stability: 0.45,
  },
  {
    id: 'calm-documentary',
    label: 'Calm Documentary',
    description: 'Steady, measured voice with high consistency',
    speed: 0.9,
    similarity: 0.7,
    stability: 0.85,
  },
  {
    id: 'clear-explainer',
    label: 'Clear Explainer',
    description: 'Crisp articulation for tutorials and walkthroughs',
    speed: 1.05,
    similarity: 0.8,
    stability: 0.75,
  },
]

export const DEFAULT_KOKORO_VOICE_ID = 'am_adam'
export const KOKORO_SIMILARITY_RANGE = { min: 0, max: 1 } as const
export const KOKORO_STABILITY_RANGE = { min: 0, max: 1 } as const

export function filterKokoroVoices(
  language: KokoroLanguage,
  gender?: KokoroGender | 'all',
): KokoroVoicePreset[] {
  return KOKORO_VOICE_CATALOG.filter((entry) => {
    const langMatch = language === 'auto' || entry.language === language
    const genderMatch = !gender || gender === 'all' || entry.gender === gender
    return langMatch && genderMatch
  })
}

export function findKokoroVoicePreset(voiceId: string): KokoroVoicePreset | undefined {
  return KOKORO_VOICE_CATALOG.find((entry) => entry.id === voiceId)
}

export function getKokoroTunePreset(tuneId: KokoroVoiceTuneId): KokoroVoiceTunePreset {
  return (
    KOKORO_VOICE_TUNE_PRESETS.find((preset) => preset.id === tuneId) ?? KOKORO_VOICE_TUNE_PRESETS[0]!
  )
}

export function inferKokoroLanguageFromVoice(voiceId: string): Exclude<KokoroLanguage, 'auto'> {
  const normalized = voiceId.trim().toLowerCase()
  const firstVoice = normalized.split(',')[0]?.split(':')[0]?.trim() ?? normalized
  if (firstVoice.startsWith('h')) return 'hi'
  if (firstVoice.startsWith('g')) return 'gu'
  return 'en'
}

export function resolveKokoroVoiceParameter({
  selectedVoice,
  customVoiceId,
  voiceBlend,
}: {
  selectedVoice: string
  customVoiceId?: string
  voiceBlend?: string
}): string {
  const blend = voiceBlend?.trim()
  if (blend) {
    return blend.replace(/\s+/g, '')
  }
  const custom = customVoiceId?.trim()
  if (custom) {
    return custom
  }
  return selectedVoice.trim() || DEFAULT_KOKORO_VOICE_ID
}

export function getKokoroAuditionSample(
  voiceId: string,
  language: KokoroLanguage,
): { text: string; speechLang: string } {
  const primaryId = voiceId.trim().split(',')[0]?.split(':')[0]?.trim() ?? voiceId.trim()
  const preset = findKokoroVoicePreset(primaryId)
  const resolvedLang: Exclude<KokoroLanguage, 'auto'> =
    language === 'auto' ? (preset?.language ?? inferKokoroLanguageFromVoice(primaryId)) : language

  if (resolvedLang === 'hi') {
    return {
      text:
        preset?.language === 'hi'
          ? preset.sampleText
          : 'नमस्ते, यह मेरी आवाज़ का सैंपल है—उम्मीद है आपको पसंद आएगा।',
      speechLang: 'hi-IN',
    }
  }
  if (resolvedLang === 'gu') {
    return {
      text:
        preset?.language === 'gu'
          ? preset.sampleText
          : 'નમસ્તે, આ મારા અવાજનો નમૂનો છે—આશા છે કે તમને પસંદ આવશે.',
      speechLang: 'gu-IN',
    }
  }

  return {
    text:
      preset?.language === 'en'
        ? preset.sampleText
        : `Hi, I am ${preset?.name ?? 'Adam'}, and this is my voice—I hope you like it.`,
    speechLang: primaryId.startsWith('b') ? 'en-GB' : 'en-US',
  }
}

function clampUnit(value: number | undefined, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  return Math.min(1, Math.max(0, Math.round(value * 100) / 100))
}

function clampSpeed(value: number): number {
  if (!Number.isFinite(value)) return 1
  return Math.min(2, Math.max(0.5, Math.round(value * 100) / 100))
}

export interface KokoroVoiceoverOptions {
  endpoint: string
  text: string
  voice: string
  language?: KokoroLanguage
  speed: number
  similarity?: number
  stability?: number
  signal?: AbortSignal
}

export interface KokoroRequestPayload {
  model: 'kokoro'
  input: string
  text: string
  voice: string
  language: KokoroLanguage
  speed: number
  similarity: number
  stability: number
  response_format: 'wav'
}

export function buildKokoroRequestPayload({
  text,
  voice,
  language = 'auto',
  speed,
  similarity = 0.75,
  stability = 0.65,
}: Omit<KokoroVoiceoverOptions, 'endpoint' | 'signal'>): KokoroRequestPayload {
  return {
    model: 'kokoro',
    input: text,
    text,
    voice: voice.trim() || DEFAULT_KOKORO_VOICE_ID,
    language,
    speed: clampSpeed(speed),
    similarity: clampUnit(similarity, 0.75),
    stability: clampUnit(stability, 0.65),
    response_format: 'wav',
  }
}

function getAudioExtension(contentType: string): 'wav' | 'mp3' {
  return contentType.includes('mpeg') || contentType.includes('mp3') ? 'mp3' : 'wav'
}

export async function generateKokoroVoiceover({
  endpoint,
  text,
  voice,
  language = 'auto',
  speed,
  similarity = 0.75,
  stability = 0.65,
  signal,
}: KokoroVoiceoverOptions): Promise<File> {
  let url: URL
  try {
    url = new URL(endpoint)
  } catch {
    throw new Error('Enter a valid Kokoro endpoint URL.')
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('Kokoro endpoint must use HTTP or HTTPS.')
  }

  const payload = buildKokoroRequestPayload({
    text,
    voice,
    language,
    speed,
    similarity,
    stability,
  })

  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    ...(signal ? { signal } : {}),
  })

  if (!response.ok) {
    const detail = (await response.text()).trim()
    throw new Error(
      detail
        ? `Kokoro request failed (${response.status}): ${detail}`
        : `Kokoro request failed with status ${response.status}.`,
    )
  }

  const blob = await response.blob()
  if (blob.size === 0) {
    throw new Error('Kokoro returned an empty audio file.')
  }

  const extension = getAudioExtension(response.headers.get('content-type') ?? blob.type)
  return new File([blob], `kokoro-voiceover-${Date.now()}.${extension}`, {
    type: blob.type || (extension === 'mp3' ? 'audio/mpeg' : 'audio/wav'),
  })
}

export interface AuditionKokoroVoiceResult {
  source: 'kokoro' | 'speech-synthesis'
  sampleText: string
}

function speakWithBrowserFallback(text: string, lang: string, rate: number): Promise<void> {
  return new Promise((resolve, reject) => {
    if (
      typeof window === 'undefined' ||
      typeof window.speechSynthesis === 'undefined' ||
      typeof SpeechSynthesisUtterance === 'undefined'
    ) {
      reject(new Error('Browser speech synthesis is unavailable.'))
      return
    }
    try {
      window.speechSynthesis.cancel()
      const utterance = new SpeechSynthesisUtterance(text)
      utterance.lang = lang
      utterance.rate = clampSpeed(rate)
      const voices = window.speechSynthesis.getVoices()
      const langPrefix = lang.split('-')[0]?.toLowerCase() ?? 'en'
      const matchedVoice =
        voices.find((candidate) => candidate.lang.toLowerCase() === lang.toLowerCase()) ??
        voices.find((candidate) => candidate.lang.toLowerCase().startsWith(langPrefix))
      if (matchedVoice) {
        utterance.voice = matchedVoice
      }
      utterance.onend = () => resolve()
      utterance.onerror = () => resolve()
      window.speechSynthesis.speak(utterance)
    } catch (error) {
      reject(error)
    }
  })
}

function playAudioFile(file: File): Promise<void> {
  return new Promise((resolve, reject) => {
    if (typeof Audio === 'undefined') {
      resolve()
      return
    }
    const url = URL.createObjectURL(file)
    const audio = new Audio(url)
    const cleanup = () => {
      URL.revokeObjectURL(url)
    }
    audio.onended = () => {
      cleanup()
      resolve()
    }
    audio.onerror = () => {
      cleanup()
      reject(new Error('Could not play preview audio.'))
    }
    void audio.play().catch((error) => {
      cleanup()
      reject(error)
    })
  })
}

/**
 * Audition a voice using the configured Kokoro endpoint, automatically falling
 * back to `window.speechSynthesis` if the local Kokoro server is offline.
 */
export async function auditionKokoroVoice({
  endpoint,
  voice,
  language = 'auto',
  speed = 1,
  similarity = 0.75,
  stability = 0.65,
  timeoutMs = 4500,
}: {
  endpoint: string
  voice: string
  language?: KokoroLanguage
  speed?: number
  similarity?: number
  stability?: number
  timeoutMs?: number
}): Promise<AuditionKokoroVoiceResult> {
  const { text: sampleText, speechLang } = getKokoroAuditionSample(voice, language)

  if (endpoint.trim()) {
    const controller = new AbortController()
    const timer =
      typeof setTimeout === 'function' ? setTimeout(() => controller.abort(), timeoutMs) : null
    try {
      const file = await generateKokoroVoiceover({
        endpoint,
        text: sampleText,
        voice,
        language,
        speed,
        similarity,
        stability,
        signal: controller.signal,
      })
      if (timer !== null) clearTimeout(timer)
      await playAudioFile(file)
      return { source: 'kokoro', sampleText }
    } catch {
      if (timer !== null) clearTimeout(timer)
    }
  }

  await speakWithBrowserFallback(sampleText, speechLang, speed)
  return { source: 'speech-synthesis', sampleText }
}
