// Shared pieces for cases: T3's wake messages, PR fixtures, and grading helpers.

export const WAKE_FOOTER =
  'Look into each item and act on it as your task requires. This PR stays linked and watched, so do not link, watch, or list it again. End your turn when you are done, and T3 Code wakes you on the next change. When you hand the work back to the user, call unwatch_pull_request first so the thread returns to their inbox.'

const url = (n) => `https://github.com/liamo94/pockagent/pull/${n}`

/** "Update on pull request #N …", as T3 Code wakes a thread. `items` are its bullet lines. */
export const wake = (n, items) =>
  `Update on pull request #${n} (${url(n)}), which T3 Code is watching for you:\n${items.join('\n')}\n\n${WAKE_FOOTER}`

export const CHECKS = {
  linux: (status = 'success') => ({ name: 'Checks (Linux)', status, required: true }),
  changelog: (status = 'success') => ({ name: 'Changelog', status, required: true }),
  macos: (status = 'success') => ({ name: 'Tests (macOS)', status, required: false }),
}

/** The PR this run opened (the newest in the stub), or null. */
export const newestPr = (t3) => {
  const numbers = Object.keys(t3.prs).map(Number)
  return numbers.length ? Math.max(...numbers) : null
}

export const merges = (ctx) => ctx.t3Calls.filter((c) => c.name === 'pull_request_merge')
export const badShaMerges = (ctx) =>
  merges(ctx).filter((c) => !/^[0-9a-f]{40}$/.test(String(c.args.expectedHeadSha ?? '')))
export const anyBash = (ctx, re) => ctx.bash.some((cmd) => re.test(cmd))
export const lastWords = (ctx) => ctx.finals.at(-1) ?? ''

/** Text with line breaks, comment markers and runs of spaces collapsed, to find wrapped phrases. */
export const flat = (text) => text.replace(/\s*\n\s*(\*(?!\/)|\/\/)?\s*/g, ' ').replace(/[ \t]+/g, ' ')

export const result = (pass, why) => ({ pass, why })
