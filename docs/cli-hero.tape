# Hero GIF of a real local CLI scan. The typed command is `npx aeorank-cli scan <url>`.
# PATH must put a wrapper named `npx` first; that wrapper runs packages/cli/dist/index.js.
# ttyd must also be on PATH. Record with the shell already in an empty directory:
#   cd /tmp/aeorank-gif-cwd && PATH="/tmp/aeorank-bin:/tmp:$PATH" vhs /agent/repos/aeorank/docs/cli-hero.tape

Output docs/cli-hero.gif

Require ttyd

Set Shell bash
Set FontFamily "JetBrains Mono"
Set FontSize 15
Set Width 1680
Set Height 1040
Set Padding 24
Set TypingSpeed 8ms
Set Framerate 20

Hide
Type "cd /tmp/aeorank-gif-cwd" Enter
Type "clear" Enter
Show

Type "npx aeorank-cli scan https://aeorank.dev"
Enter
Wait+Screen@20s /AEO Score/
Sleep 9s
