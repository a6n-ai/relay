import { Avatar as AstryxAvatar, type AvatarSize } from "@astryxdesign/core/Avatar";

export function Avatar({ size, username, name, title, src, shape, className, ...props }: { size?: number | "sm" | "default" | "lg"; username?: string; name?: string; title?: string; src?: string; shape?: "circle" | "rounded" | "square"; className?: string; "aria-hidden"?: boolean }) {
  const px: AvatarSize = size === "lg" ? "lg" : size === "default" ? "md" : size === "sm" || size === undefined ? "sm" : (size as AvatarSize);
  return <AstryxAvatar {...props} name={title ?? username ?? name} src={src} shape={shape} size={px} className={className} />;
}
