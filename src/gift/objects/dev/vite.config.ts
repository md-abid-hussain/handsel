/**
 * Dev server for the gift objects' demo page, separate from the app's own:
 * its own port and its own dependency cache, so the two never trip over
 * each other. From the project root:
 *
 *   npx vite --config src/gift/objects/dev/vite.config.ts --bypass-lock
 *
 * then open http://localhost:5313/src/gift/objects/dev/index.html
 *
 * `/api` is passed through to the app's own dev server on port 5273 (start
 * that first), so the page can make and open real saved gifts.
 */
import { fileURLToPath } from "node:url";
import { defineConfig, mergeConfig } from "vite";
import base from "../../../../vite.config";

export default mergeConfig(
  base,
  defineConfig({
    root: fileURLToPath(new URL("../../../../", import.meta.url)),
    cacheDir: "node_modules/.vite-gift-objects",
    server: {
      port: 5313,
      strictPort: true,
      proxy: { "/api": { target: "http://localhost:5273", changeOrigin: true } },
    },
  }),
);
