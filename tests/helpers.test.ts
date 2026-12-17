import { expect, test } from 'claude-code/testing'

import { fromBase64, isSilent, multipart, pcmSeconds, toBase64, transcriptOf, wavFromPcm } from '../hooks/audio'
import { soxArgs } from '../hooks/mic'
import { settingsOf } from '../hooks/settings'
import { cleanForSpeech, firstWords, sentences, wordCount } from '../hooks/spoken'

test('wav header frames 16 kHz mono PCM', async () => {
  const wav = wavFromPcm(new Uint8Array([1, 0, 2, 0]))
  const text = (a: number, b: number) => String.fromCharCode(...wav.subarray(a, b))
  expect(text(0, 4)).toBe('RIFF')
  expect(text(8, 12)).toBe('WAVE')
  expect(wav.length).toBe(48)
  expect(new DataView(wav.buffer).getUint32(24, true)).toBe(16000)
  expect(new DataView(wav.buffer).getUint32(40, true)).toBe(4)
  expect(pcmSeconds(32000)).toBe(1)
})

test('base64 round-trips bytes', async () => {
  const bytes = new Uint8Array(70000).map((_, i) => i % 256)
  expect(Array.from(fromBase64(toBase64(bytes)).subarray(0, 300))).toEqual(Array.from(bytes.subarray(0, 300)))
  expect(fromBase64(toBase64(bytes)).length).toBe(70000)
})

test('silence is told apart from speech', async () => {
  expect(isSilent(new Uint8Array(64))).toBe(true)
  const loud = new Uint8Array(64)
  new DataView(loud.buffer).setInt16(10, 9000, true)
  expect(isSilent(loud)).toBe(false)
})

test('multipart body carries the fields and the file', async () => {
  const { contentType, body } = multipart({ model_id: 'scribe_v1' }, { field: 'file', name: 'a.wav', mime: 'audio/wav', bytes: new Uint8Array([65, 66]) })
  const text = new TextDecoder().decode(body)
  const boundary = contentType.split('boundary=')[1]
  expect(text).toContain(`--${boundary}\r\nContent-Disposition: form-data; name="model_id"\r\n\r\nscribe_v1\r\n`)
  expect(text).toContain('filename="a.wav"\r\nContent-Type: audio/wav\r\n\r\nAB\r\n')
  expect(text.endsWith(`--${boundary}--\r\n`)).toBe(true)
})

test('transcript loses sound tags', async () => {
  expect(transcriptOf('{"text":"(laughs) Run the tests, please. (background noise)"}')).toBe('Run the tests, please.')
  expect(transcriptOf('{}')).toBe('')
})

test('speech cleanup drops code, links, paths and markdown', async () => {
  const md = [
    '## Done',
    '',
    'I fixed the **missing import** in `src/auth/login.ts` and ran `npm test`.',
    '',
    '```ts',
    'import { x } from "y"',
    '```',
    '',
    '- All 42 tests pass',
    '- See [the docs](https://example.com/docs)',
  ].join('\n')
  const said = cleanForSpeech(md)
  expect(said).not.toContain('```')
  expect(said).not.toContain('import { x }')
  expect(said).not.toContain('https://')
  expect(said).not.toContain('**')
  expect(said).toContain('missing import in login.ts')
  expect(said).toContain('npm test')
  expect(said).toContain('the docs')
  expect(said.startsWith('Done.')).toBe(true)
})

test('sentences merge short bits and split long ones', async () => {
  expect(sentences('Done. All tests pass, sir. Shall I deploy?')).toEqual(['Done. All tests pass, sir.', 'Shall I deploy?'])
  const long = `${'word '.repeat(80)}`.trim() + '.'
  for (const s of sentences(long, 120)) expect(s.length <= 120).toBe(true)
  expect(wordCount(firstWords('One two three. Four five six. Seven eight.', 6))).toBe(6)
})

test('sox records 16 kHz mono raw, ends on silence and at the cap', async () => {
  const s = settingsOf({ silenceSeconds: 1.5, silenceThreshold: '2%', maxSeconds: 60 })
  const argv = soxArgs(s, '/tmp/x.raw')
  expect(argv.slice(0, 5)).toEqual(['sox', '-q', '--buffer', '2048', '-d'])
  expect(argv.join(' ')).toContain('-t raw -r 16000 -b 16 -c 1 -e signed-integer /tmp/x.raw')
  expect(argv.join(' ')).toContain('silence 1 0.05 2% 1 1.5 2%')
  expect(argv.slice(-3)).toEqual(['trim', '0', '60'])
  expect(soxArgs(settingsOf({ silenceSeconds: 0 }), '/f').includes('silence')).toBe(false)
})
