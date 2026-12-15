# Record a short hero GIF of a real aeorank-cli scan.
# From the repo root, after building the CLI:
#   mkdir -p /tmp/aeorank-bin
#   printf '%s\n' '#!/bin/bash' 'exec node /path/to/packages/cli/dist/index.js "$@"' > /tmp/aeorank-bin/aeorank-cli
#   cp /tmp/aeorank-bin/aeorank-cli /tmp/aeorank-bin/aeorank && chmod +x /tmp/aeorank-bin/*
#   PATH="/tmp:/tmp/aeorank-bin:$PATH" vhs docs/cli-hero.tape
# ttyd must be on PATH. The wrappers run this repo's build, not published npm 0.1.1.
# Leave CI and AEORANK_NO_STAR_ASK unset so the interactive star line is visible.

Output docs/cli-hero.gif

Require ttyd

Set Shell bash
Set FontFamily "JetBrains Mono"
Set FontSize 16
Set Width 1200
Set Height 900
Set Padding 20
Set TypingSpeed 45ms
Set Framerate 20

Type "aeorank-cli https://example.com --max-pages 1 --output /tmp/aeorank-hero --overwrite"
Enter
Wait+Screen@20s /AEO Score/
Sleep 6s
