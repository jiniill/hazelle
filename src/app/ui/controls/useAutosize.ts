import { useLayoutEffect, useRef, type RefObject } from 'react';

// Expose border-box height as --autosize. Measure through auto to cancel typing-time transitions;
// add borders because scrollHeight excludes them. mounted: what the area's element is mounted for, where its owner
// can put another in its place: a new element has no height measured.
export function useAutosize(area: RefObject<HTMLTextAreaElement | null>, value: string, mounted?: string) {
  const minimum = useRef<{ element: HTMLTextAreaElement; mounted: string | undefined; lineHeight: string } | null>(null);
  useLayoutEffect(() => {
    const element = area.current;
    if (!element) return;
    const style = getComputedStyle(element);
    // Only a field last measured at its natural height cannot shrink when text is deleted.
    const last = minimum.current;
    if (last?.element === element && last.mounted === mounted && last.lineHeight === style.lineHeight && element.scrollHeight <= element.clientHeight) return;
    element.style.height = 'auto';
    const height = element.scrollHeight;
    minimum.current = height > 0 && height === element.clientHeight ? { element, mounted, lineHeight: style.lineHeight } : null;
    element.style.setProperty('--autosize', `${height + parseFloat(style.borderTopWidth) + parseFloat(style.borderBottomWidth)}px`);
    element.style.height = '';
  }, [area, value, mounted]);
}
