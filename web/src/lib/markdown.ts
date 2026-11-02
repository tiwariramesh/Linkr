import DOMPurify from 'dompurify';
import { Marked } from 'marked';

// AI answers are Markdown. Rendered to HTML, links opening in a new tab, then sanitised like any
// other outside HTML.
const marked = new Marked({
  gfm: true,
  renderer: {
    link({ href, title, tokens }) {
      const text = this.parser.parseInline(tokens);
      const titleAttr = title ? ` title="${title.replace(/"/g, '&quot;')}"` : '';
      return `<a href="${href.replace(/"/g, '%22')}"${titleAttr} target="_blank" rel="noopener noreferrer">${text}</a>`;
    },
  },
});

export function markdownHtml(markdown: string): string {
  const html = marked.parse(markdown, { async: false });
  return DOMPurify.sanitize(html, { ADD_ATTR: ['target'] });
}
