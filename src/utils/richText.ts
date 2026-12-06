export function richTextToPlainText(value: string) {
  return value
    .replace(/^\s*(?:[-*+]|\d+\.)\s+/gm, '')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/__(.+?)__/g, '$1')
    .replace(/\*(.+?)\*/g, '$1')
    .replace(/_(.+?)_/g, '$1')
    .trim();
}

export type RichTextInline = { type: 'text'; value: string } | { type: 'strong' | 'em'; children: RichTextInline[] };
export type RichTextBlock = { type: 'paragraph' | 'ul' | 'ol'; lines: string[] };

export function parseRichTextInline(value: string): RichTextInline[] {
  const tokens = /(\*\*[^*]+\*\*|__[^_]+__|\*[^*]+\*|_[^_]+_)/g;
  const result: RichTextInline[] = [];
  let start = 0;
  let match: RegExpExecArray | null;
  while ((match = tokens.exec(value))) {
    if (match.index > start) result.push({ type: 'text', value: value.slice(start, match.index) });
    const bold = match[0].startsWith('**') || match[0].startsWith('__');
    const markerLength = bold ? 2 : 1;
    result.push({ type: bold ? 'strong' : 'em', children: parseRichTextInline(match[0].slice(markerLength, -markerLength)) });
    start = match.index + match[0].length;
  }
  if (start < value.length) result.push({ type: 'text', value: value.slice(start) });
  return result;
}

export function parseRichTextBlocks(value: string): RichTextBlock[] {
  const lines = value.split(/\r?\n/);
  const blocks: RichTextBlock[] = [];
  const listPrefix = /^\s*(?:[-*+]|\d+\.)\s+/;
  for (let index = 0; index < lines.length;) {
    const unordered = /^\s*[-*+]\s+/.test(lines[index]);
    const ordered = /^\s*\d+\.\s+/.test(lines[index]);
    if (unordered || ordered) {
      const items: string[] = [];
      while (index < lines.length && listPrefix.test(lines[index])) {
        items.push(lines[index++].replace(listPrefix, ''));
      }
      blocks.push({ type: unordered ? 'ul' : 'ol', lines: items });
    } else if (!lines[index].trim()) {
      index += 1;
    } else {
      const paragraph: string[] = [];
      while (index < lines.length && lines[index].trim() && !listPrefix.test(lines[index])) {
        paragraph.push(lines[index++]);
      }
      blocks.push({ type: 'paragraph', lines: paragraph });
    }
  }
  return blocks;
}
