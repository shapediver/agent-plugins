# Privacy

This document describes what data the ShapeDiver plugin sends, and where.

## In M0

- The plugin contains only instructions (skills). It does not run a server and it sends no data itself.
- In the Grasshopper skill, the assistant runs code inside Rhino through McNeel's Rhino MCP. What that code prints (for example canvas data, the App Builder JSON and plugin versions) becomes part of your conversation, and so goes to your assistant's provider. The skill's library scripts read no credentials and reach no network, and the skill tells the assistant never to do so in its own scripts; your client's permission for Rhino MCP's code tools is the control you can enforce (see the README).
- Code that the assistant writes calls ShapeDiver's APIs only when you run that code. It uses your own key, read from your own environment. The key does not appear in the chat.
- The assistant client you use (Claude, ChatGPT or Codex, or Google Antigravity) processes your conversation under its own provider's privacy terms.

## From M1

- A local server runs on your computer. It calls only ShapeDiver's APIs, with your own key.
- Your key is stored by your assistant client in its secure prompt. It never appears in the chat.

## Links

- ShapeDiver privacy policy: https://www.shapediver.com/privacy
- ShapeDiver terms: https://www.shapediver.com/terms
