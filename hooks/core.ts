// The controller: one per loaded module. The HUD, the shortcut, /listen and
// `$.jarvis` all drive these methods, through the `io` a hook hands it.

import type { Jarvis, JarvisListenResult, JarvisPrefs, JarvisSayResult, JarvisStatus, JarvisWidget } from '../types'
import { pcmSeconds } from './audio'
import type { Io } from './io'
import { messageOf, startRecording, type Recording } from './mic'
import { transcribe } from './scribe'
import type { Settings } from './settings'
import { Speaker } from './speak'
import { spokenFrom, VOICE_MARK } from './spoken'

const PREFS_KEY = 'prefs'

export class Controller {
  settings: Settings
  private io?: Io
  private mic?: Recording
  private readonly speaker = new Speaker(message => void this.fail(message).catch(() => undefined))
  private errorTimer?: { cancel: () => void }

  /** The turn answering a spoken prompt. */
  voiceTurnId?: string

  constructor(settings: Settings) {
    this.settings = settings
  }

  attach(io: Io) {
    this.io = io
  }

  get isReady() {
    return this.io !== undefined
  }

  private get x(): Io {
    if (!this.io) throw new Error('JARVIS is not ready yet: no session has started.')
    return this.io
  }

  get isListening() {
    return this.mic !== undefined
  }

  get isSpeaking() {
    return this.speaker.isSpeaking
  }

  // ---- state ------------------------------------------------------------

  status(): Promise<JarvisStatus> {
    return this.x.readStatus()
  }

  async set(patch: Partial<JarvisStatus>) {
    const next = await this.x.updateStatus(s => ({ ...s, ...patch }))
    this.x.statusLine(statusLine(next))
  }

  async fail(message: string): Promise<JarvisListenResult> {
    const io = this.x
    await this.set({ phase: 'error', message })
    if (this.settings.chimes) void io.play({ asset: 'sounds/error.wav' }).catch(() => undefined)
    this.errorTimer?.cancel()
    this.errorTimer = io.after(8000, () => {
      void io
        .updateStatus(s => (s.phase === 'error' && s.message === message ? { ...s, phase: 'idle', message: undefined } : s))
        .then(s => io.statusLine(statusLine(s)))
        .catch(() => undefined)
    })
    return { kind: 'failed', error: message }
  }

  async loadPrefs() {
    const saved = (await this.x.storeGet(PREFS_KEY).catch(() => undefined)) as Partial<JarvisPrefs> | undefined
    await this.x.updatePrefs(() => ({
      voiceOn: saved?.voiceOn ?? true,
      afterTranscribe: saved?.afterTranscribe ?? this.settings.afterTranscribe,
    }))
  }

  async setPrefs(patch: Partial<JarvisPrefs>) {
    const next = await this.x.updatePrefs(p => ({ ...p, ...patch }))
    await this.x.storeSet(PREFS_KEY, next)
    if (!next.voiceOn) this.speaker.stop()
  }

  // ---- listening --------------------------------------------------------

  /** Talk pressed: start listening; pressed again while listening, stop. */
  async listen(): Promise<JarvisListenResult> {
    if (this.mic) {
      this.mic.stop()
      return { kind: 'stopped' }
    }
    const io = this.x
    const s = this.settings
    this.speaker.stop() // barge-in: talking over JARVIS cuts it off
    if (!s.apiKey) return this.fail('Add your ElevenLabs API key first: /plugin configure jarvis-voice@claude-jarvis')

    const mic = startRecording(io, s)
    this.mic = mic
    if (s.chimes) void io.play({ asset: 'sounds/listen.wav' }).catch(() => undefined)
    await this.set({ phase: 'listening', seconds: 0, message: undefined })
    const startedAt = await io.now()
    const tick = io.every(1000, () => {
      void io
        .now()
        .then(now => (this.mic === mic ? this.set({ seconds: Math.round((now - startedAt) / 1000) }) : undefined))
        .catch(() => undefined)
    })

    let pcm: Uint8Array
    try {
      pcm = await mic.done
    } catch (err) {
      return this.fail(messageOf(err))
    } finally {
      tick.cancel()
      this.mic = undefined
    }
    if (s.chimes) void io.play({ asset: 'sounds/done.wav' }).catch(() => undefined)
    if (pcmSeconds(pcm.length) < 0.3) return this.fail(`I didn't catch that, ${s.honorific}.`)

    await this.set({ phase: 'transcribing', seconds: undefined })
    let text: string
    try {
      text = await transcribe(io, pcm, s)
    } catch (err) {
      return this.fail(messageOf(err))
    }
    if (!text) return this.fail(`I didn't catch that, ${s.honorific}.`)

    await this.set({ phase: 'idle', heard: text })
    await this.deliver(text)
    return { kind: 'heard', text }
  }

  private async deliver(text: string) {
    const io = this.x
    const prefs = await io.readPrefs()
    if (prefs.afterTranscribe === 'review') {
      // The mark goes in the draft, so the reply is spoken once it's sent.
      const draft = (await io.promptDraft()).trim()
      await io.promptAppend(draft ? ` ${text}` : `${VOICE_MARK} ${text}`)
      return
    }
    await this.set({ phase: 'thinking' })
    await io.promptSubmit(`${VOICE_MARK} ${text}`).catch(err => this.fail(`Couldn't send that: ${messageOf(err)}`))
  }

  // ---- speaking ---------------------------------------------------------

  async say(text: string, isRaw = false): Promise<JarvisSayResult> {
    const io = this.x
    const s = this.settings
    if (!(await io.readPrefs()).voiceOn) return { isSpoken: false, reason: 'voice is off' }
    if (this.mic) return { isSpoken: false, reason: 'listening' }
    const words = isRaw ? text.trim() : await spokenFrom(io, text, s)
    if (!words) return { isSpoken: false, reason: 'nothing to say' }
    await this.set({ phase: 'speaking', said: words })
    const outcome = await this.speaker.speak(io, s, words)
    if ((await io.readStatus()).phase === 'speaking') await this.set({ phase: 'idle' })
    return outcome
  }

  /** Stops listening (keeping what was heard) and speaking. */
  stop(): boolean {
    const was = this.isListening || this.isSpeaking
    this.mic?.stop()
    this.speaker.stop()
    return was
  }

  stopSpeaking() {
    this.speaker.stop()
  }

  /** The HUD's main button. */
  talkPressed(phase: JarvisStatus['phase']) {
    if (phase === 'speaking') this.stopSpeaking()
    else void this.listen().catch(() => undefined)
  }

  // ---- HUD widgets ------------------------------------------------------

  async widget(w: JarvisWidget) {
    await this.x.updateWidgets(list =>
      [...list.filter(x => x.id !== w.id), { ...w, rows: [...w.rows] }].sort(
        (a, b) => (a.order ?? 100) - (b.order ?? 100),
      ),
    )
  }

  async unwidget(id: string): Promise<boolean> {
    let isRemoved = false
    await this.x.updateWidgets(list => {
      isRemoved = list.some(x => x.id === id)
      return list.filter(x => x.id !== id)
    })
    return isRemoved
  }
}

/** `$.jarvis`, as other mods reach it. */
export function jarvisNoun(c: Controller): Jarvis {
  return {
    say: async e => c.say(e.text, e.raw === true),
    listen: async () => c.listen(),
    stop: async () => ({ isStopped: c.stop() }),
    status: async () => c.status(),
    widget: async e => {
      await c.widget(e)
      return { isShown: true }
    },
    unwidget: async e => ({ isRemoved: await c.unwidget(e.id) }),
  }
}

export function statusLine(s: JarvisStatus): string | undefined {
  switch (s.phase) {
    case 'listening':
      return `JARVIS ● listening ${clock(s.seconds ?? 0)}`
    case 'transcribing':
      return 'JARVIS · transcribing'
    case 'thinking':
      return 'JARVIS · on it'
    case 'speaking':
      return 'JARVIS · speaking'
    case 'error':
      return 'JARVIS · trouble (see HUD)'
    default:
      return undefined
  }
}

export const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
