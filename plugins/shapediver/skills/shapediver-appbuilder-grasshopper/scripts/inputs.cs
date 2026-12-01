// ShapeDiver library script: inputs
// Adds inputs to components whose inputs you add with the "+" on the zoomed-in component
// (App, Addition, Multiplication, ...), on the active Grasshopper 1 canvas. Only adds inputs;
// never removes one. Changes nothing else, and records one Grasshopper undo step when it added
// an input.
// Change only the DATA line: a JSON object that maps a component's instance guid to the
// number of inputs it should have, or to "all" for every input it offers, written as a
// C# string (escape " as \"). No other edits.
const string DATA = "{}";
var canvas = Grasshopper.Instances.ActiveCanvas;
var doc = canvas == null ? null : canvas.Document;
if (doc == null) { Console.WriteLine("ERROR: no active Grasshopper document"); return; }
var undo = new List<Grasshopper.Kernel.Undo.IGH_UndoAction>();
try
{
    using (var json = System.Text.Json.JsonDocument.Parse(DATA))
    {
        if (json.RootElement.ValueKind != System.Text.Json.JsonValueKind.Object) { Console.WriteLine("ERROR: DATA must be a JSON object"); return; }
        foreach (var entry in json.RootElement.EnumerateObject())
        {
            Guid id;
            if (!Guid.TryParse(entry.Name, out id)) { Console.WriteLine("SKIPPED " + entry.Name + ": not a guid"); continue; }
            var comp = doc.FindObject(id, true) as Grasshopper.Kernel.IGH_Component;
            if (comp == null) { Console.WriteLine("SKIPPED " + entry.Name + ": no component with this guid"); continue; }
            var variable = comp as Grasshopper.Kernel.IGH_VariableParameterComponent;
            if (variable == null) { Console.WriteLine("SKIPPED " + entry.Name + " (" + comp.Name + "): its inputs cannot be added"); continue; }
            int target;
            if (entry.Value.ValueKind == System.Text.Json.JsonValueKind.Number && entry.Value.TryGetInt32(out target) && target >= 0) { }
            else if (entry.Value.ValueKind == System.Text.Json.JsonValueKind.String && entry.Value.GetString() == "all") target = int.MaxValue;
            else { Console.WriteLine("SKIPPED " + entry.Name + ": the value must be a whole number or \"all\""); continue; }
            // The undo step records the component as it is before the change; it is kept only
            // when an input was added.
            var action = new Grasshopper.Kernel.Undo.Actions.GH_GenericObjectAction(comp);
            int added = 0;
            try
            {
                while (comp.Params.Input.Count < target && added < 50
                    && variable.CanInsertParameter(Grasshopper.Kernel.GH_ParameterSide.Input, comp.Params.Input.Count))
                {
                    int index = comp.Params.Input.Count;
                    var param = variable.CreateParameter(Grasshopper.Kernel.GH_ParameterSide.Input, index);
                    if (param == null) break;
                    comp.Params.RegisterInputParam(param, index);
                    added++;
                }
            }
            finally
            {
                if (added > 0) undo.Add(action);
            }
            if (added > 0)
            {
                variable.VariableParameterMaintenance();
                comp.Params.OnParametersChanged();
                comp.ExpireSolution(false);
            }
            var names = new List<string>();
            foreach (var input in comp.Params.Input) names.Add(input.NickName);
            var note = target != int.MaxValue && comp.Params.Input.Count < target ? " (it offers no more)" : "";
            Console.WriteLine("SET " + entry.Name + " (" + comp.Name + "): added " + added + ", inputs now " + string.Join(", ", names) + note);
        }
    }
}
catch (Exception error)
{
    Console.WriteLine("ERROR: " + error.Message);
}
finally
{
    if (undo.Count > 0) doc.UndoUtil.RecordEvent(new Grasshopper.Kernel.Undo.GH_UndoRecord("ShapeDiver inputs", undo));
}
if (undo.Count > 0) doc.NewSolution(false);
