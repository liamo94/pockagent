# Security

pockagent keeps your chats, API keys and files on your Mac, and can run commands and edit files
when you let it, so we take security problems seriously.

## Reporting a vulnerability

Please report it privately, through GitHub:
[Report a vulnerability](https://github.com/liamo94/pockagent/security/advisories/new) (the
Security tab, then "Report a vulnerability"). Only the maintainers can see what you send. Please
don't open a public issue or pull request for it.

Say what the problem is, how to reproduce it, and which pockagent and macOS versions you saw it
on. We'll reply there, keep you posted while we fix it, and credit you in the advisory if you'd
like.

## What's supported

The latest release. pockagent updates itself, so a fix ships as a new version.

## What counts

Anything that lets someone else read your chats, keys or files, run something on your Mac, or get
pockagent to act without your say: a web page, a document or a model's reply that gets a tool to
run without asking, a way around Local only, a key that ends up in a log or a request it shouldn't.

Known, and on the roadmap: a program already running as you can start pockagent's own Node
(`ELECTRON_RUN_AS_NODE`, which the command-line tool uses) and act with the permissions you gave
pockagent, though not read its Keychain entry; editing pockagent's settings.json does as much.

What a model says, or a provider's own service, isn't ours to fix: report those to the provider.
Claude Code and Codex are their makers' programs, run as they are.
