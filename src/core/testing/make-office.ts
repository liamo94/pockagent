import { strToU8, zipSync } from 'fflate'

/**
 * Minimal real Office files for tests: just the XML parts the reader looks at, zipped as Word,
 * Excel and PowerPoint save them.
 */

const zip = (files: Record<string, string>): Uint8Array =>
  zipSync(Object.fromEntries(Object.entries(files).map(([path, xml]) => [path, strToU8(xml)])))

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'

/** A Word document whose body is `body`, WordprocessingML with the `w:` prefix. */
export const makeDocx = (body: string): Uint8Array =>
  zip({ 'word/document.xml': `<?xml version="1.0"?><w:document ${W}><w:body>${body}</w:body></w:document>` })

/** A Word paragraph, with a style (`Heading1`) or in a list. */
export function wordParagraph(text: string, options: { style?: string; list?: boolean } = {}): string {
  const props = [
    options.style ? `<w:pStyle w:val="${options.style}"/>` : '',
    options.list ? '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>' : '',
  ].join('')
  return `<w:p>${props ? `<w:pPr>${props}<w:tabs><w:tab w:val="left" w:pos="720"/></w:tabs></w:pPr>` : ''}<w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`
}

export const wordTable = (rows: string[][]): string =>
  `<w:tbl>${rows.map((row) => `<w:tr>${row.map((cell) => `<w:tc>${wordParagraph(cell)}</w:tc>`).join('')}</w:tr>`).join('')}</w:tbl>`

const R = 'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'
const rels = (targets: string[]): string =>
  `<Relationships>${targets.map((t, i) => `<Relationship Id="rId${i + 1}" Target="${t}"/>`).join('')}</Relationships>`

/**
 * An Excel workbook. Each sheet is rows of cells: a string goes in the shared strings, a number
 * stays a number, and `{ date }` is a serial number in a date style.
 */
export function makeXlsx(sheets: Record<string, (string | number | { date: number })[][]>): Uint8Array {
  const strings: string[] = []
  const names = Object.keys(sheets)
  const files: Record<string, string> = {
    'xl/workbook.xml': `<workbook ${R}><sheets>${names.map((n, i) => `<sheet name="${n}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': rels(names.map((_, i) => `worksheets/sheet${i + 1}.xml`)),
    'xl/styles.xml':
      '<styleSheet><numFmts><numFmt numFmtId="164" formatCode="&quot;Due&quot; dd/mm/yyyy"/></numFmts><cellXfs><xf numFmtId="0"/><xf numFmtId="164"/><xf numFmtId="4"/></cellXfs></styleSheet>',
  }
  names.forEach((name, i) => {
    const rows = sheets[name]!.map((row, r) => {
      const cells = row.map((value, c) => {
        const ref = `${String.fromCharCode(65 + c)}${r + 1}`
        if (typeof value === 'number') return `<c r="${ref}" s="2"><v>${value}</v></c>`
        if (typeof value === 'object') return `<c r="${ref}" s="1"><v>${value.date}</v></c>`
        if (value === '') return ''
        strings.push(value)
        return `<c r="${ref}" t="s"><v>${strings.length - 1}</v></c>`
      })
      return `<row r="${r + 1}">${cells.join('')}</row>`
    })
    files[`xl/worksheets/sheet${i + 1}.xml`] = `<worksheet><sheetData>${rows.join('')}</sheetData></worksheet>`
  })
  files['xl/sharedStrings.xml'] = `<sst>${strings.map((s) => `<si><t>${s}</t></si>`).join('')}</sst>`
  return zip(files)
}

/** A PowerPoint deck: each slide's paragraphs, and its speaker notes if any. */
export function makePptx(slides: { text: string[]; notes?: string }[]): Uint8Array {
  const A = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"'
  const paragraphs = (lines: string[]): string => lines.map((l) => `<a:p><a:r><a:t>${l}</a:t></a:r></a:p>`).join('')
  const files: Record<string, string> = {
    'ppt/presentation.xml': `<p:presentation ${R}><p:sldIdLst>${slides.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 1}"/>`).join('')}</p:sldIdLst></p:presentation>`,
    'ppt/_rels/presentation.xml.rels': rels(slides.map((_, i) => `slides/slide${i + 1}.xml`)),
  }
  slides.forEach((slide, i) => {
    files[`ppt/slides/slide${i + 1}.xml`] =
      `<p:sld ${A}><p:cSld><p:spTree>${paragraphs(slide.text)}</p:spTree></p:cSld></p:sld>`
    if (!slide.notes) return
    files[`ppt/slides/_rels/slide${i + 1}.xml.rels`] = rels([`../notesSlides/notesSlide${i + 1}.xml`])
    // Notes slides carry the slide number as a field, which the reader leaves out.
    files[`ppt/notesSlides/notesSlide${i + 1}.xml`] =
      `<p:notes ${A}>${paragraphs([slide.notes])}<a:p><a:fld type="slidenum"><a:t>${i + 1}</a:t></a:fld></a:p></p:notes>`
  })
  return zip(files)
}
