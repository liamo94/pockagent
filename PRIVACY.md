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
- **A log** of what the app did, in the data folder's `logs` folder: when it started and quit,
  a window crashing, a reply failing (which model, and the error), an MCP server or an update
  check failing. It has no chat text, prompts, file contents or keys, though an error can name a
  file or folder, and anything in an error that looks like a key, a password, an email address or
  your Mac's user name is taken out. Report a problem includes its
  last lines, which you read on GitHub before you send. It's kept to about half a megabyte, and
  Settings → About → Log shows it in Finder.
- **No usage data** is sent anywhere.

Export everything (Settings → Data), or delete your chats, whenever you like.

## What leaves your Mac, and where it goes

Only what a feature you use needs, and only to the service doing it.

- **The model you're chatting with** gets your messages, what you attach, your custom
  instructions and what its tools find. Your key's provider (Anthropic, OpenAI, Google, SpaceXSI or
  OpenRouter) gets them, under its own privacy policy. A model on your Mac (Apple Intelligence,
  Ollama or LM Studio at a local address) sends nothing anywhere.
- **Claude Code and Codex** are their makers' programs, which pockagent runs for you. They send
  your chats to Anthropic or OpenAI under your plan, with their own settings.
- **Small jobs** for a chat, like its title, a summary when it gets long or describing a picture
  for a model that can't see, go to one of the models you've connected, usually the chat's own.
- **Web search** is run by your model's provider, which gets what the model searches for.
- **Making pictures**: the prompt the model writes, and a picture you ask to change, go to the
  image model's provider (OpenAI, Google or SpaceXSI), picked in Settings → Tools.
- **Search by meaning** (Settings → Tools): text to be searched by meaning goes to OpenAI or Google
  when one of theirs is the embedding model; with one in Ollama or LM Studio it stays on your Mac.
  Its vectors are kept in `embeddings.sqlite`, encrypted like your chats.
- **A project's knowledge folder** (Settings → Projects) is read on your Mac. Its passages go to
  OpenAI or Google to be embedded only after you say yes to what that costs, and each question
  searched by meaning goes too; with a model on your Mac, nothing leaves. The passages the model
  finds go to the chat's model, like anything else in the chat. They're kept in `embeddings.sqlite`.
- **Reading a page** fetches it from your Mac, after asking you once for each site in a chat.
  Pictures on the web in a reply load only when you click to load them.
- **Voice**: your Mac transcribes and reads aloud unless you choose a service in Settings → Audio.
  If you do, OpenAI, ElevenLabs, Deepgram, Groq or your own server gets the audio or the text.
- **Count exactly**, in a chat's info, sends the chat to the provider's free counting endpoint,
  which counts it without running it.
- **MCP servers** you add get what a model sends their tools. Plugins and skills you install are
  downloaded from where you point them.
- **GitHub**, for a chat working in a project on GitHub: pockagent asks GitHub, through your own
  `gh`, about the chat's pull request by itself (whether it merged, and how its checks are going),
  every minute or few while one is open or a merge waits. It merges only when you ask, and Fix it
  sends a failing check's log to the chat's model.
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
