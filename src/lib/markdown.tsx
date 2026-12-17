import React from 'react';

/**
 * A small Markdown renderer for chat replies: headings, paragraphs, lists,
 * tables, fenced code, bold, italics, inline code and links. Never injects HTML.
 * `itemLink` turns a known item name in bold or in a table cell into a button.
 */
export interface MdOptions {
  itemLink?: (name: string) => (() => void) | null;
}

let key = 0;
const k = () => key++;

function inline(text: string, opts: MdOptions, linkWhole = false): React.ReactNode[] {
  if (linkWhole) {
    const plain = text.replace(/\*\*|__|`/g, '').trim();
    const go = opts.itemLink?.(plain);
    if (go) {
      return [
        <button key={k()} onClick={go} className="text-left text-plat-light hover:underline decoration-plat/40 underline-offset-2">
          {plain}
        </button>
      ];
    }
  }
  const out: React.ReactNode[] = [];
  const re = /(`[^`]+`)|(\*\*[^*]+\*\*)|(\*[^*\s][^*]*\*)|(\[[^\]]+\]\([^)\s]+\))/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const t = m[0];
    if (m[1]) out.push(<code key={k()} className="px-1 py-px rounded bg-white/[0.06] text-[0.9em] font-mono text-zinc-200">{t.slice(1, -1)}</code>);
    else if (m[2]) {
      const inner = t.slice(2, -2);
      const go = opts.itemLink?.(inner);
      out.push(
        go ? (
          <button key={k()} onClick={go} className="font-semibold text-plat-light hover:underline decoration-plat/40 underline-offset-2">{inner}</button>
        ) : (
          <strong key={k()} className="font-semibold text-white">{inner}</strong>
        )
      );
    } else if (m[3]) out.push(<em key={k()}>{t.slice(1, -1)}</em>);
    else if (m[4]) {
      const [, label, href] = /\[([^\]]+)\]\(([^)\s]+)\)/.exec(t)!;
      out.push(/^https?:\/\//.test(href)
        ? <a key={k()} href={href} target="_blank" rel="noreferrer" className="text-plat hover:underline">{label}</a>
        : label);
    }
    last = m.index + t.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

const splitRow = (row: string) => row.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim());

export function renderMarkdown(src: string, opts: MdOptions = {}): React.ReactNode {
  const lines = src.replace(/\r/g, '').split('\n');
  const blocks: React.ReactNode[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }
    const fence = /^```(\S*)/.exec(line);
    if (fence) {
      const body: string[] = [];
      i++;
      while (i < lines.length && !/^```/.test(lines[i])) body.push(lines[i++]);
      i++;
      blocks.push(
        <pre key={k()} className="my-2 p-3 rounded-lg bg-black/40 border border-white/[0.06] overflow-x-auto text-[12px] font-mono text-zinc-300">
          {body.join('\n')}
        </pre>
      );
      continue;
    }
    const h = /^(#{1,4})\s+(.*)/.exec(line);
    if (h) {
      const size = h[1].length <= 2 ? 'text-base' : 'text-sm';
      blocks.push(<div key={k()} className={`${size} font-semibold text-white mt-3 mb-1`}>{inline(h[2], opts)}</div>);
      i++;
      continue;
    }
    if (/^\s*\|/.test(line) && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1])) {
      const head = splitRow(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && /^\s*\|/.test(lines[i])) rows.push(splitRow(lines[i++]));
      blocks.push(
        <div key={k()} className="my-2 overflow-x-auto rounded-lg border border-white/[0.06]">
          <table className="w-full text-[12.5px]">
            <thead className="bg-white/[0.03]">
              <tr>{head.map(c => <th key={k()} className="text-left font-semibold text-zinc-300 px-3 py-1.5 whitespace-nowrap">{inline(c, opts)}</th>)}</tr>
            </thead>
            <tbody>
              {rows.map(r => (
                <tr key={k()} className="border-t border-white/[0.05]">
                  {r.map((c, ci) => <td key={k()} className="px-3 py-1.5 text-zinc-300 tabular-nums">{inline(c, opts, ci === 0)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }
    if (/^\s*([-*+]|\d+[.)])\s+/.test(line)) {
      const ordered = /^\s*\d/.test(line);
      const items: string[] = [];
      while (i < lines.length && /^\s*([-*+]|\d+[.)])\s+/.test(lines[i])) {
        let item = lines[i++].replace(/^\s*([-*+]|\d+[.)])\s+/, '');
        while (i < lines.length && /^\s{2,}\S/.test(lines[i]) && !/^\s*([-*+]|\d+[.)])\s+/.test(lines[i])) item += ' ' + lines[i++].trim();
        items.push(item);
      }
      const Tag = ordered ? 'ol' : 'ul';
      blocks.push(
        <Tag key={k()} className={`my-1.5 pl-5 space-y-1 ${ordered ? 'list-decimal' : 'list-disc'} marker:text-zinc-600`}>
          {items.map(it => <li key={k()}>{inline(it, opts)}</li>)}
        </Tag>
      );
      continue;
    }
    if (/^>\s?/.test(line)) {
      const quote: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) quote.push(lines[i++].replace(/^>\s?/, ''));
      blocks.push(<blockquote key={k()} className="my-2 pl-3 border-l-2 border-white/10 text-zinc-400">{inline(quote.join(' '), opts)}</blockquote>);
      continue;
    }
    const para: string[] = [];
    while (i < lines.length && lines[i].trim() && !/^(```|#{1,4}\s|\s*\||\s*([-*+]|\d+[.)])\s+|>)/.test(lines[i])) para.push(lines[i++]);
    if (!para.length) para.push(lines[i++]);
    blocks.push(<p key={k()} className="my-1.5">{inline(para.join(' '), opts)}</p>);
  }
  return blocks;
}
