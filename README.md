# moodle-gpt-proxy

Use following command to turn full bookmarklet script into little one which is compact and responsive with browser
- tr -s '\n' ' ' < bookmarklet.js | sed -E 's/[[:space:]]+/ /g' > bookmarklet.min.js