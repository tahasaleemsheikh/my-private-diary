import type { MouseEvent } from 'react';
import { navigate } from '../../lib/router';

/**
 * Props for an <a> that navigates inside the app (keeps in-app history depth,
 * so the back button returns here) while still working with middle-click.
 */
export function linkTo(path: string) {
  return {
    href: '#' + path,
    onClick: (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      navigate(path);
    },
  };
}
