# Image generation

A chat model writes text. Claude, GPT and Gemini's chat models can read a picture, but they don't
draw one. Pictures come from **image models**, which are made for that one job: text in, a
picture out. pockagent uses OpenAI's GPT Image 2.6, Gemini's Nano Banana 3 and SpaceXSI's Grok Imagine
Image 2.0 (`core/ai/image-generation.ts`).

## How an image model differs

- **One prompt, no conversation.** An image model gets a paragraph saying what to draw, and that's
  all it gets. It doesn't see the chat, your earlier messages or the picture it made last time
  (changing a picture sends it back in, below).
- **Its own call.** The AI SDK has `generateImage` for them, beside `streamText` for chat models,
  with its own model type (`ImageModelV4`). Nothing streams: the picture arrives whole, after several
  seconds. It takes an aspect ratio (1:1, 2:3, 3:2), which every provider understands, rather
  than a size in pixels, which each limits differently.
- **Priced by the picture or by its tokens.** SpaceXSI charges a flat $0.04 a picture. OpenAI and
  Gemini count a picture as tokens, as they do words: GPT Image 2.6 charges $30 per million output
  tokens of picture and Nano Banana 3 says about 3 cents for a 1K picture. The count comes back with
  the picture, so the cost is known only afterwards. The usage log keeps both kinds (`TokenUsage.images`, `ModelPrice.image`, `costOf`).
- **It may rewrite your prompt.** Some image models expand what they're given before drawing
  (DALL·E 3 always did). OpenAI says so in the result (`revisedPrompt`), and the reply shows it.
- **It can say no.** A provider's safety system refuses some prompts. That's an error with a reason,
  not a picture, and trying again doesn't change it, so pockagent doesn't (only a busy or failing
  server gets one more try).

Inside, image models work in one of two ways. **Diffusion** models start from random noise and
take a little of it away at each step, guided by the prompt, until a picture is left. Newer ones are
built like chat models and write a picture as tokens, the way a chat model writes words, which is
why they can be priced by token. Either way the prompt is all they're steered by.

## Two models working together

You don't pick an image model to chat with. You ask in any chat ("make me a picture of a lighthouse
at dusk"), and the chat model calls the `make_image` [tool](tools.md) (`core/ai/tools/make-image.ts`)
with a prompt it writes. That's what makes it work well:

- **The chat model writes the prompt.** It knows the conversation, so "make it for the poster we
  talked about" turns into a full description: subject, setting, style, colours, any words in it.
  The image model only ever sees that description.
- **Any chat model can ask**, Claude included, as long as it takes tools. Claude Code and Codex
  get it through pockagent's own MCP server, as they get the tools for your chats. Codex's own
  picture tool is off then: no row shows its pictures, and they aren't kept with the reply.
- **The picture isn't sent back to the chat model.** The tool's result is only that it worked and
  the prompt used. The picture is kept with the reply as an attachment (`addAttachment`) and shown
  there, with Copy and Save. Sending it back would add a picture's tokens to every later request, for
  a model that already knows what it asked for.

Which image model draws is a setting (Settings → Tools → Make images), by provider. The default is
the first one with a key: OpenAI, then Gemini, then SpaceXSI. With no key for any of them, the tool
isn't offered at all, and the setting says which key to add.

## Changing a picture (14.7)

An image model has no memory of the last picture, so "make it bluer" means sending the picture
back in with the words: the same `generateImage` call, with the picture beside the prompt
(`prompt: { text, images }`), which OpenAI and SpaceXSI send to their `/images/edits` endpoint and
Gemini as an image in the request. The prompt then says what to change and what to keep, and the
new picture keeps the old one's shape unless you ask for another.

The chat model picks the picture by its **ID**, `make_image`'s `edit`. It knows the IDs of the
pictures it made, from its own earlier results. For a picture you attached it couldn't, since a
picture reaches it as pixels with no name, so where the chat has the tool each one goes with a
line naming it: `[Picture “cat.png” (id: …)]` (`pictureLabel`, `core/ai/context/build-context.ts`).
A model needs a handle like that for anything it should act on later, the way a tool that edits a
file needs its path. Only a picture in the same chat can be changed.

**Edit this** on a made picture attaches it to the composer, at its own size, so you only have to
say what to change. The chat model sees the picture it's changing, and its label.

## Only when asked

Each picture costs money, so the tool's description tells the model to use it only when you ask
for a picture, once per picture. It doesn't ask before drawing, since you asked, but after the reply
has read a page or another outside text, it does: a page that says "make a hundred pictures"
shouldn't get its way ([pages are data, not orders](tools.md#pages-and-files-are-data-not-orders)).
It's a tool group of its own, "Make images", so you can turn it off for a chat or a model.

Past a [spending limit](tokens-and-cost.md) on the image model's provider, it doesn't draw, and the
reply says why. That's checked when the tool runs, not when you send: the chat model may cost
nothing (Claude Code's plan) or be on another key, so the send had nothing to ask about.

## In the code

- `core/ai/image-generation.ts`: `makePicture` calls `generateImage`, with the picture to change
  when there is one, logs the cost, and turns a refusal into a sentence.
- `core/ai/tools/make-image.ts`: the tool the chat model calls.
- `core/ai/models/definition.ts`: a provider's `images` (its model, name and price), and
  `ProviderRegistry.imageModels()`, the ones you have keys for.
- `shared/made-images.ts`: what the tool hands back, which the reply shows as a picture
  (`MadeImageCard` in `MessageParts.tsx`).
- In development, Mock draws a square in a colour from the prompt: send "picture a lighthouse", or
  add "fail" to see one refused. "change make it bluer" changes the newest picture in the chat.
