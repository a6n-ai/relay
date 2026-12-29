import { Button as AstryxButton, type ButtonProps as AstryxButtonProps } from "@astryxdesign/core/Button";
import { cloneElement, createContext, forwardRef, isValidElement, type ButtonHTMLAttributes, type ReactElement, type ReactNode, useContext } from "react";

// The Astryx button behind the props the pages already pass, so call sites change their import and nothing else.
type Variant = "default" | "primary" | "secondary" | "outline" | "tertiary" | "ghost" | "link" | "error" | "destructive" | "warning";
type Size = "xs" | "tiny" | "sm" | "small" | "default" | "medium" | "lg" | "large" | "icon" | "icon-xs" | "icon-sm" | "icon-lg";

export type ButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "type" | "prefix" | "value" | "name"> & {
  variant?: Variant;
  size?: Size;
  type?: "button" | "submit" | "reset" | Variant;
  typeName?: "button" | "submit" | "reset";
  svgOnly?: boolean;
  tooltip?: string;
  prefix?: ReactNode;
  suffix?: ReactNode;
  loading?: boolean;
  fullWidth?: boolean;
  render?: ReactElement;
  name?: string;
  value?: string;
  ref?: React.Ref<HTMLButtonElement>;
};

const VARIANT: Record<Variant, AstryxButtonProps["variant"]> = {
  default: "primary",
  primary: "primary",
  secondary: "secondary",
  outline: "secondary",
  warning: "secondary",
  tertiary: "ghost",
  ghost: "ghost",
  link: "ghost",
  error: "destructive",
  destructive: "destructive",
};

const isHtmlType = (t: unknown): t is "button" | "submit" | "reset" => t === "button" || t === "submit" || t === "reset";

// Astryx names a button by a string; read it out of whatever was passed as children.
function textOf(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  return isValidElement<{ children?: ReactNode }>(node) ? textOf(node.props.children) : "";
}

// `render={<Link to="…" />}`: that element is the link, wearing the button's classes and content.
// Astryx hands a custom link `href` and `to` from the button; both are dropped so the element keeps its own destination.
const Rendered = createContext<ReactElement<Record<string, unknown>> | null>(null);
const RenderedLink = forwardRef<HTMLAnchorElement, Record<string, unknown>>(function RenderedLink({ href: _href, to: _to, className, children, ...props }, ref) {
  const element = useContext(Rendered)!;
  return cloneElement(element, { ...props, ref, className: [element.props.className, className].filter(Boolean).join(" ") }, children as ReactNode);
});

export function Button({ variant, size, type, typeName, svgOnly, prefix, suffix, loading, fullWidth, disabled, render, children, ...props }: ButtonProps) {
  const look = variant ?? (type && !isHtmlType(type) ? type : "default");
  const iconOnly = svgOnly || size?.startsWith("icon") === true;
  // A render element may carry the content itself.
  const content = children ?? (render?.props as { children?: ReactNode } | undefined)?.children;
  const label = props["aria-label"] ?? textOf(content);
  const button = (
    <AstryxButton
      {...props}
      label={label}
      variant={VARIANT[look]}
      size={size === "xs" || size === "tiny" || size === "sm" || size === "small" || size === "icon-sm" || size === "icon-xs" ? "sm" : size === "lg" || size === "large" || size === "icon-lg" ? "lg" : undefined}
      type={typeName ?? (isHtmlType(type) ? type : "button")}
      isDisabled={disabled}
      isLoading={loading}
      isIconOnly={iconOnly}
      icon={iconOnly ? content : prefix}
      endContent={suffix}
      width={fullWidth ? "100%" : undefined}
      {...(render ? { href: "#", as: RenderedLink as never } : {})}
    >
      {iconOnly ? undefined : content}
    </AstryxButton>
  );
  return render ? <Rendered.Provider value={render as ReactElement<Record<string, unknown>>}>{button}</Rendered.Provider> : button;
}
