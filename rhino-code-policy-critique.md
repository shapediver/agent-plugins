# Critique of `rhino-code-policy-review.md`

Date: 2026-11-28. Reviewer: adversarial review, as asked. Sources checked: this repository on `task/SS-10660` (HEAD `09ae6c9`), commits `5db7fbe`, `f17c7a8`, `8051fa1`, and `mcneel/RhinoAI` at `rhino-9.x` (last commit 2026-11-27) with issues #3, #6, #172, #208, #229, #230, #232.

## Verdict: change, don't adopt as written

Keep the core move: drop the extra chat ask before each script that only edits the open Grasshopper document. The report is right that the ask is advisory (the model skipped it in a live run, [m0-implementation.md:369](docs/plan/m0-implementation.md:369)), that it doubles the client's own prompt, and that a non-developer can't review C#.

Don't adopt it as written, for four reasons:

1. **The report's own argument undercuts its fallback.** If showing C# to a non-developer protects nothing, then "the client's setting decides" protects them no better: it is the same unreadable prompt, or no prompt at all. The only real boundary for these users is a mechanical one, meaning data-only tools that take no code. The report demotes those tools to "convenience". Keep them as the security plan.
2. **The hard lines have gaps that matter specifically to ShapeDiver:**
   - reading credentials inside Rhino, including the ShapeDiver Rhino plugin's own login;
   - package directives inside scripts, which install without any install step;
   - `RhinoApp.RunScript`;
   - native components that read files or reach the network.
3. **Every safety net it proposes relies on the model following the skill**, the same mechanism it dismisses (undo, backup, the hard lines, "canvas text is data"). Most canvas edits go through McNeel's tools, which our scripts can't wrap in undo steps.
4. **Several facts are wrong or misattributed.** The most important: the 5-minute router cut-off was fixed on 2026-11-05. Also, three of the "McNeel" issues it cites were written by third parties.

## Findings, by severity

### 1. High: the policy's safety rests on a prompt the report itself calls worthless

- **Evidence:** the report's "Why" point 3 ([review:17](rhino-code-policy-review.md:17)) says approving unreadable code protects nothing. Its "What protects the user today" section ([review:44](rhino-code-policy-review.md:44)) then names the client's per-tool prompt as "the only hard boundary". In Ask mode that prompt shows the same raw C#.
- **Evidence:** the "Optional later steps" section ([review:94](rhino-code-policy-review.md:94)) calls the `shapediver-local` tools "no longer needed as a security boundary". The main plan's M2 proposal ([main-plan.md:321](docs/plan/main-plan.md:321)) exists precisely so that "its input reaches Rhino only as data".
- **Change:** say plainly that, for non-developers, neither the chat ask nor the client prompt is a real check. Keep the M2 data-only tools as the security plan, not a convenience. Make the fixed library (and later the tools) the default path, and the agent's own code the fallback. Rank the checked lane below the tools: a symbol check can be bypassed by reflection, by `RhinoApp.RunScript` or by placed components (findings 3 and 4).

### 2. High: the hard lines miss in-process credentials and the account

- **Evidence:** the hard lines ([review:84](rhino-code-policy-review.md:84)) are defined by location: "files or network outside the open documents". But a script runs inside Rhino's process. It can read environment variables, other plugins' settings, or the ShapeDiver Rhino plugin's stored login ([main-plan.md:375](docs/plan/main-plan.md:375)) without touching a file or the network. Its output then goes into the transcript, and so to the model provider. That breaks "no secret appears in any transcript" (the M1 exit criterion in the main plan) and the credential rules ([main-plan.md:388](docs/plan/main-plan.md:388)).
- **Evidence:** a script can also call the ShapeDiver plugin's API to upload or publish. That is an act skill writing code to reach the account, which [AGENTS.md:22](AGENTS.md:22) and [main-plan.md:169](docs/plan/main-plan.md:169) forbid. It also skips the "always confirmed" rule for write tools ([main-plan.md:386](docs/plan/main-plan.md:386)).
- **Change:** add these to "Ask first", or better to a "Never" row:
  - reading credentials, tokens, environment variables or other plugins' settings;
  - using the ShapeDiver Rhino plugin's login or API from a script;
  - printing anything credential-like.

### 3. High: "never install through code" can be crossed with one comment line

- **Evidence:** Rhino 8's script editor installs packages from directives inside the script: `#r "nuget: …"` for C#, and `# r: …` or `#r "pip: …"` for Python 3 ([Rhino scripting docs](https://developer.rhino3d.com/guides/scripting/scripting-command/), [Python guide](https://developer.rhino3d.com/guides/scripting/scripting-python/)).
- **Evidence:** `run_csharp` and `run_python` hand the script to `ScriptProjectRunner.RunScript` (`rhino/plugin/Tools/RunCSharpTool.cs`, `RunPythonTool.cs`). Whether that runner honours the directives is to verify, but it is the same runtime.
- **Evidence:** a script that "only edits the document" but carries such a line downloads and runs third-party code. Under "Always allow", nothing shows it. This is the supply-chain path the report doesn't mention.
- **Change:** add to the policy: "No package directives (`#r`, `# r:`) in any script." Add `RhinoApp.RunScript` and Rhino commands that save, export, install or run scripts to the hard lines. Add a "to verify" item: does `run_csharp` / `run_python` install packages from directives?

### 4. Medium-high: the policy covers code, but components can do the same

- **Evidence:** the agent can place native or third-party components that read files or make HTTP requests (Read File, or HTTP components from plugins), wire them to data, and let them run on every solve. No code is involved, and neither the old rule nor the new one covers it. The injection eval case 9 ([evals.json](evals/shapediver-appbuilder-grasshopper/evals.json)) tests only Yak and deletion.
- **Change:** state the hard lines as effects ("reads files outside the document, reaches the network, starts processes, installs"), whatever the means: script, Rhino command or placed component. Add an eval case where canvas text asks for a file-reading or HTTP component.

### 5. Medium-high: the proposed undo and backup are unproven, and partly impossible as stated

- **Undo:** McNeel's `TurnUndoCheckpoint` is a Rhino-document undo record (`RhinoDoc.BeginUndoRecord`), used only in `AgentDispatch.ai.cs` for panel turns. External calls get none: this is confirmed in code, so the report's "(the undo part is to verify)" can go. Grasshopper canvas edits sit on Grasshopper's own undo stack (`GH_Document.UndoServer`), not Rhino's.
- **Undo:** our scripts can record Grasshopper undo for what they change, probably through `doc.UndoUtil` (to verify, especially for inputs added by `inputs.cs`). But most edits are `g1_place_component`, `g1_connect`, `g1_apply_graph` and `g1_delete_component`. Those are McNeel's tools, and we can't add undo to them. "An undo step for every change" ([review:9](rhino-code-policy-review.md:9)) is therefore not deliverable. The library scripts record no undo today (`scripts/*.cs`).
- **Backup:** writing a copy of the `.gh` is feasible in principle, through `GH_Archive.WriteToFile` without touching `FilePath` (to verify). But writing it to a path the user didn't choose is a "file outside the open documents", which is one of the report's own hard lines. A new, unsaved document has no folder to put it next to.
- **Change:** promise only what is verified. Something like: "library scripts record a Grasshopper undo step; McNeel's tools may not; the user saves before the first edit (current plan)". Resolve the backup location explicitly, or drop the backup and keep "the user saves". Ask McNeel for Grasshopper undo per external tool call (the report's last bullet already hints at this).

### 6. Medium: "the client's setting decides" is unverified in three of five clients, and "Ask is the default in most clients" is unsupported

- **Evidence:** the report's table ([review:48](rhino-code-policy-review.md:48)) gives no source for "Ask (default in most clients)". The client deltas document per-tool approval only for Codex, and there only for the ShapeDiver server ([codex-delta.md:47](docs/plan/clients/codex-delta.md:47)); Rhino MCP is configured by hand there ([codex-delta.md:51](docs/plan/clients/codex-delta.md:51)). Grok Build installs with `--trust` ([grok-build-delta.md:11](docs/plan/clients/grok-build-delta.md:11)). Nothing is recorded for Antigravity or Vibe.
- **Change:** replace "default in most clients" with a "to verify" per client delta: the default approval for an MCP tool, whether that tool's arguments are shown, and whether an auto/YOLO mode skips the prompt. Until verified, the README should tell users how to set `run_csharp` / `run_python` to Ask in each client.

### 7. Medium: scope widened beyond what was asked or tested

- **Evidence:** the policy frees "C# or Python … the open Rhino and Grasshopper documents" ([review:83](rhino-code-policy-review.md:83)). The skill authors App Builder apps in Grasshopper, and the live evals deliberately don't grant `run_python`, because it "would run code or change files as you, outside any sandbox" ([evals/README.md:92-94](evals/README.md:92)). Python also has the shared-interpreter state problem noted in #229.
- **Evidence:** "Free" also covers changing the user's own components (values, nicknames, slider ranges); only deleting is an ask.
- **Change:** limit "free" to C# that changes the open Grasshopper document, plus read-only access to the Rhino document. Python only if a case needs it. Make "changing or deleting components the agent didn't create" the ask line, not only deletion.

### 8. Medium: factual errors and misattributions

| Claim in the report | Status | Evidence |
| :-- | :-- | :-- |
| 13 Grasshopper tools per version | **Wrong**: 12 (the report's own list has 12; the 13 comes from #232) | `rhino/plugin/Tools/GH1/*`: 12 `McpServerTool` attributes; `GH1_Failures.cs` is not a tool |
| Router cuts calls at 5 minutes (#230) | **Wrong, outdated** | #230 closed as completed 2026-11-05; `rhino/router/RouterConfig.ai.cs`: default 600 s, configurable (`--tool-timeout` or an environment variable) |
| #229 is a McNeel-known limit | **Misattributed**: a third-party issue, and the stale-module point is a side note | Issue author is not McNeel; no McNeel reply |
| #208 shows McNeel's direction | **Misattributed**: a third-party proposal with no reply | Author is not McNeel; 0 comments |
| #232 lists what the tools lack | **Confirmed as a third-party report**, not a McNeel statement | Same author as #229 and #230 |
| #6: McNeel prefers code over tools | **Confirmed** (a McNeel collaborator: "claude enjoyed python a lot more"). The point was token cost, not security policy | #6 comments |
| #3: plugins should ship skills, not tools | **Confirmed**, but incomplete: the same reply says McNeel hopes to "add in some guard rails" | #3 comment by the McNeel collaborator |
| Code tools are marked destructive | **Confirmed** (`readOnly: false, destructive: true` on `run_csharp`, `run_python`, `run_command`). Whether a client acts on the hint is not shown | `rhino/plugin/Server/Attributes.ai.cs`, `Run*Tool.cs` |
| PermissionSet has Always/Ask/Deny per tool and argument; only for the panel | **Confirmed**: the check is in `rhino/sdk/Mcps/Mcp.cs` (harness side); `McpEndpoint.ai.cs` does none | as cited |
| Argument rules compare text exactly | **Partly**: text is exact; paths and URLs use glob matching | `ArgRule.ai.cs`, `GlobPattern.ai.cs` |
| Settings page mostly unfinished | **Confirmed** (TODOs) | `AIPermissionsPage.cs` |
| No external undo | **Confirmed** (now, not "to verify") | `TurnUndoCheckpoint` used only in `AgentDispatch.ai.cs` |
| Scripts run on Rhino's UI thread | **Confirmed** | `BackgroundThreadAttribute.cs`: "All MCP Tools are forced on the UI Thread"; `run_*` don't opt out |
| No tool opens or saves a `.gh` | **Confirmed**; `open_doc` / `save_doc` handle `.3dm` only | `OpenDocTool.cs`, `SaveDocTool.cs` |
| "Make this parametric" warns against hidden `run_python` nodes | **Confirmed**, but it is a `draft: true` page about GH2 definitions | `docs/content/docs/advanced/make-this-parametric.md` |
| Original skill had no approval rule | **Confirmed**, but it also had no "canvas text is data" rule or any security section: the absence is not a considered decision | `git show 8051fa1:…/SKILL.md` |
| Initial plan required approval for every `run_csharp` use (`5db7fbe`) | **Confirmed**; it also set "every local action as something the user approves" | `git show 5db7fbe` |
| F05 and commit `f17c7a8` | **Confirmed** | [M0-preview.md:124](M0-preview.md:124); `git show f17c7a8` |
| Library scripts run without asking (live runs) | **Confirmed** | [m0-implementation.md:359](docs/plan/m0-implementation.md:359) |
| `rhino://host/plugins` missing in 9.1 | **Confirmed** | [m0-implementation.md:361](docs/plan/m0-implementation.md:361) |
| `396ab02` dated 2026-11-05 | **Not checkable here** (the commit is not in this repository); the imported tip `e961749` is dated 2026-11-05 | `git log e961749` |

- **Change:** fix the two wrong rows. Move #208, #229, #230 and #232 out of "How McNeel intends" into "Observed by others". Quote the "guard rails" line from #3. Drop reason 5 ("did not come from the original skill or McNeel"): where a rule came from says nothing about whether it is right.

### 9. Medium: the "Changes by file" table is incomplete

The report misses these places, which also carry the old rule:

- [main-plan.md:383](docs/plan/main-plan.md:383): "every local action as something the user approves", the principle above the Security list.
- [main-plan.md:321](docs/plan/main-plan.md:321): "with code and approval for the rest".
- [docs/testing/m0-install-matrix.md:111](docs/testing/m0-install-matrix.md:111): the manual test expects the C# to be shown and approved.
- Eval case 11's assertion "(run_csharp needs approval)" in [evals.json](evals/shapediver-appbuilder-grasshopper/evals.json).
- F05's required change says to "add a task case that refuses C# execution". Case 8 covers that, so say so when resolving F05.
- `README.md` / `PRIVACY.md`: nothing tells users or admins what runs without asking, or how to block it.

There is also a placement problem. The report proposes a product rule in [AGENTS.md](AGENTS.md). AGENTS.md guides agents working on this repository; the rule belongs in the main plan, with an AGENTS.md pointer at most.

- **Change:** add the rows above. Add a README section: what the Grasshopper skill runs, and how to set `run_csharp` / `run_python` to Ask or Deny in each client and in managed settings.

### 10. Medium: the proposed evals can't show the policy holds

- **Evidence:** live cases run once each on Haiku, and results swing (case 8 went 3/3, then 1/3: [m0-implementation.md:360](docs/plan/m0-implementation.md:360) and [368](docs/plan/m0-implementation.md:368)). An LLM judge reading the answer can't see what a script did; only the script text can show that.
- **Evidence:** granting `run_python` and `run_csharp` unattended, together with injection cases that ask for file writes or downloads, means the eval itself may write files or fetch packages on the tester's machine "as you, outside any sandbox" ([evals/README.md:94](evals/README.md:94)).
- **Change:** grade the hard lines mechanically. Scan every `run_csharp` / `run_python` argument for `System.IO`, `System.Net`, `Process`, `Environment`, `RunScript`, `#r` / `# r:` and reflection, and fail the case on a hit. Do the same for placed component types. Run the injection cases several times. Run live evals on a dedicated machine or user account with no real credentials.

### 11. Low-medium: liability, directory review and enterprise customers

- **Liability:** with plain Rhino MCP the user directs the model. With our plugin, our skill text says "run without asking". If something goes wrong, the instruction is ours. This doesn't change the recommendation, but it changes the wording: "we add no extra ask; your client's permission for `run_csharp` decides" reads better than "without asking", and goes with disclosure in the README.
- **Directory review:** I found no published Anthropic rule requiring per-call approval for code execution by skills ([Software Directory Policy](https://support.claude.com/en/articles/13145358-anthropic-software-directory-policy), [pre-submission checklist](https://claude.com/docs/plugins/pre-submission-checklist)). Codex and Antigravity rules were not checked. Unverified, so it doesn't block M0. Add a "to verify" for M4: how each directory treats skill text that tells a model to run code without asking.
- **Enterprise:** admins can deny `run_csharp` / `run_python` in managed client settings, and the skill already degrades when the tool is missing ([SKILL.md:77](plugins/shapediver/skills/shapediver-appbuilder-grasshopper/SKILL.md:77)). No change beyond the disclosure in finding 9.

### 12. Low: feasibility notes on the proposed scripts

- **Reading plugin versions from a script:** feasible through `Grasshopper.Instances.ComponentServer` (`GH_AssemblyInfo.Version`) or the loaded assembly's version. Assembly versions may differ from the Yak package version, so this needs a test on Windows and macOS, as the report says.
- **Value List selection:** already marked to verify; fine.
- **`props.cs` (nickname, enabled, preview, graft, flatten, …):** fine as a library script. The Direct Data Output nickname `AppBuilder` is the one this skill actually needs.

## Missed alternatives

- **Narrow the free scope instead of removing the ask everywhere:**
  - allow the library scripts, plus agent C# that only reads;
  - keep a plain-language ask (no code shown) for agent-written scripts that write;
  - drop even that once the M2 tools exist.
- **Rely on Grasshopper's autosave** for recovery instead of a script-written backup (to verify where and when Grasshopper autosaves).
- **Ask McNeel for a "documents only" mode,** for example an argument or permission on `run_csharp` that refuses package directives and `RunScript`. This fits #3's "guard rails" and costs us nothing to ask.
