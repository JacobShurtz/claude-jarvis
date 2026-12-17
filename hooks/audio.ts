// Pure helpers: WAV framing, the multipart body ElevenLabs takes, its answer.

export const SAMPLE_RATE = 16000

/** Bytes to standard base64. */
export function toBase64(bytes: Uint8Array): string {
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  return btoa(bin)
}

/** Standard base64 to bytes. */
export function fromBase64(text: string): Uint8Array {
  const bin = atob(text)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

/** Wraps raw 16-bit little-endian mono PCM in a WAV header. */
export function wavFromPcm(pcm: Uint8Array, sampleRate = SAMPLE_RATE): Uint8Array {
  const out = new Uint8Array(44 + pcm.length)
  const view = new DataView(out.buffer)
  const ascii = (at: number, s: string) => {
    for (let i = 0; i < s.length; i++) out[at + i] = s.charCodeAt(i)
  }
  ascii(0, 'RIFF')
  view.setUint32(4, 36 + pcm.length, true)
  ascii(8, 'WAVE')
  ascii(12, 'fmt ')
  view.setUint32(16, 16, true) // fmt chunk size
  view.setUint16(20, 1, true) // PCM
  view.setUint16(22, 1, true) // mono
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * 2, true) // byte rate
  view.setUint16(32, 2, true) // block align
  view.setUint16(34, 16, true) // bits per sample
  ascii(36, 'data')
  view.setUint32(40, pcm.length, true)
  out.set(pcm, 44)
  return out
}

/** Seconds of audio in raw 16-bit mono PCM. */
export const pcmSeconds = (bytes: number, sampleRate = SAMPLE_RATE) => bytes / (sampleRate * 2)

/** True when the loudest sample stays under `floor` (of 32767): nothing said. */
export function isSilent(pcm: Uint8Array, floor = 500): boolean {
  const view = new DataView(pcm.buffer, pcm.byteOffset, pcm.byteLength - (pcm.byteLength % 2))
  for (let i = 0; i < view.byteLength; i += 2) {
    if (Math.abs(view.getInt16(i, true)) > floor) return false
  }
  return true
}

export type Multipart = { contentType: string; body: Uint8Array }

/** A multipart/form-data body of text fields and one file. */
export function multipart(
  fields: Record<string, string>,
  file: { field: string; name: string; mime: string; bytes: Uint8Array },
): Multipart {
  const boundary = `jarvis${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`
  const enc = new TextEncoder()
  const parts: Uint8Array[] = []
  for (const [name, value] of Object.entries(fields)) {
    parts.push(enc.encode(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`))
  }
  parts.push(
    enc.encode(
      `--${boundary}\r\nContent-Disposition: form-data; name="${file.field}"; filename="${file.name}"\r\nContent-Type: ${file.mime}\r\n\r\n`,
    ),
  )
  parts.push(file.bytes)
  parts.push(enc.encode(`\r\n--${boundary}--\r\n`))
  const body = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    body.set(p, at)
    at += p.length
  }
  return { contentType: `multipart/form-data; boundary=${boundary}`, body }
}

/** The transcript out of ElevenLabs' answer, without sound tags like "(laughs)". */
export function transcriptOf(json: string): string {
  const parsed = JSON.parse(json) as { text?: unknown }
  const text = typeof parsed.text === 'string' ? parsed.text : ''
  return text
    .replace(/\((?:[a-z][a-z ]*)\)/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** A short, readable reason out of an ElevenLabs error body. */
export function apiError(status: number, body: string): string {
  try {
    const parsed = JSON.parse(body) as { detail?: { message?: string; status?: string } | string }
    const d = parsed.detail
    const msg = typeof d === 'string' ? d : (d?.message ?? d?.status)
    if (msg) return `ElevenLabs ${status}: ${msg}`
  } catch {}
  if (status === 401) return 'ElevenLabs rejected the API key (401). Re-enter it: /plugin configure jarvis-voice@claude-jarvis'
  return `ElevenLabs answered ${status}.`
}
