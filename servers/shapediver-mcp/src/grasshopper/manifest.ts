// Version resources: the capability manifest and version notes that the
// ShapeDiver Grasshopper plugin build writes into its Yak package.
//
// TODO(grasshopper-plugin): confirm discovery file format (SS-10371). Neither the
// manifest's location inside the installed Yak package nor its file names are
// defined yet, so `locateManifest` finds nothing and both resources answer
// "not available". When the plugin defines them, implement `locateManifest`
// (per OS: Rhino 8 package folders) and keep the resource shape.

export const CAPABILITIES_URI = "shapediver://grasshopper/capabilities";
export const VERSION_NOTES_URI = "shapediver://grasshopper/version-notes";

export type ResourceKind = "capabilities" | "version-notes";

export interface ManifestLocation {
  readonly capabilitiesPath: string;
  readonly versionNotesPath: string;
}

/** Where the installed plugin's manifest lives; null until the location is defined. */
export function locateManifest(_env: Readonly<Record<string, string | undefined>>): ManifestLocation | null {
  return null;
}

export interface ResourceBody {
  readonly available: boolean;
  readonly reason?: string;
  readonly content?: unknown;
}

export async function readVersionResource(
  kind: ResourceKind,
  env: Readonly<Record<string, string | undefined>>,
  readText: (path: string) => Promise<string>,
): Promise<ResourceBody> {
  const location = locateManifest(env);
  if (location === null) {
    return {
      available: false,
      reason:
        "Not available: the installed ShapeDiver Grasshopper plugin does not publish a capability manifest yet. " +
        "Read the installed plugin version as the shapediver-appbuilder-grasshopper skill says: with its read-only library " +
        "script read.cs through Rhino MCP, or by asking the user (Rhino MCP serves no rhino://host/plugins resource).",
    };
  }
  const path = kind === "capabilities" ? location.capabilitiesPath : location.versionNotesPath;
  try {
    const raw = await readText(path);
    return { available: true, content: kind === "capabilities" ? JSON.parse(raw) : raw.slice(0, 20_000) };
  } catch {
    return { available: false, reason: "Not available: the manifest could not be read from the installed plugin." };
  }
}
