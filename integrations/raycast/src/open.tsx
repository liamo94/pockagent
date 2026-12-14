import { open, type LaunchProps } from '@raycast/api'

/** Open in pockagent (10.7): a pockagent:// link (10.5) fills in a new chat; you send it there. */
export default async function OpenInPockagent(props: LaunchProps<{ arguments: { question: string } }>) {
  await open(`pockagent://ask?q=${encodeURIComponent(props.arguments.question)}`)
}
