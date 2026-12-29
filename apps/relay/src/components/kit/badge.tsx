import { Badge as AstryxBadge, type BadgeProps as AstryxBadgeProps } from "@astryxdesign/core/Badge";
import type { HTMLAttributes, ReactNode } from "react";

// The Astryx badge behind the props the pages already pass.
const VARIANT: Record<string, AstryxBadgeProps["variant"]> = { blue: "blue", cyan: "cyan", orange: "orange", pink: "pink", purple: "purple", teal: "teal", yellow: "yellow", info: "blue", success: "green", green: "green", warning: "orange", amber: "orange", danger: "red", red: "red", destructive: "red" };

export function Badge({ variant = "neutral", size: _size, contrast: _contrast, icon, children, ...props }: Omit<HTMLAttributes<HTMLSpanElement>, "children"> & { variant?: string; size?: string; contrast?: string; icon?: ReactNode; children?: ReactNode }) {
  return <AstryxBadge {...props} variant={VARIANT[variant] ?? "neutral"} icon={icon} label={children} />;
}
