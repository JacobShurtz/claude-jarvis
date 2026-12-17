# JARVIS voice for Claude Code

Talk to Claude Code and have it answer out loud. It pairs with the `jarvis`
persona and theme mod in `JacobShurtz/jarvis-claude-mod`, and works without it. Press **Talk** in the JARVIS HUD
(or `Ctrl+X V`, or `/listen`), speak, and your words become the prompt. When Claude
finishes, JARVIS reads back a short, conversational reply in an ElevenLabs voice.
Tool calls and step-by-step narration are never spoken.

## Setup (macOS)

1. Install the recorder:
   ```bash
   brew install sox
   ```
2. Install the mod (this repository is private, so the computer you install from needs GitHub access to it):
   ```
   /plugin install jarvis-voice --marketplace JacobShurtz/claude-jarvis
   ```
   Answer `y` to add the marketplace, then pick a scope.
3. Add your ElevenLabs API key:
   ```
   /plugin configure jarvis-voice@claude-jarvis
   ```
   (or `/plugin` → **Installed** → **jarvis-voice** → **Configure**). It's stored in
   Claude Code's credential store, never in a settings file. Secret settings don't
   appear in `/config`.
4. The first time you press Talk, macOS asks to let your terminal (or the Claude
   app) use the microphone. Allow it.

## Using it

| Do | How |
| --- | --- |
| Open the HUD | `/jarvis` (opens by itself at session start unless turned off) |
| Talk | **Talk** in the HUD, `T` with the HUD focused, `Ctrl+X V`, or `/listen` |
| Stop listening early | **Stop**, or the same key again (it also stops after a pause) |
| Cut JARVIS off | **Stop speaking**, press Talk, or send a new prompt |
| Voice on / off | **Voice** in the HUD (`V`), or `/jarvis voice on|off` |
| Send at once / review first | **After talking** in the HUD (`R`), or `/jarvis send|review` |
| Say something | `/jarvis say Hello, sir.` |

How a voice turn works:

1. sox records 16 kHz mono audio until you stop or pause (silence auto-stop).
2. ElevenLabs Scribe transcribes it.
3. The text is sent as your prompt, marked with 🎙. A section of the system prompt
   tells Claude that 🎙 prompts get a short, spoken-style reply (1–3 sentences,
   outcome first, no lists or code), while the work itself is done in full.
4. When the turn ends, the reply is cleaned of code, paths, links and markdown;
   if it is still over the word limit, a small model condenses it to the gist.
5. Each sentence goes to ElevenLabs' streaming text-to-speech endpoint while the
   previous one plays, so JARVIS starts talking right away.

Typed prompts stay silent unless *Speak after typed prompts too* is on.

## Settings

Change them with `/plugin configure jarvis-voice@claude-jarvis`. All but the API key
also appear in `/config`.

| Setting | Default |
| --- | --- |
| ElevenLabs API key | (none) |
| Voice ID | `onwK4e9ZLuTAKqWW03F9` (Daniel) |
| Voice model | `eleven_flash_v2_5` |
| How JARVIS addresses you | `sir` |
| Longest spoken reply (words) | 50 |
| Speak after typed prompts too | off |
| Speech-to-text model | `scribe_v1` |
| Language | `en` (blank: auto-detect) |
| After transcribing | `send` (or `review`) |
| Silence auto-stop / threshold / longest recording | 1.5 s / `2%` / 60 s |
| sox command | `sox` (e.g. `/opt/homebrew/bin/sox` if it isn't on PATH) |
| Chimes | on |
| Open the HUD at session start | on |

## Troubleshooting

- **"Couldn't start sox"**: run `brew install sox`, or set the full path in *sox command*.
- **"Microphone access was refused"**: System Settings → Privacy & Security → Microphone.
- **Stops too soon / never stops**: raise or lower *Silence threshold* (`3%`, `5%` in a noisy room), or set auto-stop to 0 and press Stop yourself.
- **ElevenLabs 401**, or "Add your ElevenLabs API key first" after adding it: re-enter it with `/plugin configure jarvis-voice@claude-jarvis`, then restart Claude Code.
- **Nothing is heard in a cloud session**: audio plays on the machine running Claude Code; in a cloud session only the Claude app can play it, in short clips.

## For other mods: `$.jarvis`

This mod adds a `jarvis` noun to `$`. Other mods list `jarvis-voice` under
`dependencies` in their `plugin.json` and get its types from this repo's
`types/index.d.ts`.

```ts
await $.jarvis.say({ text: 'Build complete, sir.' })           // cleaned + shortened
await $.jarvis.say({ text: 'Exactly this.', raw: true })       // as given
await $.jarvis.listen({})       // push-to-talk; again while listening stops it
await $.jarvis.stop({})         // stop listening and speaking
await $.jarvis.status({})       // { phase, heard, said, activity, ... }
await $.jarvis.widget({ id: 'git', title: 'Git', rows: ['main · 2 ahead'] })  // a HUD block
await $.jarvis.unwidget({ id: 'git' })
```

Each method is also an event other mods can hook, e.g. `on('jarvis.say', ...)` to
play a sound under speech, or reword what JARVIS is about to say. JARVIS's own
end-of-turn speech goes through `$.jarvis.say`, so those hooks see it too.

## Files

```
.claude-plugin/plugin.json   manifest and settings
types/index.d.ts             $.jarvis and the HUD's state
hooks/register.tsx           hooks: HUD, keys, commands, prompt and turn wiring
hooks/core.ts                the controller: listen → transcribe → send; say; widgets
hooks/mic.ts                 sox recording
hooks/scribe.ts              ElevenLabs speech-to-text
hooks/speak.ts               ElevenLabs streaming voice, sentence by sentence
hooks/spoken.ts              the 🎙 instruction, speech cleanup, shortening
hooks/hud.tsx                the HUD pane and its fallback row
hooks/audio.ts, io.ts, ...   helpers
sounds/                      chimes
tests/                       `claude plugin test .`
```

## Roadmap

Built on `$.jarvis`: a theme and sound pack, a fuller HUD (usage, git, timers),
spoken alerts and guard rails for risky commands, daily briefings from your
connectors, scheduled check-ins, and named specialist agents.
