/**
 * The zsh completion for the command line (CLI review): its commands, each one's options, files
 * and folders where they go, and your models and saved prompts, asked of the app as you press Tab
 * (`models --complete`, `prompts --complete`), so they're the ones connected now. `name` is the
 * command's (`pockagent`, or `pockagent-dev` for a dev build).
 */
export function zshCompletion(name: string): string {
  const fn = `_${name.replace(/[^A-Za-z0-9_]/g, '_')}`
  return `# zsh completion for ${name}. In ~/.zshrc, after compinit: eval "$(${name} completion zsh)"
${fn}() {
  local curcontext="$curcontext" state line
  typeset -A opt_args
  local -a commands
  commands=(
    'ask:ask in a new chat, or carry one on'
    'chat:talk back and forth in the terminal'
    'search:find chats by what was said'
    'show:print a chat as Markdown'
    'models:the models -m takes'
    'prompts:your saved prompts, for -p'
    'open:show pockagent, or a chat'
    'completion:print this completion script'
    'help:how to use it'
  )
  _arguments -C '1:command:->command' '*::argument:->argument'
  case $state in
    command) _describe -t commands command commands ;;
    argument)
      case $line[1] in
        ask|chat)
          _arguments -C -s \\
            '(-c --continue --chat -m --model -t --temporary --here --folder)'{-c,--continue}'[carry on the last chat]' \\
            '(-c --continue -m --model -t --temporary --here --folder)--chat[carry on a chat]:chat ID: ' \\
            '(-m --model -c --continue --chat)'{-m,--model}'[the model, as provider/model]:model:->models' \\
            '(-t --temporary -c --continue --chat)'{-t,--temporary}'[a temporary chat, never saved]' \\
            '(--here --folder -c --continue --chat)--here[link this folder]' \\
            '(--here --folder -c --continue --chat)--folder[link a folder]:folder:_directories' \\
            '*'{-f,--file}'[attach a file]:file:_files' \\
            '(-p --prompt)'{-p,--prompt}'[run a saved prompt]:saved prompt:->prompts' \\
            '--schema[a reply as JSON fitting a schema]:schema file or shape:_files -g "*.json"' \\
            '--json[one JSON object at the end]' \\
            '*:question: '
          case $state in
            models)
              local -a models
              models=(\${(f)"$(${name} models --complete 2>/dev/null)"})
              _describe -t models model models ;;
            prompts)
              local -a prompts
              prompts=(\${(f)"$(${name} prompts --complete 2>/dev/null)"})
              _describe -t prompts 'saved prompt' prompts ;;
          esac ;;
        models|prompts|search|show) _arguments '--json[as JSON]' '*: : ' ;;
        completion) _values shell zsh ;;
      esac ;;
  esac
}
compdef ${fn} ${name}
`
}
