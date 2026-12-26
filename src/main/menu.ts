import { app, Menu, type MenuItemConstructorOptions } from 'electron'

/**
 * Replaces Electron's default app menu, whose ⌘R reloads the window and ⌘W closes it. The menu
 * never shows (there's no Dock icon), but its shortcuts work while the window has the keyboard.
 * The Edit menu is what makes ⌘C, ⌘V, ⌘Z and ⌘A work in text fields. The UI handles our own
 * shortcuts (useShortcuts.ts), so they stay out of here. ⌘Q goes through `quit`, which asks first
 * while background tasks run.
 */
export function setAppMenu(quit: () => void): void {
  const template: MenuItemConstructorOptions[] = [
    { label: app.name, submenu: [{ label: `Quit ${app.name}`, accelerator: 'Command+Q', click: () => quit() }] },
    { role: 'editMenu' },
  ]
  if (!app.isPackaged) {
    // ⇧⌘R, since ⌘R regenerates the reply.
    const reload: MenuItemConstructorOptions = { role: 'reload', accelerator: 'Shift+Command+R' }
    template.push({ label: 'Develop', submenu: [reload, { role: 'toggleDevTools' }] })
  }
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}
