import type { ReactNode } from "react";
import { Link, type LinkProps } from "react-router";
import { staffing } from "~/lib/staffing";

export function Pill({ needed, claimed, status }: { needed: number; claimed: number; status?: "active" | "cancelled" }) {
  const s = staffing(needed, claimed, status);
  const base = "inline-block whitespace-nowrap px-2 py-0.5 text-sm font-bold uppercase tracking-wide";
  const style = {
    none: "bg-yellow text-ink",
    partial: "border border-ink bg-paper text-ink",
    full: "bg-ink text-paper",
    extra: "bg-ink text-paper",
    cancelled: "border border-muted text-muted line-through",
  }[s.state];
  return <span className={`${base} ${style}`}>{s.label}</span>;
}

type ButtonProps = {
  children: ReactNode;
  variant?: "primary" | "secondary" | "danger" | "ghost";
  className?: string;
} & React.ButtonHTMLAttributes<HTMLButtonElement>;

const buttonStyles = {
  primary: "bg-yellow text-ink border-ink hover:bg-ink hover:text-yellow",
  secondary: "bg-paper text-ink border-ink hover:bg-ink hover:text-paper",
  danger: "bg-paper text-ink border-muted hover:border-ink hover:bg-faint",
  ghost: "bg-transparent text-ink border-transparent hover:bg-faint",
};

export function Button({ children, variant = "primary", className = "", ...rest }: ButtonProps) {
  return (
    <button
      className={`cursor-pointer border-2 px-4 py-2 text-lg font-bold uppercase tracking-wide transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${buttonStyles[variant]} ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}

export function LinkButton({ children, variant = "secondary", className = "", ...rest }: LinkProps & { variant?: keyof typeof buttonStyles; className?: string }) {
  return (
    <Link
      className={`inline-block border-2 px-4 py-2 text-center text-lg font-bold uppercase tracking-wide transition-colors ${buttonStyles[variant]} ${className}`}
      {...rest}
    >
      {children}
    </Link>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-bold uppercase tracking-wide text-muted">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-sm text-muted">{hint}</span>}
    </label>
  );
}

export function SectionTitle({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="mb-2 flex items-baseline justify-between border-b border-line pb-1">
      <h2 className="text-xl font-bold uppercase tracking-wide">{children}</h2>
      {right}
    </div>
  );
}

export function Notice({ children, tone = "info" }: { children: ReactNode; tone?: "info" | "error" }) {
  return (
    <div className={`border-2 px-3 py-2 ${tone === "error" ? "border-ink bg-faint" : "border-ink bg-yellow"}`}>{children}</div>
  );
}
