import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { UnlockView } from './components/UnlockView'
import { listenForCommands } from './lib/commands'
import { trackLastPress } from './lib/last-press'
import { watchScans } from './lib/scans'
import { showScrollbarsWhileScrolling } from './lib/scrollbars'
import { useStore } from './lib/store'
import { setLocale } from '@shared/locale'
import './styles.css'

// Dates and numbers in your Mac's language, before anything is drawn (13.15).
setLocale(window.pockagent.locale)

// The window main opens when it can't unlock the chats (7.17), before there's an app to talk to.
const unlocking = location.hash === '#unlock'
showScrollbarsWhileScrolling()
trackLastPress()

// Outside React, so it runs once: StrictMode runs effects twice in development, which would
// subscribe to main's events twice. Commands listen first, so none held back at launch are missed.
if (!unlocking) {
  listenForCommands()
  watchScans()
  void useStore.getState().init()
}

createRoot(document.getElementById('root')!).render(<StrictMode>{unlocking ? <UnlockView /> : <App />}</StrictMode>)
