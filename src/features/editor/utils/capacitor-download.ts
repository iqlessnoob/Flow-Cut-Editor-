/**
 * Capacitor / Android WebView-compatible file download helper.
 *
 * Uses Capacitor Filesystem + Share plugins when available on native Android,
 * falls back to Base64 data URI links when Android WebView blocks blob downloads,
 * and uses standard object URL downloads on regular browsers.
 */

interface CapacitorFilesystemPlugin {
  writeFile(options: {
    path: string
    data: string
    directory?: string
    recursive?: boolean
  }): Promise<{ uri: string }>
}

interface CapacitorSharePlugin {
  share(options: { title?: string; text?: string; url?: string }): Promise<unknown>
}

interface CapacitorWindow extends Window {
  Capacitor?: {
    isNativePlatform?: () => boolean
    getPlatform?: () => string
    Plugins?: {
      Filesystem?: CapacitorFilesystemPlugin
      Share?: CapacitorSharePlugin
    }
  }
}

export type DownloadStrategy = 'capacitor' | 'data-uri' | 'anchor'

export function isAndroidWebViewEnvironment(
  win: CapacitorWindow | undefined = typeof window !== 'undefined'
    ? (window as CapacitorWindow)
    : undefined,
  userAgent = win?.navigator?.userAgent ??
    (typeof navigator !== 'undefined' ? navigator.userAgent : ''),
): boolean {
  if (win?.Capacitor?.isNativePlatform?.()) return true
  if (win?.Capacitor?.getPlatform?.() === 'android') return true
  return /Android/i.test(userAgent) && (/; wv\)/i.test(userAgent) || /Version\/\d/i.test(userAgent))
}

export function sanitizeDownloadFileName(fileName: string, fallback = 'download'): string {
  const withoutControls = Array.from(fileName.trim(), (char) =>
    char.charCodeAt(0) < 32 ? '_' : char,
  ).join('')
  const cleaned = withoutControls.replace(/[<>:"/\\|?*]+/g, '_').replace(/\s+/g, '_')
  return cleaned || fallback
}

export async function blobToBase64(blob: Blob): Promise<string> {
  if (typeof FileReader !== 'undefined') {
    return new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onloadend = () => {
        const result = typeof reader.result === 'string' ? reader.result : ''
        const commaIndex = result.indexOf(',')
        resolve(commaIndex >= 0 ? result.slice(commaIndex + 1) : result)
      }
      reader.onerror = () => reject(reader.error ?? new Error('Failed to read file as Base64.'))
      reader.readAsDataURL(blob)
    })
  }
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let binary = ''
  const chunkSize = 0x8000
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    const slice = bytes.subarray(offset, offset + chunkSize)
    binary += String.fromCharCode(...slice)
  }
  return btoa(binary)
}

function triggerAnchorDownload(href: string, fileName: string): void {
  const anchor = document.createElement('a')
  anchor.href = href
  anchor.download = fileName
  anchor.rel = 'noopener'
  anchor.style.display = 'none'
  document.body.appendChild(anchor)
  anchor.click()
  document.body.removeChild(anchor)
}

export async function downloadBlobFile(
  blob: Blob,
  fileName: string,
  mimeType?: string,
): Promise<DownloadStrategy> {
  const safeName = sanitizeDownloadFileName(fileName)
  const resolvedMime = mimeType || blob.type || 'application/octet-stream'
  const capWindow = typeof window !== 'undefined' ? (window as CapacitorWindow) : undefined
  const plugins = capWindow?.Capacitor?.Plugins

  // 1. Native Capacitor Filesystem (+ Share sheet so user can save anywhere on Android)
  if (plugins?.Filesystem) {
    try {
      const base64Data = await blobToBase64(blob)
      const directory = plugins.Share ? 'CACHE' : 'DOCUMENTS'
      const written = await plugins.Filesystem.writeFile({
        path: safeName,
        data: base64Data,
        directory,
        recursive: true,
      })
      if (plugins.Share && written?.uri) {
        await plugins.Share.share({
          title: safeName,
          url: written.uri,
        })
      }
      return 'capacitor'
    } catch {
      // Fall through to WebView data-URI / anchor strategy
    }
  }

  // 2. Android WebView without Capacitor Filesystem: Base64 data URI avoids blob: download blocks
  if (isAndroidWebViewEnvironment(capWindow)) {
    const base64Data = await blobToBase64(blob)
    const dataUrl = `data:${resolvedMime};base64,${base64Data}`
    triggerAnchorDownload(dataUrl, safeName)
    return 'data-uri'
  }

  // 3. Standard browser download using Blob object URL, with Base64 fallback
  try {
    const objectUrl = URL.createObjectURL(blob)
    triggerAnchorDownload(objectUrl, safeName)
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1500)
    return 'anchor'
  } catch {
    const base64Data = await blobToBase64(blob)
    const dataUrl = `data:${resolvedMime};base64,${base64Data}`
    triggerAnchorDownload(dataUrl, safeName)
    return 'data-uri'
  }
}

export async function downloadTextFile(
  content: string,
  fileName: string,
  mimeType = 'text/plain;charset=utf-8',
): Promise<DownloadStrategy> {
  const blob = new Blob([content], { type: mimeType })
  return downloadBlobFile(blob, fileName, mimeType)
}
