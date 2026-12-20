import { setLocale } from '@shared/locale'

// Dates and numbers in your Mac's language (13.15), set before any other module of the window's
// loads, so even one that makes a formatter as it loads gets it. main.tsx imports this first.
setLocale(window.pockagent.locale)
