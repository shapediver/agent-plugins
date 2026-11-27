// ShapeDiver library script: props
// Sets display and data properties of objects on the active Grasshopper 1 canvas, which Rhino
// MCP's tools cannot set. Changes nothing else, and records one Grasshopper undo step when it
// changed something.
// Change only the DATA line: a JSON object that maps an object's instance guid to properties,
// written as a C# string (escape " as \"). No other edits.
//   "nickname": "AppBuilder"    the nickname (a Direct Data Output or glTF 2.0 Display takes
//                               its output name from it)
//   "enabled": false            enable or disable a component
//   "preview": false            show or hide its geometry preview
//   "graft", "flatten": true    data mapping of a parameter ("graft" and "flatten" exclude
//                               each other; false on either resets it)
//   "simplify", "reverse": true
//   "expression": "x*2"         expression of a parameter that takes one ("" removes it)
//   "inputs": {"A": {...}}, "outputs": {"R": {...}}   the parameter properties above for a
//                               component's inputs or outputs, by nickname
const string DATA = "{}";
var canvas = Grasshopper.Instances.ActiveCanvas;
var doc = canvas == null ? null : canvas.Document;
if (doc == null) { Console.WriteLine("ERROR: no active Grasshopper document"); return; }
var undo = new List<Grasshopper.Kernel.Undo.IGH_UndoAction>();
var done = new List<string>();
// Sets one parameter property. Calls touch() just before it changes anything. Returns what it
// did, or null when the property is unknown or its value does not fit.
Func<Grasshopper.Kernel.IGH_Param, string, System.Text.Json.JsonElement, Action, string> setParam = (param, name, value, touch) =>
{
    bool flag = value.ValueKind == System.Text.Json.JsonValueKind.True;
    bool isBool = flag || value.ValueKind == System.Text.Json.JsonValueKind.False;
    switch (name)
    {
        case "graft": if (!isBool) return null; touch(); param.DataMapping = flag ? Grasshopper.Kernel.GH_DataMapping.Graft : Grasshopper.Kernel.GH_DataMapping.None; return "graft=" + flag;
        case "flatten": if (!isBool) return null; touch(); param.DataMapping = flag ? Grasshopper.Kernel.GH_DataMapping.Flatten : Grasshopper.Kernel.GH_DataMapping.None; return "flatten=" + flag;
        case "simplify": if (!isBool) return null; touch(); param.Simplify = flag; return "simplify=" + flag;
        case "reverse": if (!isBool) return null; touch(); param.Reverse = flag; return "reverse=" + flag;
        case "expression":
            var withExpression = param as Grasshopper.Kernel.Parameters.IGH_ExpressionParameter;
            if (withExpression == null || value.ValueKind != System.Text.Json.JsonValueKind.String) return "SKIPPED expression: this parameter takes none";
            touch();
            withExpression.Expression = value.GetString();
            return "expression=" + value.GetString();
    }
    return null;
};
try
{
    using (var json = System.Text.Json.JsonDocument.Parse(DATA))
    {
        if (json.RootElement.ValueKind != System.Text.Json.JsonValueKind.Object) { Console.WriteLine("ERROR: DATA must be a JSON object"); return; }
        var recorded = new HashSet<Guid>();
        foreach (var entry in json.RootElement.EnumerateObject())
        {
            Guid id;
            if (!Guid.TryParse(entry.Name, out id)) { Console.WriteLine("SKIPPED " + entry.Name + ": not a guid"); continue; }
            var obj = doc.FindObject(id, false);
            if (obj == null) { Console.WriteLine("SKIPPED " + entry.Name + ": no object with this guid"); continue; }
            if (entry.Value.ValueKind != System.Text.Json.JsonValueKind.Object) { Console.WriteLine("SKIPPED " + entry.Name + ": the value must be an object"); continue; }
            // The undo step records the top-level object as it is before its first change.
            var top = obj.Attributes != null && obj.Attributes.GetTopLevel != null ? obj.Attributes.GetTopLevel.DocObject : obj;
            bool changed = false;
            Action touch = () =>
            {
                changed = true;
                if (recorded.Add(top.InstanceGuid)) undo.Add(new Grasshopper.Kernel.Undo.Actions.GH_GenericObjectAction(top));
            };
            var parts = new List<string>();
            var param = obj as Grasshopper.Kernel.IGH_Param;
            var comp = obj as Grasshopper.Kernel.IGH_Component;
            foreach (var prop in entry.Value.EnumerateObject())
            {
                var value = prop.Value;
                bool flag = value.ValueKind == System.Text.Json.JsonValueKind.True;
                bool isBool = flag || value.ValueKind == System.Text.Json.JsonValueKind.False;
                if (prop.Name == "nickname" && value.ValueKind == System.Text.Json.JsonValueKind.String) { touch(); obj.NickName = value.GetString(); parts.Add("nickname=" + value.GetString()); }
                else if (prop.Name == "enabled" && isBool && obj is Grasshopper.Kernel.IGH_ActiveObject) { touch(); ((Grasshopper.Kernel.IGH_ActiveObject)obj).Locked = !flag; parts.Add("enabled=" + flag); }
                else if (prop.Name == "preview" && isBool && obj is Grasshopper.Kernel.IGH_PreviewObject) { touch(); ((Grasshopper.Kernel.IGH_PreviewObject)obj).Hidden = !flag; parts.Add("preview=" + flag); }
                else if ((prop.Name == "inputs" || prop.Name == "outputs") && comp != null && value.ValueKind == System.Text.Json.JsonValueKind.Object)
                {
                    var side = prop.Name == "inputs" ? comp.Params.Input : comp.Params.Output;
                    foreach (var named in value.EnumerateObject())
                    {
                        var target = side.FirstOrDefault(p => p.NickName == named.Name) ?? side.FirstOrDefault(p => p.Name == named.Name);
                        if (target == null || named.Value.ValueKind != System.Text.Json.JsonValueKind.Object) { parts.Add("SKIPPED " + prop.Name + " " + named.Name + ": no such parameter"); continue; }
                        var results = new List<string>();
                        foreach (var paramProp in named.Value.EnumerateObject())
                            results.Add(setParam(target, paramProp.Name, paramProp.Value, touch) ?? "SKIPPED " + paramProp.Name + ": unknown property or wrong value");
                        parts.Add(prop.Name.TrimEnd('s') + " " + named.Name + ": " + string.Join(", ", results));
                    }
                }
                else if (param != null && prop.Name != "nickname")
                    parts.Add(setParam(param, prop.Name, value, touch) ?? "SKIPPED " + prop.Name + ": unknown property or wrong value");
                else parts.Add("SKIPPED " + prop.Name + ": not for this object or wrong value");
            }
            if (changed)
            {
                var active = obj as Grasshopper.Kernel.IGH_ActiveObject;
                if (active != null) active.ExpireSolution(false); else if (comp != null) comp.ExpireSolution(false);
                if (comp != null) comp.Params.OnParametersChanged();
                if (obj.Attributes != null) obj.Attributes.ExpireLayout();
            }
            done.Add("SET " + entry.Name + " (" + obj.Name + "): " + string.Join("; ", parts));
        }
    }
}
catch (Exception error)
{
    done.Add("ERROR: " + error.Message);
}
finally
{
    if (undo.Count > 0) doc.UndoUtil.RecordEvent(new Grasshopper.Kernel.Undo.GH_UndoRecord("ShapeDiver props", undo));
}
foreach (var line in done) Console.WriteLine(line);
if (undo.Count > 0)
{
    doc.NewSolution(false);
    canvas.Refresh();
}
