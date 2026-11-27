// ShapeDiver library script: read
// Read-only. Prints facts about the active Grasshopper 1 canvas that Rhino MCP's tools do not
// report. Changes nothing, so it records no undo step.
// Change only the DATA line: a JSON object, written as a C# string (escape " as \"):
//   "versions": true   Rhino, Grasshopper and the ShapeDiver plugin versions
//   "app": true        the JSON each ShapeDiver App component publishes, with its messages
//   "messages": true   every runtime warning and error on the canvas
//   "data": ["<guid>", ...]  the data of a parameter, or of each input and output of a
//                      component, with tree paths
//   "limit": 20        at most this many items per parameter (characters per item: 2000)
// No other edits.
const string DATA = "{\"versions\": true, \"app\": true, \"messages\": true}";
var canvas = Grasshopper.Instances.ActiveCanvas;
var doc = canvas == null ? null : canvas.Document;
System.Text.Json.JsonDocument json;
try { json = System.Text.Json.JsonDocument.Parse(DATA); }
catch (Exception error) { Console.WriteLine("ERROR: the DATA line is not valid JSON: " + error.Message); return; }
using (json)
{
    if (json.RootElement.ValueKind != System.Text.Json.JsonValueKind.Object) { Console.WriteLine("ERROR: DATA must be a JSON object"); return; }
    var root = json.RootElement;
    System.Text.Json.JsonElement part;
    int limit = 20;
    if (root.TryGetProperty("limit", out part) && part.ValueKind == System.Text.Json.JsonValueKind.Number && part.TryGetInt32(out limit) && limit > 0) { } else limit = 20;
    Func<string, bool> wants = name => root.TryGetProperty(name, out part) && part.ValueKind == System.Text.Json.JsonValueKind.True;
    Func<object, string> clip = value => { var text = value == null ? "null" : value.ToString(); return text.Length > 2000 ? text.Substring(0, 2000) + " ...(" + text.Length + " characters)" : text; };
    if (wants("versions"))
    {
        Console.WriteLine("VERSION Rhino " + Rhino.RhinoApp.Version);
        Console.WriteLine("VERSION Grasshopper " + typeof(Grasshopper.Instances).Assembly.GetName().Version);
        var proxy = Grasshopper.Instances.ComponentServer.ObjectProxies.FirstOrDefault(p => p.Type != null && p.Type.Name == "AppBuilderAppComponent");
        var info = proxy == null ? null : Grasshopper.Instances.ComponentServer.FindAssemblyByObject(proxy.Guid);
        // A plugin version without the App component: take the version from its library.
        var library = info != null ? null : Grasshopper.Instances.ComponentServer.Libraries.FirstOrDefault(l => l.Name != null && l.Name.IndexOf("ShapeDiver", StringComparison.OrdinalIgnoreCase) >= 0);
        Console.WriteLine(info != null ? "VERSION ShapeDiver " + info.Version + " (" + info.Name + ")"
            : library != null ? "VERSION ShapeDiver " + library.Version + " (" + library.Name + ", no App component)"
            : "VERSION ShapeDiver: not installed");
    }
    if (doc == null) { Console.WriteLine("ERROR: no active Grasshopper document"); return; }
    if (wants("app"))
    {
        int found = 0;
        foreach (var obj in doc.Objects)
        {
            var comp = obj as Grasshopper.Kernel.IGH_Component;
            if (comp == null || comp.GetType().Name != "AppBuilderAppComponent") continue;
            found++;
            var method = comp.GetType().GetMethod("GetJsonData");
            if (method == null) { Console.WriteLine("APP " + comp.InstanceGuid + ": this plugin version has no GetJsonData"); continue; }
            var args = new object[] { null, null, null };
            var ok = method.Invoke(comp, args);
            Console.WriteLine("APP " + comp.InstanceGuid + ": ok=" + ok
                + (args[1] == null ? "" : ", message 1: " + args[1])
                + (args[2] == null ? "" : ", message 2: " + args[2]));
            Console.WriteLine(args[0] == null ? "(no JSON)" : args[0].ToString());
        }
        if (found == 0) Console.WriteLine("APP: no ShapeDiver App component on the canvas");
    }
    if (wants("messages"))
    {
        int count = 0;
        foreach (var obj in doc.Objects)
        {
            var active = obj as Grasshopper.Kernel.IGH_ActiveObject;
            if (active == null) continue;
            foreach (var level in new[] { Grasshopper.Kernel.GH_RuntimeMessageLevel.Error, Grasshopper.Kernel.GH_RuntimeMessageLevel.Warning })
                foreach (var text in active.RuntimeMessages(level))
                {
                    count++;
                    Console.WriteLine("MESSAGE " + level + " " + obj.InstanceGuid + " (" + obj.Name + ", " + obj.NickName + "): " + text);
                }
        }
        if (count == 0) Console.WriteLine("MESSAGE: no warnings or errors");
    }
    if (root.TryGetProperty("data", out part) && part.ValueKind == System.Text.Json.JsonValueKind.Array)
    {
        foreach (var item in part.EnumerateArray())
        {
            Guid id;
            if (item.ValueKind != System.Text.Json.JsonValueKind.String || !Guid.TryParse(item.GetString(), out id)) { Console.WriteLine("SKIPPED " + item + ": not a guid"); continue; }
            var obj = doc.FindObject(id, false);
            var parameters = new List<Grasshopper.Kernel.IGH_Param>();
            if (obj is Grasshopper.Kernel.IGH_Param) parameters.Add((Grasshopper.Kernel.IGH_Param)obj);
            else if (obj is Grasshopper.Kernel.IGH_Component) { var comp = (Grasshopper.Kernel.IGH_Component)obj; parameters.AddRange(comp.Params.Input); parameters.AddRange(comp.Params.Output); }
            else { Console.WriteLine("SKIPPED " + id + ": no parameter or component with this guid"); continue; }
            foreach (var param in parameters)
            {
                var side = param.Kind == Grasshopper.Kernel.GH_ParamKind.input ? "input " : param.Kind == Grasshopper.Kernel.GH_ParamKind.output ? "output " : "";
                var tree = param.VolatileData;
                Console.WriteLine("DATA " + id + " " + side + param.NickName + " (" + param.InstanceGuid + "): " + tree.PathCount + " branch(es), " + tree.DataCount + " item(s)");
                int shown = 0;
                foreach (var path in tree.Paths)
                {
                    var branch = tree.get_Branch(path);
                    for (int i = 0; i < branch.Count && shown < limit; i++, shown++) Console.WriteLine("  " + path + "[" + i + "] " + clip(branch[i]));
                    if (shown >= limit) { if (tree.DataCount > limit) Console.WriteLine("  ... " + (tree.DataCount - limit) + " more"); break; }
                }
            }
        }
    }
}
