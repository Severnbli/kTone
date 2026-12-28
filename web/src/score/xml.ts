import { SaxesParser } from 'saxes';
import { scoreLimits } from './model';

export interface ElementNode {
  name: string;
  attributes: Record<string, string>;
  children: ElementNode[];
  text: string;
}

export function parseXml(bytes: Uint8Array): ElementNode {
  const parser = new SaxesParser();
  const stack: ElementNode[] = [];
  let root: ElementNode | undefined;
  let count = 0;
  parser.on('doctype', (declaration) => {
    // Saxes never fetches external DTDs. Allow only the standard partwise declaration.
    if (
      !/^score-partwise\s+PUBLIC\s+"-\/\/Recordare\/\/DTD MusicXML [\d.]+ Partwise\/\/EN"\s+"https?:\/\/www\.musicxml\.org\/dtds\/partwise\.dtd"\s*$/.test(
        declaration.trim(),
      )
    ) {
      throw new Error('Unsupported XML declaration');
    }
  });
  parser.on('opentag', (tag) => {
    if (
      ++count > 500000 ||
      stack.length >= 64 ||
      Object.keys(tag.attributes).length > 32 ||
      Object.values(tag.attributes).some((value) => value.length > scoreLimits.text) ||
      tag.name.length > 128
    )
      throw new Error('XML limits exceeded');
    const node = { name: tag.name, attributes: tag.attributes, text: '', children: [] };
    const parent = stack.at(-1);
    if (parent) parent.children.push(node);
    else root = node;
    stack.push(node);
  });
  function append(text: string) {
    const node = stack.at(-1);
    if (!node) return;
    if (node.text.length + text.length > scoreLimits.text) throw new Error('XML text too long');
    node.text += text;
  }
  parser.on('text', append);
  parser.on('cdata', append);
  parser.on('closetag', () => {
    stack.pop();
  });
  parser.write(new TextDecoder('utf-8', { fatal: true }).decode(bytes)).close();
  if (!root) throw new Error('Missing XML root');
  return root;
}

export function children(node: ElementNode, name: string) {
  return node.children.filter((child) => child.name === name);
}

export function child(node: ElementNode, name: string) {
  return node.children.find((child) => child.name === name);
}

export function text(node: ElementNode, name: string) {
  return child(node, name)?.text.trim();
}
