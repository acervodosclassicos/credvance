export function scrollToTopImmediate(): void {
  if (typeof window === 'undefined') return;
  window.requestAnimationFrame(() => {
    window.requestAnimationFrame(() => {
      window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
      document.documentElement.scrollTop = 0;
      document.body.scrollTop = 0;
    });
  });
}

export function scrollToElementBelowHeader(
  element: HTMLElement | null,
  behavior: ScrollBehavior = 'auto',
  extraOffsetPx = 12,
): void {
  if (typeof window === 'undefined') return;
  window.requestAnimationFrame(() => {
    window.requestAnimationFrame(() => {
      if (!element) {
        window.scrollTo({ top: 0, left: 0, behavior });
        return;
      }
      const header = document.querySelector('header');
      const headerHeight = header ? header.getBoundingClientRect().height : 0;
      const rect = element.getBoundingClientRect();
      const targetTop = Math.max(0, Math.round(rect.top + window.scrollY - headerHeight - extraOffsetPx));
      window.scrollTo({ top: targetTop, left: 0, behavior });
    });
  });
}
