/**
 * A real, minimal PDF for tests: one page per string, each with that text on it. An empty string
 * makes a page with no text, like a scanned one.
 */
export function makePdf(pages: string[]): Uint8Array {
  const objects: string[] = []
  const add = (body: string): number => objects.push(body)
  const catalog = add('') // filled in once the page tree's number is known
  const font = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>')
  const tree = objects.length + 1 + pages.length * 2
  const pageIds = pages.map((text) => {
    const escaped = text.replace(/[\\()]/g, (c) => `\\${c}`)
    const stream = escaped ? `BT /F1 12 Tf 72 720 Td (${escaped}) Tj ET` : ''
    const content = add(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`)
    return add(
      `<< /Type /Page /Parent ${tree} 0 R /MediaBox [0 0 612 792] /Contents ${content} 0 R /Resources << /Font << /F1 ${font} 0 R >> >> >>`,
    )
  })
  add(`<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>`)
  objects[catalog - 1] = `<< /Type /Catalog /Pages ${tree} 0 R >>`

  let pdf = '%PDF-1.4\n'
  const offsets = objects.map((body, i) => {
    const offset = pdf.length
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`
    return offset
  })
  const xref = pdf.length
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  pdf += offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return new TextEncoder().encode(pdf)
}
