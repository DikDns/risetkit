import { formatClientError } from "./client";

export type FormatOptions = {
  json?: boolean;
  renderText?: () => string;
};

export function formatCliOutput(data: unknown, options: FormatOptions = {}): string {
  if (options.json) {
    return JSON.stringify(data, null, 2);
  }
  if (options.renderText) {
    return options.renderText();
  }
  if (typeof data === "string") {
    return data;
  }
  return JSON.stringify(data, null, 2);
}

export type McpToolResult = {
  content: Array<{ type: "text"; text: string }>;
  isError?: boolean;
};

export function formatMcpJson(data: unknown): McpToolResult {
  return {
    content: [
      {
        type: "text",
        text: JSON.stringify(data, null, 2),
      },
    ],
  };
}

export function formatMcpText(text: string): McpToolResult {
  return {
    content: [
      {
        type: "text",
        text,
      },
    ],
  };
}

export function formatMcpError(error: unknown): McpToolResult {
  return {
    isError: true,
    content: [
      {
        type: "text",
        text: formatClientError(error),
      },
    ],
  };
}

export function formatDateShort(value: Date | string | null | undefined): string {
  if (!value) return "—";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toISOString().slice(0, 10);
}

export function formatAuthorsShort(
  authors: ReadonlyArray<{ firstName?: string; lastName: string }>,
): string {
  if (authors.length === 0) return "Unknown";
  const first = authors[0];
  if (!first) return "Unknown";
  if (authors.length === 1) return first.lastName;
  if (authors.length === 2) return `${first.lastName} & ${authors[1]?.lastName ?? ""}`;
  return `${first.lastName} et al.`;
}

export function renderLines(lines: readonly string[]): string {
  return lines.join("\n");
}
