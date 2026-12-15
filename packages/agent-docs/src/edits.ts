// From johno/june@33402905 apps/www/app/markdown/edits.ts.
import type { Node } from 'unist'

/** A replacement of `source.slice(start, end)`. */
export interface Edit {
  start: number
  end: number
  text: string
}

/** A node's offsets in the source it was parsed from. */
export function span(node: Node): { start: number; end: number } {
  const start = node.position?.start.offset
  const end = node.position?.end.offset
  if (start === undefined || end === undefined) {
    throw new Error(`A ${node.type} node has no position to edit`)
  }
  return { start, end }
}

/**
 * Applies edits to the source, keeping everything else byte for byte, so a
 * representation reads the way its author wrote it. Edits may not overlap.
 */
export function applyEdits(source: string, edits: Edit[]): string {
  const sorted = [...edits].sort((a, b) => a.start - b.start)
  let output = ''
  let at = 0
  for (const edit of sorted) {
    if (edit.start < at) throw new Error(`Overlapping edits at offset ${edit.start}`)
    output += source.slice(at, edit.start) + edit.text
    at = edit.end
  }
  return output + source.slice(at)
}

/** An edit that removes a block node and the blank lines after it. */
export function removeBlock(source: string, node: Node): Edit {
  const { start, end } = span(node)
  const trailing = /^\s*/.exec(source.slice(end))?.[0].length ?? 0
  return { start, end: end + trailing, text: '' }
}

/**
 * An edit that replaces a link's or definition's destination with `url`. The
 * destination is the first occurrence of the parsed URL after the link's
 * text, so a URL in the text or the title can't be mistaken for it.
 */
export function replaceDestination(source: string, node: Node & { url: string; children?: Node[] }, url: string): Edit {
  const { start, end } = span(node)
  const lastChild = node.children?.at(-1)
  let after = lastChild ? span(lastChild).end : start
  if (node.type === 'definition') after = source.indexOf(']:', start) + 2
  const at = source.indexOf(node.url, after)
  if (at === -1 || at + node.url.length > end) {
    throw new Error(`Can't find the destination ${node.url} in its link at offset ${start}`)
  }
  return { start: at, end: at + node.url.length, text: url }
}
