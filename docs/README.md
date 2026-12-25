# pockagent's docs

pockagent is built in the open and written down as it goes: what it does, what we decided and why,
what's next, and what building it taught us about how AI models work. Start with the part you came
for.

## Working on the code

- [ARCHITECTURE.md](ARCHITECTURE.md): how the code is laid out, the rules between its layers, what
  happens when you send a message, where data lives, and where new things go. Read this first.
- [DECISIONS.md](DECISIONS.md): how the app works now and why, area by area. When a decision
  changes, it's updated here rather than added to.
- [RELEASING.md](RELEASING.md): how a version gets from main to a signed GitHub release, CI, and
  going public.
- [harness-check.md](harness-check.md): `pnpm harness:check`, run before upgrading Claude Code,
  Codex or the Agent SDK.
- [evals/agent/](../evals/agent/README.md): cases rebuilt from mistakes coding agents made in
  this repo, run through Claude Code to check that CLAUDE.md steers agents past them, and the
  [catalogue](../evals/agent/CATALOGUE.md) of those mistakes. Run them after changing CLAUDE.md.
- The rules for every change (layers, checks, which docs to update) are in
  [CLAUDE.md](../CLAUDE.md). [CONTRIBUTING.md](../CONTRIBUTING.md) is the short version for
  someone sending their first pull request.
- [PRIVACY.md](../PRIVACY.md): what leaves your Mac and where it goes.
  [SECURITY.md](../SECURITY.md): how to report a vulnerability.

## What's built and what's next

- [FEATURES.md](FEATURES.md): every feature, shipped or still missing, grouped by area, with why it
  matters.
- [ROADMAP.md](ROADMAP.md): the plan for what's missing: phases split into tasks of about one pull
  request each, then ongoing work, Later, and what could come next.
- [HISTORY.md](HISTORY.md): every task we finished, moved or dropped, phase by phase, with its pull
  request.
- [CHANGELOG.md](../CHANGELOG.md): what's new in each version, for people using the app.

A task moves through them in that order: an idea goes in FEATURES, gets a task in ROADMAP, and when
it ships it's described in DECISIONS, logged in HISTORY (and CHANGELOG, if you'd notice it), and
deleted from ROADMAP.

## Learning how AI apps work

- [concepts/](concepts/README.md): short explainers for the ideas behind an AI app (tokens,
  context, streaming, tools, the agent loop, MCP, harnesses), each tied to the code that does it.
  Read them in order.
- [LEARNING-LOG.md](LEARNING-LOG.md): what each task taught about how models behave, not just about
  our code.
- [CHANGELOG-AI.md](CHANGELOG-AI.md): changes in the SDKs, providers and models that affected us.

## Other

- [PROVIDER-TERMS.md](PROVIDER-TERMS.md): what each provider's terms allow for how pockagent uses
  it.
- [scorecard/](scorecard/README.md): the scores from Phase 12's polish reviews.
