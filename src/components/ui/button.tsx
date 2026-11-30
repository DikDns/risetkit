import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";
import type { ButtonHTMLAttributes } from "react";
import { cn } from "@/components/ui/cn";

export const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center whitespace-nowrap font-medium transition-colors duration-150 disabled:pointer-events-none disabled:opacity-50",
  {
    variants: {
      variant: {
        primary:
          "border border-transparent bg-accent-primary text-accent-on-primary enabled:hover:opacity-90",
        secondary:
          "border border-border-hairline bg-bg-surface text-text-primary enabled:hover:bg-accent-wash",
        ghost:
          "border border-transparent bg-transparent text-text-muted enabled:hover:bg-accent-wash enabled:hover:text-text-primary",
        danger:
          "border border-status-danger-border bg-status-danger-fill text-status-danger-text enabled:hover:opacity-90",
      },
      size: {
        sm: "h-7 gap-1.5 rounded px-2.5 text-[12px]/[1.2]",
        md: "h-8 gap-1.5 rounded-md px-3 text-[13px]/[1.2]",
        icon: "size-8 rounded",
      },
    },
    defaultVariants: {
      variant: "secondary",
      size: "md",
    },
  },
);

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean;
  };

export function Button({
  className,
  variant,
  size,
  asChild = false,
  type,
  ...props
}: ButtonProps) {
  const Component = asChild ? Slot.Root : "button";
  return (
    <Component
      type={asChild ? undefined : (type ?? "button")}
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    />
  );
}
