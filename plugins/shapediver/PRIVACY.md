# Privacy

This document describes what data the ShapeDiver plugin sends, and where.

## In M0

- The plugin contains only instructions (skills). It does not run a server and it sends no data itself.
- Code that the assistant writes calls ShapeDiver's APIs only when you run that code. It uses your own key, read from your own environment. The key does not appear in the chat.
- The assistant client you use (Claude, ChatGPT or Codex, or Google Antigravity) processes your conversation under its own provider's privacy terms.

## From M1

- A local server runs on your computer. It calls only ShapeDiver's APIs, with your own key.
- Your key is stored by your assistant client in its secure prompt. It never appears in the chat.

## Links

- ShapeDiver privacy policy: https://www.shapediver.com/privacy
- ShapeDiver terms: https://www.shapediver.com/terms
