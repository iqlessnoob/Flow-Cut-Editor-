import { describe, expect, it } from 'vite-plus/test'
import { extractFirstJsonObject, parseAiDirectorCommand } from './ai-director-service'

describe('extractFirstJsonObject & parseAiDirectorCommand', () => {
  it('accepts a valid deterministic arrange command with optional alternatingZoom', () => {
    expect(
      parseAiDirectorCommand(
        '{"action":"batchArrangeMedia","clipDurationSec":4,"transitionType":"crossfade","zoomEffect":true,"shakeEffect":false,"alternatingZoom":true}',
      ),
    ).toEqual({
      action: 'batchArrangeMedia',
      clipDurationSec: 4,
      transitionType: 'crossfade',
      zoomEffect: true,
      shakeEffect: false,
      alternatingZoom: true,
    })
  })

  it('strips markdown code fences and preamble text from gemma-3-1b-it-Q4 output', () => {
    const noisyOutput = [
      'Sure! Here is the timeline edit command:',
      '```json',
      '{"action":"animateKeyframes","target":"overlay","property":"opacity","startSec":48,"endSec":50,"from":0,"to":100}',
      '```',
      'Hope that helps with your fade!',
    ].join('\n')

    expect(extractFirstJsonObject(noisyOutput)).toBe(
      '{"action":"animateKeyframes","target":"overlay","property":"opacity","startSec":48,"endSec":50,"from":0,"to":100}',
    )
    expect(parseAiDirectorCommand(noisyOutput)).toEqual({
      action: 'animateKeyframes',
      target: 'overlay',
      property: 'opacity',
      startSec: 48,
      endSec: 50,
      from: 0,
      to: 100,
    })
  })

  it('accepts applyCutTransition and beatSyncOverlays commands', () => {
    expect(
      parseAiDirectorCommand(
        '```json\n{"action":"applyCutTransition","transitionType":"zoom-punch","durationSec":0.25}\n```',
      ),
    ).toEqual({
      action: 'applyCutTransition',
      transitionType: 'zoom-punch',
      durationSec: 0.25,
    })

    expect(
      parseAiDirectorCommand(
        'Output: {"action":"beatSyncOverlays","sensitivity":0.7,"minIntervalSec":0.4}',
      ),
    ).toEqual({
      action: 'beatSyncOverlays',
      sensitivity: 0.7,
      minIntervalSec: 0.4,
    })
  })

  it('rejects incomplete commands, extra unknown keys, and invalid clip references', () => {
    expect(() => parseAiDirectorCommand('```json\n{"action":"batchAddCaptions"}\n```')).toThrow()
    expect(() =>
      parseAiDirectorCommand(
        '{"action":"batchArrangeMedia","clipDurationSec":4,"transitionType":"none","zoomEffect":false,"shakeEffect":false,"deleteAll":true}',
      ),
    ).toThrow('Invalid batchArrangeMedia command.')
    expect(() =>
      parseAiDirectorCommand(
        '{"action":"applyEffectToClips","clipIds":[4],"zoomIntensity":0.5,"shakeIntensity":0}',
      ),
    ).toThrow('Invalid applyEffectToClips command.')
    expect(() =>
      parseAiDirectorCommand(
        '{"action":"animateKeyframes","target":"overlay","property":"opacity","startSec":50,"endSec":48,"from":0,"to":100}',
      ),
    ).toThrow('Invalid animateKeyframes command.')
  })

  it('accepts caption lines only from the supported style presets', () => {
    expect(
      parseAiDirectorCommand(
        '{"action":"batchAddCaptions","lines":["First line","Second line"],"stylePreset":"bold"}',
      ),
    ).toMatchObject({ action: 'batchAddCaptions', lines: ['First line', 'Second line'] })
    expect(() =>
      parseAiDirectorCommand(
        '{"action":"batchAddCaptions","lines":["Line"],"stylePreset":"custom"}',
      ),
    ).toThrow('Invalid batchAddCaptions command.')
  })
})
