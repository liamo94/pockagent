# Scorecards

The scores from Phase 12's polish reviews, one file per round. Every page of the app was scored
out of 10 on four things (professional, easy to use, accessible, cool), aiming for 9 on each. Two
scorers scored the same screenshots without seeing each other's numbers: `blind`, a fresh reviewer
agent that hadn't built anything, and `claude`, the Claude that did the work. The lower score
counted. Each entry gives the page, its four scores, and `below9`, the reasons it isn't at 9 yet.
DECISIONS.md (Polish checkpoints) says how the rounds ran.

| File                                            | Round                                                           | Date        |
| ----------------------------------------------- | --------------------------------------------------------------- | ----------- |
| `baseline.json`                                 | Before Phase 12's changes (12.1)                                | 14 Dec 2026 |
| `review-1.json` to `review-4.json`              | Phase 12's reviews                                              | 15 Dec 2026 |
| `final.json`                                    | Phase 12's end-of-phase review                                  | 16 Dec 2026 |
| `closing.json`                                  | The closing review: what keeps each page below 9                | 16 Dec 2026 |
| `liams-ui.json`, `liams-ui-2.json` to `-4.json` | Four rounds on Liam's UI changes (the chat, ⌘K and toasts only) | 17 Dec 2026 |

`scripts/screenshots/scorecard.mjs` builds a page from these files and each round's screenshots.
What's left between the pages and 9 is on ROADMAP, under Ongoing: UX and UI polish.
