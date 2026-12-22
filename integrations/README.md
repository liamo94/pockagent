# Launchers

Ask pockagent from Raycast or Alfred (10.7). Both use pockagent's command-line tool, so turn it on
first: pockagent → Settings → General → Command-line tool, which installs `pockagent` in
`~/.local/bin`. Neither was installed on the Mac these were written on, so they haven't been tried
in the launchers themselves; the command line and links they call have.

## Raycast

`raycast/` is a Raycast extension with two commands:

- **Ask pockagent**: asks in a new chat and shows the reply as it streams in, to copy or paste.
- **Open in pockagent**: opens pockagent with the question filled in (a `pockagent://` link), to
  send there.

To add it: `cd integrations/raycast && npm install && npm run dev`, which opens it in Raycast. Its
preferences say where `pockagent` is, if not `~/.local/bin/pockagent`.

## Alfred

`alfred/` is an Alfred workflow (it needs the Powerpack): `pa your question` asks and shows the
reply in Large Type; ⌘↩ opens the question in pockagent instead. To add it:
`node integrations/alfred/build.mjs`, then open `integrations/pockagent.alfredworkflow`.

## VS Code

[Agent Path](https://marketplace.visualstudio.com/items?itemName=liamoco.agent-path) is a VS Code
extension, kept in its own repository. On a Mac with pockagent, its Send to pockagent opens a chat
with the selected lines in it, which needs nothing turned on. Its Ask pockagent… streams the reply
into a panel beside the code through the command-line tool, so that one needs it on.

## Spotlight and Shortcuts

macOS runs an app's App Intents from Spotlight, Siri and Shortcuts. pockagent doesn't have them
yet: they need the installed app signed for release. See docs/DECISIONS.md (From elsewhere).
