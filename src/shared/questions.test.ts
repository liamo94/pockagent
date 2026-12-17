import { describe, expect, it } from 'vitest'
import { answersKept, claudeAnswers, codexAnswers, questionsOf } from './questions'

describe('a harness’s questions', () => {
  it('reads Claude Code’s AskUserQuestion, named by their text, with Other always offered', () => {
    const input = {
      questions: [
        {
          question: 'Which library?',
          header: 'Library',
          multiSelect: false,
          options: [
            { label: 'date-fns', description: 'Small' },
            { label: 'Luxon', description: 'Time zones' },
          ],
        },
      ],
    }
    expect(questionsOf('AskUserQuestion', input)).toEqual([
      {
        id: 'Which library?',
        header: 'Library',
        question: 'Which library?',
        options: [
          { label: 'date-fns', description: 'Small' },
          { label: 'Luxon', description: 'Time zones' },
        ],
        multiSelect: false,
        other: true,
        secret: false,
      },
    ])
  })

  it('reads Codex’s request_user_input by ID; one without options is written', () => {
    const input = {
      questions: [
        {
          id: 'q1',
          header: 'Name',
          question: 'What should it be called?',
          isOther: false,
          isSecret: false,
          options: null,
        },
        { id: 'q2', header: 'Token', question: 'Your token?', isOther: false, isSecret: true, options: [] },
      ],
    }
    const [name, token] = questionsOf('request_user_input', input)!
    expect(name).toMatchObject({ id: 'q1', options: [], other: true, secret: false })
    expect(token).toMatchObject({ id: 'q2', secret: true })
  })

  it('isn’t a question for other tools or unreadable input', () => {
    expect(questionsOf('Bash', { questions: [{ question: 'x' }] })).toBeNull()
    expect(questionsOf('AskUserQuestion', { questions: 'nope' })).toBeNull()
    expect(questionsOf('AskUserQuestion', { questions: [{}] })).toBeNull()
  })

  it('answers each in its own shape', () => {
    const answers = { 'Which?': ['A', 'B'], q2: ['yes'] }
    expect(claudeAnswers(answers)).toEqual({ 'Which?': 'A, B', q2: 'yes' })
    expect(codexAnswers(answers)).toEqual({ answers: { 'Which?': { answers: ['A', 'B'] }, q2: { answers: ['yes'] } } })
  })
})

describe('answers the reply keeps', () => {
  it('keeps a secret answer as dots', () => {
    const input = {
      questions: [
        { id: 'token', question: 'Your token?', isSecret: true },
        { id: 'name', question: 'Your name?' },
      ],
    }
    expect(answersKept('request_user_input', input, { token: ['abc123'], name: ['Liam'] })).toEqual({
      token: ['••••••'],
      name: ['Liam'],
    })
  })
})
