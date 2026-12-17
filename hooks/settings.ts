import type { PluginOptions } from 'claude-code'

/** The manifest's `userConfig`, typed, with defaults where a value is off. */
export type Settings = {
  apiKey: string
  voiceId: string
  ttsModel: string
  honorific: string
  maxSpokenWords: number
  speakTypedTurns: boolean
  sttModel: string
  language: string
  afterTranscribe: 'send' | 'review'
  silenceSeconds: number
  silenceThreshold: string
  maxSeconds: number
  soxPath: string
  chimes: boolean
  openHudOnStart: boolean
}

const str = (v: unknown, d: string) => (typeof v === 'string' && v.trim() !== '' ? v.trim() : d)
const num = (v: unknown, d: number, min: number, max: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : d
const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d)

export function settingsOf(o: PluginOptions): Settings {
  return {
    apiKey: typeof o.elevenlabsApiKey === 'string' ? o.elevenlabsApiKey.trim() : '',
    voiceId: str(o.voiceId, 'onwK4e9ZLuTAKqWW03F9'),
    ttsModel: str(o.ttsModel, 'eleven_flash_v2_5'),
    honorific: str(o.honorific, 'sir'),
    maxSpokenWords: num(o.maxSpokenWords, 50, 10, 300),
    speakTypedTurns: bool(o.speakTypedTurns, false),
    sttModel: str(o.sttModel, 'scribe_v1'),
    language: typeof o.language === 'string' ? o.language.trim() : 'en',
    afterTranscribe: o.afterTranscribe === 'review' ? 'review' : 'send',
    silenceSeconds: num(o.silenceSeconds, 1.5, 0, 10),
    silenceThreshold: str(o.silenceThreshold, '2%'),
    maxSeconds: num(o.maxSeconds, 60, 5, 120),
    soxPath: str(o.soxPath, 'sox'),
    chimes: bool(o.chimes, true),
    openHudOnStart: bool(o.openHudOnStart, true),
  }
}
