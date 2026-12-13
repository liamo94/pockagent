import { walk } from './office-files'

/**
 * Charts in Word and PowerPoint files (8.10). A chart isn't a picture: it's saved as XML with its
 * numbers in it (each series' cached values, so the file shows it without Excel), and the app
 * draws it. So it goes as text, a table of those numbers, which every model can read, and which
 * says more exactly what a picture of it would. See docs/concepts/context.md.
 */

/** Past this many categories, the rest of a chart's table is left out, and it says so. */
export const MAX_CHART_ROWS = 100

interface Series {
  name: string
  categories: Map<number, string>
  values: Map<number, string>
  /** Its values' number format, for percentages. */
  format: string
}

/** What a chart's XML element is called, by the word for its kind. */
const KINDS: Record<string, string> = {
  barChart: 'bar',
  bar3DChart: 'bar',
  lineChart: 'line',
  line3DChart: 'line',
  pieChart: 'pie',
  pie3DChart: 'pie',
  ofPieChart: 'pie',
  doughnutChart: 'doughnut',
  areaChart: 'area',
  area3DChart: 'area',
  scatterChart: 'scatter',
  radarChart: 'radar',
  bubbleChart: 'bubble',
  stockChart: 'stock',
  surfaceChart: 'surface',
  surface3DChart: 'surface',
}

/**
 * A chart as text: a line naming it, where it is, and its kind, then its numbers as a Markdown
 * table, a row per category and a column per series. `where` is ", slide 3" or "", and `alt` the
 * chart's alt text, used when it has no title. A chart that can't be read (a newer kind, like a
 * waterfall) is still named.
 */
export function chartText(source: string | null, where: string, alt?: string): string {
  const chart = source ? readChart(source) : null
  const title = chart?.title || alt
  const kind = chart?.kinds.length ? withArticle(`${chart.kinds.join(' and ')} chart`) : 'a chart'
  const named = `[Chart${where}: ${title ? `${title}, ${kind}` : kind}`
  const table = chart ? chartTable(chart.series) : ''
  return table ? `${named}]\n${table}` : `${named} (its numbers couldn't be read)]`
}

const withArticle = (words: string): string => `${/^[aeiou]/i.test(words) ? 'an' : 'a'} ${words}`

function readChart(source: string): { title: string; kinds: string[]; series: Series[] } {
  const path: string[] = []
  const kinds: string[] = []
  const series: Series[] = []
  let title = ''
  let current: Series | null = null
  /** Which part of a series is being read. */
  let part: 'name' | 'categories' | 'values' | null = null
  /** Category labels can have several levels; the first is the labels themselves. */
  let level = 0
  let point = 0
  let text = ''
  let inTitle = false
  let inValue = false
  let inFormat = false

  walk(source, {
    open: ({ name, attributes }) => {
      const parent = path.at(-1)
      path.push(name)
      if (name === 'title' && parent === 'chart') inTitle = true
      else if (KINDS[name] && parent === 'plotArea') kinds.push(KINDS[name])
      else if (name === 'barDir' && attributes.val === 'col' && kinds.at(-1) === 'bar')
        kinds[kinds.length - 1] = 'column'
      else if (name === 'ser') {
        current = { name: '', categories: new Map(), values: new Map(), format: '' }
        series.push(current)
      } else if (current && parent === 'ser') {
        part =
          name === 'tx'
            ? 'name'
            : name === 'cat' || name === 'xVal'
              ? 'categories'
              : name === 'val' || name === 'yVal'
                ? 'values'
                : null
        level = 0
      } else if (name === 'lvl') level++
      else if (name === 'pt') point = Number(attributes.idx ?? 0)
      else if (name === 'v' || (name === 't' && inTitle)) {
        inValue = true
        text = ''
      } else if (name === 'formatCode') inFormat = true
    },
    close: (name) => {
      path.pop()
      if (name === 'title' && path.at(-1) === 'chart') inTitle = false
      else if (name === 'ser') current = null
      else if (name === 'formatCode') inFormat = false
      else if (current && path.at(-1) === 'ser') part = null
      else if (name === 'v' || name === 't') {
        inValue = false
        if (inTitle) title += text
        else if (current && part === 'name') current.name += text
        else if (current && part === 'categories' && level <= 1) current.categories.set(point, text)
        else if (current && part === 'values') current.values.set(point, text)
      }
    },
    text: (t) => {
      if (inValue) text += t
      else if (inFormat && current && part === 'values') current.format += t
    },
  })
  return { title: title.trim(), kinds: [...new Set(kinds)], series }
}

/** The series as a Markdown table, or '' when there are no numbers. */
function chartTable(series: Series[]): string {
  const shown = series.filter((s) => s.values.size > 0)
  if (shown.length === 0) return ''
  const points = [...new Set(shown.flatMap((s) => [...s.values.keys(), ...s.categories.keys()]))].sort((a, b) => a - b)
  // A series without labels of its own shares another's.
  const label = (i: number): string => shown.find((s) => s.categories.has(i))?.categories.get(i) ?? String(i + 1)
  const cell = (text: string): string => text.replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim()
  const line = (cells: string[]): string => `| ${cells.map(cell).join(' | ')} |`
  const rows = points
    .slice(0, MAX_CHART_ROWS)
    .map((i) => line([label(i), ...shown.map((s) => number(s.values.get(i) ?? '', s.format))]))
  const more = points.length - MAX_CHART_ROWS
  return [
    line(['', ...shown.map((s, i) => s.name.trim() || `Series ${i + 1}`)]),
    line(Array(shown.length + 1).fill('---')),
    ...rows,
    ...(more > 0 ? [`[${more} more rows left out]`] : []),
  ].join('\n')
}

/** A cached value as the chart shows it: 0.25 in a percentage format is 25%, and no float noise. */
function number(value: string, format: string): string {
  const n = Number(value)
  if (value.trim() === '' || !Number.isFinite(n)) return value
  const round = (x: number): string => String(Number(x.toPrecision(12)))
  return format.includes('%') ? `${round(n * 100)}%` : round(n)
}
