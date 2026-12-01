// Relay FactoryTalk Optix Integration — NetLogic Script
// Compatible with: FactoryTalk Optix 1.4+ (Studio / Runtime)
//
// VALIDATION STATUS: SOURCE FILE — Not runtime-tested on physical hardware.
// Requires FactoryTalk Optix Studio (licensed). Functionality must be verified
// in your project environment before production use.
//
// Installation:
//   1. In FactoryTalk Optix Studio, add a new NetLogic node to your project.
//   2. Paste this script into the NetLogic editor, or import RelayNetLogic.cs.
//   3. Update the GATEWAY_URL constant to match your gateway IP and port.
//   4. Add IUAVariable bindings to the button variables listed below.
//   5. Publish the project to the OptixPanel / runtime PC.
//
// Security:
//   - This script calls the LOCAL Relay Edge Gateway HTTP API, not the cloud directly.
//   - No cloud credentials are stored in this script or exposed to the HMI runtime.
//   - The gateway (running on the same LAN) performs cloud authentication and delivery.
//   - If the gateway is unreachable, the request is logged in the script output;
//     the gateway queues for retry when connectivity is restored.
//
// Required IUAVariable nodes (create in the NetLogic editor's Variables panel):
//   GatewayUrl     - String  - Set to "http://192.168.1.100:3000" (gateway address)
//   MachineName    - String  - Descriptive name shown in Relay issues, e.g. "Line 3 Press"
//
// Optional node variables to trigger from buttons / tags (BOOL, write 1 to trigger):
//   TriggerMachineDown   - Bool
//   TriggerMaintenance   - Bool
//   TriggerQuality       - Bool
//   TriggerMaterials     - Bool
//   TriggerSupervisor    - Bool
//   TriggerSafety        - Bool
//   IssueText            - String  - Optional free-text from string-entry widget
//
// IMPORTANT — Relay must not write to PLCs, modify machine logic, control machinery
// or interact with safety systems.  This script is READ-ONLY with respect to PLC data.
// The script calls a local HTTP endpoint only. It does not write to any tag.

#pragma warning disable S1481 // suppress "unused local" for Optix bind properties

using System;
using System.Net.Http;
using System.Text;
using System.Threading.Tasks;
using UAManagedCore;
using OpcUa = UAManagedCore.OpcUa;
using FTOptix.NetLogic;
using FTOptix.Core;

[CustomBehavior]
public class RelayNetLogic : BaseNetLogic
{
    // Injected by Optix runtime from IUAVariable nodes
    [ExportVariable] public IUAVariable GatewayUrl { get; set; }
    [ExportVariable] public IUAVariable MachineName { get; set; }
    [ExportVariable] public IUAVariable TriggerMachineDown { get; set; }
    [ExportVariable] public IUAVariable TriggerMaintenance { get; set; }
    [ExportVariable] public IUAVariable TriggerQuality { get; set; }
    [ExportVariable] public IUAVariable TriggerMaterials { get; set; }
    [ExportVariable] public IUAVariable TriggerSupervisor { get; set; }
    [ExportVariable] public IUAVariable TriggerSafety { get; set; }
    [ExportVariable] public IUAVariable IssueText { get; set; }

    private static readonly HttpClient _http = new HttpClient { Timeout = TimeSpan.FromSeconds(8) };

    // Register variable watchers when the logic starts
    public override void Start()
    {
        Watch(TriggerMachineDown, () => SubmitRequest("machine_down"));
        Watch(TriggerMaintenance, () => SubmitRequest("maintenance"));
        Watch(TriggerQuality,     () => SubmitRequest("quality"));
        Watch(TriggerMaterials,   () => SubmitRequest("materials"));
        Watch(TriggerSupervisor,  () => SubmitRequest("supervisor"));
        Watch(TriggerSafety,      () => SubmitRequest("safety"));
    }

    public override void Stop() { }

    // Attach a value-change watcher to a BOOL variable; fires callback when it goes TRUE
    private void Watch(IUAVariable variable, Action callback)
    {
        if (variable == null) return;
        variable.VariableChange += (sender, args) =>
        {
            if (args.NewValue?.Value is bool b && b)
                Task.Run(callback);
        };
    }

    private void SubmitRequest(string category)
    {
        try
        {
            string gatewayUrl = GatewayUrl?.Value?.Value as string ?? "http://localhost:3000";
            string machine    = MachineName?.Value?.Value as string ?? "OptixPanel";
            string note       = IssueText?.Value?.Value as string ?? "";

            string url  = gatewayUrl.TrimEnd('/') + "/hmi/api/request";
            string json = $"{{\"category\":\"{Sanitize(category)}\",\"note\":{JsonString(note)},\"source\":\"ftoptix\",\"machine\":\"{Sanitize(machine)}\"}}";

            var content  = new StringContent(json, Encoding.UTF8, "application/json");
            var response = _http.PostAsync(url, content).GetAwaiter().GetResult();

            if (response.IsSuccessStatusCode)
            {
                Log.Info("RelayNetLogic", $"Request submitted: [{category}] machine={machine}");
            }
            else
            {
                Log.Warning("RelayNetLogic",
                    $"Gateway returned {(int)response.StatusCode} for [{category}] request. " +
                    "The gateway may be temporarily unavailable; it will retry automatically.");
            }
        }
        catch (Exception ex)
        {
            Log.Warning("RelayNetLogic",
                $"Could not reach Relay gateway for [{category}] request: {ex.Message}. " +
                "Verify GatewayUrl variable and network connectivity.");
        }
    }

    private static string Sanitize(string s) =>
        (s ?? "").Replace("\"", "").Replace("\\", "").Replace("\n", " ").Trim();

    private static string JsonString(string s) =>
        string.IsNullOrWhiteSpace(s) ? "null" : $"\"{Sanitize(s)}\"";
}
