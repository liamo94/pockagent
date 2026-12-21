import { useEffect } from 'react'
import type { Settings } from '@shared/settings'
import type { UpdateStatus } from '@shared/updates'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { Switch } from '@/components/ui/switch'
import { api, reportErrors } from '@/lib/api'
import { timeAgo } from '@/lib/format'
import { useStore } from '@/lib/store'
import { Row } from './SettingsParts'

/** The Updates row's line under its label, for each status. */
function statusLine(status: UpdateStatus | null): string {
  if (!status) return ''
  switch (status.kind) {
    case 'off':
      return status.reason === 'local-only'
        ? 'Local Only is on, so pockagent doesn’t look for new versions.'
        : 'A development build doesn’t update itself.'
    case 'idle':
      return status.checkedAt ? `Up to date. Checked ${timeAgo(status.checkedAt).toLowerCase()}.` : 'Not checked yet.'
    case 'checking':
      return 'Looking for a new version…'
    case 'downloading':
      return `Downloading ${status.version}: ${status.percent}%`
    case 'ready':
      return status.waitingFor
        ? `${status.version} installs once ${status.waitingFor} finishes.`
        : `${status.version} is ready. It installs when you quit, or restart now.`
    case 'failed':
      return `Couldn’t update. ${status.message}`
  }
}

/**
 * Settings → About's updates (13.4): where auto-update is, with the one thing to do about it
 * (check, restart, or call off a waiting restart), and its two switches.
 */
export function UpdateSettings({
  settings,
  update,
}: {
  settings: Settings
  update: (patch: Partial<Settings>) => void
}) {
  const status = useStore((s) => s.updateStatus)
  useEffect(() => {
    if (!status) reportErrors(api.updates.status().then((updateStatus) => useStore.setState({ updateStatus })))
  }, [status])
  const off = status?.kind === 'off'
  return (
    <>
      <Row label="Updates" hint={statusLine(status)}>
        {(status?.kind === 'idle' || status?.kind === 'failed') && (
          <Button variant="outline" size="sm" onClick={() => reportErrors(api.updates.check())}>
            {status.kind === 'failed' ? 'Try again' : 'Check now'}
          </Button>
        )}
        {status?.kind === 'checking' && (
          <Button variant="outline" size="sm" disabled>
            <Spinner /> Checking
          </Button>
        )}
        {status?.kind === 'ready' &&
          (status.waitingFor ? (
            <Button variant="outline" size="sm" onClick={() => reportErrors(api.updates.cancelRestart())}>
              Don’t restart
            </Button>
          ) : (
            <Button size="sm" onClick={() => reportErrors(api.updates.restart())}>
              Restart to update
            </Button>
          ))}
      </Row>
      <Row label="Check for updates automatically" hint="When pockagent starts and once a day, from GitHub">
        <Switch
          checked={settings.checkForUpdates}
          disabled={off}
          onCheckedChange={(checkForUpdates) => update({ checkForUpdates })}
        />
      </Row>
      <Row label="Get betas" hint="New versions before everyone else, with more bugs">
        <Switch checked={settings.getBetas} disabled={off} onCheckedChange={(getBetas) => update({ getBetas })} />
      </Row>
    </>
  )
}
