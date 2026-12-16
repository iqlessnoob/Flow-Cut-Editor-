import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import {
  DEFAULT_KOKORO_VOICE_ID,
  KOKORO_VOICE_CATALOG,
  auditionKokoroVoice,
  filterKokoroVoices,
  generateKokoroVoiceover,
  getKokoroAuditionSample,
  getKokoroTunePreset,
  resolveKokoroVoiceParameter,
} from './kokoro-voiceover-service'

describe('kokoro-voiceover-service', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('organizes natural voices by English, Hindi, Gujarati and gender with am_adam default', () => {
    expect(DEFAULT_KOKORO_VOICE_ID).toBe('am_adam')
    expect(filterKokoroVoices('en', 'male').map((v) => v.id)).toEqual([
      'am_adam',
      'am_michael',
      'am_fenrir',
      'bm_george',
    ])
    expect(filterKokoroVoices('en', 'female').map((v) => v.id)).toEqual([
      'af_heart',
      'af_bella',
      'af_sky',
      'bf_emma',
    ])
    expect(filterKokoroVoices('hi', 'male').map((v) => v.id)).toEqual(['hm_omega', 'hm_psi'])
    expect(filterKokoroVoices('hi', 'female').map((v) => v.id)).toEqual(['hf_alpha', 'hf_beta'])
    expect(filterKokoroVoices('gu', 'male').map((v) => v.id)).toEqual(['gm_default'])
    expect(filterKokoroVoices('gu', 'female').map((v) => v.id)).toEqual(['gf_default'])
    expect(filterKokoroVoices('auto', 'all').length).toBe(KOKORO_VOICE_CATALOG.length)
  })

  it('resolves voice blends and custom voice IDs over catalog selection', () => {
    expect(
      resolveKokoroVoiceParameter({
        selectedVoice: 'am_adam',
        voiceBlend: 'am_adam:0.7, am_michael:0.3',
      }),
    ).toBe('am_adam:0.7,am_michael:0.3')
    expect(
      resolveKokoroVoiceParameter({
        selectedVoice: 'am_adam',
        customVoiceId: 'gm_custom_80mb',
      }),
    ).toBe('gm_custom_80mb')
    expect(resolveKokoroVoiceParameter({ selectedVoice: 'hm_omega' })).toBe('hm_omega')
  })

  it('provides delivery tune presets and localized audition samples', () => {
    const hook = getKokoroTunePreset('energetic-hook')
    expect(hook.speed).toBeGreaterThan(1)
    expect(getKokoroAuditionSample('am_adam', 'en').text).toContain('Hi, I am Adam')
    expect(getKokoroAuditionSample('hm_omega', 'hi').speechLang).toBe('hi-IN')
    expect(getKokoroAuditionSample('gm_default', 'gu').speechLang).toBe('gu-IN')
  })

  it('sends { input, text, voice, language, speed, similarity, stability } in JSON payload', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(new Blob(['audio'], { type: 'audio/wav' }), {
        headers: { 'Content-Type': 'audio/wav' },
      }),
    )

    const file = await generateKokoroVoiceover({
      endpoint: 'http://127.0.0.1:8880/v1/audio/speech',
      text: 'Hello there',
      voice: 'am_adam:0.7,am_michael:0.3',
      language: 'en',
      speed: 1.25,
      similarity: 0.85,
      stability: 0.55,
    })

    expect(fetchMock).toHaveBeenCalledWith(
      new URL('http://127.0.0.1:8880/v1/audio/speech'),
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          model: 'kokoro',
          input: 'Hello there',
          text: 'Hello there',
          voice: 'am_adam:0.7,am_michael:0.3',
          language: 'en',
          speed: 1.25,
          similarity: 0.85,
          stability: 0.55,
          response_format: 'wav',
        }),
      }),
    )
    expect(file.type).toBe('audio/wav')
    expect(file.name).toMatch(/\.wav$/)
  })

  it('falls back to window.speechSynthesis during voice audition when local Kokoro is offline', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'))
    const speak = vi.fn((utterance: { onend?: () => void }) => {
      utterance.onend?.()
    })
    const cancel = vi.fn()
    class MockUtterance {
      text: string
      lang = ''
      rate = 1
      onend?: () => void
      onerror?: () => void
      constructor(text: string) {
        this.text = text
      }
    }
    vi.stubGlobal('window', {
      speechSynthesis: {
        speak,
        cancel,
        getVoices: () => [{ lang: 'en-US' }],
      },
    })
    vi.stubGlobal('SpeechSynthesisUtterance', MockUtterance)

    const result = await auditionKokoroVoice({
      endpoint: 'http://127.0.0.1:8880/v1/audio/speech',
      voice: 'am_adam',
      language: 'en',
      speed: 1,
    })

    expect(result.source).toBe('speech-synthesis')
    expect(result.sampleText).toContain('Hi, I am Adam')
    expect(cancel).toHaveBeenCalledTimes(1)
    expect(speak).toHaveBeenCalledTimes(1)
  })

  it('rejects endpoints that do not use HTTP or HTTPS', async () => {
    await expect(
      generateKokoroVoiceover({
        endpoint: 'javascript:alert(1)',
        text: 'Hello',
        voice: 'af_heart',
        speed: 1,
      }),
    ).rejects.toThrow('HTTP or HTTPS')
  })

  it('returns an mp3 file when the endpoint responds with MPEG audio', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(new Blob(['audio'], { type: 'audio/mpeg' }), {
        headers: { 'Content-Type': 'audio/mpeg' },
      }),
    )
    const mp3 = await generateKokoroVoiceover({
      endpoint: 'http://127.0.0.1:8880/v1/audio/speech',
      text: 'Hello',
      voice: 'af_heart',
      speed: 1,
    })
    expect(mp3.name).toMatch(/\.mp3$/)
    expect(mp3.type).toBe('audio/mpeg')
  })

  it('rejects empty audio', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(new Uint8Array()))
    await expect(
      generateKokoroVoiceover({
        endpoint: 'http://127.0.0.1:8880/v1/audio/speech',
        text: 'Hello',
        voice: 'af_heart',
        speed: 1,
      }),
    ).rejects.toThrow('empty audio')
  })

  it('includes the server status in failed request errors', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 500 }))
    await expect(
      generateKokoroVoiceover({
        endpoint: 'http://127.0.0.1:8880/v1/audio/speech',
        text: 'Hello',
        voice: 'af_heart',
        speed: 1,
      }),
    ).rejects.toThrow('500')
  })
})
