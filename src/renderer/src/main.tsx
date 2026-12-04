import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { listenForCommands } from './lib/commands'
import { useStore } from './lib/store'
import './styles.css'

// Outside React, so it runs once: StrictMode runs effects twice in development, which would
// subscribe to main's events twice. Commands listen first, so none held back at launch are missed.
listenForCommands()
void useStore.getState().init()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
