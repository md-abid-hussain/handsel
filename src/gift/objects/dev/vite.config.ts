/**
 * Dev server for the gift objects' demo page, separate from the app's own:
 * its own port and its own dependency cache, so the two never trip over
 * each other. From the project root:
 *
 *   npx vite --config src/gift/objects/dev/vite.config.ts --bypass-lock
 *
 * then open http://localhost:5313/src/gift/objects/dev/index.html
 */
import { fileURLToPath } from "node:url";
import { defineConfig, mergeConfig } from "vite";
import base from "../../../../vite.config";

export default mergeConfig(
  base,
  defineConfig({
    root: fileURLToPath(new URL("../../../../", import.meta.url)),
    cacheDir: "node_modules/.vite-gift-objects",
    server: { port: 5313, strictPort: true },
  }),
);
