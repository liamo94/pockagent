/**
 * A harness asking you something mid-task: Claude Code's AskUserQuestion and Codex's
 * request_user_input. Each is a list of questions with a few options, which pockagent asks on a
 * card in the reply rather than as a yes or no. They're two shapes for one idea, so both read as
 * `Question`s here, and your answers go back to each in its own shape.
 */

export interface QuestionOption {
  label: string
  description?: string
}

export interface Question {
  /** How the harness names it in the answer: Claude Code by the question's text, Codex by its ID. */
  id: string
  /** A word or two for its chip: "Library". */
  header?: string
  question: string
  options: QuestionOption[]
  /** Several options may be picked. */
  multiSelect: boolean
  /** A field to write your own answer in: always on Claude Code's, where "Other" is implied. */
  other: boolean
  /** Its answer is a secret: the field hides what you type. */
  secret: boolean
}

/** The tools that ask you questions instead of asking for a yes. */
export const QUESTION_TOOLS = ['AskUserQuestion', 'request_user_input']

export const isQuestionTool = (toolName: string): boolean => QUESTION_TOOLS.includes(toolName)

const str = (value: unknown): string => (typeof value === 'string' ? value : '')

/** The questions a call asks, or null if it isn't one or they can't be read. */
export function questionsOf(toolName: string, input: unknown): Question[] | null {
  if (!isQuestionTool(toolName)) return null
  const list = (input as { questions?: unknown } | null)?.questions
  if (!Array.isArray(list)) return null
  const questions = list.flatMap((q: Record<string, unknown>): Question[] => {
    const question = str(q.question)
    if (!question) return []
    const options = Array.isArray(q.options)
      ? q.options.flatMap((o: Record<string, unknown>) =>
          str(o.label) ? [{ label: str(o.label), ...(str(o.description) && { description: str(o.description) }) }] : [],
        )
      : []
    return [
      {
        id: toolName === 'AskUserQuestion' ? question : str(q.id) || question,
        ...(str(q.header) && { header: str(q.header) }),
        question,
        options,
        multiSelect: q.multiSelect === true,
        // Claude Code always offers "Other"; Codex says, and one with no options can only be written.
        other: toolName === 'AskUserQuestion' || q.isOther === true || options.length === 0,
        secret: q.isSecret === true,
      },
    ]
  })
  return questions.length ? questions : null
}

/**
 * Your answers as the reply keeps and shows them: a secret one (Codex's `isSecret`) as dots, so it
 * goes to the harness but isn't saved in the chat, the tool log or a later model's context.
 */
export function answersKept(
  toolName: string,
  input: unknown,
  answers: Record<string, string[]>,
): Record<string, string[]> {
  const secret = new Set((questionsOf(toolName, input) ?? []).filter((q) => q.secret).map((q) => q.id))
  return Object.fromEntries(Object.entries(answers).map(([id, picked]) => [id, secret.has(id) ? ['••••••'] : picked]))
}

/**
 * Your answers as Claude Code's AskUserQuestion takes them: by the question's text, several picks
 * joined with ", ".
 */
export const claudeAnswers = (answers: Record<string, string[]>): Record<string, string> =>
  Object.fromEntries(Object.entries(answers).map(([id, picked]) => [id, picked.join(', ')]))

/** Your answers as Codex's request_user_input takes them: by question ID, each a list. */
export const codexAnswers = (
  answers: Record<string, string[]>,
): { answers: Record<string, { answers: string[] }> } => ({
  answers: Object.fromEntries(Object.entries(answers).map(([id, picked]) => [id, { answers: picked }])),
})
