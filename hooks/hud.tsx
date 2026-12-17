// The HUD pane, and the one-line row above the prompt when the pane isn't
// shown. Drawn from plain values; the render hook reads them and resolves
// the surface's elements.

import type { ElementTable } from 'claude-code'

import type { JarvisPrefs, JarvisStatus, JarvisWidget } from '../types'
import { clock } from './core'

type Talk = { label: string; note: string; color?: string }

export function talkOf(s: JarvisStatus): Talk {
  switch (s.phase) {
    case 'listening':
      return { label: '■ Stop', note: `● Listening ${clock(s.seconds ?? 0)}`, color: 'error' }
    case 'transcribing':
      return { label: '🎙 Talk', note: 'Transcribing…', color: 'suggestion' }
    case 'thinking':
      return { label: '🎙 Talk', note: 'On it…', color: 'suggestion' }
    case 'speaking':
      return { label: '■ Stop speaking', note: 'Speaking', color: 'success' }
    case 'error':
      return { label: '🎙 Talk', note: 'Trouble', color: 'error' }
    default:
      return { label: '🎙 Talk', note: 'Ready' }
  }
}

export type HudView = {
  status: JarvisStatus
  prefs: JarvisPrefs
  widgets: readonly JarvisWidget[]
  onTalk: () => void
  onVoice: () => void
  onAfter: () => void
}

export function Hud(ui: ElementTable, v: HudView) {
  const { Box, Text, Button } = ui
  const s = v.status
  const talk = talkOf(s)
  return (
    <Box flexDirection="column" gap="sm">
      <Box flexDirection="row" gap="sm" alignItems="center">
        <Button key="talk" label={talk.label} hotkey="t" onPress={v.onTalk} />
        <Text color={talk.color} dimColor={talk.color === undefined}>
          {talk.note}
        </Text>
      </Box>
      {s.phase === 'error' && s.message ? <Text color="error">{s.message}</Text> : null}
      {s.heard ? (
        <Box flexDirection="column">
          <Text dimColor>You</Text>
          <Text>“{s.heard}”</Text>
        </Box>
      ) : null}
      {s.said ? (
        <Box flexDirection="column">
          <Text dimColor>JARVIS</Text>
          <Text color="suggestion">“{s.said}”</Text>
        </Box>
      ) : null}
      {s.activity ? <Text dimColor>Now: {s.activity}</Text> : null}
      {v.widgets.map(w => (
        <Box key={`w-${w.id}`} flexDirection="column">
          <Text dimColor>{w.title}</Text>
          {w.rows.map((row, i) => (
            <Text key={`w-${w.id}-${i}`}>{row}</Text>
          ))}
        </Box>
      ))}
      <Box flexDirection="row" gap="sm">
        <Button key="voice" label={v.prefs.voiceOn ? 'Voice: on' : 'Voice: off'} hotkey="v" onPress={v.onVoice} />
        <Button
          key="after"
          label={v.prefs.afterTranscribe === 'send' ? 'After talking: send' : 'After talking: review'}
          hotkey="r"
          onPress={v.onAfter}
        />
      </Box>
      <Text dimColor>T talk · V voice · R review · Ctrl+X V from the prompt</Text>
    </Box>
  )
}

export function Band(ui: ElementTable, s: JarvisStatus, onTalk: () => void, onHud: () => void) {
  const { Box, Text, Button } = ui
  const talk = talkOf(s)
  return (
    <Box flexDirection="row" gap="sm" alignItems="center">
      <Button key="talk" label={talk.label} onPress={onTalk} />
      <Text color={talk.color} dimColor={talk.color === undefined}>
        {s.phase === 'error' && s.message ? s.message : `JARVIS · ${talk.note}`}
      </Text>
      <Button key="hud" label="HUD" onPress={onHud} />
    </Box>
  )
}
