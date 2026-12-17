// What the rest of the mod reaches outside itself. A hook builds it with
// arrows that spell each `$` call where it is made (the engine's rule: `$`
// itself is never passed around), so the logic below takes `io`, not `$`.

import type { EngineInterface } from 'claude-code'

import type { JarvisPrefs, JarvisStatus, JarvisWidget } from '../types'

type E = EngineInterface

export type Io = {
  fetch: E['http']['fetch']
  stream: E['http']['stream']
  spawn: E['process']['spawn']
  run: E['process']['run']
  hookEnv: E['process']['hookEnv']
  now: E['clock']['now']
  after: E['clock']['after']
  every: E['clock']['every']
  play: E['audio']['play']
  speak: E['audio']['speak']
  exists: E['fs']['exists']
  readBytes: (path: string) => Promise<Uint8Array>
  remove: (path: string) => Promise<void>
  complete: (prompt: string, signal?: AbortSignal) => Promise<string | undefined>
  statusLine: (text: string | undefined) => void
  storeGet: (key: string) => Promise<unknown>
  storeSet: (key: string, value: JarvisPrefs) => Promise<void>
  promptDraft: () => Promise<string>
  promptAppend: (text: string) => Promise<void>
  promptSubmit: (text: string) => Promise<void>
  readStatus: () => Promise<JarvisStatus>
  updateStatus: (fn: (s: JarvisStatus) => JarvisStatus) => Promise<JarvisStatus>
  readPrefs: () => Promise<JarvisPrefs>
  updatePrefs: (fn: (p: JarvisPrefs) => JarvisPrefs) => Promise<JarvisPrefs>
  updateWidgets: (fn: (w: readonly JarvisWidget[]) => readonly JarvisWidget[]) => Promise<readonly JarvisWidget[]>
}
