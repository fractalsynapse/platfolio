import MarkdownIt from 'markdown-it';

const markdown = new MarkdownIt({ html: false, linkify: false });

export function renderMarkdown(source: string, firstLevel: 2 | 3 = 3): string {
  const environment = {};
  const tokens = markdown.parse(source, environment);
  // Documents can start at any source rank. Keep sibling ranks aligned
  // and never descend more than one level at a time.
  const outline: number[] = [];
  for (const token of tokens) {
    if (token.type !== 'heading_open' && token.type !== 'heading_close') continue;
    const rank = Number(token.tag.slice(1));
    if (token.type === 'heading_open') {
      while (outline.length && outline[outline.length - 1]! >= rank) outline.pop();
      outline.push(rank);
    }
    const level = Math.min(6, firstLevel + outline.length - 1);
    const original = Math.min(6, rank + 2);
    if (level !== original && token.type === 'heading_open') token.attrSet('class', 'document-heading-' + original);
    token.tag = 'h' + level;
  }
  return markdown.renderer.render(tokens, markdown.options, environment);
}
