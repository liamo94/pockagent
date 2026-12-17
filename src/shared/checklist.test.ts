import { describe, expect, it } from 'vitest'
import { checklistOf } from './checklist'

describe('an agent’s to-do list', () => {
  it('reads Claude Code’s TodoWrite, an item underway by what it’s doing', () => {
    const input = {
      todos: [
        { content: 'Write the test', activeForm: 'Writing the test', status: 'completed' },
        { content: 'Fix the bug', activeForm: 'Fixing the bug', status: 'in_progress' },
        { content: 'Run the suite', activeForm: 'Running the suite', status: 'pending' },
      ],
    }
    expect(checklistOf('TodoWrite', input)).toEqual([
      { text: 'Write the test', status: 'done' },
      { text: 'Fixing the bug', status: 'active' },
      { text: 'Run the suite', status: 'pending' },
    ])
  })

  it('reads Codex’s plan', () => {
    const input = {
      plan: [
        { step: 'Read the code', status: 'completed' },
        { step: 'Change it', status: 'inProgress' },
      ],
    }
    expect(checklistOf('update_plan', input)).toEqual([
      { text: 'Read the code', status: 'done' },
      { text: 'Change it', status: 'active' },
    ])
  })

  it('isn’t a list for other tools or unreadable input', () => {
    expect(checklistOf('Bash', { todos: [] })).toBeNull()
    expect(checklistOf('TodoWrite', { todos: 'x' })).toBeNull()
  })
})
