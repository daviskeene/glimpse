import { Check, Copy } from "lucide-react";
import { useCopy } from "@/lib/useCopy";
import { cn } from "@/lib/utils";

export function CopyButton({ text, className, label = "Copy" }: { text: string; className?: string; label?: string }) {
  const { copied, copy } = useCopy(text);
  return (
    <button
      type="button"
      onClick={copy}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md bg-surface px-2 py-1 text-[12px] text-fg-2 transition-colors hover:text-fg",
        className,
      )}
    >
      {copied ? <Check className="h-3 w-3 text-ok" aria-hidden /> : <Copy className="h-3 w-3" aria-hidden />}
      {copied ? "Copied" : label}
    </button>
  );
}

export default function CodeBlock({
  code,
  title,
  className,
}: {
  code: string;
  title?: string;
  className?: string;
}) {
  return (
    <div className={cn("relative rounded-lg bg-sunken text-[13px]", className)}>
      <CopyButton text={code} className="absolute right-2 top-2 bg-sunken" />
      {title && <p className="px-4 pt-3 text-[12px] text-fg-3">{title}</p>}
      <pre
        className={cn(
          "scrollbar-thin overflow-x-auto px-4 pb-3 font-mono leading-relaxed text-fg",
          // Without a title row, narrow screens need the first line to start below the copy button.
          title ? "pt-2" : "pt-10 sm:pt-3",
        )}
      >
        <code>{code}</code>
      </pre>
    </div>
  );
}
