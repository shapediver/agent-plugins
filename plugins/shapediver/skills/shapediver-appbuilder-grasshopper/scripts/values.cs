// ShapeDiver library script: values
// Sets the stored value of input objects on the active Grasshopper 1 canvas, which Rhino MCP's
// tools cannot set. Changes nothing else, and records one Grasshopper undo step when it changed
// something.
//   Panel          text, for example "Height"
//   Boolean Toggle true or false
//   Number Slider  a number, or {"min": 0, "max": 100, "value": 42, "decimals": 1}
// Change only the DATA line: a JSON object that maps an object's instance guid to its value,
// written as a C# string (escape " as \" and \ as \\). No other edits.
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
            var obj = doc.FindObject(id, true);
            var value = entry.Value;
            var panel = obj as Grasshopper.Kernel.Special.GH_Panel;
            var toggle = obj as Grasshopper.Kernel.Special.GH_BooleanToggle;
            var slider = obj as Grasshopper.Kernel.Special.GH_NumberSlider;
            bool isBool = value.ValueKind == System.Text.Json.JsonValueKind.True || value.ValueKind == System.Text.Json.JsonValueKind.False;
            // Check every value before changing anything, so a bad value changes nothing.
            decimal number = 0, min = 0, max = 0, sliderValue = 0;
            int decimals = 0;
            bool hasMin = false, hasMax = false, hasValue = false, hasDecimals = false, sliderOk = false;
            if (slider != null && value.ValueKind == System.Text.Json.JsonValueKind.Number) { sliderOk = value.TryGetDecimal(out number); sliderValue = number; hasValue = sliderOk; }
            else if (slider != null && value.ValueKind == System.Text.Json.JsonValueKind.Object)
            {
                sliderOk = true;
                foreach (var part in value.EnumerateObject())
                {
                    bool isNumber = part.Value.ValueKind == System.Text.Json.JsonValueKind.Number;
                    if (part.Name == "min" && isNumber && part.Value.TryGetDecimal(out min)) hasMin = true;
                    else if (part.Name == "max" && isNumber && part.Value.TryGetDecimal(out max)) hasMax = true;
                    else if (part.Name == "value" && isNumber && part.Value.TryGetDecimal(out sliderValue)) hasValue = true;
                    else if (part.Name == "decimals" && isNumber && part.Value.TryGetInt32(out decimals) && decimals >= 0 && decimals <= 12) hasDecimals = true;
                    else sliderOk = false;
                }
                if (hasMin && hasMax && min >= max) sliderOk = false;
            }
            bool fits = (panel != null && value.ValueKind == System.Text.Json.JsonValueKind.String) || (toggle != null && isBool) || (slider != null && sliderOk);
            if (!fits)
            {
                Console.WriteLine("SKIPPED " + entry.Name + ": not a Panel, Boolean Toggle or Number Slider, or the value does not fit it");
                continue;
            }
            // The undo step records the object as it is before the change.
            undo.Add(new Grasshopper.Kernel.Undo.Actions.GH_GenericObjectAction(obj));
            if (panel != null)
            {
                panel.UserText = value.GetString();
                panel.ExpireSolution(false);
            }
            else if (toggle != null)
            {
                toggle.Value = value.GetBoolean();
                toggle.ExpireSolution(false);
            }
            else
            {
                if (hasDecimals) slider.Slider.DecimalPlaces = decimals;
                // Moving a range up: set the maximum first, so the minimum never exceeds it.
                if (hasMin && hasMax && min > slider.Slider.Maximum) { slider.Slider.Maximum = max; slider.Slider.Minimum = min; }
                else
                {
                    if (hasMin) slider.Slider.Minimum = min;
                    if (hasMax) slider.Slider.Maximum = max;
                }
                if (hasValue) slider.SetSliderValue(sliderValue);
                slider.ExpireSolution(false);
            }
            Console.WriteLine("SET " + entry.Name + " (" + obj.Name + ")");
        }
    }
}
catch (Exception error)
{
    Console.WriteLine("ERROR: " + error.Message);
}
finally
{
    if (undo.Count > 0) doc.UndoUtil.RecordEvent(new Grasshopper.Kernel.Undo.GH_UndoRecord("ShapeDiver values", undo));
}
if (undo.Count > 0) doc.NewSolution(false);
