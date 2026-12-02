import { useEffect, useState } from "react";

/** Current window inner width in px; re-renders on window resize. */
export function useWindowWidth(fallback = 1400): number {
  const [width, setWidth] = useState(() => (typeof window === "undefined" ? fallback : window.innerWidth));

  useEffect(() => {
    const onResize = () => setWidth(window.innerWidth);
    window.addEventListener("resize", onResize);
    onResize();
    return () => window.removeEventListener("resize", onResize);
  }, []);

  return width;
}
