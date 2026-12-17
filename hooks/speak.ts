// The voice: each sentence goes to ElevenLabs' streaming endpoint while the
// one before it plays, so speech starts as soon as the first sentence lands.

import { apiError, fromBase64, toBase64, wavFromPcm } from './audio'
import type { Io } from './io'
import type { Settings } from './settings'
import { sentences } from './spoken'

export const TTS_RATE = 22050
// What the Claude app accepts as one clip in a cloud session: 1 MiB of WAV.
const MAX_PCM = 1024 * 1024 - 44

export const ttsUrl = (s: Settings) =>
  `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(s.voiceId)}/stream?output_format=pcm_${TTS_RATE}`

/** One sentence's audio, streamed in and gathered: raw 16-bit PCM. */
export async function synthesize(
  io: Io,
  s: Settings,
  text: string,
  around: { previous?: string; next?: string },
  signal: AbortSignal,
): Promise<Uint8Array> {
  const stream = io.stream(
    ttsUrl(s),
    {
      method: 'POST',
      headers: { 'xi-api-key': s.apiKey, 'content-type': 'application/json', accept: 'audio/pcm' },
      body: JSON.stringify({
        text,
        model_id: s.ttsModel,
        // Neighbouring sentences keep the intonation flowing across requests.
        previous_text: around.previous,
        next_text: around.next,
      }),
      timeoutMs: 30_000,
    },
    { as: 'bytes', signal },
  )
  const pieces: Uint8Array[] = []
  for await (const piece of stream) {
    pieces.push(piece.base64 !== undefined ? fromBase64(piece.base64) : new TextEncoder().encode(piece.text ?? ''))
  }
  const res = await stream.result
  const bytes = concat(pieces)
  if (!res.ok) throw new Error(apiError(res.status, new TextDecoder().decode(bytes)))
  // Whole samples only, and within one clip's limit.
  return bytes.subarray(0, Math.min(MAX_PCM, bytes.length - (bytes.length % 2)))
}

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}

export type SpeakOutcome = { isSpoken: boolean; reason?: string }

/** Speaks one thing at a time; a new `speak` or `stop` cuts off the last. */
export class Speaker {
  private current?: AbortController

  constructor(private readonly onError: (message: string) => void) {}

  get isSpeaking() {
    return this.current !== undefined
  }

  stop() {
    this.current?.abort()
    this.current = undefined
  }

  async speak(io: Io, s: Settings, text: string): Promise<SpeakOutcome> {
    this.stop()
    const ctl = new AbortController()
    this.current = ctl
    try {
      if (!s.apiKey) {
        // No key: the system's own voice, where there is one.
        await io.speak(text, { signal: ctl.signal })
        return { isSpoken: !ctl.signal.aborted }
      }
      const parts = sentences(text)
      const pending: Promise<Uint8Array | undefined>[] = []
      const fetchAt = (i: number) =>
        (pending[i] ??= synthesize(
          io, s, parts[i] ?? '',
          { previous: parts.slice(0, i).join(' ') || undefined, next: parts[i + 1] },
          ctl.signal,
        ).catch(err => {
          if (!ctl.signal.aborted) this.onError(err instanceof Error ? err.message : String(err))
          return undefined
        }))

      for (let i = 0; i < parts.length && !ctl.signal.aborted; i++) {
        const pcm = await fetchAt(i)
        if (i + 1 < parts.length) void fetchAt(i + 1)
        if (!pcm || ctl.signal.aborted) break
        await io
          .play({ base64: toBase64(wavFromPcm(pcm, TTS_RATE)), mime: 'audio/wav' }, { signal: ctl.signal })
          .catch(err => {
            if (!ctl.signal.aborted) this.onError(`Couldn't play audio: ${err instanceof Error ? err.message : err}`)
            ctl.abort()
          })
      }
      return ctl.signal.aborted ? { isSpoken: false, reason: 'stopped' } : { isSpoken: true }
    } catch (err) {
      return { isSpoken: false, reason: err instanceof Error ? err.message : String(err) }
    } finally {
      if (this.current === ctl) this.current = undefined
    }
  }
}
