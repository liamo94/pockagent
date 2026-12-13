# Structured output

A model writes text. When a program is going to read the reply (to make a calendar event, fill a
form, or sort an email), prose is awkward: the date could be anywhere, written any way. Structured
output asks for a reply in a fixed shape instead, as JSON that fits a **JSON Schema**: which
fields there are, what type each is, which are required.

```json
{
  "type": "object",
  "properties": { "title": { "type": "string" }, "date": { "type": "string", "format": "date" } },
  "required": ["title", "date"],
  "additionalProperties": false
}
```

## Two ways to get it

**Held to it by the provider.** OpenAI, Anthropic, Gemini, OpenRouter, Ollama and LM Studio can
take the schema with the request (the AI SDK's `responseFormat`) and only let the model write
tokens that keep the JSON valid against it. This is **constrained decoding**: at each step, any
token that would break the schema is ruled out before the model picks one, so the reply can't
come out the wrong shape. Some providers do it another way under the hood: Anthropic's older
models get the schema as a tool to call, and the tool call's input is the JSON. Either way the AI
SDK hides it: `streamText` takes `output: Output.object({ schema })`, and the JSON streams in as
text (`core/ai/loop/agent-loop.ts`).

**Asked for in words.** Claude Code has no way to pass a schema through. (Apple Intelligence, which
once came through a shortcut that took only text, now takes the schema itself: Apple's framework
calls holding a model to one guided generation.) A router can't always either: OpenRouter forwards a request to whichever
company hosts the model, and a host without structured outputs ignores the schema, so its list
says which models have them (`structured_outputs`, saved as `capabilities.structuredOutput`). For
these the schema goes at the end of the system prompt with an instruction to reply with only
matching JSON (`structured.md`, `askForFormat` in `core/ai/loop/structured.ts`). Good models nearly always do, but nothing
enforces it: one might wrap it in a code fence, add a sentence, or leave a field out.

Even a model whose list names `structured_outputs` may have several hosts, and not all of them
take a schema. So a request with one tells OpenRouter to send it only to hosts that take every
parameter it has (`provider.require_parameters`, `schemaRequired`): fewer hosts to choose from,
but the shape holds.

So every structured reply is **checked** when it finishes (`checked`, `fitsSchema` in
`shared/structured.ts`). One that fits is saved with `format.fits: true` and shown as a card; one
that doesn't is shown as written, with a warning. The check covers what schemas mostly use
(types, required and extra fields, list items, allowed values); anything fancier is left to the
provider. A reply that hit its length limit partway is continued without the schema, since held to
it the model would start a new object rather than finish the old one; the check then reads the
whole.

## In pockagent

A saved prompt can have a **reply shape**: a few fields (text, number, yes or no, date, list), or a
JSON Schema of your own for nested shapes (`fieldsSchema`). Running it fills in the composer as
usual and adds a "Reply as: Event" chip. The shape goes with that one message (`Message.format`),
so Regenerate and Edit ask for it again, and the next message is ordinary.

Any message can ask for one too, without running the prompt: `/shape`, Reply shape… in the
composer's attach menu, or ⌘K lists every saved prompt's shape by its name (`savedShapes`), and
picking one adds the same chip to what you're writing. Your message then says "Reply as Event"
under it, with the fields on hover, so you can see why the reply below it is a card.

The reply is the JSON as text, so it streams like any other reply. The card reads what's there so
far (`partialReply` closes the open strings and brackets of half-written JSON), so fields appear
one by one. Copy and Paste back give the JSON; their plain-text versions give the card as text.

Strict modes want every field required and no others (`additionalProperties: false`), which is
why the fields always make a schema like that. OpenAI's refuses the whole request for a schema
that isn't, and the AI SDK asks for strict by default, so a schema you wrote yourself that isn't
strict goes non-strict (`strictSchema`, and `strictWhenItCan` in the OpenAI and OpenRouter
providers): still held to JSON, but less tightly, and the check after catches what slips. A field that might not be known is still required,
and the instructions say to leave it empty rather than make something up.

## Acting on it (9.22)

A shape makes a reply data, so a program can use it, and the card can hand it to an app. A shape
can name what its card's button does (`ShapeAction`): **Add to Calendar**, **Add to Contacts**,
**Add to Reminders**, or **Run "a shortcut"** with the reply's JSON as its input. pockagent comes
with three shapes that have one, Event, Contact and Reminder (`BUILT_IN_SHAPES`), in the shape menu
after your saved prompts' shapes; a shape of your own picks one in its editor.

The data goes the way a file from anywhere would (`core/ai/reply-actions.ts`): the event as an
iCalendar (`.ics`) file opened in Calendar, the contact as a vCard (`.vcf`) opened in Contacts. Each
app shows its own Add dialog, so nothing is added without you seeing it, and pockagent needs no
permission to your calendar or contacts. The fields are found by name, so a shape of your own works
too: an event needs a start (`start`, `date` or `when`), a contact a name (`name`, or `firstName`
and `lastName`). An end that doesn't go with the start (a date for a timed event, or one before the
start) is left out, and the event takes its usual length, since Calendar refuses such a file (Review
4).

Reminders opens no file, so Add to Reminders goes through EventKit (9.10): it adds the reminder at
once (`title`, `due`, `notes`, `list`), and the toast has Undo, which removes just that one. It
needs Reminders turned on in Settings → Tools, where macOS was asked.

That's also why the Event shape's descriptions are so exact: "as YYYY-MM-DDTHH:MM in local time, or
YYYY-MM-DD for an all-day event". A field's description is a prompt, and it's the only place the
model learns that a program, not a person, will read the value. "Tomorrow at 1" reads well on a
card and can't go in a calendar.

Only you press the button: it's your yes, so nothing else asks, and the model can't start an action
itself (adding to your calendar on its own is 9.10's tools' job, and asks on a card).
