// True in the static GitHub Pages build (`npm run build:example`). That build has no server, so every
// screen reads the bundled sample files and AI panels replay captured answers.
export const HOSTED_EXAMPLE = process.env.NEXT_PUBLIC_HOSTED_EXAMPLE === 'true';
export const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH ?? '';
