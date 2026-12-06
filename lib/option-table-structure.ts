/**
 * Search indexing for <OptionTable options={[[key, type, description, example], ...]} />.
 *
 * fumadocs' remarkStructure only stringifies literal string JSX attributes, so the
 * `options` expression (where most env vars and YAML keys live) never reached the
 * search index. This remark plugin reads the attribute's parsed expression and
 * attaches one content entry per row (`key type description`) as
 * `node.data.structuredData`, which remarkStructure's stringifier merges into the page
 * under the heading the table sits beneath. It must run before remarkStructure, which
 * is the case for source.config.ts `remarkPlugins`.
 */

type EstreeNode = {
  type: string
  value?: unknown
  elements?: (EstreeNode | null)[]
  quasis?: { value: { cooked?: string | null; raw: string } }[]
  expressions?: EstreeNode[]
  children?: EstreeNode[]
  expression?: EstreeNode
  left?: EstreeNode
  right?: EstreeNode
}

type JsxAttribute = {
  type: string
  name?: string
  value?:
    | { type?: string; data?: { estree?: { body?: { expression?: EstreeNode }[] } } }
    | string
    | null
}

type MdastNode = {
  type: string
  name?: string | null
  attributes?: JsxAttribute[]
  children?: MdastNode[]
  data?: Record<string, unknown>
}

export type OptionTableContent = { content: string }

/** The visible text a table cell expression contributes (string literals and JSX text). */
function cellText(node: EstreeNode | null | undefined): string {
  if (!node) return ''
  switch (node.type) {
    case 'Literal':
      return typeof node.value === 'string' ? node.value : ''
    case 'TemplateLiteral':
      return (node.quasis ?? []).map((q) => q.value.cooked ?? q.value.raw).join(' ')
    case 'JSXText':
      return typeof node.value === 'string' ? node.value : ''
    case 'JSXExpressionContainer':
      return cellText(node.expression)
    case 'BinaryExpression':
      return `${cellText(node.left)} ${cellText(node.right)}`
    case 'JSXElement':
    case 'JSXFragment':
      return (node.children ?? []).map(cellText).join(' ')
    default:
      return ''
  }
}

const squash = (text: string) => text.replaceAll(/\s+/g, ' ').trim()

/** One entry per row: key, type and description (the example column repeats the key). */
export function extractOptionRows(attribute: JsxAttribute | undefined): OptionTableContent[] {
  const value = attribute?.value
  if (!value || typeof value === 'string') return []
  const expression = value.data?.estree?.body?.[0]?.expression
  if (expression?.type !== 'ArrayExpression') return []
  const contents: OptionTableContent[] = []
  for (const row of expression.elements ?? []) {
    if (row?.type !== 'ArrayExpression') continue
    const [key, type, description] = row.elements ?? []
    const content = squash([key, type, description].map(cellText).join(' '))
    if (content) contents.push({ content })
  }
  return contents
}

function visit(node: MdastNode) {
  if (node.type === 'mdxJsxFlowElement' && node.name === 'OptionTable') {
    const attribute = node.attributes?.find(
      (a) => a.type === 'mdxJsxAttribute' && a.name === 'options',
    )
    const contents = extractOptionRows(attribute)
    if (contents.length > 0)
      node.data = { ...node.data, structuredData: { headings: [], contents } }
    return
  }
  for (const child of node.children ?? []) visit(child)
}

export function remarkOptionTableStructure() {
  return (tree: MdastNode) => visit(tree)
}
