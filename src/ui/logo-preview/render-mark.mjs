// Step 1 of rebuilding public/logo.svg and public/favicon.svg after the mark changes:
//   node src/ui/logo-preview/render-mark.mjs "$PWD" marks.json
//   python src/ui/logo-preview/make-svgs.py "$PWD" marks.json   (needs: pip install fonttools brotli uharfbuzz)
// Renders LogoMark to static SVG markup, so the public files match the component.
import { pathToFileURL } from "node:url";
import { join } from "node:path";
const { createServer } = await import(pathToFileURL(join(process.argv[2], "node_modules/vite/dist/node/index.js")).href);
import { writeFileSync } from "node:fs";
const root = process.argv[2], out = process.argv[3];
const server = await createServer({ root, server: { middlewareMode: true }, appType: "custom", logLevel: "error" });
const { LogoMark } = await server.ssrLoadModule("/src/ui/Logo.tsx");
const { createRequire } = await import("node:module");
const req = createRequire(join(root, "package.json"));
const { createElement } = req("react");
const { renderToStaticMarkup } = req("react-dom/server");
const r = (props) => renderToStaticMarkup(createElement(LogoMark, props));
writeFileSync(out, JSON.stringify({ big: r({ size: 512, tone: "paper" }), bigFelt: r({ size: 512, tone: "felt" }), small: r({ size: 16, tone: "felt" }), mid: r({ size: 32, tone: "felt" }) }, null, 1));
await server.close();
