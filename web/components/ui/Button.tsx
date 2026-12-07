import type { ButtonHTMLAttributes } from "react";

type Variant = "primary" | "secondary";
type Size = "md" | "lg";

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variant;
  size?: Size;
};

const base =
  "inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-md border font-medium whitespace-nowrap transition-colors duration-150 ease-out disabled:cursor-not-allowed disabled:opacity-50";

const sizes: Record<Size, string> = {
  md: "h-7 px-2.5 text-control",
  lg: "h-9 px-3.5 text-ui",
};

const variants: Record<Variant, string> = {
  primary:
    "border-transparent bg-acc text-accfg enabled:hover:bg-[color-mix(in_oklab,var(--acc),var(--fg)_14%)]",
  secondary:
    "border-line2 bg-pane text-fg2 hover:border-fg3 hover:text-fg enabled:active:bg-raised",
};

export function buttonClass(
  variant: Variant = "secondary",
  size: Size = "md",
  className?: string,
) {
  return [base, sizes[size], variants[variant], className]
    .filter(Boolean)
    .join(" ");
}

export function Button({
  variant = "secondary",
  size = "md",
  type = "button",
  className,
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={buttonClass(variant, size, className)}
      {...props}
    />
  );
}
