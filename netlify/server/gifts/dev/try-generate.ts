/**
 * Runs one real generation and prints the streamed events.
 *
 *   node --env-file=.env netlify/server/gifts/dev/try-generate.ts "her name is Ammi, she grows roses and hums old film songs" [to] [from]
 *
 * Uses TEAR_HERE_ANTHROPIC_KEY (and TEAR_HERE_MODEL if set). Without a key it
 * shows the template path. The key itself is never printed.
 */
import type { GenerateEvent } from "../../../../shared/gift.ts";
import { createGiftsApp } from "../index.ts";
import { DEFAULT_MODEL } from "../model.ts";
import { countWords } from "../sanitize.ts";

const [about, to = "Ammi", from = "Sam"] = process.argv.slice(2);
if (!about) {
  console.error('Usage: node --env-file=.env netlify/server/gifts/dev/try-generate.ts "<description>" [to] [from]');
  process.exit(2);
}

const hasKey = Boolean(process.env.TEAR_HERE_ANTHROPIC_KEY?.trim());
console.log(`key: ${hasKey ? "set" : "not set (templates only)"}; model: ${process.env.TEAR_HERE_MODEL?.trim() || DEFAULT_MODEL}`);

const app = createGiftsApp({
  clientIp: () => "dev-script",
  // What the first call read from the description: language, relationship, tone, facts.
  onBrief: (brief) => console.log(`\nbrief: ${JSON.stringify(brief)}`),
});
const started = Date.now();
const response = await app.request("/generate", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ to, from, about }),
});

if (!response.ok || !response.body) {
  console.log(`HTTP ${response.status}:`, await response.text());
  process.exit(1);
}

const elapsed = () => `${((Date.now() - started) / 1000).toFixed(1)}s`;
const decoder = new TextDecoder();
let buffer = "";
let inLetter = false;
/** For the summary: how often the letter started, and what was streamed since the last start. */
let letterStarts = 0;
let streamed = "";

const reader = response.body.getReader();
for (;;) {
  const { done, value } = await reader.read();
  if (done) break;
  buffer += decoder.decode(value, { stream: true });
  let end: number;
  while ((end = buffer.indexOf("\n\n")) >= 0) {
    const block = buffer.slice(0, end);
    buffer = buffer.slice(end + 2);
    if (block.startsWith(":")) {
      console.log(`\n[${elapsed()}] ${block}`);
      continue;
    }
    const event = JSON.parse(block.replace(/^data: /, "")) as GenerateEvent;
    if (event.type === "letter-delta") {
      if (!inLetter) process.stdout.write(`[${elapsed()}] letter: `);
      inLetter = true;
      streamed += event.text;
      process.stdout.write(event.text);
      continue;
    }
    if (event.type === "step" && event.step === "letter" && event.status === "started") {
      letterStarts++;
      streamed = "";
    }
    if (inLetter) process.stdout.write("\n");
    inLetter = false;
    if (event.type === "step") console.log(`[${elapsed()}] step ${event.step} ${event.status}`);
    else if (event.type === "done") {
      // Notes on one line each, so the tune stays readable.
      const pretty = JSON.stringify(event.gift, (key, value: unknown) => (key === "notes" ? JSON.stringify(value) : value), 2);
      console.log(`[${elapsed()}] done (source: ${event.source})\n${pretty}`);
      const letter = event.gift.objects.find((o) => o.type === "letter");
      const coupons = event.gift.objects.find((o) => o.type === "coupons");
      if (letter?.type === "letter") {
        // Cut: the finished body differs from what was streamed since the letter last started.
        const cut = streamed.trim() !== letter.body;
        console.log(
          `\nsummary: letter ${countWords(letter.body)} words, ${letter.body.length} chars; ` +
            `attempts shown: ${letterStarts}; cut: ${cut ? "yes" : "no"}; sign-off: "${letter.signoff}"; source: ${event.source}`,
        );
      }
      if (coupons?.type === "coupons") {
        console.log(`summary: coupons "${coupons.title}": ${coupons.promises.map((p) => `"${p}"`).join(", ")}`);
      }
    } else console.log(`[${elapsed()}] ${JSON.stringify(event)}`);
  }
}
