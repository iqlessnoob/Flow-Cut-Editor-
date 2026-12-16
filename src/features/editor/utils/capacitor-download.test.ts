import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import {
  downloadBlobFile,
  downloadTextFile,
  sanitizeDownloadFileName,
} from './capacitor-download'
import { checkLocalEndpointHealth } from './local-endpoint-health'

describe('capacitor-download & local-endpoint-health', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('sanitizes download filenames safely for Android storage', () => {
    expect(sanitizeDownloadFileName('my:voice/over*1?.wav')).toBe('my_voice_over_1_.wav')
    expect(sanitizeDownloadFileName('   ')).toBe('download')
  })

  it('uses Capacitor Filesystem + Share plugins when running natively on Android', async () => {
    const writeFile = vi.fn().mockResolvedValue({ uri: 'file:///documents/test.srt' })
    const share = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('window', {
      Capacitor: {
        isNativePlatform: () => true,
        Plugins: {
          Filesystem: { writeFile },
          Share: { share },
        },
      },
    })

    const method = await downloadTextFile('1\n00:00:00,000 --> 00:00:02,000\nHi\n', 'test.srt')
    expect(method).toBe('capacitor')
    expect(writeFile).toHaveBeenCalledWith(
      expect.objectContaining({ path: 'test.srt', directory: 'CACHE' }),
    )
    expect(share).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'test.srt', url: 'file:///documents/test.srt' }),
    )
  })

  it('uses Base64 data URI fallback when running inside Android WebView without Filesystem plugin', async () => {
    const anchor = {
      href: '',
      download: '',
      rel: '',
      style: { display: '' },
      click: vi.fn(),
    }
    vi.stubGlobal('window', {
      navigator: {
        userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8; wv) AppleWebKit/537.36',
      },
    })
    vi.stubGlobal('document', {
      createElement: () => anchor,
      body: {
        appendChild: vi.fn(),
        removeChild: vi.fn(),
      },
    })

    const method = await downloadBlobFile(
      new Blob(['hello'], { type: 'audio/wav' }),
      'voice.wav',
    )
    expect(method).toBe('data-uri')
    expect(anchor.href.startsWith('data:audio/wav;base64,')).toBe(true)
    expect(anchor.download).toBe('voice.wav')
    expect(anchor.click).toHaveBeenCalledTimes(1)
  })

  it('reports connected vs offline for local Kokoro and Transcriber.Ai endpoints', async () => {
    expect(await checkLocalEndpointHealth('')).toBe('offline')

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('ok', { status: 200 }))
    expect(await checkLocalEndpointHealth('http://127.0.0.1:8880/v1/audio/speech')).toBe('connected')

    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('ECONNREFUSED'))
    expect(await checkLocalEndpointHealth('http://127.0.0.1:8000')).toBe('offline')
  })
})
