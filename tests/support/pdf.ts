/** Height of the gap between two paragraphs, in points. The extractor of PDF (agent-attachments) starts a new paragraph when the gap is over 1.8 times the height of the line, and 11 points x 1.8 is 19.8. */
const PARAGRAPH_GAP = 40
const LINE_START = 740

/** A PDF with one page per entry, each paragraph on its own line separated from the previous one by a paragraph gap. */
export function makePdf (pages: string[][]): Buffer {
    const objects: string[] = ['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Kids [${pages.map((_, index) => `${3 + index * 2} 0 R`).join(' ')}] /Count ${pages.length} >>`]
    const fontId = 3 + pages.length * 2

    pages.forEach((paragraphs, index) => {
        const operators = ['BT /F1 11 Tf', ...paragraphs.map((text, row) => `1 0 0 1 72 ${LINE_START - row * PARAGRAPH_GAP} Tm (${text.replace(/[()\\]/g, '\\$&')}) Tj`), 'ET'].join('\n')

        objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${4 + index * 2} 0 R /Resources << /Font << /F1 ${fontId} 0 R >> >> >>`)
        objects.push(`<< /Length ${operators.length} >>\nstream\n${operators}\nendstream`)
    })

    objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>')

    let output = '%PDF-1.4\n'
    const offsets: number[] = []

    objects.forEach((object, index) => {
        offsets.push(output.length)
        output += `${index + 1} 0 obj\n${object}\nendobj\n`
    })

    const xref = output.length
    output += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map(offset => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}`
    output += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`

    return Buffer.from(output, 'latin1')
}
