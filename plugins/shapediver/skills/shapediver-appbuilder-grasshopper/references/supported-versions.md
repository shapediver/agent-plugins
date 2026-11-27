# Supported Grasshopper Plugin Versions

These notes were written for the ShapeDiver plugin for Grasshopper versions 1.33 and 1.34.
Use this file as the fallback when Rhino MCP is not connected, and as the record of which
App Builder features each version added. A newer plugin is fine: read the installed
components' actual inputs at runtime and trust them over these notes.

**Source of truth for new releases:** https://help.shapediver.com/doc/plugin-release-notes-1

**Update rule:** versions older than the previous release (1.33) get a recommendation to
update with Yak. Newer versions need no warning. When a release is added, update this file.

## 1.34 (released 2026-11-09), current

App Builder features the skill relies on that are new in this version:

- Camera Action and helper components (Camera, Camera Settings, Camera Motion) for camera movements in the viewer.
- Screenshot Source, which sets an Image Input to a viewer screenshot together with the Set Parameter Values Action.
- App component inputs for sessions, agents and action slots (beta): reference sessions from other ShapeDiver models, include AI agents, and create action slots.

## 1.33 (released 2026-07-30), previous

App Builder features the skill relies on that are new in this version:

- Points Input labels: a "Show Labels" menu item with options for point locations and distances.
- CSS units without calc: components that accept CSS take values such as `100%-1rem`.
- Custom properties: App Builder objects can carry custom properties.
- Tabs with empty names are allowed.

## Other versions

A plugin older than 1.33 gets a recommendation to update with Yak (see SKILL.md, "Check
the Installed Plugin Version"). A plugin newer than 1.34 is fine: discover its components
and inputs at runtime. If they differ from these notes, mention it briefly and follow the
installed components.
