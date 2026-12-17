// A few words for the HUD's "Now:" line, from a tool call's input.

const base = (path: unknown) =>
  typeof path === 'string' ? (path.replace(/\/+$/, '').split('/').pop() ?? path) : ''

const clip = (text: unknown, n = 40) => {
  const s = typeof text === 'string' ? text.replace(/\s+/g, ' ').trim() : ''
  return s.length > n ? `${s.slice(0, n - 1)}…` : s
}

export function activityOf(tool: string, input: Readonly<Record<string, unknown>>): string {
  switch (tool) {
    case 'Read':
      return `Reading ${base(input.file_path)}`
    case 'Edit':
    case 'MultiEdit':
      return `Editing ${base(input.file_path)}`
    case 'Write':
      return `Writing ${base(input.file_path)}`
    case 'Bash':
      return `Running ${clip(input.description) || clip(input.command)}`
    case 'Grep':
      return `Searching for ${clip(input.pattern, 30)}`
    case 'Glob':
      return `Finding ${clip(input.pattern, 30)}`
    case 'WebFetch':
    case 'WebSearch':
      return 'Looking it up online'
    case 'Agent':
    case 'Task':
      return `Delegating: ${clip(input.description, 34)}`
    case 'TodoWrite':
    case 'TaskCreate':
    case 'TaskUpdate':
      return 'Updating the plan'
    default:
      return tool.startsWith('mcp__') ? `Using ${tool.split('__')[1] ?? 'a connector'}` : `Using ${tool}`
  }
}
