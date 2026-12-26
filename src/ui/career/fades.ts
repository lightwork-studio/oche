/**
 * Lets what scrolls in the career's pages fade out at an edge with more behind it, instead of cutting a row
 * in half. It marks each `.career-fades` in `root` with `data-more`: "up", "down", "both" or "". The style
 * does the rest.
 */
export interface Fades {
  /** Marks them all again, after a change of the writing's size. */
  mark(): void;
  dispose(): void;
}

export function createFades(root: HTMLElement): Fades {
  const mark = (element: HTMLElement): void => {
    const { scrollTop, clientHeight, scrollHeight } = element;
    const up = scrollTop > 1;
    const down = scrollTop + clientHeight < scrollHeight - 1;
    element.dataset.more = up && down ? "both" : up ? "up" : down ? "down" : "";
  };
  const markAll = (): void => {
    for (const element of root.querySelectorAll<HTMLElement>(".career-fades")) mark(element);
  };
  // Scrolling doesn't bubble, but it can be caught on its way down.
  const onScroll = (e: Event): void => {
    if (e.target instanceof HTMLElement && e.target.classList.contains("career-fades")) {
      mark(e.target);
    }
  };
  root.addEventListener("scroll", onScroll, { capture: true, passive: true });
  const drawn = new MutationObserver(markAll);
  drawn.observe(root, { childList: true, subtree: true });
  const sized = new ResizeObserver(markAll);
  sized.observe(root);
  return {
    mark: markAll,
    dispose() {
      root.removeEventListener("scroll", onScroll, { capture: true });
      drawn.disconnect();
      sized.disconnect();
    },
  };
}
