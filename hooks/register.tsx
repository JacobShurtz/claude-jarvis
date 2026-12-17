import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import { activityOf } from './activity'
import { fromBase64 } from './audio'
import { Controller, jarvisNoun } from './core'
import { Band, Hud } from './hud'
import { settingsOf } from './settings'
import { isSpoken, voiceInstruction } from './spoken'
import type { JarvisPrefs, JarvisStatus, JarvisWidget } from '../types'
import { HUD } from './state'

// The HUD's values; a change redraws it. Change a `shape` tag when its value's
// fields change, so a value an earlier version stored is declined.
const statusAtom = atom({ plugin: 'jarvis-voice', key: 'status' } as const, { phase: 'idle' } as JarvisStatus, {
  shape: 'status-1',
})
const widgetsAtom = atom({ plugin: 'jarvis-voice', key: 'widgets' } as const, [] as readonly JarvisWidget[], {
  shape: 'widgets-1',
})
const prefsAtom = atom({ plugin: 'jarvis-voice', key: 'prefs' } as const, { voiceOn: true, afterTranscribe: 'send' } as JarvisPrefs, {
  shape: 'prefs-1',
})

const HELP = [
  'JARVIS',
  '  /jarvis               open the HUD',
  '  /listen               push-to-talk (again to stop); also Ctrl+X V, or T in the HUD',
  '  /jarvis stop          stop listening and speaking',
  '  /jarvis say <text>    say something',
  '  /jarvis voice on|off  spoken replies',
  '  /jarvis send|review   what happens after you talk',
].join('\n')

export const register: Register = (on, options) => {
  const c = new Controller(settingsOf(options))

  // `$.jarvis` for other mods: say, listen, stop, status, widget, unwidget.
  // Each is also an event (`jarvis.say`, ...) other mods can hook.
  on('engine.create', async ($, e, next) => {
    const beneath = await next(e)
    return { ...beneath, jarvis: jarvisNoun(c) }
  })

  on('session.start', async ($, e, next) => {
    const started = await next(e)
    c.attach({
      fetch: (url, init) => $.http.fetch(url, init),
      stream: (url, init, opts) => $.http.stream(url, init, opts),
      spawn: request => $.process.spawn(request),
      run: (argv, init) => $.process.run(argv, init),
      hookEnv: () => $.process.hookEnv(),
      now: () => $.clock.now(),
      after: (ms, fn) => $.clock.after(ms, fn),
      every: (ms, fn) => $.clock.every(ms, fn),
      play: (clip, opts) => $.audio.play(clip, opts),
      speak: (text, opts) => $.audio.speak(text, opts),
      exists: path => $.fs.exists(path),
      readBytes: async path => fromBase64((await $.fs.read(path, { as: 'bytes' })).base64),
      remove: async path => {
        await $.fs.remove(path)
      },
      complete: async (prompt, signal) => {
        const r = await $.model.complete({ model: 'haiku', prompt }, { signal })
        return r.isAnswered ? r.text : undefined
      },
      statusLine: text => $.ui.status(text),
      storeGet: key => $.store.get(key),
      storeSet: async (key, value) => {
        await $.store.set(key, value)
      },
      promptDraft: async () => (await $.prompt.read()).text,
      promptAppend: async text => {
        await $.prompt.fill({ text, mode: 'append' })
      },
      promptSubmit: async text => {
        await $.prompt.submit({ text, asUser: true })
      },
      readStatus: () => read($, statusAtom),
      updateStatus: fn => update($, statusAtom, fn),
      readPrefs: () => read($, prefsAtom),
      updatePrefs: fn => update($, prefsAtom, fn),
      updateWidgets: fn => update($, widgetsAtom, fn),
    })
    await c.loadPrefs().catch(() => undefined)
    await $.command.register({
      name: 'jarvis',
      description: 'JARVIS: open the HUD, or stop | say <text> | voice on|off | send|review',
    })
    await $.command.register({ name: 'listen', description: 'JARVIS push-to-talk: speak, and your words become the prompt' })
    if (c.settings.openHudOnStart) void $.ui.open({ id: HUD, title: 'JARVIS' }).catch(() => undefined)
    return started
  })

  on('command.run', { command: 'listen' }, async () => {
    if (c.isListening) {
      c.stop()
      return { text: 'Stopped listening.' }
    }
    void c.listen().catch(() => undefined)
    return { text: 'Listening… (run /listen again, or press Stop, when done)' }
  })

  on('command.run', { command: 'jarvis' }, async ($, e) => {
    const [verb = '', ...rest] = e.args.trim().split(/\s+/)
    const arg = rest.join(' ')
    switch (verb.toLowerCase()) {
      case '':
      case 'hud':
        await $.ui.open({ id: HUD, title: 'JARVIS' })
        return { text: 'JARVIS online.' }
      case 'stop':
        return { text: c.stop() ? 'Stopped.' : 'Nothing to stop.' }
      case 'say':
        if (!arg) return { text: 'Usage: /jarvis say <text>' }
        void c.say(arg, true).catch(() => undefined)
        return { text: `Saying: ${arg}` }
      case 'voice':
        await c.setPrefs({ voiceOn: arg !== 'off' })
        return { text: `Voice ${arg === 'off' ? 'off' : 'on'}.` }
      case 'send':
        await c.setPrefs({ afterTranscribe: 'send' })
        return { text: 'What you say is sent at once.' }
      case 'review':
        await c.setPrefs({ afterTranscribe: 'review' })
        return { text: 'What you say goes to the prompt box for review.' }
      default:
        return { text: HELP }
    }
  })

  // Ctrl+X V: push-to-talk from the prompt.
  on('ui.key', ($, e, next) => {
    if (e.key !== 'ctrl+x v' || !c.isReady) return next(e)
    void c.listen().catch(() => undefined)
    return {}
  })

  // How to answer a spoken (🎙) prompt: short and conversational. The text
  // never changes in a session, so the prompt cache holds.
  on('prompt.compose', async ($, e, next) => {
    const composed = await next(e)
    return {
      ...composed,
      sections: [...composed.sections, { id: 'jarvis-voice:voice', text: voiceInstruction(c.settings), scope: 'session' as const }],
    }
  })

  // A prompt you type cuts JARVIS off mid-sentence.
  on('prompt.submit', async ($, e, next) => {
    if (e.origin.kind === 'composer') c.stopSpeaking()
    return next(e)
  }).catch(($, e, next) => next(e))

  // A turn that answers a spoken prompt is spoken when it ends.
  on('turn.start', async ($, e, next) => {
    if (e.agentId === undefined && isSpoken(e.text)) {
      c.voiceTurnId = e.turnId
      if (c.isReady) void c.set({ phase: 'thinking' }).catch(() => undefined)
    }
    return next(e)
  })

  // The HUD's "Now:" line. Tool calls are never spoken.
  on('tool.call', async ($, e, next) => {
    if (c.isReady) void c.set({ activity: activityOf(e.tool, e as unknown as Record<string, unknown>) }).catch(() => undefined)
    return next(e)
  }).catch(($, e, next) => next(e))

  // The end of a main-loop turn: speak the answer if it answered your voice.
  on('turn.complete', async ($, e, next) => {
    const result = await next(e)
    if (e.agentId !== undefined || !c.isReady) return result
    const isVoice = e.turnId === c.voiceTurnId
    if (isVoice) c.voiceTurnId = undefined
    const now = await c.status().catch(() => undefined)
    await c
      .set({ activity: undefined, ...(now?.phase === 'thinking' ? { phase: 'idle' as const } : {}) })
      .catch(() => undefined)
    if (e.reason === 'answer' && e.answer.trim() !== '' && (isVoice || c.settings.speakTypedTurns)) {
      // Through `$.jarvis`, so other mods can hook what JARVIS says.
      void $.jarvis.say({ text: e.answer }).catch(() => c.say(e.answer).catch(() => undefined))
    }
    return result
  })

  on('ui.render', { component: 'Pane', requestId: HUD }, async ($, e) => {
    const [status, prefs, widgets] = [await read($, statusAtom), await read($, prefsAtom), await read($, widgetsAtom)]
    return Hud($.ui.resolve(e), {
      status,
      prefs,
      widgets,
      onTalk: () => c.talkPressed(status.phase),
      onVoice: () => void c.setPrefs({ voiceOn: !prefs.voiceOn }).catch(() => undefined),
      onAfter: () =>
        void c.setPrefs({ afterTranscribe: prefs.afterTranscribe === 'send' ? 'review' : 'send' }).catch(() => undefined),
    })
  })

  // The row above the prompt, only while the HUD isn't on screen.
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)
    const panes = await $.ui.panes().catch(() => [])
    if (panes.some(p => p.id === HUD && p.isShown)) return next(e)
    const status = await read($, statusAtom)
    return Band(
      $.ui.resolve(e),
      status,
      () => c.talkPressed(status.phase),
      () => void $.ui.open({ id: HUD, title: 'JARVIS' }).catch(() => undefined),
    )
  })

  on('session.end', async ($, e, next) => {
    c.stop()
    return next(e)
  })
}
