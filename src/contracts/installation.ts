// Self-hosts report pulse counts and open community links at this shared installation, not their own.
export const HOSTED = 'https://hazelle.app';
export const REPOSITORY = 'https://github.com/jiniill/hazelle';
// Where a release's files answer under their own names, whichever release is the newest.
export const RELEASE_FILES = `${REPOSITORY}/releases/latest/download`;
// GET /api/release: the newer release a self-host could update to (server/releases.ts), null when it runs the newest.
export type Release = { newer: string | null };
