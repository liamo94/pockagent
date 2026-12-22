import { spawn } from 'node:child_process'
import { homedir } from 'node:os'
import { useEffect, useState } from 'react'
import { Action, ActionPanel, Detail, getPreferenceValues, type LaunchProps } from '@raycast/api'

/**
 * Ask pockagent (10.7): runs the command-line tool (10.8), which asks the running app in a new chat,
 * and shows the reply as it streams in. The chat goes in your history like any other.
 */
export default function Ask(props: LaunchProps<{ arguments: { question: string } }>) {
  const { question } = props.arguments
  const [reply, setReply] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const [done, setDone] = useState(false)

  useEffect(() => {
    const command = getPreferenceValues<{ command?: string }>().command || '~/.local/bin/pockagent'
    const child = spawn(command.replace(/^~/, homedir()), ['ask', '--', question])
    child.stdout.on('data', (chunk: Buffer) => setReply((text) => text + chunk.toString('utf8')))
    let errors = ''
    child.stderr.on('data', (chunk: Buffer) => (errors += chunk.toString('utf8')))
    child.on('error', () =>
      setProblem('pockagent’s command-line tool isn’t installed. Turn it on in pockagent: Settings → General.'),
    )
    child.on('close', (code) => {
      setDone(true)
      if (code !== 0 && errors.trim()) setProblem(errors.trim())
    })
    // Leaving stops the reply, as ⌃C would.
    return () => void child.kill('SIGINT')
  }, [question])

  const markdown = problem ? `**${problem}**` : reply || '_Asking pockagent…_'
  return (
    <Detail
      isLoading={!done}
      markdown={markdown}
      navigationTitle={question}
      actions={
        <ActionPanel>
          <Action.CopyToClipboard title="Copy Reply" content={reply} />
          <Action.Paste title="Paste Reply" content={reply} />
          <Action.Open title="Open pockagent" target="pockagent://ask" />
        </ActionPanel>
      }
    />
  )
}
