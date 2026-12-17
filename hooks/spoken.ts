// Turning Claude's written answer into something JARVIS says aloud.

import type { Io } from './io'
import type { Settings } from './settings'

/** What marks a prompt as spoken, at its start. */
export const VOICE_MARK = '🎙'

export const isSpoken = (text: string) => text.trimStart().startsWith(VOICE_MARK)

/** The system prompt's section on spoken prompts; the same text all session. */
export function voiceInstruction(s: Settings): string {
  return [
    `# Voice (JARVIS)`,
    `A user message that begins with ${VOICE_MARK} was spoken aloud and transcribed, and your final reply to it will be read to the person by voice, as JARVIS.`,
    `Transcription can mishear words: read the intent.`,
    `Do the work as usual, but write the final reply as natural speech: usually one to three short sentences, at most about ${s.maxSpokenWords} words.`,
    `Lead with the outcome or the answer. Do not list the steps or tools you used. No headings, bullet lists, tables or code blocks in the final reply; mention a file by its plain name only if it matters.`,
    `If there is more detail they may want, offer it in a few words ("Shall I walk you through it?") instead of including it.`,
    `Tone: calm, dry, courteous; you may address them as "${s.honorific}" now and then.`,
  ].join(' ')
}

/** Markdown, code, links and paths out; what is left reads aloud. */
export function cleanForSpeech(md: string): string {
  return md
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/~~~[\s\S]*?~~~/g, ' ')
    .replace(/^\s*\|.*\|\s*$/gm, ' ')
    .replace(/<[^>\n]+>/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/`([^`\n]{1,32})`/g, (_, code: string) => (/[\/\\]/.test(code) ? baseName(code) : code))
    .replace(/`[^`\n]*`/g, ' ')
    .replace(/(?:^|\s)(?:~|\.{1,2})?(?:\/[\w.@-]+){2,}\/?/g, m => ` ${baseName(m.trim())}`)
    .replace(/^\s{0,3}#{1,6}\s+(.*)$/gm, '$1.')
    .replace(/^\s*(?:[-*+]|\d+[.)])\s+/gm, '')
    .replace(/^\s*>\s?/gm, '')
    .replace(/(\*\*|__)(.+?)\1/g, '$2')
    .replace(/(^|[^\w*])[*_]([^*_\n]+)[*_](?=[^\w*]|$)/g, '$1$2')
    .replace(/^-{3,}$/gm, ' ')
    .split(/\n{2,}/)
    .map(p => p.replace(/\s*\n\s*/g, ' ').trim())
    .filter(Boolean)
    .map(p => (/[.!?:;]$/.test(p) ? p : `${p}.`))
    .join(' ')
    .replace(/\s+([.,!?;:])/g, '$1')
    .replace(/\.{2,}/g, '.')
    .replace(/\s+/g, ' ')
    .trim()
}

const baseName = (path: string) => path.replace(/[\/\\]+$/, '').split(/[\/\\]/).pop() ?? path

export const wordCount = (text: string) => (text.match(/\S+/g) ?? []).length

/** Splits speech into sentences of a sensible size for one voice request each. */
export function sentences(text: string, longest = 280): string[] {
  const raw = text.split(/(?<=[.!?…])\s+(?=[A-Z0-9"'(])/)
  const out: string[] = []
  for (const piece of raw) {
    const s = piece.trim()
    if (!s) continue
    // Merge fragments too short to sound right alone ("Done." "Yes, sir.").
    const last = out[out.length - 1]
    if (last !== undefined && (last.length < 20 || s.length < 12) && last.length + s.length < longest) {
      out[out.length - 1] = `${last} ${s}`
    } else {
      out.push(s)
    }
  }
  // Split the long ones at a comma, semicolon or dash.
  return out.flatMap(s => splitLong(s, longest))
}

function splitLong(s: string, longest: number): string[] {
  if (s.length <= longest) return [s]
  const cut = Math.max(s.lastIndexOf(', ', longest), s.lastIndexOf('; ', longest), s.lastIndexOf(' - ', longest))
  const at = cut > longest / 3 ? cut + 1 : (s.lastIndexOf(' ', longest) > 0 ? s.lastIndexOf(' ', longest) : longest)
  return [s.slice(0, at).trim(), ...splitLong(s.slice(at).trim(), longest)]
}

/** The first sentences that fit in `words` words. */
export function firstWords(text: string, words: number): string {
  let out = ''
  for (const s of sentences(text, 1000)) {
    if (out && wordCount(out) + wordCount(s) > words) break
    out = out ? `${out} ${s}` : s
  }
  if (wordCount(out) > words) out = `${(out.match(/\S+/g) ?? []).slice(0, words).join(' ')}…`
  return out
}

/**
 * What JARVIS says for `answer`: cleaned, and if still too long, shortened to
 * the gist by a small model (falling back to the first sentences).
 */
export async function spokenFrom(io: Io, answer: string, s: Settings, signal?: AbortSignal): Promise<string> {
  const clean = cleanForSpeech(answer)
  if (wordCount(clean) <= s.maxSpokenWords) return clean
  const reply = await io
    .complete(
      [
        `Rewrite the reply below as what JARVIS would say aloud to the person, in at most ${s.maxSpokenWords} words.`,
        `Plain conversational speech, one to three sentences. Lead with the outcome. Do not narrate the steps or tools used.`,
        `No lists, code, file paths or URLs. You may address them as "${s.honorific}". If detail was left out, offer it briefly.`,
        `Answer with the spoken words only.`,
        ``,
        `<reply>`,
        answer.slice(0, 12000),
        `</reply>`,
      ].join('\n'),
      signal,
    )
    .catch(() => undefined)
  const said = reply ? cleanForSpeech(reply) : ''
  return said && wordCount(said) <= s.maxSpokenWords * 1.5 ? said : firstWords(clean, s.maxSpokenWords)
}
