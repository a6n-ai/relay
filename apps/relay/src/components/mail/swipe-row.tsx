import { cn } from "@foundry/ui/cn";
import { type ReactNode, useRef, useState } from "react";

const TRIGGER = 72;

// A touch gesture only: drag a row sideways past the trigger to run its action. Mouse and keyboard use the row's own controls.
export function SwipeRow({ label, onSwipe, children }: { label: string; onSwipe: () => void; children: ReactNode }) {
  const start = useRef<{ x: number; y: number } | null>(null);
  const moved = useRef(false);
  const [dx, setDx] = useState(0);
  const [dragging, setDragging] = useState(false);

  const end = () => {
    if (dx <= -TRIGGER) onSwipe();
    start.current = null;
    setDragging(false);
    setDx(0);
  };

  return (
    <div className="relative overflow-hidden">
      <div aria-hidden className="absolute inset-y-0 right-0 flex w-full items-center justify-end bg-info px-5 text-sm font-medium text-info-foreground">
        {label}
      </div>
      <div
        className={cn("relative bg-background touch-pan-y", !dragging && "transition-transform duration-150")}
        style={{ transform: `translateX(${dx}px)` }}
        onPointerDown={(e) => {
          if (e.pointerType !== "touch") return;
          start.current = { x: e.clientX, y: e.clientY };
          moved.current = false;
        }}
        onPointerMove={(e) => {
          const s = start.current;
          if (!s) return;
          const x = e.clientX - s.x;
          if (!dragging && Math.abs(e.clientY - s.y) > Math.abs(x)) return;
          if (Math.abs(x) > 8) {
            moved.current = true;
            setDragging(true);
          }
          setDx(Math.max(Math.min(x, 0), -TRIGGER * 1.6));
        }}
        onPointerUp={end}
        onPointerCancel={() => {
          start.current = null;
          setDragging(false);
          setDx(0);
        }}
        onClickCapture={(e) => {
          if (moved.current) {
            e.preventDefault();
            e.stopPropagation();
            moved.current = false;
          }
        }}
      >
        {children}
      </div>
    </div>
  );
}
