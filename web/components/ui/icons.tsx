import type { ReactNode } from "react";

interface IconProps {
  className?: string;
  size?: number;
}

function Icon({
  size,
  viewBox,
  className,
  children,
}: {
  size: number;
  viewBox: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox={viewBox}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.3"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={[
        "shrink-0 [&_*]:[vector-effect:non-scaling-stroke]",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {children}
    </svg>
  );
}

export function CheckIcon({ className, size = 10 }: IconProps) {
  return (
    <Icon size={size} viewBox="0 0 12 12" className={className}>
      <path d="m2.5 6.2 2.3 2.3 4.7-5" />
    </Icon>
  );
}

export function PendingIcon({ className, size = 10 }: IconProps) {
  return (
    <Icon size={size} viewBox="0 0 12 12" className={className}>
      <circle cx="6" cy="6" r="3" strokeDasharray="2 1.6" />
    </Icon>
  );
}

export function AlertIcon({ className, size = 10 }: IconProps) {
  return (
    <Icon size={size} viewBox="0 0 12 12" className={className}>
      <path d="M6 2.5v4.2M6 9.2v.3" />
    </Icon>
  );
}

export function CircleIcon({ className, size = 14 }: IconProps) {
  return (
    <Icon size={size} viewBox="0 0 16 16" className={className}>
      <circle cx="8" cy="8" r="5.5" />
    </Icon>
  );
}

export function CheckCircleIcon({ className, size = 14 }: IconProps) {
  return (
    <Icon size={size} viewBox="0 0 16 16" className={className}>
      <circle cx="8" cy="8" r="6" />
      <path d="m5.3 8.2 1.8 1.8 3.6-3.8" />
    </Icon>
  );
}

export function WarnIcon({ className, size = 14 }: IconProps) {
  return (
    <Icon size={size} viewBox="0 0 16 16" className={className}>
      <path d="M7.1 2.6a1 1 0 0 1 1.8 0l5.3 9.6a1 1 0 0 1-.9 1.5H2.7a1 1 0 0 1-.9-1.5Z" />
      <path d="M8 6.2v3.2M8 11.6v.2" />
    </Icon>
  );
}

export function ErrorIcon({ className, size = 14 }: IconProps) {
  return (
    <Icon size={size} viewBox="0 0 16 16" className={className}>
      <circle cx="8" cy="8" r="6" />
      <path d="M8 4.8v3.8M8 11v.2" />
    </Icon>
  );
}

export function RunningIcon({ className, size = 14 }: IconProps) {
  return (
    <Icon size={size} viewBox="0 0 16 16" className={className}>
      <circle cx="8" cy="8" r="5.5" />
      <path d="M8 2.5a5.5 5.5 0 0 1 0 11Z" fill="currentColor" />
    </Icon>
  );
}

export function SunIcon({ className, size = 16 }: IconProps) {
  return (
    <Icon size={size} viewBox="0 0 16 16" className={className}>
      <circle cx="8" cy="8" r="3" />
      <path d="M8 1.5v1.5M8 13v1.5M1.5 8H3M13 8h1.5M3.4 3.4l1 1M11.6 11.6l1 1M3.4 12.6l1-1M11.6 4.4l1-1" />
    </Icon>
  );
}

export function MoonIcon({ className, size = 16 }: IconProps) {
  return (
    <Icon size={size} viewBox="0 0 16 16" className={className}>
      <path d="M13.2 9.9A5.5 5.5 0 0 1 6.1 2.8a5.5 5.5 0 1 0 7.1 7.1Z" />
    </Icon>
  );
}

export function CopyIcon({ className, size = 14 }: IconProps) {
  return (
    <Icon size={size} viewBox="0 0 16 16" className={className}>
      <rect x="5" y="5" width="8.5" height="8.5" rx="1.5" />
      <path d="M11 5V3.5A1 1 0 0 0 10 2.5H3.5a1 1 0 0 0-1 1V10a1 1 0 0 0 1 1H5" />
    </Icon>
  );
}

export function ArrowRightIcon({ className, size = 12 }: IconProps) {
  return (
    <Icon size={size} viewBox="0 0 12 12" className={className}>
      <path d="M2 6h8M6.5 2.5 10 6l-3.5 3.5" />
    </Icon>
  );
}

export function SearchIcon({ className, size = 14 }: IconProps) {
  return (
    <Icon size={size} viewBox="0 0 16 16" className={className}>
      <circle cx="7" cy="7" r="4.5" />
      <path d="m10.5 10.5 3 3" />
    </Icon>
  );
}

export function PanelLeftIcon({ className, size = 16 }: IconProps) {
  return (
    <Icon size={size} viewBox="0 0 16 16" className={className}>
      <rect x="2" y="2.5" width="12" height="11" rx="2" />
      <path d="M6 2.5v11" />
    </Icon>
  );
}

export function PanelRightIcon({ className, size = 16 }: IconProps) {
  return (
    <Icon size={size} viewBox="0 0 16 16" className={className}>
      <rect x="2" y="2.5" width="12" height="11" rx="2" />
      <path d="M10 2.5v11" />
    </Icon>
  );
}

export function ChevronDownIcon({ className, size = 12 }: IconProps) {
  return (
    <Icon size={size} viewBox="0 0 12 12" className={className}>
      <path d="m3 4.5 3 3 3-3" />
    </Icon>
  );
}

export function ChevronRightIcon({ className, size = 12 }: IconProps) {
  return (
    <Icon size={size} viewBox="0 0 12 12" className={className}>
      <path d="m4.5 3 3 3-3 3" />
    </Icon>
  );
}

export function ChevronLeftIcon({ className, size = 12 }: IconProps) {
  return (
    <Icon size={size} viewBox="0 0 12 12" className={className}>
      <path d="M7.5 3 4.5 6l3 3" />
    </Icon>
  );
}

export function FileIcon({ className, size = 12 }: IconProps) {
  return (
    <Icon size={size} viewBox="0 0 12 12" className={className}>
      <path d="M3 1.5h4l2 2v7H3z" />
    </Icon>
  );
}

export function RepoIcon({ className, size = 14 }: IconProps) {
  return (
    <Icon size={size} viewBox="0 0 16 16" className={className}>
      <path d="M4 2.5h7.5v11H4a1.5 1.5 0 0 1-1.5-1.5V4A1.5 1.5 0 0 1 4 2.5Z" />
      <path d="M2.5 11.5A1.5 1.5 0 0 1 4 10h7.5" />
    </Icon>
  );
}

export function CloseIcon({ className, size = 14 }: IconProps) {
  return (
    <Icon size={size} viewBox="0 0 16 16" className={className}>
      <path d="m4 4 8 8M12 4l-8 8" />
    </Icon>
  );
}

export function ThumbIcon({ className, size = 14 }: IconProps) {
  return (
    <Icon size={size} viewBox="0 0 16 16" className={className}>
      <path d="M5 7v6.5H3V7zM5 7l2.5-4.5c1 0 1.8.8 1.6 1.8L8.7 6.5h3.6a1 1 0 0 1 1 1.2l-1 5a1 1 0 0 1-1 .8H5" />
    </Icon>
  );
}

export function ExternalIcon({ className, size = 12 }: IconProps) {
  return (
    <Icon size={size} viewBox="0 0 12 12" className={className}>
      <path d="M4.5 2.5h5v5M9.5 2.5 3 9" />
    </Icon>
  );
}

export function StopIcon({ className, size = 12 }: IconProps) {
  return (
    <Icon size={size} viewBox="0 0 12 12" className={className}>
      <rect x="3" y="3" width="6" height="6" rx="1" fill="currentColor" />
    </Icon>
  );
}

export function RetryIcon({ className, size = 12 }: IconProps) {
  return (
    <Icon size={size} viewBox="0 0 12 12" className={className}>
      <path d="M9.8 5.2A4 4 0 1 0 9 8.4M9.8 2.5v2.7H7.1" />
    </Icon>
  );
}

export function LogoMark({ className }: { className?: string }) {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 18 18"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <rect
        x="1.5"
        y="1.5"
        width="15"
        height="15"
        rx="4"
        stroke="var(--acc)"
        strokeWidth="1.4"
      />
      <path
        d="M5 12.5 9 5l4 7.5M6.6 9.6h4.8"
        stroke="var(--fg)"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
