// Placeholder: replaced by the "share to diary" feature.

export interface SharedContent {
  title?: string;
  text?: string;
  url?: string;
}

/** Called once at start-up: reads text shared from another app (Android share sheet). */
export function captureShare(): void {}

/** Returns (and forgets) content shared into the app, if any. */
export function takePendingShare(): SharedContent | null {
  return null;
}
