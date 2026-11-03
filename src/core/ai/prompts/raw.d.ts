// Vite (and Vitest) load `file.md?raw` as a string.
declare module '*.md?raw' {
  const text: string
  export default text
}
