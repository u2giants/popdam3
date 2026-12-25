import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

/** The loading circle. `delayMs` keeps quick loads from flashing it. */
export function PageSpinner({ className, delayMs = 0 }: { className?: string; delayMs?: number }) {
  const [visible, setVisible] = useState(delayMs === 0);
  useEffect(() => {
    if (delayMs === 0) return;
    const timer = setTimeout(() => setVisible(true), delayMs);
    return () => clearTimeout(timer);
  }, [delayMs]);

  return (
    <div className={cn("flex items-center justify-center bg-background", className)}>
      {visible && (
        <div
          role="status"
          aria-label="Loading"
          className="h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent"
        />
      )}
    </div>
  );
}
