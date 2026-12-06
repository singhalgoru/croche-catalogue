import { Fragment, type ReactNode } from 'react';
import { parseRichTextBlocks, parseRichTextInline, type RichTextInline } from '../utils/richText';

function renderInline(tokens: RichTextInline[], keyPrefix: string): ReactNode[] {
  return tokens.map((token, index) => {
    if (token.type === 'text') return token.value;
    const Tag = token.type;
    return <Tag key={`${keyPrefix}-${index}`}>{renderInline(token.children, `${keyPrefix}-${index}`)}</Tag>;
  });
}

export default function RichTextContent({ value, className = '' }: { value: string; className?: string }) {
  return <div className={className}>{parseRichTextBlocks(value).map((block, index) => {
    if (block.type !== 'paragraph') {
      const List = block.type;
      return <List key={index} className={block.type === 'ul' ? 'list-disc pl-5' : 'list-decimal pl-5'}>
        {block.lines.map((item, itemIndex) => <li key={itemIndex}>{renderInline(parseRichTextInline(item), `list-${index}-${itemIndex}`)}</li>)}
      </List>;
    }
    return <p key={index}>{block.lines.map((text, lineIndex) => <Fragment key={lineIndex}>
      {lineIndex > 0 && <br />}{renderInline(parseRichTextInline(text), `paragraph-${index}-${lineIndex}`)}
    </Fragment>)}</p>;
  })}</div>;
}
