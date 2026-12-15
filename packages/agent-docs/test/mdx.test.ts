import { describe, expect, test } from 'bun:test'
import { codeBlock, inlineCode, table } from '../src/index.js'
import { type ComponentMarkdown, mdxToMarkdown } from '../src/mdx.js'
import { site } from './kite.js'

const components: Record<string, ComponentMarkdown> = {
  Code: (element) => codeBlock(element.required('text'), 'ts'),
  Lines: () => codeBlock('a\n\nb'),
  Key: (element) => inlineCode(element.children()),
  Note: (element) => element.children().replace(/^/gm, '> ').replace(/ +$/gm, ''),
  Show: (element) => JSON.stringify(element.attribute('value') ?? null),
}

/** The Markdown of a page whose head and h1 don't matter. */
function body(mdx: string, format: 'md' | 'mdx' = 'mdx') {
  const { markdown } = mdxToMarkdown(`# Page\n\nOpening.\n\n${mdx}`, { components, link: site.link, format })
  return markdown.slice('# Page\n\nOpening.\n\n'.length)
}

describe('the page', () => {
  test('keeps what its author wrote, byte for byte, without its metadata and imports', () => {
    const prose = '# Install\n\n*  Odd   bullets*\n\n| a|b |\n|-|-|\n| 1 | 2|\n\n```js\nimport x from "y"\nexport const z = { a: "<Note>" }\n```\n'
    const source = `import { x } from './x'\nexport const metadata = { title: 'Install', 'description': \`How to.\` }\n\n${prose}`
    expect(mdxToMarkdown(source)).toEqual({ title: 'Install', description: 'How to.', markdown: prose })
  })

  test('takes its title and description from frontmatter, or from its own words', () => {
    expect(mdxToMarkdown('---\ntitle: Install\ndescription: How to.\n---\n\n# Installing\n\nText.')).toMatchObject({
      title: 'Install',
      description: 'How to.',
      markdown: '# Installing\n\nText.',
    })
    expect(mdxToMarkdown('# The `chart()`\nfunction\n\nDraws an\narray of *numbers*.\n\nMore.')).toMatchObject({
      title: 'The chart()',
      description: 'function',
    })
    expect(mdxToMarkdown('# chart()\n\nDraws an\narray of *numbers*.\n\nMore.').description).toBe('Draws an array of numbers.')
  })

  test('says what is missing, or what only rendering could know', () => {
    expect(() => mdxToMarkdown('Text.')).toThrow('needs a title')
    expect(() => mdxToMarkdown('# Title\n\n- a list')).toThrow('needs a description')
    expect(() => mdxToMarkdown("export const metadata = { title: 'A', description: text }\n\n# A\n\nText.")).toThrow(
      '`description` must be written out',
    )
    expect(() => mdxToMarkdown('---\ntitle: 2.0\n---\n\n# A\n\nText.')).toThrow('`title` must be written out')
  })

  test('in plain Markdown, `<`, `{` and `import` are only text', () => {
    const source = '---\ntitle: Types\n---\n\n# Types\n\nAn Array<T> of {x}.\n\nimport it\n\n<!-- kept -->\n\n[a](/install)\n'
    expect(mdxToMarkdown(source, { format: 'md', link: site.link }).markdown).toBe(
      '# Types\n\nAn Array<T> of {x}.\n\nimport it\n\n<!-- kept -->\n\n[a](https://kite.example/install.md)\n',
    )
    expect(() => mdxToMarkdown(source)).toThrow()
  })
})

describe('links', () => {
  test.each([
    ['[Install](/install)', '[Install](https://kite.example/install.md)'],
    ['[/install](/install "/install")', '[/install](https://kite.example/install.md "/install")'],
    ['[a][1]\n\n[1]: /install \'t\'', "[a][1]\n\n[1]: https://kite.example/install.md 't'"],
    ['[a](</install>)', '[a](<https://kite.example/install.md>)'],
    ['![/logo.png](/logo.png)', '![/logo.png](https://kite.example/logo.png)'],
    ['[![logo](/logo.png)](/install)', '[![logo](https://kite.example/logo.png)](https://kite.example/install.md)'],
    ['| [a](/install) |\n| --- |\n| [b](/pricing) |', '| [a](https://kite.example/install.md) |\n| --- |\n| [b](https://kite.example/pricing) |'],
    ['x[^1]\n\n[^1]: [a](/install)', 'x[^1]\n\n[^1]: [a](https://kite.example/install.md)'],
    ['`[a](/install)` and [b](#b), https://example.com', '`[a](/install)` and [b](#b), https://example.com'],
  ])('%p', (mdx, markdown) => expect(body(mdx)).toBe(markdown))

  test('whose URL is escaped are named, not guessed at', () => {
    expect(() => body('[a](/in\\_stall)')).toThrow("Can't find the link to /in_stall on line 5")
  })
})

describe('components', () => {
  test('become their Markdown form, in a block or in a sentence', () => {
    expect(body('<Code text="a" />\n\nPress <Key>[K](/install)</Key> now.')).toBe(
      '```ts\na\n```\n\nPress `[K](https://kite.example/install.md)` now.',
    )
    expect(body('<>\n  *Fragments* are their children.\n</>')).toBe('*Fragments* are their children.')
  })

  test('without a form fail, wherever they are', () => {
    for (const mdx of ['<Chart />', '- a\n\n  <Chart />', 'In a <Chart /> sentence', '<Note>\n  <Chart />\n</Note>', '<toString />']) {
      expect(() => body(mdx)).toThrow('has no Markdown form. Add one to `components`.')
    }
  })

  test('stay inside the list or quote they are in', () => {
    expect(body('1. One\n\n   <Lines />\n\n2. Two')).toBe('1. One\n\n   ```\n   a\n\n   b\n   ```\n\n2. Two')
    expect(body('> Quoted\n>\n> <Lines />\n>\n> More')).toBe('> Quoted\n>\n> ```\n> a\n>\n> b\n> ```\n>\n> More')
    expect(body('- <Lines />')).toBe('- ```\n  a\n\n  b\n  ```')
  })

  test('on one line stay there, unless one of them is a block of Markdown', () => {
    expect(body('<Show value="a" /> <Show value="b" />')).toBe('"a" "b"')
    expect(body('<Code text="a" /><Code text="b" />')).toBe('```ts\na\n```\n\n```ts\nb\n```')
    expect(body('- <Show value="a" /><Code text="b" />')).toBe('- "a"\n\n  ```ts\n  b\n  ```')
    expect(body('<Code text="a" /><Show value="b" />')).toBe('```ts\na\n```\n\n"b"')
  })

  test('get their children without the indentation or quote around them', () => {
    const children = 'One\ntwo.\n\n```js\nif (a) {\n  b\n}\n```\n\n<Code text="c" />'
    const indented = children.replace(/^(?=.)/gm, '  ')
    const markdown = '> One\n> two.\n>\n> ```js\n> if (a) {\n>   b\n> }\n> ```\n>\n> ```ts\n> c\n> ```'
    expect(body(`<Note>\n${indented}\n</Note>`)).toBe(markdown)
    expect(body(`- Item\n\n${`<Note>\n${indented}\n</Note>`.replace(/^(?=.)/gm, '  ')}`)).toBe(
      `- Item\n\n${markdown.replace(/^/gm, '  ')}`,
    )
    expect(body(`<Note>\n${indented}\n</Note>`.replace(/^/gm, '> '))).toBe(markdown.replace(/^/gm, '> '))
  })

  test('read their attributes as text', () => {
    expect(body('<Show value="a" /> <Show /> <Show value /> <Show value={\'b\'} /> <Show value={3} /> <Show value={`c`} />')).toBe(
      '"a" null "" "b" "3" "c"',
    )
    expect(() => body('<Show value={props.x} />')).toThrow('<Show value={props.x}> has no Markdown form')
    expect(() => body('<Code />')).toThrow('<Code> needs a `text`')
  })
})

describe('expressions', () => {
  test('written out are their text, and comments are nothing', () => {
    expect(body("{/* note */}\n\nUse {'{'}x{'}'}{/* note */}, {`a`} or {2}.\n\n{'A block'}")).toBe('Use {x}, a or 2.\n\nA block')
  })

  test('leave what they are nested in as it was', () => {
    expect(body('> One\n>\n> {/* note */}\n>\n> Two')).toBe('> One\n>\n> \n>\n> Two')
    expect(body('- One\n\n  {/* note */}\n\n  Two')).toBe('- One\n\n  \n\n  Two')
  })

  test('that only rendering could evaluate fail', () => {
    for (const mdx of ['{props.x}', 'In {1 + 1} text', `{\`\${x}\`}`, '{items.map((x) => x)}']) {
      expect(() => body(mdx)).toThrow('has no Markdown form. Write its value on the page')
    }
  })
})

describe('writing', () => {
  test('code survives the backticks in it', () => {
    expect(codeBlock('```js\nx\n```', 'md')).toBe('````md\n```js\nx\n```\n````')
    expect(codeBlock('x')).toBe('```\nx\n```')
    expect(inlineCode('a')).toBe('`a`')
    expect(inlineCode('`a`')).toBe('`` `a` ``')
  })

  test('a table cell stays one cell', () => {
    expect(table(['Type', 'Default'], [['`"a" | "b"`', 'on\ntwo lines']])).toBe(
      '| Type | Default |\n| --- | --- |\n| `"a" \\| "b"` | on two lines |',
    )
  })
})
