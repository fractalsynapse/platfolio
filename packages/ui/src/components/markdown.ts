import MarkdownIt from 'markdown-it';

const markdown = new MarkdownIt({ html: false, linkify: false });

export function renderMarkdown(source: string): string {
  const environment = {};
  const tokens = markdown.parse(source, environment);
  // A publisher document sits below the listing title and its document heading.
  for (const token of tokens) {
    if (token.type === 'heading_open' || token.type === 'heading_close') {
      token.tag = 'h' + String(Math.min(6, Number(token.tag.slice(1)) + 2));
    }
  }
  return markdown.renderer.render(tokens, markdown.options, environment);
}
