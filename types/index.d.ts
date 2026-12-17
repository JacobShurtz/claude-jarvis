// The jarvis-voice mod's contract: the state its HUD draws, and the `$.jarvis`
// noun other mods call (and hook, as `jarvis.say`, `jarvis.listen`, ...).

/** What JARVIS is doing now. */
export type JarvisPhase = 'idle' | 'listening' | 'transcribing' | 'thinking' | 'speaking' | 'error'

/** Everything the HUD shows about the conversation. */
export type JarvisStatus = {
  phase: JarvisPhase
  /** Seconds recorded so far, while listening. */
  seconds?: number
  /** The error to show, in phase `error`. */
  message?: string
  /** What JARVIS last heard you say. */
  heard?: string
  /** What JARVIS last said. */
  said?: string
  /** The step Claude is on now ("Reading auth.ts"). */
  activity?: string
}

/** A block another mod puts on the HUD: a title and plain-text rows. */
export type JarvisWidget = {
  /** Unique per widget; a second `widget` call with the same id replaces it. */
  id: string
  title: string
  rows: readonly string[]
  /** Lower draws higher; 100 when left out. */
  order?: number
}

/** Toggles the person sets on the HUD; kept across sessions. */
export type JarvisPrefs = {
  voiceOn: boolean
  afterTranscribe: 'send' | 'review'
}

export type JarvisSayArgs = {
  /** What to say. Markdown, code and paths are cleaned out unless `raw`. */
  text: string
  /** Speak `text` as given: no cleanup, no shortening. */
  raw?: boolean
}

export type JarvisSayResult = { isSpoken: boolean; reason?: string }

export type JarvisListenResult =
  | { kind: 'heard'; text: string }
  | { kind: 'stopped' }
  | { kind: 'failed'; error: string }

export type JarvisEmptyArgs = { reason?: string }

export type JarvisWidgetRemoveArgs = { id: string }

/** `$.jarvis`: what other mods reach. Each method is also an event to hook. */
export type Jarvis = {
  /** Speaks through the ElevenLabs voice (cut off by the next say, Talk or prompt). */
  say: (e: JarvisSayArgs) => Promise<JarvisSayResult>
  /** Starts push-to-talk; called while listening, stops and sends. */
  listen: (e: JarvisEmptyArgs) => Promise<JarvisListenResult>
  /** Stops listening and speaking. */
  stop: (e: JarvisEmptyArgs) => Promise<{ isStopped: boolean }>
  /** What JARVIS is doing now. */
  status: (e: JarvisEmptyArgs) => Promise<JarvisStatus>
  /** Adds or replaces a block on the HUD. */
  widget: (e: JarvisWidget) => Promise<{ isShown: boolean }>
  /** Removes a block from the HUD. */
  unwidget: (e: JarvisWidgetRemoveArgs) => Promise<{ isRemoved: boolean }>
}

declare module 'claude-code' {
  interface EngineInterface {
    jarvis: Jarvis
  }
  interface PluginState {
    'jarvis-voice': {
      status: Shaped<JarvisStatus>
      widgets: Shaped<readonly JarvisWidget[]>
      prefs: Shaped<JarvisPrefs>
    }
  }
}
