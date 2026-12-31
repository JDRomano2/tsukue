import { defineConfig, type Plugin } from 'vite';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// kuromoji's IPADIC dictionary (~18 MB of .dat.gz files) is served from node_modules at
// /kuromoji-dict/ in dev and copied into dist/kuromoji-dict/ on build, so it isn't duplicated in
// the repo. Files go out as plain bytes (no Content-Encoding) and the worker gunzips them.
const DICT_DIR = fileURLToPath(new URL('./node_modules/kuromoji/dict/', import.meta.url));

function kuromojiDict(): Plugin {
  const files = () => readdirSync(DICT_DIR).filter((f) => f.endsWith('.dat.gz'));
  return {
    name: 'kuromoji-dict',
    configureServer(server) {
      server.middlewares.use('/kuromoji-dict', (req, res, next) => {
        const name = decodeURIComponent((req.url ?? '').split('?')[0].replace(/^\//, ''));
        if (!files().includes(name)) return next();
        res.setHeader('Content-Type', 'application/octet-stream');
        res.setHeader('Cache-Control', 'public, max-age=604800');
        res.end(readFileSync(DICT_DIR + name));
      });
    },
    generateBundle() {
      for (const f of files()) {
        this.emitFile({ type: 'asset', fileName: `kuromoji-dict/${f}`, source: readFileSync(DICT_DIR + f) });
      }
    },
  };
}

export default defineConfig({
  base: './',
  // Settings, books and snapshots are stored per address, so moving to another port would look like
  // losing them. Fail instead of switching.
  server: { port: 5173, strictPort: true, open: true },
  plugins: [kuromojiDict()],
  worker: { format: 'es' },
  optimizeDeps: { include: ['kuromoji/src/Tokenizer.js', 'kuromoji/src/dict/DynamicDictionaries.js'] },
});
