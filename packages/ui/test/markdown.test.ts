import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderMarkdown } from '../src/components/markdown.ts';

test('publisher Markdown stays inside the page heading hierarchy and escapes raw HTML', () => {
  const html = renderMarkdown('# Release notes\n\n<script>document.write("unsafe")</script>\n\n[Bad link](javascript:alert%281%29)');
  assert.match(html, /<h3>Release notes<\/h3>/);
  assert.doesNotMatch(html, /<script|href="javascript:/i);
  assert.match(html, /&lt;script&gt;/);
});
