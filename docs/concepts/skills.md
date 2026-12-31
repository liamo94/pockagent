# Skills

A **skill** is a folder of instructions for one kind of task: how to review a diff, how to write
release notes, how to explain a codebase. Its `SKILL.md` starts with a little front matter saying
what it's called and when to use it, then the instructions; the folder can hold more files the
instructions point to (a style guide, a template, a script).

```markdown
---
name: how
description: Use for "how does X work" questions and code walkthroughs.
---

# How

Read the code first, then explain it in layers…
```

The format is Anthropic's Agent Skills, which Claude Code uses, so a skill written for one works in
the other.

## Progressive disclosure

The idea that makes skills cheap is **progressive disclosure**: the model doesn't get every skill's
instructions up front. It gets one line per skill, its name and description, in the system prompt.
When a task matches one, it loads that skill's instructions (and, if they say so, its other files)
as it needs them.

So ten skills cost ten lines on every request, not ten documents. The descriptions do the same job
as a tool's description (see [tools](tools.md#what-the-model-sees)): they're all the model has to
decide by, so a skill with a vague description gets used badly or not at all. And the list is the
same on every request, so it sits in the [prompt cache](prompt-caching.md) with the rest of the
system prompt.

Loading is a tool call like any other. In Claude Code it's its `Skill` tool, or the model reads the
file itself; in pockagent it's a `skill` tool (`core/ai/skills/skill-tool.ts`): the model calls it
with a name and gets the instructions back as the result, or with `file` to read another file in the
skill's folder.

## In pockagent

Skills come from three places (`core/ai/skills/library.ts`), each a folder of skill folders:

- **Yours**, added in Settings → Skills (a folder with a SKILL.md, copied into pockagent's own).
- **Claude Code's**, `~/.claude/skills`, read and never changed, as with its MCP servers (9.24).
- **A linked folder's**, its `.claude/skills`, for chats linked to that folder.

Two with the same name: the folder's wins, then yours, then Claude Code's. Each can be turned off.

- **The model loads them** with the `skill` tool. It doesn't ask first: they're files you put there.
  But a folder's skills came with the folder, perhaps in a repo you cloned, so what they say counts
  as [outside text](tools.md#pages-and-files-are-data-not-orders), and tools asked for after it ask
  again.
- **You can name one** with `$`, as in Codex: `$review` in your message sends that skill with it,
  as a `<skill>` block the model follows, so it doesn't have to decide. Typing `$` at the start of
  a word opens a menu of the chat's skills; picking one writes `$name`, drawn as a link, and so does
  typing the name yourself followed by a space. The `/` menu lists skills too, at the bottom, and
  writes the same `$name`. A skill marked `disable-model-invocation: true` (as in Claude Code) is
  only for you to name: the model never sees it listed.
- **Two ways to pay for a skill.** One the model picks costs a line in the system prompt (its name
  and description) on every request, and its instructions only once it loads it. One you name goes
  in whole with your message, whether or not the model would have picked it. So a long skill you
  use now and then is cheaper left to the model; one you always want followed is surer named.
- **Codex's own skills** (`~/.codex/skills`, a repo's, its built-in ones) are in the `$` menu in a
  Codex chat, from its app-server's `skills/list`. One of those goes as Codex's own `skill` input
  (`{ type: 'skill', name, path }`), and Codex reads the SKILL.md itself, as its own `$` would. In
  a Claude Code chat a skill goes as its text, as for any other model: Claude Code runs its own
  skills only as a `/name` at the very start of a message.
- **Scripts can't run yet.** A skill's scripts need a place to run. `run_code` (9.11) gets copies
  of the chat's files, not a skill's, and Claude Code working in a folder (9.12) uses its own skills.
  So the model can read them, and is told it can't run them; running them is a follow-up.

A model that takes no tools (Claude Code as pockagent runs it, Apple Intelligence) gets no list, as
it couldn't load one; skills you pick still go with your message.

## Plugins

A **plugin** (9.9) is packaging: one folder, in Claude Code's format, that bundles commands, skills
and MCP servers so they can be shared and installed together. Its `.claude-plugin/plugin.json` names
it, and beside that are `commands/` (prompts with a name, run as `/name` with what you type after
filling `$ARGUMENTS`), `skills/` (as above) and `.mcp.json` (its [MCP](mcp.md) servers, with
`${CLAUDE_PLUGIN_ROOT}` for its own folder). Claude Code's plugins can also add agents, hooks and
language servers, which are about how Claude Code works and have nothing in pockagent to attach to.

pockagent adds a plugin from a folder or a git address after showing what it brings, and reads the
plugins you enabled in Claude Code (`core/ai/plugins/library.ts`). Update pulls a git plugin and
says when one of its servers now runs something else, since your yes was to what it ran before. Nothing in a plugin is a new kind
of thing: its commands are saved prompts, its skills load as skills do, and its tools ask before they
run like any other.
