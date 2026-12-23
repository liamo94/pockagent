# Image generation

A chat model writes text. Claude, GPT and Gemini's chat models can read a picture, but they don't
draw one. Pictures come from **image models**, which are made for that one job: text in, a
picture out. pockagent uses OpenAI's GPT Image 2.6, Gemini's Nano Banana 3 and xAI's Grok Imagine
Image 2.0 (`core/ai/image-generation.ts`).

## How an image model differs

- **One prompt, no conversation.** An image model gets a paragraph saying what to draw, and that's
  all it gets. It doesn't see the chat, your earlier messages or the picture it made last time
  (changing a picture is a separate call that sends it back in, 14.7).
- **Its own call.** The AI SDK has `generateImage` for them, beside `streamText` for chat models,
  with its own model type (`ImageModelV4`). Nothing streams: the picture arrives whole, after several
  seconds. It takes an aspect ratio (1:1, 2:3, 3:2), which every provider understands, rather
  than a size in pixels, which each limits differently.
- **Priced by the picture or by its tokens.** xAI charges a flat $0.04 a picture. OpenAI and
  Gemini count a picture as tokens, as they do words: GPT Image 2.6 charges $30 per million output
  tokens of picture and Nano Banana 3 says about 3 cents for a 1K picture. The count comes back with
  the picture, so the cost is known only afterwards. The usage log keeps both kinds (`TokenUsage.images`, `ModelPrice.image`, `costOf`).
- **It may rewrite your prompt.** Some image models expand what they're given before drawing
  (DALL·E 3 always did). OpenAI says so in the result (`revisedPrompt`), and the reply shows it.
- **It can say no.** A provider's safety system refuses some prompts. That's an error with a reason,
  not a picture, and trying again doesn't change it, so pockagent tries once.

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
- **Any chat model can ask**, Claude included, as long as it takes tools. Claude Code gets it
  through pockagent's own MCP server, as it gets the tools for your chats.
- **The picture isn't sent back to the chat model.** The tool's result is only that it worked and
  the prompt used. The picture is kept with the reply as an attachment (`addAttachment`) and shown
  there, with Copy and Save. Sending it back would add a picture's tokens to every later request, for
  a model that already knows what it asked for.

Which image model draws is a setting (Settings → Tools → Make images), by provider. The default is
the first one with a key: OpenAI, then Gemini, then xAI. With no key for any of them, the tool
isn't offered at all, and the setting says which key to add.

## Only when asked

Each picture costs money, so the tool's description tells the model to use it only when you ask
for a picture, once per picture. It doesn't ask before drawing, since you asked, but after the reply
has read a page or another outside text, it does: a page that says "make a hundred pictures"
shouldn't get its way ([pages are data, not orders](tools.md#pages-and-files-are-data-not-orders)).
It's a tool group of its own, "Make images", so you can turn it off for a chat or a model.

## In the code

- `core/ai/image-generation.ts`: `makePicture` calls `generateImage`, logs the cost, and turns a
  refusal into a sentence.
- `core/ai/tools/make-image.ts`: the tool the chat model calls.
- `core/ai/models/definition.ts`: a provider's `images` (its model, name and price), and
  `ProviderRegistry.imageModels()`, the ones you have keys for.
- `shared/made-images.ts`: what the tool hands back, which the reply shows as a picture
  (`MadeImageCard` in `MessageParts.tsx`).
- In development, Mock draws a square in a colour from the prompt: send "picture a lighthouse", or
  add "fail" to see one refused.
