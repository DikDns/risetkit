import { toSafeExternalUrl } from "@/lib/provider-label";

export type InlineToken =
  | { type: "text"; value: string }
  | { type: "code"; value: string }
  | { type: "strong"; children: InlineToken[] }
  | { type: "em"; children: InlineToken[] }
  | { type: "strike"; children: InlineToken[] }
  | { type: "link"; href: string; children: InlineToken[] };

export type MarkdownBlock =
  | { type: "heading"; level: 1 | 2 | 3 | 4 | 5 | 6; children: InlineToken[] }
  | { type: "paragraph"; children: InlineToken[] }
  | { type: "code"; language: string | null; code: string }
  | { type: "blockquote"; blocks: MarkdownBlock[] }
  | { type: "list"; ordered: boolean; items: InlineToken[][] }
  | { type: "hr" };

const HEADING_PATTERN = /^(#{1,6})\s+(.*?)\s*#*$/;
const FENCE_OPEN_PATTERN = /^```([A-Za-z0-9_+-]*)\s*$/;
const FENCE_CLOSE_PATTERN = /^```\s*$/;
const HR_PATTERN = /^(?:[-*_]\s*){3,}$/;
const UL_ITEM_PATTERN = /^[-*+]\s+(.*)$/;
const OL_ITEM_PATTERN = /^\d+\.\s+(.*)$/;
const BLOCKQUOTE_PATTERN = /^>\s?(.*)$/;
const MAX_INLINE_DEPTH = 6;

const HTML_ESCAPE_MAP: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => HTML_ESCAPE_MAP[char] ?? char);
}

function pushText(tokens: InlineToken[], value: string) {
  if (!value) return;
  const last = tokens[tokens.length - 1];
  if (last?.type === "text") {
    last.value += value;
  } else {
    tokens.push({ type: "text", value });
  }
}

function isWordChar(char: string | undefined): boolean {
  return char !== undefined && /[A-Za-z0-9]/.test(char);
}

function findMatchingClosingParen(source: string, start: number): number {
  let depth = 0;
  for (let i = start; i < source.length; i += 1) {
    const ch = source[i];
    if (ch === "(") {
      depth += 1;
    } else if (ch === ")") {
      if (depth === 0) return i;
      depth -= 1;
    } else if (ch === "\n") {
      return -1;
    }
  }
  return -1;
}

function findClosingDelimiter(
  source: string,
  delimiter: string,
  from: number,
  requireBoundary: boolean,
): number {
  let idx = from;
  while (idx < source.length) {
    const found = source.indexOf(delimiter, idx);
    if (found === -1) return -1;
    const prev = source[found - 1];
    const next = source[found + delimiter.length];
    const valid =
      prev !== " " &&
      prev !== "\t" &&
      prev !== "\\" &&
      (!requireBoundary || !isWordChar(next));
    if (valid && found > from) {
      return found;
    }
    idx = found + delimiter.length;
  }
  return -1;
}

export function parseInlineTokens(input: string, depth = 0): InlineToken[] {
  const tokens: InlineToken[] = [];
  if (depth >= MAX_INLINE_DEPTH) {
    pushText(tokens, input);
    return tokens;
  }

  let i = 0;
  while (i < input.length) {
    const ch = input[i];

    // Backslash escape for punctuation
    if (ch === "\\" && i + 1 < input.length && /[\\`*_{}[\]()#+\-.!~]/.test(input[i + 1] ?? "")) {
      pushText(tokens, input[i + 1] ?? "");
      i += 2;
      continue;
    }

    // Inline code span
    if (ch === "`") {
      const end = input.indexOf("`", i + 1);
      if (end !== -1 && end > i + 1) {
        tokens.push({ type: "code", value: input.slice(i + 1, end) });
        i = end + 1;
        continue;
      }
    }

    // Markdown link: [label](url)
    if (ch === "[") {
      const labelEnd = input.indexOf("]", i + 1);
      if (labelEnd !== -1 && input[labelEnd + 1] === "(") {
        const urlEnd = findMatchingClosingParen(input, labelEnd + 2);
        if (urlEnd !== -1) {
          const rawLabel = input.slice(i + 1, labelEnd);
          const rawUrl = input.slice(labelEnd + 2, urlEnd).trim();
          const safeHref = toSafeExternalUrl(rawUrl);
          const children = parseInlineTokens(rawLabel, depth + 1);
          if (safeHref) {
            tokens.push({ type: "link", href: safeHref, children });
          } else {
            // Neutralize unsafe link protocols by rendering escaped label text only
            tokens.push(...children);
          }
          i = urlEnd + 1;
          continue;
        }
      }
    }

    // Bold + italic (***text***)
    if (input.startsWith("***", i)) {
      const end = findClosingDelimiter(input, "***", i + 3, false);
      if (end !== -1) {
        tokens.push({
          type: "strong",
          children: [{ type: "em", children: parseInlineTokens(input.slice(i + 3, end), depth + 1) }],
        });
        i = end + 3;
        continue;
      }
    }

    // Bold (**text** or __text__)
    if (input.startsWith("**", i) || (input.startsWith("__", i) && !isWordChar(input[i - 1]))) {
      const delimiter = input.startsWith("**", i) ? "**" : "__";
      const end = findClosingDelimiter(input, delimiter, i + 2, delimiter === "__");
      if (end !== -1 && input[i + 2] !== " " && input[i + 2] !== "\t") {
        tokens.push({
          type: "strong",
          children: parseInlineTokens(input.slice(i + 2, end), depth + 1),
        });
        i = end + 2;
        continue;
      }
    }

    // Strikethrough (~~text~~)
    if (input.startsWith("~~", i)) {
      const end = findClosingDelimiter(input, "~~", i + 2, false);
      if (end !== -1) {
        tokens.push({
          type: "strike",
          children: parseInlineTokens(input.slice(i + 2, end), depth + 1),
        });
        i = end + 2;
        continue;
      }
    }

    // Italic (*text* or _text_)
    if (
      (ch === "*" && input[i + 1] !== "*") ||
      (ch === "_" && input[i + 1] !== "_" && !isWordChar(input[i - 1]))
    ) {
      const delimiter = ch;
      if (input[i + 1] !== " " && input[i + 1] !== "\t") {
        const end = findClosingDelimiter(input, delimiter, i + 1, delimiter === "_");
        if (end !== -1) {
          tokens.push({
            type: "em",
            children: parseInlineTokens(input.slice(i + 1, end), depth + 1),
          });
          i = end + 1;
          continue;
        }
      }
    }

    pushText(tokens, ch ?? "");
    i += 1;
  }

  return tokens;
}

function isBlockBoundary(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed) return true;
  return (
    FENCE_OPEN_PATTERN.test(trimmed) ||
    HEADING_PATTERN.test(trimmed) ||
    HR_PATTERN.test(trimmed) ||
    BLOCKQUOTE_PATTERN.test(trimmed) ||
    UL_ITEM_PATTERN.test(trimmed) ||
    OL_ITEM_PATTERN.test(trimmed)
  );
}

export function parseMarkdownBlocks(source: string): MarkdownBlock[] {
  const normalized = source.replace(/\r\n?/g, "\n");
  const lines = normalized.split("\n");
  const blocks: MarkdownBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i] ?? "";
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Fenced code block
    const fenceMatch = FENCE_OPEN_PATTERN.exec(trimmed);
    if (fenceMatch) {
      const language = fenceMatch[1] ? fenceMatch[1] : null;
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !FENCE_CLOSE_PATTERN.test((lines[i] ?? "").trim())) {
        codeLines.push(lines[i] ?? "");
        i += 1;
      }
      if (i < lines.length) i += 1; // consume closing fence
      blocks.push({ type: "code", language, code: codeLines.join("\n") });
      continue;
    }

    // Heading
    const headingMatch = HEADING_PATTERN.exec(trimmed);
    if (headingMatch) {
      const level = Math.min(6, Math.max(1, (headingMatch[1] ?? "#").length)) as 1 | 2 | 3 | 4 | 5 | 6;
      blocks.push({ type: "heading", level, children: parseInlineTokens(headingMatch[2] ?? "") });
      i += 1;
      continue;
    }

    // Horizontal rule
    if (HR_PATTERN.test(trimmed)) {
      blocks.push({ type: "hr" });
      i += 1;
      continue;
    }

    // Blockquote
    if (BLOCKQUOTE_PATTERN.test(trimmed)) {
      const quoteLines: string[] = [];
      while (i < lines.length) {
        const match = BLOCKQUOTE_PATTERN.exec((lines[i] ?? "").trim());
        if (!match) break;
        quoteLines.push(match[1] ?? "");
        i += 1;
      }
      blocks.push({ type: "blockquote", blocks: parseMarkdownBlocks(quoteLines.join("\n")) });
      continue;
    }

    // Unordered list
    if (UL_ITEM_PATTERN.test(trimmed)) {
      const items: InlineToken[][] = [];
      while (i < lines.length) {
        const match = UL_ITEM_PATTERN.exec((lines[i] ?? "").trim());
        if (!match) break;
        items.push(parseInlineTokens(match[1] ?? ""));
        i += 1;
      }
      blocks.push({ type: "list", ordered: false, items });
      continue;
    }

    // Ordered list
    if (OL_ITEM_PATTERN.test(trimmed)) {
      const items: InlineToken[][] = [];
      while (i < lines.length) {
        const match = OL_ITEM_PATTERN.exec((lines[i] ?? "").trim());
        if (!match) break;
        items.push(parseInlineTokens(match[1] ?? ""));
        i += 1;
      }
      blocks.push({ type: "list", ordered: true, items });
      continue;
    }

    // Paragraph (join consecutive plain lines until next blank/block boundary)
    const paragraphLines: string[] = [trimmed];
    i += 1;
    while (i < lines.length && !isBlockBoundary(lines[i] ?? "")) {
      paragraphLines.push((lines[i] ?? "").trim());
      i += 1;
    }
    blocks.push({ type: "paragraph", children: parseInlineTokens(paragraphLines.join(" ")) });
  }

  return blocks;
}

function renderInlineTokensToHtml(tokens: readonly InlineToken[]): string {
  return tokens
    .map((token) => {
      switch (token.type) {
        case "text":
          return escapeHtml(token.value);
        case "code":
          return `<code>${escapeHtml(token.value)}</code>`;
        case "strong":
          return `<strong>${renderInlineTokensToHtml(token.children)}</strong>`;
        case "em":
          return `<em>${renderInlineTokensToHtml(token.children)}</em>`;
        case "strike":
          return `<del>${renderInlineTokensToHtml(token.children)}</del>`;
        case "link": {
          const safeHref = toSafeExternalUrl(token.href);
          const inner = renderInlineTokensToHtml(token.children);
          if (!safeHref) return inner;
          return `<a href="${escapeHtml(safeHref)}" target="_blank" rel="noopener noreferrer">${inner}</a>`;
        }
      }
    })
    .join("");
}

function renderBlocksToHtml(blocks: readonly MarkdownBlock[]): string {
  return blocks
    .map((block) => {
      switch (block.type) {
        case "heading":
          return `<h${block.level}>${renderInlineTokensToHtml(block.children)}</h${block.level}>`;
        case "paragraph":
          return `<p>${renderInlineTokensToHtml(block.children)}</p>`;
        case "code": {
          const langAttr = block.language
            ? ` class="language-${escapeHtml(block.language)}"`
            : "";
          return `<pre><code${langAttr}>${escapeHtml(block.code)}</code></pre>`;
        }
        case "blockquote":
          return `<blockquote>${renderBlocksToHtml(block.blocks)}</blockquote>`;
        case "list": {
          const tag = block.ordered ? "ol" : "ul";
          const items = block.items
            .map((item) => `<li>${renderInlineTokensToHtml(item)}</li>`)
            .join("");
          return `<${tag}>${items}</${tag}>`;
        }
        case "hr":
          return "<hr />";
      }
    })
    .join("\n");
}

/**
 * Renders untrusted Markdown into strictly sanitized HTML.
 * All raw HTML tags/attributes are escaped and links are restricted to `http:` / `https:`.
 */
export function renderMarkdownToHtml(source: string): string {
  if (!source.trim()) return "";
  return renderBlocksToHtml(parseMarkdownBlocks(source));
}
