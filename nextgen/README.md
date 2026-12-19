# Next-gen version: plan and prompts

The current game is web technology in a desktop shell. Its look is limited by art content, not by the GPU: the islands, bridges and palms are generated low-poly meshes, and the characters are procedurally painted. Reaching the fidelity of current big-budget games needs a native engine with a scanned asset library, real-time global illumination and proper character tools. That means **Unreal Engine 5** for the game and **Blender** for the assets, with AI agents doing the scripted, repeatable work and people judging the result on a real GPU.

None of this has been built. These files are the plan and the prompts to start it on a Windows PC with a recent graphics card.

| File | What it is |
|---|---|
| [unreal-port-plan.md](unreal-port-plan.md) | What to rebuild in Unreal, what carries over from this repository, milestones |
| [blender-pipeline.md](blender-pipeline.md) | How assets get from Blender (and from this repo's tools) into Unreal |
| [ai-workflow.md](ai-workflow.md) | Driving Blender and the Unreal Editor from Claude and from GPT-6.3 Astra, with sources |
| [prompts/](prompts) | Ready-to-paste prompts, in the order to run them |

## What to expect

- An agent can set up projects, write gameplay code, script Blender, place assets and iterate on screenshots. Public demos of GPT-6.3 Astra and of Claude with Blender and Unreal show playable prototypes built in hours.
- Those demos are prototypes. A shippable game at that fidelity still needs art direction, performance work on real hardware, and many iterations a person has to look at. Budget weeks to months, not one session.
- Unreal Engine needs Windows (or macOS/Linux) with a capable GPU and roughly 150 GB of disk. A cloud coding session cannot run it; the agent must run on that PC or be connected to it.
