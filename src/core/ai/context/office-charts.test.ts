import { describe, expect, it } from 'vitest'
import { chartXml } from '../../testing/make-office'
import { chartText, MAX_CHART_ROWS } from './office-charts'

describe('chartText (8.10)', () => {
  it('names the chart by its alt text when it has no title, and says what kinds it mixes', () => {
    const xml = chartXml({ kind: 'lineChart', categories: ['Jan'], series: [{ name: 'Visits', values: [5] }] }).replace(
      '</c:lineChart>',
      '</c:lineChart><c:areaChart><c:ser><c:val><c:numRef><c:numCache><c:pt idx="0"><c:v>2</c:v></c:pt></c:numCache></c:numRef></c:val></c:ser></c:areaChart>',
    )
    expect(chartText(xml, ', slide 2', 'Traffic')).toBe(
      '[Chart, slide 2: Traffic, a line and area chart]\n|  | Visits | Series 2 |\n| --- | --- | --- |\n| Jan | 5 | 2 |',
    )
  })

  it('leaves out rows past the limit, and says how many', () => {
    const categories = Array.from({ length: MAX_CHART_ROWS + 3 }, (_, i) => `D${i}`)
    const text = chartText(chartXml({ categories, series: [{ name: 'n', values: categories.map((_, i) => i) }] }), '')
    expect(text.split('\n').at(-1)).toBe('[3 more rows left out]')
    expect(text).toContain('| D99 | 99 |')
  })

  it('keeps the first level of labels that have several', () => {
    const xml =
      '<c:chartSpace><c:chart><c:plotArea><c:barChart><c:barDir val="bar"/><c:ser><c:cat><c:multiLvlStrRef><c:multiLvlStrCache>' +
      '<c:lvl><c:pt idx="0"><c:v>Q1</c:v></c:pt></c:lvl><c:lvl><c:pt idx="0"><c:v>2024</c:v></c:pt></c:lvl>' +
      '</c:multiLvlStrCache></c:multiLvlStrRef></c:cat><c:val><c:numRef><c:numCache><c:pt idx="0"><c:v>3</c:v></c:pt></c:numCache></c:numRef></c:val></c:ser></c:barChart></c:plotArea></c:chart></c:chartSpace>'
    expect(chartText(xml, '')).toBe('[Chart: a bar chart]\n|  | Series 1 |\n| --- | --- |\n| Q1 | 3 |')
  })
})
