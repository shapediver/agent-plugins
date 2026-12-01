# App Builder Types

How to read the App Builder type definitions at the right ref (Step 2 of SKILL.md). The
default is the newest release of `shapediver/AppBuilderSdk`; `staging` or `development`
only when the user names that branch.

## With a shell (`gh`)

1. The newest release: `gh release list --repo shapediver/AppBuilderSdk`.
2. The `src/shared` commit that release pins (`src/shared` is the public
   `shapediver/AppBuilderShared` submodule):
   `gh api "repos/shapediver/AppBuilderSdk/contents/src/shared?ref=<release tag>" --jq .sha`.
3. Read the files from `shapediver/AppBuilderShared` at that commit.

## Without a shell

- The release tag is `tag_name` in
  `https://api.github.com/repos/shapediver/AppBuilderSdk/releases/latest`.
- The pinned commit is `sha` in
  `https://api.github.com/repos/shapediver/AppBuilderSdk/contents/src/shared?ref=<release tag>`.
- The files are at `https://raw.githubusercontent.com/shapediver/AppBuilderShared/<sha>/<path>`.
- If your fetch tool summarizes pages, ask it for the type definitions you need verbatim.

Tell the user which release or branch you are targeting.
