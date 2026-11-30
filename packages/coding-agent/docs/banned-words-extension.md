# Banned-Words Filter Extension

The built-in banned-word censor was removed from qi core. Install the standalone
[`qi-banned-words`](https://github.com/bramburn/qi-banned-words) extension to
restore the same outbound masking through the public
[`llm_context`](extensions.md#llm_context) hook.

```bash
qi install git:github.com/bramburn/qi-banned-words
```

Behavior:

- Masks matched words in outbound text with asterisks (first and last code
  point kept) and appends a one-line notice to the outbound request.
- Applies to normal turns, compaction, and branch summaries.
- Never rewrites session history, `/tree`, or exported sessions.
- Honours `QI_BANNED_WORDS_PATH` (`;`-separated on Windows, `:`-separated on
  POSIX) and the extension's own `words.txt`, so existing word-list
  configuration keeps working after the migration.
- The retired `filterBannedWords`, `bannedWordsPath`, and `bannedWords`
  settings are stripped from `settings.json` on startup.

To build your own filter, subscribe to `llm_context` in any extension. See
[Transforming outbound LLM context](extensions.md#llm_context).