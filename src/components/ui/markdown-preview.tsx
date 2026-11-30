"use client";

import { Fragment, useId, useMemo, useState, type ReactNode } from "react";
import { cn } from "@/components/ui/cn";
import { Label } from "@/components/ui/label";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import {
  parseMarkdownBlocks,
  type InlineToken,
  type MarkdownBlock,
} from "@/lib/markdown";

function renderInline(tokens: readonly InlineToken[], keyPrefix: string): ReactNode[] {
  return tokens.map((token, index) => {
    const key = `${keyPrefix}-${index}`;
    switch (token.type) {
      case "text":
        return <Fragment key={key}>{token.value}</Fragment>;
      case "code":
        return (
          <code
            key={key}
            className="rounded border border-border-hairline bg-bg-canvas px-1 py-0.5 font-mono text-[11px] text-text-primary"
          >
            {token.value}
          </code>
        );
      case "strong":
        return (
          <strong key={key} className="font-semibold text-text-primary">
            {renderInline(token.children, key)}
          </strong>
        );
      case "em":
        return (
          <em key={key} className="italic">
            {renderInline(token.children, key)}
          </em>
        );
      case "strike":
        return (
          <del key={key} className="line-through opacity-80">
            {renderInline(token.children, key)}
          </del>
        );
      case "link":
        return (
          <a
            key={key}
            href={token.href}
            target="_blank"
            rel="noopener noreferrer"
            className="text-accent-primary underline underline-offset-2 transition-opacity duration-150 hover:opacity-80"
          >
            {renderInline(token.children, key)}
          </a>
        );
    }
  });
}

function renderBlocks(blocks: readonly MarkdownBlock[], keyPrefix: string): ReactNode[] {
  return blocks.map((block, index) => {
    const key = `${keyPrefix}-${index}`;
    switch (block.type) {
      case "heading": {
        const content = renderInline(block.children, key);
        if (block.level === 1) {
          return (
            <h1 key={key} className="text-[16px]/[1.25] font-semibold tracking-[-0.02em] text-text-primary">
              {content}
            </h1>
          );
        }
        if (block.level === 2) {
          return (
            <h2 key={key} className="text-[15px]/[1.25] font-semibold tracking-[-0.02em] text-text-primary">
              {content}
            </h2>
          );
        }
        if (block.level === 3) {
          return (
            <h3 key={key} className="text-[14px]/[1.3] font-semibold tracking-[-0.015em] text-text-primary">
              {content}
            </h3>
          );
        }
        return (
          <h4 key={key} className="text-[13px]/[1.35] font-semibold text-text-primary">
            {content}
          </h4>
        );
      }
      case "paragraph":
        return (
          <p key={key} className="text-[13px]/[1.55] text-text-primary">
            {renderInline(block.children, key)}
          </p>
        );
      case "code":
        return (
          <pre
            key={key}
            className="overflow-x-auto rounded-md border border-border-hairline bg-bg-canvas p-3 font-mono text-[12px]/[1.45] text-text-primary"
          >
            <code>{block.code}</code>
          </pre>
        );
      case "blockquote":
        return (
          <blockquote
            key={key}
            className="space-y-2 border-l-2 border-accent-primary pl-3 text-text-muted"
          >
            {renderBlocks(block.blocks, key)}
          </blockquote>
        );
      case "list": {
        const ListTag = block.ordered ? "ol" : "ul";
        return (
          <ListTag
            key={key}
            className={cn(
              "space-y-1 pl-5 text-[13px]/[1.5] text-text-primary",
              block.ordered ? "list-decimal" : "list-disc",
            )}
          >
            {block.items.map((item, itemIdx) => (
              <li key={`${key}-item-${itemIdx}`}>{renderInline(item, `${key}-item-${itemIdx}`)}</li>
            ))}
          </ListTag>
        );
      }
      case "hr":
        return <hr key={key} className="border-border-hairline" />;
    }
  });
}

export type MarkdownPreviewProps = {
  content: string;
  emptyText?: string;
  className?: string;
};

export function MarkdownPreview({
  content,
  emptyText = "Nothing to preview yet.",
  className,
}: MarkdownPreviewProps) {
  const blocks = useMemo(() => parseMarkdownBlocks(content), [content]);

  if (blocks.length === 0) {
    return <p className={cn("text-[12px]/[1.4] text-text-muted", className)}>{emptyText}</p>;
  }

  return <div className={cn("space-y-2.5 break-words", className)}>{renderBlocks(blocks, "md")}</div>;
}

export type MarkdownEditorFieldProps = {
  label?: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  rows?: number;
  disabled?: boolean;
  emptyPreviewText?: string;
  className?: string;
};

export function MarkdownEditorField({
  label,
  value,
  onChange,
  placeholder = "Write notes in Markdown…",
  rows = 6,
  disabled = false,
  emptyPreviewText = "Nothing to preview yet.",
  className,
}: MarkdownEditorFieldProps) {
  const [mode, setMode] = useState<"write" | "preview">("write");
  const textareaId = useId();

  return (
    <div className={cn("space-y-2", className)}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        {label ? <Label htmlFor={textareaId}>{label}</Label> : <span />}
        <Tabs value={mode} onValueChange={(next) => setMode(next === "preview" ? "preview" : "write")}>
          <TabsList variant="segmented">
            <TabsTrigger value="write">Write</TabsTrigger>
            <TabsTrigger value="preview">Preview</TabsTrigger>
          </TabsList>
        </Tabs>
      </div>
      {mode === "write" ? (
        <Textarea
          id={textareaId}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder}
          rows={rows}
          disabled={disabled}
        />
      ) : (
        <div className="min-h-[120px] rounded-md border border-border-hairline bg-bg-canvas px-3 py-2.5">
          <MarkdownPreview content={value} emptyText={emptyPreviewText} />
        </div>
      )}
    </div>
  );
}
