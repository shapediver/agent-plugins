# Supported Grasshopper Plugin Versions

This skill is tested with the ShapeDiver plugin for Grasshopper versions 1.33 and 1.34.
Use this file as the fallback when Rhino MCP is not connected, and as the record of which
App Builder features each version added.

**Source of truth for new releases:** https://help.shapediver.com/doc/plugin-release-notes-1

**Support rule:** the skill supports the current and the previous release. When a release
is added, move the window forward and update this file.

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

## Versions outside the window

A plugin older than 1.33 is not tested with this skill. Recommend a Yak update (see
SKILL.md, "Check the Installed Plugin Version"). A plugin newer than 1.34 works, but the
skill was tested only with 1.33 and 1.34.
