"use client";

import React from "react";

type Variant = "primary" | "secondary" | "ghost" | "danger" | "subtle";
type Size = "sm" | "md" | "lg";

const VARIANT_CLASSES: Record<Variant, string> = {
  primary:
    "bg-[#0D7A6F] text-white border border-transparent hover:bg-[#0A635A] shadow-[0_1px_2px_rgba(14,27,42,0.08)]",
  secondary:
    "bg-white text-[#0E1B2A] border border-[#CBD5E1] hover:bg-[#F2F4F3]",
  subtle:
    "bg-[#EAF4F2] text-[#0B5B53] border border-[#BFE3DC] hover:bg-[#DCEEEB]",
  ghost:
    "bg-transparent text-[#475569] border border-transparent hover:bg-[#F2F4F3] hover:text-[#0E1B2A]",
  danger:
    "bg-[#FEF2F2] text-[#991B1B] border border-[#FECACA] hover:bg-[#FEE2E2]",
};

const SIZE_CLASSES: Record<Size, string> = {
  sm: "min-h-[38px] px-3 text-xs",
  md: "min-h-[44px] px-4 text-sm",
  lg: "min-h-[48px] px-5 text-sm",
};

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
}

export function Button({
  variant = "primary",
  size = "md",
  loading = false,
  disabled,
  className = "",
  children,
  ...rest
}: ButtonProps) {
  return (
    <button
      disabled={disabled || loading}
      className={`inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-lg font-medium transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-50 ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${className}`}
      {...rest}
    >
      {loading && (
        <span
          aria-hidden="true"
          className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent"
        />
      )}
      {children}
    </button>
  );
}
