export function wheelPageStep(
  x: number,
  y: number,
  rtl: boolean,
  scroller?: Pick<HTMLElement, "scrollTop" | "scrollHeight" | "clientHeight"> | null,
): -1 | 0 | 1 {
  if (Math.abs(x) > Math.abs(y)) {
    if (Math.abs(x) < 50) return 0;
    return (x > 0) !== rtl ? 1 : -1;
  }
  if (Math.abs(y) < 160) return 0;
  if (scroller) {
    const { scrollTop, scrollHeight, clientHeight } = scroller;
    const canScroll = y < 0 ? scrollTop > 1 : scrollTop + clientHeight < scrollHeight - 1;
    if (canScroll) return 0;
  }
  return y > 0 ? 1 : -1;
}
