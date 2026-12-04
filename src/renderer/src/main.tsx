import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { useStore } from './lib/store'
import './styles.css'

// Outside React, so it runs once: StrictMode runs effects twice in development, which would
// subscribe to main's events twice.
void useStore.getState().init()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
