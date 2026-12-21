# Privacy

pockagent has no account, no server and no analytics. Nothing about you or how you use it is sent
to us. It runs on your Mac and talks straight to the services you choose. This page lists each one.

## What stays on your Mac

- **Your chats**, with their attachments, in `~/Library/Application Support/pockagent/`. The
  database is encrypted, and its key is kept with the macOS Keychain.
- **Your API keys**, encrypted with the Keychain too.
- **Temporary chats** aren't saved at all.
- **Crash reports** stay in the data folder's `Crashpad` folder. After a crash, Report a problem
  opens GitHub's bug form in your browser, filled in with your setup and nothing private, for you
  to read and send yourself. The crash files never leave your Mac, and are deleted after a week:
  they're copies of the app's memory, so they can hold bits of your chats.
- **No usage data** is sent anywhere.

Export everything (Settings → Data), or delete your chats, whenever you like.

## What leaves your Mac, and where it goes

Only what a feature you use needs, and only to the service doing it.

- **The model you're chatting with** gets your messages, what you attach, your custom
  instructions and what its tools find. Your key's provider (Anthropic, OpenAI, Google, xAI or
  OpenRouter) gets them, under its own privacy policy. A model on your Mac (Apple Intelligence,
  Ollama or LM Studio at a local address) sends nothing anywhere.
- **Claude Code and Codex** are their makers' programs, which pockagent runs for you. They send
  your chats to Anthropic or OpenAI under your plan, with their own settings.
- **Small jobs** for a chat, like its title, a summary when it gets long or describing a picture
  for a model that can't see, go to one of the models you've connected, usually the chat's own.
- **Web search** is run by your model's provider, which gets what the model searches for.
- **Reading a page** fetches it from your Mac, after asking you once for each site in a chat.
  Pictures on the web in a reply load only when you click to load them.
- **Voice**: your Mac transcribes and reads aloud unless you choose a service in Settings → Audio.
  If you do, OpenAI, ElevenLabs, Deepgram, Groq or your own server gets the audio or the text.
- **Count exactly**, in a chat's info, sends the chat to the provider's free counting endpoint,
  which counts it without running it.
- **MCP servers** you add get what a model sends their tools. Plugins and skills you install are
  downloaded from where you point them.
- **Model lists and prices**: pockagent asks each provider you connect which models your key can
  use, and downloads prices and model details from [models.dev](https://models.dev). Neither
  request carries anything about your chats.
- **Updates**: once a day, pockagent asks GitHub whether there's a new version, and downloads it
  from GitHub if there is. Turn it off in Settings → About.

Links you open go to your browser, not through pockagent.

Every request carries your IP address, as any request on the internet does; each service's own
privacy policy says what it keeps.

## Local only

Settings → Privacy → **Local only** stops all of the above. Only models on your Mac or your network
can answer, and pockagent refuses any request to the internet.
