# Working with AI agents in Blender and Unreal

Checked on 2026-12-19 by web search. Vendor posts and news articles are not independent tests; treat capability claims as claims.

## Connections

| Tool | How the agent reaches it | Source |
|---|---|---|
| Unreal Editor | Epic's MCP server inside the editor (experimental, UE 5.8): enable it in the Agentic Workflows panel and generate a `.mcp.json` entry for Claude Code pointing at `http://127.0.0.1:8000/mcp`. Community alternatives exist for 5.7. | [Epic documentation](https://dev.epicgames.com/documentation/unreal-engine/unreal-mcp-in-unreal-editor), [setup guide](https://www.strayspark.studio/blog/unreal-mcp-setup-claude-code-2026) |
| Blender | The open-source Blender MCP add-on opens a local socket (port 9876); register it in Claude Code with the command in its README. Blender must be running. | [README](https://raw.githubusercontent.com/ahujasid/blender-mcp/HEAD/README.md), [setup guide](https://blendermcp.org/setup/claude) |
| Both at once | Community unified server; more setup, drives Unreal mostly through Python. | [Unreal-Blender MCP](https://mcpservers.org/servers/tahooki/unreal-blender-mcp) |

The Blender add-on executes generated Python without guards. Keep tool approval on, and work in a project folder under version control.

## Claude (Claude Code)

Run Claude Code on the PC that has Unreal and Blender, in the Unreal project folder, with both MCP servers connected. It reads and writes the C++ and config, drives the editor and Blender, takes viewport screenshots and iterates on them. Use it for: project setup, gameplay code ported from this repository, Blender scripting, level assembly from layout data, build and packaging scripts, code review.

## GPT-6.3 Astra

"Astra 6.3" is OpenAI's GPT-6.3 Astra. Reported uses with these tools:

- A creator's Cyberpunk-style Unreal Engine 5 demo in about 12 hours, with Blender, fal for generated media and Tripo for character models. [Wccftech](https://wccftech.com/openais-gpt-6-3-astra-helps-build-stunning-cyberpunk-2077-like-game-demo-in-just-12-hours-using-unreal-engine-5/)
- An 80-second cinematic where the model scripted Blender and wrote Unreal scene code. [fal](https://fal.ai/learn/devs/beneath-the-surface-with-astra-6-3)
- A survival-horror prototype from two prompts in under an hour. [TweakTown](https://www.tweaktown.com/news/115293/gpt-6-3-astra-creates-playable-dead-space-like-game-in-45-minutes-with-two-prompts/index.html)
- A Blender-to-Unreal workflow write-up. [Vagon](https://vagon.io/blog/gpt-6-astra-blender-unreal-engine-workflow-playable-3d)

These are demos and prototypes. The exact model naming and capabilities were not confirmed from OpenAI's own documentation.

## A sensible split

- One agent owns a task end to end; do not have two agents edit the same level or Blender file.
- Use whichever model you have for scene and asset generation; use a second model to review its screenshots and code against the prompts in `prompts/05-review.md`.
- Generated 3D models (Tripo and similar) are concept-quality: retopologise, re-UV and re-texture before shipping, and check each service's licence terms.
- Every milestone ends with a person playing the build on a real GPU.
