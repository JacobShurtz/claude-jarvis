// Speech-to-text with ElevenLabs Scribe.

import { apiError, multipart, toBase64, transcriptOf, wavFromPcm } from './audio'
import type { Io } from './io'
import type { Settings } from './settings'

export const STT_URL = 'https://api.elevenlabs.io/v1/speech-to-text'

export async function transcribe(io: Io, pcm: Uint8Array, s: Settings): Promise<string> {
  const fields: Record<string, string> = { model_id: s.sttModel, tag_audio_events: 'false' }
  if (s.language) fields.language_code = s.language
  const { contentType, body } = multipart(fields, {
    field: 'file',
    name: 'speech.wav',
    mime: 'audio/wav',
    bytes: wavFromPcm(pcm),
  })
  const res = await io.fetch(STT_URL, {
    method: 'POST',
    headers: { 'xi-api-key': s.apiKey, 'content-type': contentType, accept: 'application/json' },
    body: { base64: toBase64(body) },
    timeoutMs: 60_000,
  })
  if (!res.ok) throw new Error(apiError(res.status, res.text))
  return transcriptOf(res.text)
}
