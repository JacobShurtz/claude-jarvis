import type { CommandRunInput } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'

import { toBase64 } from '../hooks/audio'

const HUD_PANE = {
  plugin: 'jarvis-voice',
  component: 'Pane',
  requestId: 'jarvis-hud',
  props: { title: 'JARVIS', isFocused: false, bodyColumns: 40, placement: 'dock', scroll: { offset: 0, bodyRows: 20 }, view: {} },
} as const

// /listen as the person types it.
const LISTEN = { command: 'listen', args: '' } as unknown as CommandRunInput

const OPTIONS = { elevenlabsApiKey: 'test-key', chimes: false, openHudOnStart: false }

// One second of quiet-ish PCM: enough to count as a recording.
const PCM = toBase64(new Uint8Array(32000).map((_, i) => (i % 7) * 3))

test('talk → transcribed → sent as a voice prompt → answer spoken', { options: OPTIONS }, async ($, on) => {
  const clock = mock.clock(on)
  mock.store(on)
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('ui.status', () => ({ value: undefined }))

  // The recorder: sox runs and ends; its file holds the PCM.
  const argvs: string[][] = []
  on('process.hookEnv', () => ({ value: { CLAUDE_PLUGIN_DATA: '/data' } }))
  on('process.spawn', async function* (_, e) {
    argvs.push([...e.argv])
    return { value: { code: 0, signal: null } }
  })
  on('process.run', () => ({ value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
  on('fs.exists', () => ({ value: true }))
  on('fs.read', () => ({ value: { base64: PCM } }))
  on('fs.remove', () => ({ value: undefined }))

  // ElevenLabs: speech-to-text answers JSON; the voice answers "audio".
  const requests: { url: string; body: unknown }[] = []
  on('http.fetch', (_, e) => {
    requests.push({ url: e.url, body: e.init?.body })
    return e.url.includes('speech-to-text')
      ? { value: { status: 200, ok: true, headers: {}, text: '{"text":"Are the tests passing?"}' } }
      : { value: { status: 200, ok: true, headers: {}, text: 'PCMPCMPCMPCM' } }
  })
  const played: string[] = []
  on('audio.play', (_, e) => {
    played.push('base64' in e.clip && e.clip.base64 ? e.clip.mime ?? '' : 'asset')
    return { value: undefined }
  })

  // The session beneath: what was submitted, and the turn it starts.
  const submitted: { text: string; context?: readonly string[] }[] = []
  on('prompt.submit', (_, e) => {
    submitted.push({ text: e.text, context: e.context })
    return { text: e.text }
  })
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('turn.complete', (_, e) => ({ text: e.answer }))

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  await $.command.run(LISTEN)
  await clock.settle()
  expect(argvs[0]?.[0]).toBe('sox')
  expect(requests[0]?.url).toBe('https://api.elevenlabs.io/v1/speech-to-text')

  // It was sent as the person's words, marked as spoken.
  expect(submitted[0]?.text).toBe('🎙 Are the tests passing?')

  // The turn it started ends with an answer: JARVIS speaks it.
  await $.turn.start({ text: '🎙 Are the tests passing?', turnId: 't1' })
  await $.turn.complete({
    turnId: 't1',
    answer: 'All **42** tests pass, sir. I ran `npm test` in `src/app`.',
    reason: 'answer',
    isAborted: false,
    durationMs: 1200,
  })
  await clock.settle()

  const tts = requests.filter(r => r.url.includes('/text-to-speech/'))
  expect(tts.length >= 1).toBe(true)
  expect(tts[0]?.url).toContain('/stream?output_format=pcm_22050')
  const spoken = tts.map(r => JSON.parse(String(r.body)).text).join(' ')
  expect(spoken).toContain('All 42 tests pass, sir.')
  expect(spoken).not.toContain('`')
  expect(played.includes('audio/wav')).toBe(true)
  const hud = await $.ui.mount({ ...HUD_PANE, surface: 'desktop' })
  expect(await hud.find({ type: 'Text', text: /Are the tests passing/ })).toBeDefined()
  expect(await hud.find({ type: 'Text', text: /All 42 tests pass/ })).toBeDefined()
  await hud.unmount()
})

test('a typed prompt is not spoken, and the HUD shows Talk', { options: OPTIONS }, async ($, on) => {
  mock.clock(on)
  mock.store(on)
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('ui.status', () => ({ value: undefined }))
  const urls: string[] = []
  on('http.fetch', (_, e) => {
    urls.push(e.url)
    return { value: { status: 200, ok: true, headers: {}, text: '' } }
  })
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('turn.complete', (_, e) => ({ text: e.answer }))

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.turn.start({ text: 'typed', turnId: 't2' })
  await $.turn.complete({ turnId: 't2', answer: 'Done.', reason: 'answer', isAborted: false, durationMs: 5 })
  expect(urls.length).toBe(0)

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...HUD_PANE, surface })
    expect(await ui.find({ type: 'Button', key: 'talk' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /Ready/ })).toBeDefined()
    await ui.unmount()
  }
})

test('the system prompt explains spoken prompts', { options: OPTIONS }, async ($, on) => {
  on('prompt.compose', () => ({ sections: [{ id: 'intro', text: 'You are Claude Code.', scope: 'shared' as const }] }))
  const { sections } = await $.prompt.compose({
    model: 'claude-test',
    promptModel: 'claude-test',
    surfaces: ['terminal'],
    tools: [],
    outputStyle: { name: 'default', isKeepingCodingInstructions: true },
    traits: [],
  })
  const voice = sections.find(s => s.id === 'jarvis-voice:voice')
  expect(voice?.scope).toBe('session')
  expect(voice?.text).toContain('begins with 🎙')
  expect(sections[0]?.id).toBe('intro')
})

test('no API key: Talk explains what to do', { options: { chimes: false, openHudOnStart: false } }, async ($, on) => {
  const clock = mock.clock(on)
  mock.store(on)
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('ui.status', () => ({ value: undefined }))
  on('audio.play', () => ({ value: undefined }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run(LISTEN)
  await clock.settle()
  const hud = await $.ui.mount({ ...HUD_PANE, surface: 'terminal' })
  expect(await hud.find({ type: 'Text', text: /ElevenLabs API key first/ })).toBeDefined()
  await hud.unmount()
})
