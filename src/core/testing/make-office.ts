import { strToU8, zipSync } from 'fflate'

/**
 * Minimal real Office files for tests: just the XML parts the reader looks at, zipped as Word,
 * Excel and PowerPoint save them.
 */

/** Other files in the zip, like pictures (`word/media/image1.png`) or charts. */
type Files = Record<string, string | Uint8Array>

const zip = (files: Files): Uint8Array =>
  zipSync(
    Object.fromEntries(
      Object.entries(files).map(([path, file]) => [path, typeof file === 'string' ? strToU8(file) : file]),
    ),
  )

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'

/**
 * A Word document whose body is `body`, WordprocessingML with the `w:` prefix, with `links` its
 * relationships (`{ rId1: 'media/image1.png' }`) and `files` the files they point at.
 */
export const makeDocx = (body: string, links: Record<string, string> = {}, files: Files = {}): Uint8Array =>
  zip({
    'word/document.xml': `<?xml version="1.0"?><w:document ${W}><w:body>${body}</w:body></w:document>`,
    ...(Object.keys(links).length > 0 && { 'word/_rels/document.xml.rels': relsOf(links) }),
    ...files,
  })

/** A Word paragraph with a picture in it (`r:embed` relationship `id`), and alt text. */
export const wordPicture = (id: string, alt = ''): string =>
  `<w:p><w:r><w:drawing><wp:inline><wp:docPr id="1" name="Picture 1" descr="${alt}"/><a:graphic><a:graphicData>` +
  `<pic:pic><pic:nvPicPr><pic:cNvPr id="0" name="image.png"/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${id}"/></pic:blipFill></pic:pic>` +
  `</a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`

/** A Word paragraph with a chart in it (`r:id` relationship `id`). */
export const wordChart = (id: string): string =>
  `<w:p><w:r><w:drawing><wp:inline><wp:docPr id="2" name="Chart 1"/><a:graphic><a:graphicData><c:chart r:id="${id}"/></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`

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
const rels = (targets: string[]): string => relsOf(Object.fromEntries(targets.map((t, i) => [`rId${i + 1}`, t])))
const relsOf = (links: Record<string, string>): string =>
  `<Relationships>${Object.entries(links)
    .map(([id, target]) => `<Relationship Id="${id}" Target="${target}"/>`)
    .join('')}</Relationships>`

/**
 * The start of a PNG `width` by `height`, which is all that's read of its size; `tag` makes two of
 * the same size different pictures.
 */
export function fakePng(width: number, height: number, tag = 0): Uint8Array {
  const data = new Uint8Array(33)
  data.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52])
  const view = new DataView(data.buffer)
  view.setUint32(16, width)
  view.setUint32(20, height)
  data[32] = tag
  return data
}

/** A chart's XML: one kind, its categories, and each series' name and values. */
export function chartXml(chart: {
  title?: string
  kind?: string
  categories: string[]
  series: { name: string; values: number[] }[]
  format?: string
}): string {
  const points = (values: (string | number)[]): string =>
    values.map((v, i) => `<c:pt idx="${i}"><c:v>${v}</c:v></c:pt>`).join('')
  const kind = chart.kind ?? 'barChart'
  const title = chart.title
    ? `<c:title><c:tx><c:rich><a:p><a:r><a:t>${chart.title}</a:t></a:r></a:p></c:rich></c:tx></c:title>`
    : '<c:autoTitleDeleted val="1"/>'
  const series = chart.series
    .map(
      (s, i) =>
        `<c:ser><c:idx val="${i}"/><c:tx><c:strRef><c:strCache><c:pt idx="0"><c:v>${s.name}</c:v></c:pt></c:strCache></c:strRef></c:tx>` +
        `<c:cat><c:strRef><c:strCache>${points(chart.categories)}</c:strCache></c:strRef></c:cat>` +
        `<c:val><c:numRef><c:numCache><c:formatCode>${chart.format ?? 'General'}</c:formatCode>${points(s.values)}</c:numCache></c:numRef></c:val></c:ser>`,
    )
    .join('')
  const direction = kind === 'barChart' ? '<c:barDir val="col"/>' : ''
  return `<c:chartSpace><c:chart>${title}<c:plotArea><c:${kind}>${direction}${series}</c:${kind}><c:valAx><c:title><c:tx><c:rich><a:p><a:r><a:t>Axis</a:t></a:r></a:p></c:rich></c:tx></c:title></c:valAx></c:plotArea></c:chart></c:chartSpace>`
}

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

/** A picture on a slide (`r:embed` relationship `id`), with alt text. */
export const slidePicture = (id: string, alt = ''): string =>
  `<p:pic><p:nvPicPr><p:cNvPr id="4" name="Picture 3" descr="${alt}"/></p:nvPicPr><p:blipFill><a:blip r:embed="${id}"/></p:blipFill></p:pic>`

/** A chart on a slide (`r:id` relationship `id`). */
export const slideChart = (id: string, alt = ''): string =>
  `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="5" name="Chart 4" descr="${alt}"/></p:nvGraphicFramePr><a:graphic><a:graphicData><c:chart r:id="${id}"/></a:graphicData></a:graphic></p:graphicFrame>`

/**
 * A PowerPoint deck: each slide's paragraphs, then `shapes` (XML, like slidePicture), its
 * relationships (`links`) and its speaker notes if any; `files` are the files links point at.
 */
export function makePptx(
  slides: { text: string[]; notes?: string; shapes?: string; links?: Record<string, string> }[],
  files: Files = {},
): Uint8Array {
  const A = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"'
  const paragraphs = (lines: string[]): string => lines.map((l) => `<a:p><a:r><a:t>${l}</a:t></a:r></a:p>`).join('')
  const parts: Files = {
    ...files,
    'ppt/presentation.xml': `<p:presentation ${R}><p:sldIdLst>${slides.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 1}"/>`).join('')}</p:sldIdLst></p:presentation>`,
    'ppt/_rels/presentation.xml.rels': rels(slides.map((_, i) => `slides/slide${i + 1}.xml`)),
  }
  slides.forEach((slide, i) => {
    parts[`ppt/slides/slide${i + 1}.xml`] =
      `<p:sld ${A}><p:cSld><p:spTree>${paragraphs(slide.text)}${slide.shapes ?? ''}</p:spTree></p:cSld></p:sld>`
    const links = { ...slide.links, ...(slide.notes && { rIdNotes: `../notesSlides/notesSlide${i + 1}.xml` }) }
    if (Object.keys(links).length > 0) parts[`ppt/slides/_rels/slide${i + 1}.xml.rels`] = relsOf(links)
    if (!slide.notes) return
    // Notes slides carry the slide number as a field, which the reader leaves out.
    parts[`ppt/notesSlides/notesSlide${i + 1}.xml`] =
      `<p:notes ${A}>${paragraphs([slide.notes])}<a:p><a:fld type="slidenum"><a:t>${i + 1}</a:t></a:fld></a:p></p:notes>`
  })
  return zip(parts)
}

/** An OpenDocument file (8.11): `body` is what goes inside `office:body`, and `manifest` its manifest. */
export const makeOdf = (body: string, manifest = '<manifest:manifest/>'): Uint8Array =>
  zip({
    mimetype: 'application/vnd.oasis.opendocument.text',
    'content.xml': `<?xml version="1.0"?><office:document-content><office:body>${body}</office:body></office:document-content>`,
    'META-INF/manifest.xml': manifest,
  })
