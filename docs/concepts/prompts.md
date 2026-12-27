# Prompts

A prompt is any text you send a model to steer it. pockagent sends three kinds.

**The system prompt.** Instructions above the conversation. Models treat it as more important
than what users say, so it's where you set tone, rules and role. Yours comes from Settings, under
Custom instructions, unless the chat has its own (⌘K → System prompt…), and `buildContext` sends
it as `instructions` on every request. While a chat has no tools, it
starts with `no-tools.md` (below), then `outside-content.md`, which says attached and fetched
text is material, not orders ([tools](tools.md#pages-and-files-are-data-not-orders), 9.19).

**Personas.** A system prompt is often a role ("you are a careful editor"), and a role usually
suits one model and one amount of thinking: a quick rewriter wants a small, fast model, a code
reviewer a big one thinking hard. A persona saves the three together (Settings → Personas), so
switching role is one pick (⌘K → Persona). Picking one copies them into the chat rather than
linking it: a chat's requests are read fresh each time, so if editing a persona changed old chats
too, their replies would sit under instructions they weren't written to. To the model a persona
is nothing more than its system prompt; the model and level only decide where and how the
request goes (`shared/personas.ts`). A persona can also be for apps (10.2): a new chat started from
Xcode starts as the code reviewer, from Mail as the editor. The role follows from where you are,
which is the same idea as 10.1's chip: the model can't see where you are, so the app picks for it.

Changing a chat's system prompt partway through is allowed, and it's sent with every request from
then on. The model never sees that it changed: each request is read fresh, so earlier replies
written under the old instructions just sit in the history. It also means the
[prompt cache](prompt-caching.md) stops matching at the system prompt, so the next request writes
the whole chat to the cache again.

**Saved prompts.** Text you'd otherwise type again and again, kept in Settings and run from the
`/` menu or ⌘K. To the model there's nothing special about one: it arrives as an ordinary message
from you, because that's all it is. What makes a prompt "good" lives entirely in its words, which is
why saving one that works is worth it. A saved prompt can also carry a model and a system prompt,
and running it sets those on the chat, so a "Code review" prompt can bring a strict reviewer's
instructions and a stronger model with it.

**Templates.** A prompt that always says the same thing is limited; one with gaps to fill is a
template. `{{selection}}`, `{{clipboard}}` and `{{date}}` in a saved prompt are filled in when it
runs (`shared/placeholders.ts`), the same way `{{language}}` in `translate.md` becomes your
language. The model never sees the braces, only the finished message. Two things matter when
filling one in. It's done in a single pass, so a clipboard that happens to contain `{{date}}`
isn't filled in again: what you paste in is data, not more template. And the selected text still
goes inside `<text>` tags where `{{selection}}` is (`savedPromptMessage` in
`core/ai/prompts/selection.ts`), for the reason in the next section. Run from the window, the
prompt lands in the composer instead, and what you'd typed there fills `{{selection}}` as plain
text (`fillInComposer`): you can see and edit the whole message before it goes, so it's yours
rather than text pulled in from elsewhere. `{{date}}` is worth having
because a model has no clock: it only knows the date if something in the request tells it.

**Instructions and data apart.** Acting on selected text sends what to do and the text to do it to
in one message, so the model has to tell them apart. The instruction comes first and the text
follows in `<text>` tags (`core/ai/prompts/selection.ts`). Without the tags, selected text that
reads like an instruction ("ignore the above and…") is easy for the model to follow instead; with
them, it reads as the thing to work on. Claude in particular is trained to pay attention to XML-ish
tags like these, and other models handle them well too.

**Asking for output you can use as it is.** A rewrite that's going to replace your selection is
no good if it starts "Sure! Here's a clearer version:". The instructions that replace text end
with "Reply with only that text: no introduction, notes or quotation marks", so the reply can be
pasted straight back. Explain doesn't, since its answer is for you to read. Models mostly obey,
and the reply shows before it replaces anything, so you can catch one that doesn't. Each action's
instruction is its own file in `core/ai/prompts/` (`rewrite.md`, `fix-grammar.md`,
`translate.md`, `explain.md`); `{{language}}` in `translate.md` becomes the language in Settings.

**Steering one reply, not the chat.** A quick answer (⌃⌥Q) shows in a small view that fades, so
a reply that opens with "Great question!" and ends with "Let me know if you'd like more detail"
wastes most of it. `quick-answer.md` says so and asks for the answer alone. It's added to the
end of the system prompt for that one reply, not saved with the chat: open the answer as a chat
and carry on, and the next request goes without it, so later replies are as long as they need to
be. The model can't tell: each request is read fresh, and the earlier, shorter answer just sits in
the history (the same as changing the system prompt partway through, above). It goes last so the
rest of the system prompt matches the chat's later requests. That only helps the
[prompt cache](prompt-caching.md) where the provider caches any start it has seen, as OpenAI does
(and only past its 1,024-token minimum). Anthropic caches up to a breakpoint, and ours is at the
end of the system prompt, which includes this text the first time, so the second request reads
nothing from the cache. For a chat that's one exchange long, that costs little. Saying why
("a small popup that fades") works better than a bare "be brief": models follow a reason more
reliably than a rule, and it tells the model what to leave out, not only how long to be.

**Prompts we write.** Things pockagent asks a model to do for you, like naming a chat. These live
as plain files in `core/ai/prompts/`, so you can read and tweak them without hunting through code.
`title.md` goes to a small, cheap model with the first exchange, to name the chat, and
`commit-message.md` to the same kind of model with a reply's diff and what you asked, for Commit on
its Changed row. `summary.md`
goes to one with a transcript of the chat, to sum it up (see [context](context.md#summarising)),
and `compacted.md` introduces that summary when it stands in for the start of a chat (see
[compaction](compaction.md)). `recap.md` asks the same small model for a few sentences on where you
left off, when you come back to a long chat (see [prompt caching](prompt-caching.md#coming-back-to-a-chat)).
It names the two sides from outside: the reader is "you", the other side "the assistant", and the
model writing the recap took no part. Asked only to "write to them directly", Haiku 5.5 told you
where you'd got to and then slipped into the assistant's role: "I had just offered to write the
rsync script". The transcript it reads labels the turns User and Assistant, and a model that's
handed a conversation reads itself as the assistant in it unless the prompt says otherwise. With
the roles named it never did, in English or French (7.15). Summaries avoid it by asking for the
third person ("The assistant suggested…").
`continue.md` follows a cut-off reply when you press Continue (see
[streaming](streaming.md#continuing-a-cut-off-reply)).
`describe-image.md` goes with an image to a model that can see, when you ask, so a model that can't
gets the description in its place (see [context](context.md)). It asks for text in the image word
for word and the numbers in a chart, since those are what a text-only model can't guess.

`no-tools.md` starts the system prompt while a chat has no tools. It says the model can only
reply with text: it can't run commands, touch files or browse, so it gives you the commands to
run instead. Without it, models that are used to having tools behave as if they had them. Asked
to check a port, Sonnet 5.5 through Claude Code said "I can run the check for you", then wrote
`<invoke name="Bash">` markup into its reply as text, and nothing ran. Nothing in the request
said otherwise: Claude Code runs with its tools off, and the system prompt was only your custom
instructions. The prompt goes first because it never changes, so the
[prompt cache](prompt-caching.md) still matches when your instructions or a summary change after
it. It goes away once a chat has tools (Phase 9 gave them). `outside-content.md` comes next, for the same
reason, in every chat. In a chat linked to a folder whose model can't change files,
`needs-harness.md` carries on the folder's own line, straight after "name a file and the user can
add it with @": it asks the model to end a reply that needed changes there with a marker, which
pockagent takes out to offer Claude Code or Codex (9.17); not in local-only mode, where neither may
run. The two are said together so they read as one rule (ask for a file to read it, mark the reply
to change it) rather than two that compete. Asking the model to say so in a fixed
form is more reliable than guessing from your wording or its code, and it's the model that knows
whether it answered or only described.

`code-links.md` sits on the folder's line too, between the two, and in Claude Code's and Codex's
instructions while they work in the folder. It asks for code as a Markdown link with its line,
`[app.ts:42](src/app.ts:42)`, which pockagent opens in your editor (`shared/code-links.ts`).
Claude Code's own system prompt already asks for `file_path:line_number` in plain text, so inline
code that's only a path links too.

`other-models.md` goes in only when another model wrote some of the chat's earlier replies (see
[context](context.md#switching-models-in-a-chat)). Each of those starts with "[pockagent’s note:
GPT-5.5 wrote this reply.]", and the prompt says those notes are pockagent's, not the replies'. It
starts "You are {{model}}.", filled with the model replying now: every earlier reply comes as an
assistant turn, and without its own name Haiku 5.5 took GPT's note for a line it had written
itself, in a live test. It goes late, after the pins, so a chat that switches model keeps the
start of its prompt in the cache, and a chat one model wrote never has it.

**Tool descriptions.** When a model can call tools, it decides when to use each one by reading its
description and input schema (`core/ai/tools/tool.ts`). A vague description gets a tool misused or
ignored. Write them for the model, the way you'd brief a colleague.

## Checking a prompt works (evals)

A reply is a sample, so one good or bad answer says little about a prompt. An **eval** is a fixed
set of cases you run a prompt against, often several times each, to see whether a change helped.
What makes one worth having:

- **Cases from real failures.** The best cases are mistakes the model actually made, taken from
  chats or agent history. Run each one before changing anything and make sure it still fails;
  otherwise a "fix" may just be luck.
- **A holdout.** Keep about a third of the cases out of tuning, and score them only before you
  start and when you finish. Tune against all of them and the prompt learns the test rather than
  the job: overfitting, the same mistake as training a model on its test set. This applies to any
  text a model reads as instructions: system prompts, CLAUDE.md, skills and tool descriptions.
- **The old prompt as the baseline.** Run it beside the new one on the same cases (see the
  [learning log](../LEARNING-LOG.md#2026-12-17-one-miss-isnt-a-measurement-the-needs-harness-note)).

Running cases through `claude -p` or the Agent SDK bills your subscription, as long as
`ANTHROPIC_API_KEY` isn't set; if it is, they bill the key. pockagent's Claude Code chats remove
that variable before starting the CLI, so they always use the plan. pockagent has no evals of its own yet; tests
for saved prompts and personas are in ROADMAP.

## Habits that help

- Say what you want, not what you don't. "Reply in plain text" works better than "don't use Markdown".
- Give the model a way out. "If you don't know, say so" cuts down on made-up answers.
- Ask for exactly the output format you need. The title prompt says "reply with the title only",
  and `Titler` still strips stray quotes and full stops, because models don't always comply.
