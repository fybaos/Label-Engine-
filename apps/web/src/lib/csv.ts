/**
 * Parses CSV text (RFC 4180): quoted fields, doubled quotes inside quotes,
 * commas and line breaks inside quotes, CRLF or LF endings, and a leading
 * byte-order mark. Returns rows of raw string cells; blank lines are skipped.
 */
export function parseCsv(text: string): string[][] {
  const out: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  let i = text.charCodeAt(0) === 0xfeff ? 1 : 0

  const endCell = () => {
    row.push(cell)
    cell = ''
  }
  const endRow = () => {
    endCell()
    if (row.length > 1 || row[0] !== '') out.push(row)
    row = []
  }

  for (; i < text.length; i++) {
    const ch = text[i]
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"'
          i++
        } else {
          quoted = false
        }
      } else {
        cell += ch
      }
    } else if (ch === '"') {
      quoted = true
    } else if (ch === ',') {
      endCell()
    } else if (ch === '\n') {
      endRow()
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i++
      endRow()
    } else {
      cell += ch
    }
  }
  if (cell !== '' || row.length) endRow()
  return out
}

/** Rows as objects keyed by the header row (cells trimmed). */
export function csvRecords(text: string): { header: string[]; records: Record<string, string>[] } {
  const [head, ...body] = parseCsv(text)
  const header = (head ?? []).map((h) => h.trim())
  const records = body.map((cells) => {
    const record: Record<string, string> = {}
    header.forEach((name, index) => {
      record[name] = (cells[index] ?? '').trim()
    })
    return record
  })
  return { header, records }
}
