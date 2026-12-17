// A forgotten local hint is checked against the device cache (AccountFlow.entry). An empty hint is a chosen guest.
const ENTRY = 'risu-alpha:entry';

export function storedEntry() {
  try {
    return localStorage.getItem(ENTRY);
  } catch {
    return null;
  }
}

export const returning = () => storedEntry() !== null;

export function enterAs(username: string) {
  try {
    localStorage.setItem(ENTRY, username);
  } catch {
    // A hint only.
  }
}
