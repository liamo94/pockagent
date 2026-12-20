// CHANGELOG.md, the notes for people using pockagent (13.2). docs/HISTORY.md is ours.
//
//   node scripts/changelog.mjs check            CHANGELOG.md is in shape (pnpm test runs this)
//   node scripts/changelog.mjs pr [base]        fails if this branch changes the app but not the
//                                               notes under Unreleased (CI runs it on pull requests)
//   node scripts/changelog.mjs release 0.9.1    Unreleased becomes 0.9.1 with today's date, and
//                                               package.json's version becomes 0.9.1
//   node scripts/changelog.mjs notes 0.9.1      prints 0.9.1's notes, for its GitHub release
//
// Each pull request that changes what you see or do adds its line under `## Unreleased` as it
// goes. One that doesn't (tests, docs, a refactor) skips the `pr` check with CHANGELOG_SKIP=1,
// which CI sets for a pull request labelled "no changelog". `--file` and `--package` point at
// other files, for src/main/changelog.test.ts.
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import console from 'node:console'
import process from 'node:process'

const UNRELEASED = 'Unreleased'
const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
]
// 0.9.1, or a beta for people who turn on Get betas: 0.9.1-beta.1.
const VERSION = /^\d+\.\d+\.\d+(-beta\.\d+)?$/
// `## 0.9.1 (20 December 2026)`
const RELEASED = /^(\d+\.\d+\.\d+(?:-beta\.\d+)?) \((\d{1,2} [A-Z][a-z]+ \d{4})\)$/

/** The `## ` sections, in order, each with its heading and the text under it. */
function sections(text) {
  const parts = text.split(/^## /m)
  return parts.slice(1).map((part) => {
    const newline = part.indexOf('\n')
    const heading = (newline === -1 ? part : part.slice(0, newline)).trim()
    const body = newline === -1 ? '' : part.slice(newline + 1).trim()
    return { heading, body }
  })
}

/** Orders versions: -1, 0 or 1. A beta comes before its release. */
function compare(a, b) {
  const [coreA, betaA] = a.split('-beta.')
  const [coreB, betaB] = b.split('-beta.')
  const numsA = coreA.split('.').map(Number)
  const numsB = coreB.split('.').map(Number)
  for (let i = 0; i < 3; i++) if (numsA[i] !== numsB[i]) return numsA[i] < numsB[i] ? -1 : 1
  if (betaA === betaB) return 0
  if (betaA === undefined) return 1
  if (betaB === undefined) return -1
  return Number(betaA) < Number(betaB) ? -1 : 1
}

/** What's wrong with the changelog, or nothing. */
function problems(text, packageVersion) {
  const found = []
  if (!text.startsWith('# Changelog\n')) found.push('It should start with "# Changelog".')
  const all = sections(text)
  if (all[0]?.heading !== UNRELEASED) found.push(`Its first section should be "## ${UNRELEASED}".`)
  const released = all.filter((s) => s.heading !== UNRELEASED)
  let last = null
  for (const { heading, body } of released) {
    const match = RELEASED.exec(heading)
    if (!match) {
      found.push(`"## ${heading}" should read "## 0.9.1 (20 December 2026)".`)
      continue
    }
    const [, version, date] = match
    if (!MONTHS.includes(date.split(' ')[1])) found.push(`${version}'s date has no month: ${date}.`)
    if (!body) found.push(`${version} has no notes.`)
    if (last && compare(version, last) >= 0) found.push(`${version} should come before ${last}, newest first.`)
    last = version
  }
  const newest = released.length ? RELEASED.exec(released[0].heading)?.[1] : null
  if (newest && packageVersion && compare(packageVersion, newest) < 0) {
    found.push(`package.json's version, ${packageVersion}, is older than the newest notes, ${newest}.`)
  }
  return found
}

function today() {
  const now = new Date()
  return `${now.getDate()} ${MONTHS[now.getMonth()]} ${now.getFullYear()}`
}

/** The changelog with Unreleased's notes moved under `version`, and an empty Unreleased above. */
function release(text, version) {
  if (!VERSION.test(version)) throw new Error(`${version} isn't a version like 0.9.1 or 0.9.1-beta.1.`)
  const all = sections(text)
  if (all.some((s) => RELEASED.exec(s.heading)?.[1] === version)) throw new Error(`${version} is out already.`)
  if (!all[0]?.body) throw new Error(`There's nothing under "## ${UNRELEASED}" to release.`)
  return text.replace(/^## Unreleased\n/m, `## ${UNRELEASED}\n\n## ${version} (${today()})\n`)
}

function notes(text, version) {
  const found = sections(text).find((s) => RELEASED.exec(s.heading)?.[1] === version)
  if (!found) throw new Error(`CHANGELOG.md has no notes for ${version}.`)
  return found.body
}

// What people install: the app's code, the helper, its icons. Tests and docs aren't.
const USER_FACING = /^(src|native|resources)\//
const NOT_USER_FACING = /(\.test\.tsx?|\/__tests__\/.*)$/

/** Whether this branch changes the app without a line under Unreleased. */
function missingNotes(base, file) {
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  const changed = git('diff', '--name-only', `${base}...HEAD`).split('\n').filter(Boolean)
  const app = changed.filter((f) => USER_FACING.test(f) && !NOT_USER_FACING.test(f))
  if (!app.length) return null
  let before = ''
  try {
    before = git('show', `${git('merge-base', base, 'HEAD').trim()}:${file}`)
  } catch {
    // No changelog at the base: anything under Unreleased is new.
  }
  const unreleased = (text) => (sections(text)[0]?.heading === UNRELEASED ? sections(text)[0].body : '')
  const now = readFileSync(file, 'utf8')
  return unreleased(now) && unreleased(now) !== unreleased(before) ? null : app
}

function option(args, name, fallback) {
  const at = args.indexOf(name)
  if (at === -1) return fallback
  const [value] = args.splice(at, 2).slice(1)
  return value
}

function main() {
  const args = process.argv.slice(2)
  const file = option(args, '--file', 'CHANGELOG.md')
  const packageFile = option(args, '--package', 'package.json')
  const [command, arg] = args
  const text = readFileSync(file, 'utf8')
  const pkg = JSON.parse(readFileSync(packageFile, 'utf8'))

  if (command === 'check') {
    const found = problems(text, pkg.version)
    if (found.length) throw new Error(`${file}:\n- ${found.join('\n- ')}`)
  } else if (command === 'release') {
    const next = release(text, arg ?? '')
    if (compare(arg, pkg.version) < 0) throw new Error(`${arg} is older than package.json's ${pkg.version}.`)
    writeFileSync(file, next)
    // Only the version line changes, so package.json keeps its layout.
    const json = readFileSync(packageFile, 'utf8')
    writeFileSync(packageFile, json.replace(/("version":\s*")[^"]+"/, `$1${arg}"`))
    console.log(`${arg}: notes moved out of Unreleased, package.json updated. Tag it v${arg}.`)
  } else if (command === 'notes') {
    console.log(notes(text, arg ?? ''))
  } else if (command === 'pr') {
    if (process.env.CHANGELOG_SKIP === '1') return
    const app = missingNotes(arg ?? 'origin/main', file)
    if (app) {
      throw new Error(
        `This changes the app (${app.slice(0, 3).join(', ')}${app.length > 3 ? '…' : ''}) but adds nothing ` +
          `under "## ${UNRELEASED}" in ${file}. Add a line on what changes for people using it, or ` +
          `label the pull request "no changelog" if nothing does.`,
      )
    }
  } else {
    throw new Error('Usage: node scripts/changelog.mjs check | pr [base] | release <version> | notes <version>')
  }
}

try {
  main()
} catch (error) {
  console.error(error.message)
  process.exit(1)
}
