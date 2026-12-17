// Recording from the Mac's microphone with sox: raw 16 kHz mono PCM to a file,
// ended by silence, the length cap, or stop() (SIGINT, so sox closes cleanly).

import { SAMPLE_RATE } from './audio'
import type { Io } from './io'
import type { Settings } from './settings'

export type Recording = {
  /** The recorded PCM once sox ends; rejects with a reason to show. */
  done: Promise<Uint8Array>
  /** Ends the recording; `done` then resolves with what was heard. */
  stop: () => void
}

export function soxArgs(s: Settings, file: string): string[] {
  const argv = [
    s.soxPath, '-q', '--buffer', '2048',
    '-d',
    '-t', 'raw', '-r', String(SAMPLE_RATE), '-b', '16', '-c', '1', '-e', 'signed-integer',
    file,
  ]
  // Trim leading silence, then end after `silenceSeconds` of quiet.
  if (s.silenceSeconds > 0) {
    argv.push('silence', '1', '0.05', s.silenceThreshold, '1', String(s.silenceSeconds), s.silenceThreshold)
  }
  argv.push('trim', '0', String(s.maxSeconds))
  return argv
}

export function startRecording(io: Io, s: Settings): Recording {
  let isStopped = false
  let file = ''
  const stop = () => {
    if (isStopped) return
    isStopped = true
    if (file) void io.run(['pkill', '-INT', '-f', file]).catch(() => undefined)
  }

  const done = (async () => {
    const env = await io.hookEnv().catch(() => ({}) as Record<string, string>)
    const dir = env.CLAUDE_PLUGIN_DATA || '/tmp'
    file = `${dir}/jarvis-listen-${await io.now()}.raw`
    // A stop before sox started: nothing to record.
    if (isStopped) return new Uint8Array(0)

    // sox waits for speech before its silence clock starts; this ends a
    // recording where nobody spoke.
    const wall = io.after((s.maxSeconds + 15) * 1000, stop)
    let stderr = ''
    let code: number | null = null
    try {
      const child = io.spawn({ argv: soxArgs(s, file) })
      for await (const piece of child) {
        if (piece.stream === 'stderr') stderr += piece.text
      }
      code = (await child.result).code
    } catch (err) {
      throw new Error(
        `Couldn't start ${s.soxPath}. Install it with "brew install sox" (or set the sox command in /config). ${messageOf(err)}`,
      )
    } finally {
      wall.cancel()
    }

    const exists = await io.exists(file).catch(() => false)
    if (!exists) {
      throw new Error(micTrouble(stderr, code))
    }
    const pcm = await io.readBytes(file)
    void io.remove(file).catch(() => undefined)
    if (pcm.length === 0 && !isStopped && code !== 0) throw new Error(micTrouble(stderr, code))
    return pcm
  })()

  return { done, stop }
}

function micTrouble(stderr: string, code: number | null): string {
  const said = stderr.trim().split('\n').pop() ?? ''
  if (/permission|not permitted|denied|coreaudio/i.test(stderr)) {
    return `Microphone access was refused. Allow it for your terminal (or the Claude app) in System Settings → Privacy & Security → Microphone. ${said}`
  }
  return `The recorder stopped (exit ${code ?? '?'}). ${said || 'No microphone found?'}`
}

export const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err))
