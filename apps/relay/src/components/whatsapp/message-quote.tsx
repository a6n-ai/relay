export function MessageQuote({ from, text }: { from: string; text: string }) {
  return (
    <div className="min-w-0 max-w-full border-l-2 border-border pl-2.5 text-xs text-muted-foreground">
      <p className="font-medium">{from}</p>
      <p className="truncate">{text}</p>
    </div>
  );
}
