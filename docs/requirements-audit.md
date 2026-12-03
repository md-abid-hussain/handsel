# Handsel: requirements audit for Netlify Unwrapped (week 1)

> **Snapshot.** This describes the app as of the morning of Dec 3 2026. Since then it was renamed Handsel, gifts are kept 30 days (not 60), a sender can delete a gift at any time, can let in only the first 1, 2, 3, 5 or 10 browsers, and gets a four-word code for their list; drafts run at high effort (about 19 s). Production was deployed on Dec 3, latest from `890213a` with the drafting key set, and the Netlify project, then `under-wraps-889`, was renamed `handsel-gift`: the site is live at https://handsel-gift.netlify.app. `PLAN.md` has the current state, and `final-check.md` the current status against the rules.

Written Thu Dec 3 2026 by a read-only audit session. Every source below was read on Dec 3 2026. Quotes are exact. Anything marked **(inferred)** is my reading, not something a page says.

---

## Verdict

**Compliant today in design, not yet in fact.** Nothing in the code breaks a rule. But the entry cannot qualify until there is a **production deploy** on Netlify before Mon Dec 7, 11:59pm PT. Judges look only at "its last production deploy before your track's deadline" ([rules §6](https://www.netlify.com/unwrapped/rules/)). A preview deploy does not count.

**On Netlify inference, in short:** one featured primitive is enough, and Netlify Server already qualifies. Agent Runners are coding agents that change your repository; they cannot sensibly write letters for visitors. AI Gateway is week 2's primitive, so it earns nothing in week 1 judging. Keep drafting on the owner's own Anthropic key.

**Top five actions, in order**

1. **Do one production deploy early (Dec 5 or 6), with `TEAR_HERE_ANTHROPIC_KEY` set in Netlify first.** Server env vars are fixed at deploy time. Then check on the real site: Blobs storage, media, WebSockets, the draft, Safari audio. Keep the last production deploy well before the deadline.
2. **Make the primitive impossible to miss.** Bring back a live signal on the sender's page while the recipient is opening ("opening now", the tear progress). Record a 60–90 s Loom with two windows. Write the "how does your app use the primitive" answer around the three things only a long-lived server does here (section 3.2).
3. **Finish the privacy wording** where data is collected, not only on the last step: photos step, voice step, reply panel. Say who can see the sender's page (section 3.3, row "personal data").
4. **Owner checks the ElevenLabs licence** for the 11 sounds, and the teammate confirms eligibility and consent before the form is sent.
5. **Fix the known problems in PLAN.md §11** (wrap-back names, focus, tap targets, copy) and the letter length and invented-detail issue found in this audit (section 2.4). Reliability is a third of the polish score.

**Could not verify:** the submission form behind sign-in (I recovered its fields from the page source instead); whether AI Gateway variables are injected into a Netlify Server process; the kickoff livestream; ElevenLabs' full terms; the commit contents (no git commands were allowed); anything on a real Netlify deploy.

---

## Sources read

| Page | What it settled |
|---|---|
| [Unwrapped landing page](https://www.netlify.com/unwrapped/) (all six FAQ answers expanded) | Steps, week cards, prizes, judges, FAQ |
| [Official rules](https://www.netlify.com/unwrapped/rules/) (last updated Dec 1 2026), all 11 sections | Everything binding |
| [Submit page](https://www.netlify.com/unwrapped/submit/) | Needs sign-in. The form is in the page source; fields listed in section 3.4 |
| [Showcase](https://www.netlify.com/unwrapped/showcase/) | 12 placeholder entries, "placeholder entries until submissions open" |
| [Netlify Server docs](https://docs.netlify.com/build/server/) and its limits, configuration, lifecycle, real-time, local development and API pages | Limits, pricing, env vars |
| [Introducing Netlify Server (blog)](https://www.netlify.com/blog/introducing-netlify-server/), [changelog Nov 10](https://www.netlify.com/changelog/2026-11-10-netlify-server-early-access/) | Intended use cases, Early Access pricing |
| [Agent Runners overview](https://docs.netlify.com/build/build-with-ai/agent-runners/overview/), [Make changes with Agent Runners](https://docs.netlify.com/build/build-with-ai/agent-runners/make-changes-with-agent-runners/), [CLI agents commands](https://cli.netlify.com/commands/agents/), [knowledge-base guide](https://www.netlify.com/knowledge-base/how-to-run-ai-agent-tasks-remotely-with-netlify-agent-runner/), [Netlify API reference](https://open-api.netlify.com/) (navigation only) | What a run is, how it starts, limits |
| [AI Gateway overview](https://docs.netlify.com/build/ai-gateway/overview/), [Pricing for AI features](https://docs.netlify.com/manage/accounts-and-billing/billing/billing-for-credit-based-plans/pricing-for-ai-features/) | Runtimes, env vars, models, prices |
| [How credits work](https://docs.netlify.com/manage/accounts-and-billing/billing/billing-for-credit-based-plans/how-credits-work/), [Billing FAQ](https://docs.netlify.com/manage/accounts-and-billing/billing/billing-for-credit-based-plans/billing-faq-for-credit-based-plans/), [Pricing](https://www.netlify.com/pricing/) | Credit rates, plans, what happens at zero |
| [Netlify Blobs](https://docs.netlify.com/build/data-and-storage/netlify-blobs/) | Limits; no credit line (the end of the page came through a summary, so treat its limits as secondary) |
| Anthropic's model price table (Claude API reference bundled with Claude Code, cached Nov 3 2026) | Haiku 5.5 direct price |

No Netlify blog post or changelog says how hackathon entries are judged beyond the rules. A web search found none. Not read: the Dec 1 kickoff livestream.

---

## Part 2. Answers

### 2.1 Is one featured primitive enough?

**Yes. One is enough.**

- Rules §3: "Track 1: an app on the theme of gifting or holiday games, using Netlify Server **or** Netlify Agent Runners". And the app must "Use a “featured primitive” (i.e., Netlify Server or Netlify Agent Runners for Track 1 …) for its track to power a core feature, not just appear in the code".
- FAQ "What's a Netlify primitive?": "Your app needs to use at least one featured Netlify primitive for the week you enter."
- The form's "Netlify primitive used" is a single choice, with Netlify Server and Netlify Agent Runners offered for week 1.

### 2.2 What are Agent Runners, and could they draft letters for visitors?

**What they are.** Netlify's hosted coding agents. You give a prompt; an agent (Claude Code, Codex, Gemini and others) changes your project's code.
- "Prompt AI agents to create a new project … fix, update, ship code and ask questions about your project using your unique project context directly from your Netlify dashboard." ([overview](https://docs.netlify.com/build/build-with-ai/agent-runners/overview/))
- Output: "The agent makes changes to your code and creates a Deploy Preview so you can review and ship the results." ([make changes](https://docs.netlify.com/build/build-with-ai/agent-runners/make-changes-with-agent-runners/)) Or a pull request on GitHub.
- How runs start: the dashboard, a deploy page, or the CLI (`netlify agents:create`, which takes an `--auth` token "to run this command without logging in"). The API reference lists `createAgentRunner` ("Start an agent run"), but Netlify's own guide says: "Don't curl `https://api.netlify.com/...` to fetch, create, or stop a task. Those endpoint shapes aren't part of the public contract."
- Timing: "Your chosen AI agent will complete the task asynchronously and notify you when it's done." No typical duration is published. The guide: "It's asynchronous with no callbacks."
- Concurrency: Free 1, Personal 3, Pro 10, Enterprise 50 runs at once, across the whole team.
- Cost: "Agent runs use two usage meters: AI inference and compute." Inference at 180 credits per dollar of model use, compute at 10 credits per GB-hour. "especially on a free plan, a single prompt can use most of your available credits."

**Could they power drafting? No, not sensibly.**
- Each draft would be a whole coding-agent run: minutes, not the 12 seconds we measured, with no callback.
- Its output is a code change and a deploy preview, not text returned to a visitor.
- Only one run at a time on the Free plan, for the whole team. Two senders at once would queue.
- The server would have to hold a Netlify personal access token, which can act on the owner's whole account. A visitor-triggered path to that token is a real security risk.
- The cost per run is far above a single Haiku call, and it comes out of the 300 credits.
- **(inferred)** Every documented trigger is a team member at the dashboard or CLI. Nothing describes visitor-triggered runs.

**Does "built with Agent Runners" count?** The rule says the primitive must "power a core feature, not just appear in the code". Using Agent Runners to write the app's code does not power a feature of the app. **(inferred)** It would not qualify on its own. Note: the placeholder showcase lists ideas like "Gift Oracle … Agent Runners" and "Holiday trivia rounds written on the fly … Agent Runners". They are labelled placeholders, not guidance, and the docs do not describe such a use.

### 2.3 AI Gateway (Netlify's inference)

**Which compute.** The docs name Functions and Edge Functions. Netlify Server is not named, but a Server page implies it works:
- "By default, Netlify automatically sets the appropriate environment variables … in all Netlify compute contexts (e.g., Netlify Functions, Edge Functions, Preview Server, etc.)." ([AI Gateway](https://docs.netlify.com/build/ai-gateway/overview/))
- "When a Netlify Function or Edge Function is initialized, the following environment variables are set…"
- "NETLIFY_AI_GATEWAY_KEY and NETLIFY_AI_GATEWAY_URL environment variables are always injected into the AI Gateway-supported runtimes."
- From the Server API page: "Start hooks can use Netlify Database, Netlify Blobs, the AI Gateway, and your environment variables, the same as a request can."
- The Server receives "the variables whose scopes include Functions", and the Functions scope "includes Functions, Edge Functions, Netlify Server, and On-demand Builders."
- **Not stated anywhere:** that the `ANTHROPIC_*` pair is injected into a Server process. **(inferred)** Probably yes. Must be checked by logging variable *names* on a real deploy.

**What is injected.** `ANTHROPIC_API_KEY` and `ANTHROPIC_BASE_URL` (plus OpenAI, Gemini, OpenRouter and TypeSafe pairs), "unless any of these is already set by you at the project or team level", and always `NETLIFY_AI_GATEWAY_KEY` and `NETLIFY_AI_GATEWAY_URL`. "If you have already set an API key or base URL at the project or team level, Netlify will never override it."

**Other conditions.**
- "A project must have a production deploy for the AI Gateway to activate".
- Rate limit per minute in credits: Free 90.
- "AI Gateway usage isn't subject to the AI Credit Usage Limit." So Netlify gives no spending cap for it; the app must cap itself.

**Claude Haiku 5.5: yes, offered.** `claude-haiku-5-5`: $0.10 input, $0.01 cache read, $0.50 output, $0.12 cache write per million tokens. Above 100,000 input tokens: $0.50 / $2.50. This is the same as Anthropic's direct price ($0.10 / $0.50). Then: "Netlify then converts every $1 USD spent on AI model usage to 180 Netlify credits."

**Does it count in week 1?** No. AI Gateway is a week 2 primitive. Judging scores "how meaningfully and effectively the app uses its **track's** featured primitive". **(inferred)** It adds nothing to the week 1 score. It might read as a nice "all on Netlify" detail, no more.

**Our code today.** `netlify/server/gifts/model.ts` builds the client with an explicit key and `baseURL: "https://api.anthropic.com"`, reading only `TEAR_HERE_ANTHROPIC_KEY`. So even if Netlify injects the gateway variables, they are never used. Good: the current setup cannot spend credits by accident.

### 2.4 What drafting would cost on Netlify credits

**Measured, one real run** (`try-generate.ts` with a fetch logger preloaded from outside the repo; no project file changed; the key was never printed), "My sister. Just moved to Glasgow, misses Mum's cardamom tea.":

| Call | Input tokens | Output tokens |
|---|---|---|
| Wrapping (JSON) | 1,161 | 40 |
| Letter (streamed) | 748 | 206 |
| Coupons (JSON) | 922 | 102 |
| Tune (JSON) | 1,256 | 897 |
| **One drafted gift** | **4,087** | **1,245** |

12.1 seconds end to end. No cache reads.

**Cost per gift at Haiku 5.5 prices:** 4,087 × $0.10/M + 1,245 × $0.50/M = $0.00041 + $0.00062 = **$0.00103**.
- On the owner's Anthropic key: about **a tenth of a cent**. The current daily cap of 300 drafts would cost at most about $0.31 a day.
- Through AI Gateway: × 180 = **0.19 credits per gift**. A re-roll costs about 0.03–0.08 credits. A failed step retried once can double a step. **(inferred)** Budget about 0.25 credits per gift with re-rolls.

**How many fit in the free month.** 300 − 75 (five production deploys) = 225 credits. At 0.19–0.25 each: **about 900–1,200 drafted gifts**, if nothing else used credits. But bandwidth and requests share the same pool (section 2.6). The current cap of 300 a day could burn 225 credits in **4 days** of heavy use.

**When credits run out** (Billing FAQ): "all of your web projects (sites/apps) are paused and visitors to your web projects will find a `Site not available` page". On Free you "cannot buy extra credits", so you wait for the next cycle or upgrade. The rules soften this for judging: "A pause caused only by running out of free-plan credits won't make your app ineligible … and Netlify will judge your app using its last production deploy". But the showcase and anyone visiting would see a dead site.

**Today:** zero Netlify credits for drafting.

**Found in this run, for the polish list:**
- The letter came back at about 110 words and was cut to its last full sentence by the sanitiser. The prompt asks for "50 to 90 words and at most 480 characters".
- It invented a detail: "Some mornings I try to make it the way she did … it always makes me think of her". This is not in the description, and it hints that Mum has died. The prompt forbids invented facts. Worth a prompt fix and a test with several descriptions.
- `try-generate.ts` prints `model: claude-sonnet-5-5` when no override is set, but the real default in `model.ts` is `claude-haiku-5-5`. A wrong label only.

### 2.5 Recommendation: keep the owner's Anthropic key

**Keep the current setup.** Reasons:
1. Gateway use scores nothing in week 1 judging.
2. Own key: zero Netlify credits, so drafting can never pause the site. Cost to the owner is about $0.001 a gift.
3. The gateway needs a durable cap. Today's `DailyCap` (`netlify/server/gifts/limits.ts`) lives in memory. The server "always scales to zero after 5 minutes without requests", so the count resets each time it wakes. **(inferred)** Under the gateway that is not a hard cap at all.
4. Whether the `ANTHROPIC_*` gateway variables reach a Netlify Server process is not documented. We would be betting on it four days before the deadline.
5. After the deadline no production deploys are allowed, so a cap set too high cannot be fixed until Dec 18.

**If the owner wants no Anthropic bill at all**, the "both" design is the right shape: gateway first within a small hard cap, own key after, templates last. What would change:
- `model.ts`: a second client built from `ANTHROPIC_API_KEY` and `ANTHROPIC_BASE_URL` (or the `NETLIFY_AI_GATEWAY_*` pair), chosen per job; the explicit-key client stays for the fallback. Keep `TEAR_HERE_ANTHROPIC_KEY` named as it is, so Netlify never overrides it.
- `limits.ts` / `routes-make.ts`: the daily gateway count kept in Netlify Blobs, keyed by UTC date, checked before each job. Count model calls or jobs, not only jobs, and count re-rolls.
- A cap of **10–15 gateway drafts a day** keeps the worst case near 60–110 credits a month. 300 a day is far too many.
- `.env.example` and PLAN.md §4 updated.
- Tests for the switch-over (gateway, then own key, then templates).
- **To verify on a real deploy:** a production deploy exists (the gateway needs one); a log of the *names* of the injected variables (never values) inside the Server; a real draft through the gateway; the credit usage page after ten drafts; that the Blobs counter survives a scale-to-zero.

### 2.6 What everything else costs on the free plan

**Rates** ([how credits work](https://docs.netlify.com/manage/accounts-and-billing/billing/billing-for-credit-based-plans/how-credits-work/)): production deploys "15 credits each"; "Deploy Previews or branch deploys | 0 credits"; compute "10 credits per GB-hour"; bandwidth "20 credits per GB"; web requests "2 credits per 10,000 requests"; forms free. Failed deploys and rollbacks cost nothing. But web requests to deploy previews do count.

**Netlify Server:** "Netlify Server is free to use during Early Access." After GA it will be billed on "Reserved memory, in GB-hours" and "Active CPU time, in vCPU-hours", rates to be announced. Even now, "Every request your server handles counts toward the web requests meter." No GA date is published. **(inferred)** If GA lands before Dec 31, the server starts costing credits.

**Free plan Server limits:** one instance; size `small` only (1 GB, shared vCPU, 32 requests at once); "A request can run for up to 30 minutes", which includes WebSockets, then they close; "a couple of hundred" WebSockets per instance; 20 s to send headers; stops after 5 idle minutes; replaced after 8 hours. Meant for "evaluation, experimentation, and low-volume production use".

**Blobs:** not a row in the credit table, and the Blobs page names no price. **(inferred)** Storage is free; reading media out of it costs bandwidth and requests like anything else.

**A plausible hackathon month (inferred estimate).** Assume 2,000 landing visits, 300 gifts made, 300 opened, the sender's page viewed 600 times. First page load about 0.7 MB (JS with three.js, fonts, 216 KB of sounds) and about 40 requests. An opened gift adds up to 1.6 MB of photos and 0.7 MB of voice.

| Item | Credits |
|---|---|
| 5 production deploys | 75 |
| Bandwidth, about 3–4 GB | 60–80 |
| Web requests, about 150,000 | 30 |
| Server compute (Early Access) | 0 |
| Blobs | 0 (inferred) |
| Drafting on own key | 0 |
| **Total** | **about 165–185 of 300** |

**Most likely to exhaust credits:**
1. **Bandwidth from a traffic spike.** If a post goes around and 10,000 people open the landing page, that alone is about 7 GB, about 140 credits, plus requests. Photos and voice notes are the heaviest per gift. They are cached at the edge (`Netlify-CDN-Cache-Control: public, max-age=31536000, immutable`), which saves server work but not bandwidth.
2. **Extra production deploys.** Each one is 15 credits; ten deploys is half the month.

All other projects on the team share the same 300 credits; they were disabled on Dec 3, which helps.

---

## Part 3. Audit against every requirement

Status: **met**, **partly**, **not met**, **owner must do**.

### 3.1 Requirements table

| Requirement | Source sentence | What satisfies it | Status | Action |
|---|---|---|---|---|
| Theme | Rules §3: "an app on the theme of gifting or holiday games". Week card: "A wishlist your family can actually shop from, a gift guide for that impossible friend, or a holiday game" | The whole app is a gift: pack, send a link, unwrap (`src/make/`, `src/views/OpenView.tsx`) | Met | Choose "Gifting" on the form |
| Featured primitive powers a core feature | Rules §3: "Use a “featured primitive” … to power a core feature, not just appear in the code". Rules §7: pass/fail "meaningfully use a featured primitive" | One Netlify Server process serves all of `/api` (`netlify/server/index.ts`): WebSocket room per gift (`hub.ts`, `routes.ts`), streamed drafting job (`gifts/job.ts`, `sse.ts`), server-held ticket codes and answer checks (`secrets.ts`, `routes-gift.ts`), coupon redemption, time lock, uploads and media (`media.ts`) | Met for pass/fail; the score depends on how it is shown | See section 3.2 |
| New, on or after Dec 1 | Rules §3: "Be new, created on or after December 1, 2026" | First commit Thu Dec 3, 06:48 UTC, "Tear Here: first working pieces" (`.git/logs/HEAD`); 15 commits, all Dec 3 | Met | None. Not checked: what the first commit contains (no git commands allowed) |
| Code or history on request | Rules §4: "we may ask to see your code or commit history … If you don't provide it within 5 business days of our request, your entry may be disqualified" | Private repo `md-abid-hussain/tear-here` | Owner must do | Be ready to share it (make public, or add a collaborator). `.env` and `.claude/worktrees/` are in `.gitignore` |
| Deployed on Netlify | Rules §3: "Be deployed on Netlify" | Project `under-wraps-889`, nothing in production yet | **Not met** | Production deploy before the deadline; rename the project |
| Public, free, no install, through Dec 31 | Rules §3: "publicly accessible and free to use through December 31, 2026, without judges having to pay for or install anything (and if your app needs a login, include test credentials" | No accounts, no payment; the app never sells anything | Met by design | Keep the site live; leave test login blank on the form |
| Judged on last production deploy | Rules §6: "We judge your site as it exists at its last production deploy before your track's deadline" | — | Owner must do | Final production deploy by Mon Dec 7, 11:59pm PT (Tue 07:59 UTC; Tue 1:29pm IST) |
| No production deploys after the deadline | Rules §6: "Don't publish new production deploys of your entry's site after the deadline until winners are announced" | — | Owner must do | No deploys Dec 8–18. Set every env var before the last deploy, since Server variables "are fixed when you deploy" |
| Credit-based plan | Rules §3: "If your Netlify team is on a legacy (non-credit-based) plan, you'll need to use a team on a credit-based plan to enter" | Team `md-abid-hussain` switched to the credit-based Free plan on Dec 3 | Met | None |
| Netlify Terms | Rules §3: "Follow Netlify's Terms of Use" | Not read in this audit | Not checked | — |
| Harmful, offensive, adult or misleading content | Rules §3: "Your app can't include harmful, offensive, adult or misleading content" | Our own text is clean. User content: the drafting prompt refuses abusive or sexual requests (`prompts.ts`); uploads accepted only as real images or audio by file signature; no public gallery, a gift is seen only by link holders | Partly | Typed letters, photos and voice notes are not moderated. **(inferred)** Low risk, since nothing is published and judges only see their own gifts. Make sure the demo gifts are clean |
| Personal data | Rules §3: "can't collect personal data without telling users how it's used" | See the privacy row below | Partly | See below |
| Others' trademarks, characters, music | Rules §3: "can't use anyone else's trademarks, characters, music or other content without permission" | Sounds generated for this app (`public/audio/CREDITS.md`); tunes synthesised and original (`src/audio/`); prompt forbids brands, lyrics, quotations; no brand logos | Partly | Owner checks the ElevenLabs licence (see below). Tickets may name a brand typed by the sender; that is the sender's content |
| Licences followed | Rules §3: "as long as you follow their licenses and terms". Rules §9: "you have all the rights you need … including under the terms of any AI tools" | three.js, React, Hono, motion, qrcode, rough-notation, zod, `@netlify/*`: MIT. `@anthropic-ai/sdk`: Apache-2.0. Fonts Caveat, Hanken Grotesk, Caprasimo: OFL-1.1 (checked in `node_modules`). Magic UI (MIT) credited in `src/ui/effects/CREDITS.md`; no Aceternity source included | Met | Add a short credits/licences page or footer link (MIT asks the notice to travel with copies; a public repo with the file is enough) |
| Own work, AI-assisted | Rules §3: "AI-assisted apps count as your own work if you came up with the idea and design and directed and reviewed how the app was built, even if AI tools wrote some or all of the code" | The owner set the idea and direction; PLAN.md records decisions and reviews | Met | The owner should be able to explain the design choices. Rules §9: "You're responsible for anything an AI tool produced for your app as if you'd written it yourself" |
| Team of up to two | Rules §2: "Every team member must be eligible and agree to these rules". "Teams choose one representative to submit, who must have their teammate's consent" | Teammate "xemicron" | Owner must do | Teammate confirms age 18+, not in an excluded place, not a Netlify employee or family, agrees to the rules; owner gets consent; form gets teammate name and email. Each person one Netlify account only |
| One app per theme | Rules §5: "You can submit one app per theme … only the first one you submitted for that theme counts" | One app, Gifting | Met | Submit once. A week 2 entry must be a separate project, "substantially different" |
| English | Rules §4: "Entries must be in English" | UI and copy are English. Drafts follow the sender's language | Met | Submission text and video in English |
| Free plan pause | Rules §3: "If your app uses up your free plan's monthly credits, Netlify may pause your site. A pause caused only by running out of free-plan credits won't make your app ineligible" | Credits budgeted in PLAN.md | Met | Watch the usage page after launch |
| Confidentiality | Rules §9: "Entries are not confidential, so don't include any confidential information" | — | Owner must do | Nothing secret in the video or repo (no key on screen) |
| Licence to Netlify | Rules §9: a "non-exclusive, worldwide, royalty-free license to access, test, judge, display" and to use name, handle, likeness, for "three years" | — | Note | If people appear in the demo video, they must be fine with that |
| Submission fields | Rules §4 and the form | Section 3.4 | Owner must do | Fill in |
| Prize payment and tax | Rules §8 | Section 3.5 | Note | Facts only |

**Personal data, in detail.** What the app collects: two names, a description (sent to Anthropic if a draft is asked for), letter text, photos, a voice recording, ticket codes and answers, reactions and notes from the recipient, and visitor IP addresses for rate limits (`clientIp`, kept in memory **(inferred from the code shape)**).

What users are told today:
- Draft box (`src/make/DraftAsk.tsx`): "These words and your two names are sent to Anthropic's Claude; nothing is sent unless you press the button." Good.
- Last step, "What happens to it" (`src/make/StepsFinish.tsx`): names and words sent to Anthropic only if a draft was asked for; "The words, photos and recording in the box are stored so the link works, and deleted after 60 days. Anyone with the link can open it." Good, but late: photos and the voice note are **uploaded on steps 3 and 4**, before this note appears.
- Ticket answer (`StepsWriting.tsx`): "It is kept apart from the gift and never shown." Good.
- Landing, "How it's kept safe" (`src/views/Landing.tsx`): no accounts, codes held on the server, "Gone after 60 days", "Anyone who has the link can open the gift". Good.
- Reply panel (`src/ui/ReplyPanel.tsx`): "Your reactions and notes go to {to}, on their page for this gift." It does not say they are stored, or for how long.

Gaps:
1. Photos and voice steps say nothing about storage at the moment of upload. Add one line under each: stored with the gift, seen by anyone with the link, deleted after 60 days, and unused uploads after 24 hours.
2. The sender's page `/w/:id` uses the **same id** as the gift link (`MakeView.tsx` navigates to `paths.watch(id)`; `GiverView` joins the room by that id). **(inferred from the code)** Anyone with the gift link can open the sender's page and read the notes and redemptions. Either say so in the reply panel ("anyone with this gift's link can see your notes") or give the sender's page its own secret.
3. No line that the site is hosted on Netlify (storage in Netlify Blobs). One short "Privacy" note in the footer covering host, AI provider, retention and deletion would close this.

My judgement: **close to sufficient; items 1 and 2 should be fixed before submission.** Netlify "decides, in its sole discretion, whether an app meets these standards."

**Sounds and ElevenLabs.** `public/audio/CREDITS.md` says the 11 sounds were made on the owner's ElevenLabs account with Sound Effects v3, and that nobody has listened to them yet. ElevenLabs' help centre ([publishing generated content](https://elevenlabs.io/docs/help-center/legal/can-i-publish-the-content-i-generate-on-the-platform)) and its sound effects pages, seen through search results (not read in full), say: the free plan has no commercial licence and needs credit to ElevenLabs; paid plans may be used commercially without credit, and content made while paid keeps its licence. They disagree about free-plan sound effects. The owner must check:
- Which plan the account was on when the 17 takes were generated (Dec 3).
- If free: add the credit ElevenLabs asks for (for example "Sound effects made with elevenlabs.io") in the app, and decide whether a hackathon entry with a cash prize counts as commercial. If in doubt, regenerate on a paid month or drop the sounds.
- That nothing in the terms forbids shipping the files inside a public web app (they are not sold as a sound library).
- `room.mp3` is unused; it can be removed.

### 3.2 The primitive: how strong is our case?

**Strong on substance.** Netlify's own launch post names exactly what we use it for: "A server can hold a WebSocket open with every visitor in a room and push each change to the others the moment it happens" and "A process that stays up can run an agent loop … and stream progress to the page". We do both, plus secrets the browser must never see.

**What a sceptical judge would say.** "This is a REST API with a socket. Functions plus Blobs plus a hosted realtime service would do it. And the sender doesn't even watch live." PLAN.md §14 records that the live watching was dropped. That removed the most visibly server-native moment.

**What would make it undeniable:**
1. **A live moment on the sender's page.** The room already carries `phase` events (`tearing`, `open`). Show "They're opening it now", the ribbon coming off, and the lid lifting, as it happens. This needs nothing the server does not already do.
2. **The video**: two windows side by side. Recipient pulls the ribbon and redeems a coupon; the sender's page reacts instantly. Then the draft writing itself step by step. Then a wrong ticket answer refused by the server. Under 90 seconds.
3. **The written answer** names three things only a long-lived process does here: one room per gift holding sockets and state; one streamed job per draft; secrets held and checked on the server. Mention scale-to-zero and graceful shutdown (saving the room log to Blobs, telling clients to reconnect).
4. **Optional:** a small "under the wrapping" panel or page showing the live room (people connected, events), fed from `/api/health`.

### 3.3 Judging criteria

**Creativity** ("how original and delightful the idea and its execution are, and how well the app fits its theme"). This is our best criterion. Tearing real paper in 3D, a tune written for the gift, a box of memories carrying a real present behind a scratch-off or a question: original and on-theme. Moves it most: (1) the packing animation, so making the gift feels like wrapping one; (2) confetti and a clear "moment" when the box opens; (3) "wrap one back", working properly with names carried over.

**Use of the primitive** ("how meaningfully and effectively the app uses its track's featured primitive"). Solid but under-shown. Today a judge who opens a gift alone sees a beautiful page and never sees the server. Moves it most: (1) the live "opening now" signal on the sender's page; (2) the two-window video; (3) a precise written answer. See section 3.2.

**Polish** ("design, usability, and how reliably the app works"). The design is strong. Reliability is unproven: nothing has run on Netlify yet, no real phone, no real microphone, nobody has heard the sounds. Known problems are listed in PLAN.md §11 (wrap-back names, focus lost in four places, small tap targets, four copy issues), and this audit adds the overlong letter with an invented detail. Moves it most: (1) a production deploy now and a full pass on the real site, including Safari and a phone; (2) fix the §11 list; (3) stop adding scope, and use the cut list.

### 3.4 The submission form

Read from the page source of [the submit page](https://www.netlify.com/unwrapped/submit/) (the visible page asks you to sign in first). Required unless marked optional:

| Field | Our answer |
|---|---|
| Name, Email | Owner |
| Teammate name (optional), Teammate email (optional). Hint: "They must be eligible and agree to the rules." | Teammate's details |
| Social handles (optional): X, LinkedIn, Bluesky | Owner's choice |
| App name | Handsel ("a little something"; Tear Here until Dec 3) |
| Describe your app in one line (max 160 characters, "Shown with your app on the showcase") | To write |
| Theme: Gifting / Games / Work tools / Year in review | Gifting |
| Netlify primitive used | Netlify Server |
| Live site URL | After renaming the project |
| Test username / password (optional) | Leave blank |
| Code repo URL (optional) | Owner's choice; the repo is private today |
| Netlify team ("Use the name in your dashboard URL") | `md-abid-hussain` |
| "How does your app use the primitive? Drop a screenshot or Loom video." A required text box, plus an optional screenshot (PNG, JPEG, GIF or WebP) | Text from section 3.2; paste the Loom link in the text **(inferred: the upload takes images only)**; attach a screenshot of the two windows |
| Eligibility checkbox: "I confirm I'm eligible to enter, including that I'm at least 18 … and that any teammate has read and agreed to the rules. I agree to the Netlify Unwrapped Official Rules and acknowledge Netlify's Privacy Policy." | Owner ticks it |

### 3.5 Prizes and tax (facts from the rules only, no advice)

- Prizes: grand prizes $3,000, $1,500, $1,000; week top three $1,000, $750, $500, plus 10k, 5k, 3k credits. "Each person can win only one prize".
- Team cash: "the cash prize is split equally, and Netlify pays each eligible teammate their half directly once they complete verification". Credits go to the submitting Netlify team, and "must be redeemed by January 31, 2027".
- Payment: "in USD through a rewards platform chosen by Netlify, within about 60 days after a winner completes verification". "Winners may need to create an account with, and accept the terms of, the rewards platform." "winners pay any other fees, such as currency conversion or bank charges."
- Verification: "10 business days to reply", with "proof of eligibility, a signed declaration of eligibility and release where allowed by law, and any tax forms (such as IRS Form W-9 for US persons or Form W-8BEN for everyone else)".
- Tax: "Winners are responsible for any taxes on their prizes, including on the value of credits." "US tax of up to 30% may be withheld from prizes paid to people outside the US, unless a tax treaty lowers it, and withholding on the value of credits may be taken from the cash prize." "Netlify may hold a cash prize until it receives the required tax forms."
- Excluded places include Belarus, Brazil, China, Crimea, Cuba, Donetsk and Luhansk, Hong Kong, Iran, North Korea, Quebec, Russia, Syria, Venezuela, and other places under comprehensive US sanctions. Each teammate should confirm where they live and are located.

---

## Small things noticed in passing

- The rules call Wade Wegner "CPO"; the landing page says "SVP of Product". It does not matter.
- On Windows, `netlify dev` stops the server "without receiving SIGTERM, so your shutdown logic doesn't run locally". Shutdown can only be tested on a real deploy.
- WebSockets close after 30 minutes on the Free plan; the client must reconnect (PLAN.md says it does; worth checking on the real site).
