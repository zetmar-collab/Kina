import { build } from 'vite';
import { cp, writeFile } from 'node:fs/promises';

process.env.VITE_BASE_PATH ||= '/Kina/';
process.env.VITE_STATIC_DATA = 'true';
await build();
await cp(process.env.DATA_DIR || 'site-data', 'dist/data', { recursive: true });
await writeFile('dist/.nojekyll', '');
