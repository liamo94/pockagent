import { z } from 'zod'
import { MAKE_IMAGE_TOOL, madeImageName, type MadeImage } from '@shared/made-images'
import { pastLimitPictureMessage, type Spending } from '@shared/spending'
import type { AttachmentInput } from '@shared/types'
import { IMAGE_SHAPES, makePicture, type ImageChoice, type ImageShape } from '../image-generation'
import type { LogUsage } from '../usage-meter'
import { defineTool, type Tool } from './tool'

/**
 * Making a picture (14.6): the chat model can't draw, so it writes a prompt and this tool has an
 * image model draw it (core/ai/image-generation.ts). The picture is kept with the reply, as an
 * attachment of it, and shows there with Copy and Save; the model gets back only that it worked
 * and the prompt, not the picture, which would cost far more tokens than it's worth.
 *
 * It doesn't ask first, as you asked for the picture, but it costs a few cents each time, so its
 * description says to use it only when asked, and after the reply has read outside text (a page
 * that could ask for a hundred) it asks (9.19). See docs/concepts/image-generation.md.
 *
 * It changes a picture too (14.7): `edit` names one in the chat, by the ID the model saw (its own
 * make_image result's, or the one a picture you attached is labelled with, build-context.ts), and
 * the image model gets that picture with the prompt, which says what to change.
 */

export interface MakeImageDeps {
  /** The image model to use now (Settings → Tools), or null when no connected provider has one. */
  choose(): Promise<ImageChoice | null>
  /** Keeps the picture with the reply `messageId`. Resolves to its attachment's ID. */
  save(messageId: string, picture: AttachmentInput): Promise<string>
  /** Where what it cost goes: the usage log, which spending limits read. */
  log: LogUsage
  /** A kept attachment, with the chat it's in, or null when there's none by that ID. */
  picture(id: string): Promise<{ chatId: string; kind: string; mediaType: string; data: Uint8Array } | null>
  /**
   * The spending limit (14.4) the image model's provider is past and you haven't kept going past,
   * or null. The send checked only the chat's model, which may cost nothing (Claude Code) or be on
   * another key, so a picture past a limit would otherwise spend unseen (Review 2).
   */
  stops?: (providerId: string) => Promise<Spending | null>
}

/** The longest prompt it sends: image models take a paragraph or two, not an essay. */
const MAX_PROMPT = 4000

export function makeImageTool(deps: MakeImageDeps): Tool {
  return defineTool({
    name: MAKE_IMAGE_TOOL,
    description:
      'Makes a picture with an image model and shows it to the user in your reply. Use it only when the user ' +
      'asks for a picture, drawing, illustration, logo, icon or photo to be made (each one costs money), once ' +
      'per picture asked for. Write `prompt` as a full description for the image model, which sees nothing ' +
      'else: the subject, setting, style, colours, composition and any words that should appear, from what the ' +
      'user said and the conversation so far. To change a picture already in the chat (one you made, or one the ' +
      'user attached), pass its ID as `edit` and say in `prompt` what to change and what to keep. The user sees ' +
      'the picture under your reply, so don’t describe it back at length or link to it; say in a sentence what ' +
      'you made, or ask what to change.',
    forPeople: { title: 'Make images', about: 'Makes a picture when you ask for one' },
    inputSchema: z.object({
      prompt: z.string().describe('The picture, described in full for the image model.'),
      shape: z
        .enum(IMAGE_SHAPES)
        .optional()
        .describe(
          'Square unless the user wants it tall (portrait) or wide (landscape). A changed picture keeps its own unless asked.',
        ),
      edit: z
        .string()
        .optional()
        .describe('The ID of a picture in this chat to change: your earlier attachmentId, or a picture’s (id: …).'),
    }),
    needsApproval: false,
    asksAfterOutside: true,
    describe: ({ prompt, edit }: { prompt: string; edit?: string }) =>
      `${edit ? 'Change a picture' : 'Make a picture'}: ${prompt.slice(0, 80)}`,
    execute: async (
      { prompt, shape, edit }: { prompt: string; shape?: ImageShape; edit?: string },
      { signal, reply },
    ): Promise<MadeImage> => {
      const text = prompt.trim().slice(0, MAX_PROMPT)
      if (!text) throw new Error('Describe the picture first.')
      if (!reply) throw new Error('Pictures can only be made in a chat.')
      const choice = await deps.choose()
      if (!choice) throw new Error('Add an OpenAI, Gemini or SpaceXSI key in Settings → Keys to make pictures.')
      const past = await deps.stops?.(choice.ref.providerId)
      if (past) throw new Error(pastLimitPictureMessage(past))
      // Only a picture from this chat: an ID from another is as good as none.
      const id = edit?.trim()
      const from = id ? await deps.picture(id) : null
      if (id && (!from || from.chatId !== reply.chatId || from.kind !== 'image'))
        throw new Error(`There’s no picture with the ID ${id} in this chat.`)
      const made = await makePicture(
        {
          choice,
          prompt: text,
          ...(shape && { shape }),
          ...(from && { from: from.data }),
          chatId: reply.chatId,
          signal,
        },
        deps.log,
      )
      if (!made.mediaType.startsWith('image/'))
        throw new Error(`${choice.name} sent back something that isn’t a picture.`)
      const extension = made.mediaType.split('/')[1]?.replace('jpeg', 'jpg') ?? 'png'
      const attachmentId = await deps.save(reply.messageId, {
        kind: 'image',
        name: `${madeImageName(text)}.${extension}`,
        mediaType: made.mediaType,
        data: made.data,
      })
      return {
        attachmentId,
        prompt: text,
        ...(made.revisedPrompt && { revisedPrompt: made.revisedPrompt }),
        model: choice.name,
        ...(id && { editedFrom: id }),
      }
    },
  })
}
