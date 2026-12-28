const sanitizeHtml = require('sanitize-html');

const ALLOWED_TAGS = [
  'p',
  'br',
  'strong',
  'b',
  'em',
  'i',
  'u',
  's',
  'strike',
  'sub',
  'sup',
  'ul',
  'ol',
  'li',
  'blockquote',
  'code',
  'pre',
  'h3',
  'h4',
  'span',
  'div',
  'table',
  'thead',
  'tbody',
  'tr',
  'th',
  'td',
  'img',
  'hr',
];

const SANITIZE_OPTIONS = {
  allowedTags: ALLOWED_TAGS,
  allowedAttributes: {
    img: ['src', 'alt', 'title', 'width', 'height'],
    td: ['colspan', 'rowspan'],
    th: ['colspan', 'rowspan'],
    span: ['class'],
    code: ['class'],
    pre: ['class'],
  },
  allowedSchemes: ['https', 'http', 'data'],
  allowedSchemesByTag: {
    img: ['https', 'http', 'data'],
  },
  allowProtocolRelative: false,
  transformTags: {
    img(tagName, attribs) {
      const src = String(attribs.src || '').trim();
      const isSafeRelative = src.startsWith('/api/org/questions/media/');
      const isSafeRemote = /^https?:\/\//i.test(src);
      const isSafeDataImage = /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(src);
      if (!isSafeRelative && !isSafeRemote && !isSafeDataImage) {
        return { tagName: 'span', attribs: {} };
      }
      return { tagName, attribs: { ...attribs, src } };
    },
  },
};

function sanitizeHtmlContent(rawHtml) {
  if (!rawHtml) return '';
  return sanitizeHtml(String(rawHtml), SANITIZE_OPTIONS).trim();
}

const ENTITY_MAP = {
  '&nbsp;': ' ',
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&apos;': "'",
};

function htmlToPlainText(html) {
  if (!html) return '';
  let text = String(html)
    .replace(/<(br|\/p|\/div|\/li|\/tr|\/h[1-6])\b[^>]*>/gi, ' ')
    .replace(/<[^>]+>/g, ' ');
  text = text.replace(/&(nbsp|amp|lt|gt|quot|apos|#39);/gi, (m) => ENTITY_MAP[m.toLowerCase()] || ' ');
  text = text.replace(/&#(\d+);/g, (_, code) => {
    const num = Number.parseInt(code, 10);
    return Number.isFinite(num) ? String.fromCharCode(num) : ' ';
  });
  return text.replace(/\s+/g, ' ').trim();
}

module.exports = {
  sanitizeHtmlContent,
  htmlToPlainText,
};
