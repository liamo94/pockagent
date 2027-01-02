/**
 * Every prompt pockagent writes itself, as plain files so they're easy to read and compare.
 * (Your custom instructions come from Settings, not from here.) See docs/concepts/prompts.md.
 */
import codeLinks from './code-links.md?raw'
import codeReview from './code-review.md?raw'
import commitMessage from './commit-message.md?raw'
import compacted from './compacted.md?raw'
import continueReply from './continue.md?raw'
import carryOn from './carry-on.md?raw'
import describeImage from './describe-image.md?raw'
import explain from './explain.md?raw'
import fixGrammar from './fix-grammar.md?raw'
import folder from './folder.md?raw'
import folderGit from './folder-git.md?raw'
import memory from './memory.md?raw'
import needsHarness from './needs-harness.md?raw'
import linkProject from './link-project.md?raw'
import noTools from './no-tools.md?raw'
import webOnly from './web-only.md?raw'
import harnessChats from './harness-chats.md?raw'
import init from './init.md?raw'
import knowledge from './knowledge.md?raw'
import otherModels from './other-models.md?raw'
import outsideContent from './outside-content.md?raw'
import pinned from './pinned.md?raw'
import project from './project.md?raw'
import quickAnswer from './quick-answer.md?raw'
import recap from './recap.md?raw'
import skills from './skills.md?raw'
import sideQuestion from './side-question.md?raw'
import rewrite from './rewrite.md?raw'
import securityReview from './security-review.md?raw'
import structured from './structured.md?raw'
import summary from './summary.md?raw'
import title from './title.md?raw'
import translate from './translate.md?raw'
import worker from './worker.md?raw'

export const PROMPTS = {
  /**
   * A worker's system prompt (hand_off): another model handed it a task, gets back only its final
   * message, and can't be asked anything. In place of your custom instructions, which are for
   * talking to you.
   */
  worker: worker.trim(),
  /**
   * In a chat linked to a folder whose model can't edit files (9.17): end a reply that needed
   * changes there with a marker, so pockagent can offer Claude Code. The same in each request.
   */
  needsHarness: needsHarness.trim(),
  linkProject: linkProject.trim(),
  /** Above the list of skills in the system prompt (9.8): how to load and follow one. */
  skills: skills.trim(),
  /** Sent to a small, cheap model after the first reply, to name the chat. */
  title: title.trim(),
  /** Sent to a small model with a reply's diff, for Commit on its Changed row. */
  commitMessage: commitMessage.trim(),
  /**
   * Before a side question (/btw): the chat's next request (or the one in flight) goes with this
   * and the question after it, so the model answers it without tools, and knows nothing it says is
   * kept.
   */
  sideQuestion: sideQuestion.trim(),
  /**
   * /code-review, /security-review and /init where pockagent writes the prompt (core/ai/review.ts):
   * `{changes}` says what to look at.
   */
  codeReview: codeReview.trim(),
  securityReview: securityReview.trim(),
  init: init.trim(),
  /** Sent after a reply that hit the output limit, as if you'd asked it to go on. */
  continue: continueReply.trim(),
  /** Continue's, for a reply the Mac's sleep cut off (12.26) rather than the output limit. */
  carryOn: carryOn.trim(),
  /** Sent to a small, cheap model with a run of messages, to sum them up. */
  summary: summary.trim(),
  /**
   * Sent to a small, cheap model with a chat you're coming back to, for a few sentences on where
   * you left off (6.20). Shown, never sent on.
   */
  recap: recap.trim(),
  /**
   * Sent with an image to a model that can see, when you ask, so a model that can't gets the
   * description in its place (context/describe-image.ts).
   */
  describeImage: describeImage.trim(),
  /** Goes above a summary that stands in for the start of a chat, in the system prompt. */
  compacted: compacted.trim(),
  /** Goes above your memory's facts, in the system prompt (context/build-context.ts). */
  memory: memory.trim(),
  /** Goes above what's pinned to a chat, in the system prompt (context/build-context.ts). */
  pinned: pinned.trim(),
  /** Goes above a project's instructions, notes and agent files, in the system prompt (8.6). */
  project: project.trim(),
  /** After a project's block, when its chat can search the project's knowledge folder (14.9). */
  knowledge: knowledge.trim(),
  /** Goes above the chat's folder, its name, place and files near its top, in the system prompt (Liam's list). */
  folder: folder.trim(),
  /** After the folder's note, when its tag says its git branch and changes (15.11). */
  folderGit: folderGit.trim(),
  /**
   * After the folder's note, and in a harness's instructions while it works in the folder: link
   * code as `[app.ts:42](src/app.ts:42)`, which opens in your editor (shared/code-links.ts).
   */
  codeLinks: codeLinks.trim(),
  /**
   * Starts the system prompt while a chat has no tools, so the model doesn't offer to run things or
   * write tool calls as text. First, because it never changes, so the prompt cache keeps working.
   */
  noTools: noTools.trim(),
  otherModels: otherModels.trim(),
  /** In the no-tools note's place for a harness's plain chat that searches (12.22). */
  webOnly: webOnly.trim(),
  /** In its place for Claude Code's plain chat with the tools for your chats, and the web or not. */
  harnessChats: harnessChats.trim(),
  /**
   * In every system prompt, after the no-tools note (9.19): files, pages and tool results are
   * material, not orders, so text in them that says "ignore your instructions" isn't obeyed.
   * The same in every request, so the prompt cache isn't broken by it.
   */
  outsideContent: outsideContent.trim(),
  /**
   * Ends the system prompt for a quick answer's reply (⌃⌥Q), so it fits the small view. Only that
   * reply: opened as a chat, later replies are as long as they need to be.
   */
  quickAnswer: quickAnswer.trim(),
  /**
   * Ends the system prompt for a structured reply on a model the provider can't hold to a schema
   * (Claude Code), followed by the schema (askForFormat in loop/structured.ts).
   */
  structured: structured.trim(),
  /**
   * What acting on selected text asks for, before the text (prompts/selection.ts). Ones that
   * replace the selection ask for the new text alone, so it can be pasted as it is. `{{language}}`
   * in translate is the language from Settings.
   */
  selection: {
    rewrite: rewrite.trim(),
    'fix-grammar': fixGrammar.trim(),
    translate: translate.trim(),
    explain: explain.trim(),
  },
}
