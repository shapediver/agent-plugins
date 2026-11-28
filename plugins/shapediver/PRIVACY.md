# Privacy

This document describes what data the ShapeDiver plugin sends, and where.

## Skills

- The skills are instructions for your assistant. They send no data themselves.
- In the Grasshopper skill, the assistant runs code inside Rhino through McNeel's Rhino MCP. What that code prints (for example canvas data, the App Builder JSON and plugin versions) becomes part of your conversation, and so goes to your assistant's provider. The skill's library scripts read no credentials and reach no network, and the skill tells the assistant never to do so in its own scripts; your client's permission for Rhino MCP's code tools is the control you can enforce (see the README).
- Code that the assistant writes calls ShapeDiver's APIs only when you run that code. It uses your own key, read from your own environment. The key does not appear in the chat.
- The assistant client you use (Claude, ChatGPT or Codex, Google Antigravity, Mistral Vibe or Grok Build) processes your conversation under its own provider's privacy terms.

## The local server `shapediver-local`

- The plugin starts a small server on your computer. It sends requests only to ShapeDiver (`shapediver.com` and its subdomains) and, for local compute, to `127.0.0.1` on your own computer. It refuses any other address, including a platform URL that is not a ShapeDiver host.
- It signs in with your own access key, which your client keeps in its own secure prompt (Claude Code and Claude Desktop). The key never appears in the chat, and the server stores no credentials: it reads them from its environment each time it starts.
- What the tools return goes into your conversation, and so to your assistant's provider: your account name, email address and plan, model names and settings, computation and session statistics, credit usage and notifications. Session statistics include origins and referrers, never IP addresses. Keys, tokens and tickets are removed from results and error messages.
- `export_computation_log` writes the raw computation records of a period to a file on your computer, after you approve it. Those records are ShapeDiver's computation log entries for your own models.
- The server sends no telemetry. In clients without account access it answers "not connected" and sends nothing to ShapeDiver.

## Links

- ShapeDiver privacy policy: https://www.shapediver.com/privacy
- ShapeDiver terms: https://www.shapediver.com/terms
