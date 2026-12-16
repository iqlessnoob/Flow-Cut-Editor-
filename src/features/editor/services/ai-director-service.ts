import type {
  AnimateKeyframesOptions,
  ApplyCutTransitionOptions,
  ApplyEffectToClipsOptions,
  BatchAddCaptionsOptions,
  BatchArrangeMediaOptions,
  BeatSyncOverlaysOptions,
} from '../utils/ai-director-macros'

export type AiDirectorProvider = 'local' | 'gemini' | 'openai' | 'groq' | 'openrouter'

export interface AiDirectorSettings {
  provider: AiDirectorProvider
  localEndpoint: string
  localModel: string
  cloudBaseUrl: string
  cloudModel: string
  apiKey: string
}

export type AiDirectorCommand =
  | ({ action: 'batchArrangeMedia' } & BatchArrangeMediaOptions)
  | ({ action: 'applyEffectToClips' } & ApplyEffectToClipsOptions)
  | ({ action: 'batchAddCaptions' } & BatchAddCaptionsOptions)
  | ({ action: 'animateKeyframes' } & AnimateKeyframesOptions)
  | ({ action: 'applyCutTransition' } & ApplyCutTransitionOptions)
  | ({ action: 'beatSyncOverlays' } & BeatSyncOverlaysOptions)

const STORAGE_KEY = 'freecut.ai-director.settings.v1'
export const DEFAULT_AI_DIRECTOR_SETTINGS: AiDirectorSettings = {
  provider: 'local',
  localEndpoint: 'http://127.0.0.1:8080/v1/chat/completions',
  localModel: 'gemma-3-1b-it-Q4',
  cloudBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
  cloudModel: 'gemini-2.0-flash',
  apiKey: '',
}

declare global {
  interface Window {
    AndroidLLM?: {
      generate(systemPrompt: string, userPrompt: string): Promise<string> | string
    }
  }
}

export function getAiDirectorSettings(): AiDirectorSettings {
  try {
    const stored = localStorage.getItem(STORAGE_KEY)
    if (!stored) return DEFAULT_AI_DIRECTOR_SETTINGS
    const value: unknown = JSON.parse(stored)
    if (!value || typeof value !== 'object') return DEFAULT_AI_DIRECTOR_SETTINGS
    const candidate = value as Partial<AiDirectorSettings>
    const provider = ['local', 'gemini', 'openai', 'groq', 'openrouter'].includes(
      candidate.provider ?? '',
    )
      ? candidate.provider!
      : DEFAULT_AI_DIRECTOR_SETTINGS.provider
    return {
      provider,
      localEndpoint:
        typeof candidate.localEndpoint === 'string'
          ? candidate.localEndpoint
          : DEFAULT_AI_DIRECTOR_SETTINGS.localEndpoint,
      localModel:
        typeof candidate.localModel === 'string'
          ? candidate.localModel
          : DEFAULT_AI_DIRECTOR_SETTINGS.localModel,
      cloudBaseUrl:
        typeof candidate.cloudBaseUrl === 'string'
          ? candidate.cloudBaseUrl
          : DEFAULT_AI_DIRECTOR_SETTINGS.cloudBaseUrl,
      cloudModel:
        typeof candidate.cloudModel === 'string'
          ? candidate.cloudModel
          : DEFAULT_AI_DIRECTOR_SETTINGS.cloudModel,
      apiKey: typeof candidate.apiKey === 'string' ? candidate.apiKey : '',
    }
  } catch {
    return DEFAULT_AI_DIRECTOR_SETTINGS
  }
}

export function saveAiDirectorSettings(settings: AiDirectorSettings): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(settings))
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function hasAllowedKeys(
  value: Record<string, unknown>,
  requiredKeys: readonly string[],
  optionalKeys: readonly string[] = [],
): boolean {
  const allowed = new Set([...requiredKeys, ...optionalKeys])
  const keys = Object.keys(value)
  return (
    requiredKeys.every((key) => key in value) && keys.every((key) => allowed.has(key))
  )
}

function isFiniteInRange(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max
}

function isCaptionStyle(value: unknown): value is BatchAddCaptionsOptions['stylePreset'] {
  return value === 'clean' || value === 'bold' || value === 'cinematic'
}

function isKeyframeProperty(value: unknown): value is AnimateKeyframesOptions['property'] {
  return value === 'opacity' || value === 'scale' || value === 'x' || value === 'y'
}

function isKeyframeEasing(
  value: unknown,
): value is NonNullable<AnimateKeyframesOptions['easing']> {
  return (
    value === 'linear' ||
    value === 'ease-in' ||
    value === 'ease-out' ||
    value === 'ease-in-out'
  )
}

function isCutTransitionType(
  value: unknown,
): value is ApplyCutTransitionOptions['transitionType'] {
  return (
    value === 'crossfade' ||
    value === 'flash' ||
    value === 'zoom-punch' ||
    value === 'dissolve' ||
    value === 'wipe' ||
    value === 'slide'
  )
}

/**
 * Strips markdown code fences and extracts the first balanced `{...}` JSON object
 * from a model response so small local models like `gemma-3-1b-it-Q4` never fail
 * when they emit preamble or trailing commentary.
 */
export function extractFirstJsonObject(content: string): string {
  const withoutFences = content
    .replace(/```(?:json)?\s*/gi, '')
    .replace(/```/g, '')
    .trim()

  const start = withoutFences.indexOf('{')
  if (start === -1) {
    throw new Error('The model response must contain a JSON command object.')
  }

  let depth = 0
  let inString = false
  let escaped = false

  for (let i = start; i < withoutFences.length; i += 1) {
    const ch = withoutFences[i]!
    if (inString) {
      if (escaped) {
        escaped = false
      } else if (ch === '\\') {
        escaped = true
      } else if (ch === '"') {
        inString = false
      }
      continue
    }

    if (ch === '"') {
      inString = true
    } else if (ch === '{') {
      depth += 1
    } else if (ch === '}') {
      depth -= 1
      if (depth === 0) {
        return withoutFences.slice(start, i + 1)
      }
    }
  }

  throw new Error('The model response contained an incomplete JSON command object.')
}

export function parseAiDirectorCommand(content: string): AiDirectorCommand {
  const jsonText = extractFirstJsonObject(content)
  const parsed: unknown = JSON.parse(jsonText)
  if (!isRecord(parsed) || typeof parsed.action !== 'string') {
    throw new Error('The model response must be a JSON command object.')
  }

  if (parsed.action === 'batchArrangeMedia') {
    const required = ['action', 'clipDurationSec', 'transitionType', 'zoomEffect', 'shakeEffect']
    const optional = ['alternatingZoom']
    if (
      !hasAllowedKeys(parsed, required, optional) ||
      !isFiniteInRange(parsed.clipDurationSec, 0.1, 600) ||
      (parsed.transitionType !== 'none' && parsed.transitionType !== 'crossfade') ||
      typeof parsed.zoomEffect !== 'boolean' ||
      typeof parsed.shakeEffect !== 'boolean' ||
      (parsed.alternatingZoom !== undefined && typeof parsed.alternatingZoom !== 'boolean')
    ) {
      throw new Error('Invalid batchArrangeMedia command.')
    }
    return {
      action: 'batchArrangeMedia',
      clipDurationSec: parsed.clipDurationSec,
      transitionType: parsed.transitionType,
      zoomEffect: parsed.zoomEffect,
      shakeEffect: parsed.shakeEffect,
      ...(parsed.alternatingZoom !== undefined && { alternatingZoom: parsed.alternatingZoom }),
    }
  }

  if (parsed.action === 'applyEffectToClips') {
    const required = ['action', 'clipIds', 'zoomIntensity', 'shakeIntensity']
    const optional = ['alternatingZoom']
    const clipIds = Array.isArray(parsed.clipIds)
      ? parsed.clipIds.filter((id): id is string => typeof id === 'string' && id.length > 0)
      : []
    if (
      !hasAllowedKeys(parsed, required, optional) ||
      !Array.isArray(parsed.clipIds) ||
      parsed.clipIds.length === 0 ||
      parsed.clipIds.length > 200 ||
      clipIds.length !== parsed.clipIds.length ||
      !isFiniteInRange(parsed.zoomIntensity, 0, 1) ||
      !isFiniteInRange(parsed.shakeIntensity, 0, 1) ||
      (parsed.alternatingZoom !== undefined && typeof parsed.alternatingZoom !== 'boolean')
    ) {
      throw new Error('Invalid applyEffectToClips command.')
    }
    return {
      action: 'applyEffectToClips',
      clipIds,
      zoomIntensity: parsed.zoomIntensity,
      shakeIntensity: parsed.shakeIntensity,
      ...(parsed.alternatingZoom !== undefined && { alternatingZoom: parsed.alternatingZoom }),
    }
  }

  if (parsed.action === 'batchAddCaptions') {
    const required = ['action', 'lines', 'stylePreset']
    const lines = Array.isArray(parsed.lines)
      ? parsed.lines.filter(
          (line): line is string => typeof line === 'string' && line.trim().length > 0,
        )
      : []
    if (
      !hasAllowedKeys(parsed, required) ||
      !Array.isArray(parsed.lines) ||
      parsed.lines.length < 1 ||
      parsed.lines.length > 100 ||
      lines.length !== parsed.lines.length ||
      !isCaptionStyle(parsed.stylePreset)
    ) {
      throw new Error('Invalid batchAddCaptions command.')
    }
    return {
      action: 'batchAddCaptions',
      lines,
      stylePreset: parsed.stylePreset,
    }
  }

  if (parsed.action === 'animateKeyframes') {
    const required = ['action', 'target', 'property', 'startSec', 'endSec', 'from', 'to']
    const optional = ['easing']
    const validTarget =
      parsed.target === 'overlay' ||
      parsed.target === 'selected' ||
      (typeof parsed.target === 'number' &&
        Number.isInteger(parsed.target) &&
        parsed.target >= 0 &&
        parsed.target <= 500)
    if (
      !hasAllowedKeys(parsed, required, optional) ||
      !validTarget ||
      !isKeyframeProperty(parsed.property) ||
      !isFiniteInRange(parsed.startSec, 0, 36_000) ||
      !isFiniteInRange(parsed.endSec, 0, 36_000) ||
      parsed.endSec < parsed.startSec ||
      !isFiniteInRange(parsed.from, -10_000, 10_000) ||
      !isFiniteInRange(parsed.to, -10_000, 10_000) ||
      (parsed.easing !== undefined && !isKeyframeEasing(parsed.easing))
    ) {
      throw new Error('Invalid animateKeyframes command.')
    }
    return {
      action: 'animateKeyframes',
      target: parsed.target as AnimateKeyframesOptions['target'],
      property: parsed.property,
      startSec: parsed.startSec,
      endSec: parsed.endSec,
      from: parsed.from,
      to: parsed.to,
      ...(parsed.easing !== undefined && { easing: parsed.easing }),
    }
  }

  if (parsed.action === 'applyCutTransition') {
    const required = ['action', 'transitionType']
    const optional = ['durationSec']
    if (
      !hasAllowedKeys(parsed, required, optional) ||
      !isCutTransitionType(parsed.transitionType) ||
      (parsed.durationSec !== undefined && !isFiniteInRange(parsed.durationSec, 0.05, 5))
    ) {
      throw new Error('Invalid applyCutTransition command.')
    }
    return {
      action: 'applyCutTransition',
      transitionType: parsed.transitionType,
      ...(parsed.durationSec !== undefined && { durationSec: parsed.durationSec }),
    }
  }

  if (parsed.action === 'beatSyncOverlays') {
    const required = ['action']
    const optional = ['sensitivity', 'minIntervalSec', 'overlayDurationSec']
    if (
      !hasAllowedKeys(parsed, required, optional) ||
      (parsed.sensitivity !== undefined && !isFiniteInRange(parsed.sensitivity, 0, 1)) ||
      (parsed.minIntervalSec !== undefined && !isFiniteInRange(parsed.minIntervalSec, 0.15, 10)) ||
      (parsed.overlayDurationSec !== undefined &&
        !isFiniteInRange(parsed.overlayDurationSec, 0.1, 10))
    ) {
      throw new Error('Invalid beatSyncOverlays command.')
    }
    return {
      action: 'beatSyncOverlays',
      ...(parsed.sensitivity !== undefined && { sensitivity: parsed.sensitivity }),
      ...(parsed.minIntervalSec !== undefined && { minIntervalSec: parsed.minIntervalSec }),
      ...(parsed.overlayDurationSec !== undefined && {
        overlayDurationSec: parsed.overlayDurationSec,
      }),
    }
  }

  throw new Error(`Unsupported AI Director action: ${parsed.action}`)
}

async function requestOpenAiCompatible(
  endpoint: string,
  model: string,
  apiKey: string,
  systemPrompt: string,
  userPrompt: string,
): Promise<string> {
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
    },
    body: JSON.stringify({
      model,
      temperature: 0,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
    }),
  })
  if (!response.ok) throw new Error(`LLM request failed (${response.status}).`)
  const payload: unknown = await response.json()
  if (
    !isRecord(payload) ||
    !Array.isArray(payload.choices) ||
    !isRecord(payload.choices[0]) ||
    !isRecord(payload.choices[0].message) ||
    typeof payload.choices[0].message.content !== 'string'
  ) {
    throw new Error('The LLM response did not contain a chat completion.')
  }
  return payload.choices[0].message.content
}

async function requestGemini(
  settings: AiDirectorSettings,
  systemPrompt: string,
  userPrompt: string,
): Promise<string> {
  const baseUrl = settings.cloudBaseUrl.replace(/\/+$/, '')
  const endpoint = `${baseUrl}/models/${encodeURIComponent(settings.cloudModel)}:generateContent?key=${encodeURIComponent(settings.apiKey)}`
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
      generationConfig: { temperature: 0, responseMimeType: 'application/json' },
    }),
  })
  if (!response.ok) throw new Error(`Gemini request failed (${response.status}).`)
  const payload: unknown = await response.json()
  if (
    !isRecord(payload) ||
    !Array.isArray(payload.candidates) ||
    !isRecord(payload.candidates[0]) ||
    !isRecord(payload.candidates[0].content) ||
    !Array.isArray(payload.candidates[0].content.parts) ||
    !isRecord(payload.candidates[0].content.parts[0]) ||
    typeof payload.candidates[0].content.parts[0].text !== 'string'
  ) {
    throw new Error('Gemini did not return a command.')
  }
  return payload.candidates[0].content.parts[0].text
}

export async function requestAiDirectorCommand(
  settings: AiDirectorSettings,
  systemPrompt: string,
  userPrompt: string,
): Promise<AiDirectorCommand> {
  if (settings.provider === 'local') {
    const androidBridge = typeof window !== 'undefined' ? window.AndroidLLM : undefined
    const content = androidBridge
      ? await androidBridge.generate(systemPrompt, userPrompt)
      : await requestOpenAiCompatible(
          settings.localEndpoint,
          settings.localModel,
          '',
          systemPrompt,
          userPrompt,
        )
    return parseAiDirectorCommand(content)
  }
  if (!settings.apiKey.trim()) throw new Error('Add an API key in AI Director settings first.')
  const cloudBaseUrl = settings.cloudBaseUrl.replace(/\/+$/, '')
  const cloudEndpoint = cloudBaseUrl.endsWith('/chat/completions')
    ? cloudBaseUrl
    : `${cloudBaseUrl}/chat/completions`
  const content =
    settings.provider === 'gemini'
      ? await requestGemini(settings, systemPrompt, userPrompt)
      : await requestOpenAiCompatible(
          cloudEndpoint,
          settings.cloudModel,
          settings.apiKey,
          systemPrompt,
          userPrompt,
        )
  return parseAiDirectorCommand(content)
}
