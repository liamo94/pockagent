import { useEffect, useState } from 'react'
import type { Settings } from '@shared/settings'
import type { ToolInfo } from '@shared/types'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { api, reportErrors } from '@/lib/api'
import { runCommand } from '@/lib/commands'
import { useStore } from '@/lib/store'
import { Row, Section } from './SettingsParts'

/**
 * Settings → Tools (9.1): which tools run without asking. A tool that asks first can be allowed
 * everywhere here; "Allow in this chat" on its card allows it for one chat, and those are listed
 * to take back. Nothing is allowed everywhere until you say so.
 */
export function ToolSettings({ settings, update }: { settings: Settings; update: (patch: Partial<Settings>) => void }) {
  const [tools, setTools] = useState<ToolInfo[] | null>(null)
  useEffect(() => reportErrors(api.tools.list().then(setTools)), [])
  const chats = useStore((s) => s.chats).filter((chat) => chat.allowedTools.length > 0 && !chat.deletedAt)
  // An MCP server's tools are listed with their server (McpSettings).
  const asking = (tools ?? []).filter((tool) => tool.needsApproval && !tool.server)
  const always = settings.alwaysAllowedTools
  const setAlways = (name: string, on: boolean): void =>
    update({ alwaysAllowedTools: on ? [...always, name] : always.filter((tool) => tool !== name) })

  return (
    <Section title="Tools">
      <Row label="Tool log" hint="Every tool that ran, what it was given and returned, and who let it run">
        <Button size="sm" variant="outline" onClick={() => runCommand('open-tool-log')}>
          Open
        </Button>
      </Row>
      <Row
        label="Web search"
        hint="Models whose provider has a search of its own use it when a question needs it, at about a cent a search. Each chat's Web toggle can turn it off"
      >
        <Switch checked={settings.webSearch} onCheckedChange={(webSearch) => update({ webSearch })} />
      </Row>
      {tools && asking.length === 0 && (
        <Row
          label="No tools ask first yet"
          hint="A tool that sends something out or changes something asks before it runs"
        />
      )}
      {asking.map((tool) => (
        <Row key={tool.name} label={tool.name} hint={`${tool.description} On: runs in every chat without asking`}>
          <Switch
            aria-label={`Always allow ${tool.name}`}
            checked={always.includes(tool.name)}
            onCheckedChange={(on) => setAlways(tool.name, on)}
          />
        </Row>
      ))}
      {chats.flatMap((chat) =>
        chat.allowedTools.map((tool) => (
          <Row key={`${chat.id}:${tool}`} label={chat.title} hint={`Allowed in this chat: ${tool.replace(':', ' · ')}`}>
            <Button size="sm" variant="outline" onClick={() => reportErrors(api.tools.disallowInChat(chat.id, tool))}>
              Remove
            </Button>
          </Row>
        )),
      )}
    </Section>
  )
}
