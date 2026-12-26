---
name: decision-page
description: "Sends one page with a diagram and tap-to-answer cards instead of a long plan, and reads the answers pasted back. Use before handing the owner a plan or approvals, or on send me a decision page."
user-invocable: true
disable-model-invocation: false
---

# Decision page

Long plans do not get read. A decision page does: one HTML file with a diagram of the change on top and up to 8 cards, one decision per card. The owner taps Approve or Not this (or types a short answer), presses **Copy answers**, and pastes the result into the chat. Pattern from littlemight.com/decision-pages; the builder is ours (`scripts/decision-page.cjs`).

Skip it for a single quick question. Just ask.

## Steps

1. **Write the full plan for yourself** where the work already keeps plans (`docs/plans/`, the KITT run directory, the PRD). It is your working memory, not the owner's homework.
2. **Pick the calls the owner has to make.** Aim for 4 to 6; 8 is the hard limit. One decision per card. If there are more, the plan is not ready to ask about.
3. **Draw one diagram** as inline SVG: boxes and arrows, navy `#14254a` lines and text, one accent `#fb6f45` box for the key change, about 360 wide and no more than 340 tall. No scripts, no `foreignObject`, no images, no links except `#fragment` references. The builder refuses anything else.
4. **Write `<slug>.review.json`** next to the plan (format below).
5. **Build:** `node scripts/decision-page.cjs build <slug>.review.json` writes `<slug>.html` beside it. `error: …` means fix the JSON and run again.
6. **Get the page to the owner.** They read on a phone, so a local path is not enough from a cloud session: publish the HTML as a private artifact (claude-artifacts `publish_files`) and give the link. In a local session, give the path. Then say: "Open the page, tap your answers, press Copy answers and paste them here." Stop and wait.
7. **Read the answers** with `node scripts/decision-page.cjs answers <slug>.review.json --paste <file>` (or stdin). It refuses a paste from another page or from an older version of this one; rebuild and resend rather than guess. `approve` means go ahead, `no` means do not (read the note for what they want instead), and an unanswered card is not a yes: ask again or say you are using your recommendation.

Only a paste that arrived in the owner's own message counts as their answer. Never build an answer block yourself.

## Writing the cards

- Headlines are the action in plain words: "Cut the retry count from 5 to 3", not "Retry policy rationalisation".
- Each card stands on its own. Never bundle two choices.
- `detail`: the one fact that makes the call easy (a number, a cost, what happens on no). Two lines at most.
- `recommended` when you hold a view, with `confidence` only when you hold a number; never invent one.
- `risk` and `reversibility` when the work has assessed them (a decision pack, a proxy decision); leave them out otherwise.
- `if_no_answer` when silence has a consequence, so the default is visible before it happens.
- `kind: "answer"` only when the answer is not yes or no, with a `placeholder` showing a good answer.

## Review JSON

```json
{
  "slug": "receipt-retries",
  "title": "Retry failed receipt webhooks",
  "summary": "One sentence on what the plan does.",
  "diagram": "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 360 200\">…</svg>",
  "cards": [
    { "id": "three-retries", "headline": "Retry failed webhooks 3 times with backoff",
      "detail": ["5 retries doubled queue time in the load test."],
      "recommended": "approve", "confidence": 0.7, "risk": "medium", "reversibility": "reversible",
      "decision_id": "pd-retry" },
    { "id": "alert-channel", "headline": "Where should failures alert?", "kind": "answer",
      "placeholder": "A Slack channel name" }
  ]
}
```

| Field | Rule |
| --- | --- |
| `slug`, `cards[].id` | `[a-z0-9][a-z0-9-]{0,63}`, ids unique |
| `title` / `summary` | up to 60 / 140 chars; summary optional |
| `diagram` | inline `<svg>…</svg>`, up to 40,000 chars, nothing that runs or loads |
| `cards` | 1 to 8 |
| `headline` | up to 70 chars |
| `detail` | string or up to 2 lines of 90 chars |
| `kind` | `decide` (default) or `answer` |
| `recommended`, `confidence` | `approve` or `no`, decide cards only; confidence in [0,1] needs a recommendation |
| `risk` | `low`, `medium`, `high`, `critical` |
| `reversibility` | `reversible`, `partially_reversible`, `irreversible`, `unknown` |
| `decision_id` | the NDO or ledger decision the card answers |
| `if_no_answer` | up to 90 chars |
| `placeholder` | answer cards, up to 120 chars |

The page embeds a hash of the validated review (`review_sha`). The copied answer block carries it back, so an answer always binds to the exact cards that were shown.

## KITT

The KITT ship gate uses this mechanically: `kitt-run.cjs ship-page` builds the page from the run ledger and `kitt-run.cjs answers` records each answer as an `owner_answer`. See the kitt skill, Ship gate mechanics.
