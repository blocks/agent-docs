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
 * Applies edits to the source between two offsets, keeping everything else
 * byte for byte, so a representation reads the way its author wrote it.
 * Edits may not overlap.
 */
export function applyEdits(source: string, edits: Edit[], { start, end } = { start: 0, end: source.length }): string {
  const sorted = [...edits].sort((a, b) => a.start - b.start)
  let output = ''
  let at = start
  for (const edit of sorted) {
    if (edit.start < at) throw new Error(`Overlapping edits at offset ${edit.start}`)
    output += source.slice(at, edit.start) + edit.text
    at = edit.end
  }
  return output + source.slice(at, end)
}

/**
 * An edit that removes a block node and the blank lines after it. Nested in a
 * list item or quote, only the node goes, so the lines around it stay nested.
 */
export function removeBlock(source: string, node: Node): Edit {
  const { start, end } = span(node)
  const nested = start > 0 && source[start - 1] !== '\n'
  const blank = nested ? 0 : (/^(?:[ \t]*\r?\n)*/.exec(source.slice(end))?.[0].length ?? 0)
  return { start, end: end + blank, text: '' }
}

/** What each later line of a block repeats to stay inside its list item or quote, such as `  ` or `> `. */
function nestingAt(source: string, start: number): string {
  const line = source.slice(source.lastIndexOf('\n', start - 1) + 1, start)
  const markers = /^(?:[ \t]*(?:>|[-*+]|\d{1,9}[.)]))*[ \t]*/.exec(line)?.[0] ?? ''
  return markers.replace(/[^\s>]/g, ' ')
}

/** An edit that replaces a block node with Markdown of any length, nested as the node was. */
export function replaceBlock(source: string, node: Node, markdown: string): Edit {
  const { start, end } = span(node)
  const nesting = nestingAt(source, start)
  const text = markdown.replace(/\n(.*)/g, (_, line: string) => `\n${line ? nesting + line : nesting.trimEnd()}`)
  return { start, end, text }
}

/** Text that starts at a nested block, as it reads outside the block's list item, quote or indentation. */
export function unnest(source: string, node: Node, text: string): string {
  const nesting = nestingAt(source, span(node).start)
  if (!nesting) return text
  const repeated = nesting.includes('>') ? '[ \\t>]' : '[ \\t]'
  return text.replace(new RegExp(`\\n${repeated}{1,${nesting.length}}`, 'g'), '\n')
}

/**
 * An edit that replaces a link's, image's or definition's destination with
 * `url`. The destination is the first occurrence of the parsed URL after the
 * link's text, so a URL in the text or the title can't be mistaken for it.
 */
export function replaceDestination(source: string, node: Node & { url: string; children?: Node[] }, url: string): Edit {
  const { start, end } = span(node)
  const lastChild = node.children?.at(-1)
  let after = lastChild ? span(lastChild).end : start
  if (node.type === 'definition') after = source.indexOf(']:', start) + 2
  if (node.type === 'image') after = source.indexOf('](', start) + 2
  const at = source.indexOf(node.url, after)
  if (at === -1 || at + node.url.length > end) {
    throw new Error(`Can't find the link to ${node.url} on line ${node.position?.start.line}. Write its URL without escapes.`)
  }
  return { start: at, end: at + node.url.length, text: url }
}
