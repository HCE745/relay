// Relay FactoryTalk Optix Integration — NetLogic
// Version: 1.2.0
// Compatible: FactoryTalk Optix 1.4+ (Studio / Runtime / OptixPanel)
//
// VALIDATION STATUS: Source file. Requires FactoryTalk Optix Studio for
// compilation and project assembly. Emulator-tested workflow documented in
// INSTALL.md — complete emulator validation requires network access to a
// running Relay Edge Gateway.
//
// Security note:
//   This script calls the LOCAL Relay Edge Gateway HTTP API only. No Relay
//   cloud credentials are stored in the HMI project or transmitted by this
//   script. The gateway (on the same LAN) holds the device token and
//   authenticates with Relay Cloud.
//
// ----- Project structure required in FT Optix Studio ----------------------
//   Project Root
//   └─ [Window] RelayRequests (1024×768 or appropriate)
//      ├─ [NetLogic] RelayNetLogic  ← this script attached here
//      └─ [Variables] (created by this NetLogic via [ExportVariable])
//           GatewayUrl        String   "http://192.168.1.100:3000"
//           HmiApiToken       String   ""    ← set when gateway requires auth
//           MachineName       String   "Line 3"
//           TriggerMachineDown Bool    false
//           TriggerMaintenance Bool    false
//           TriggerQuality     Bool    false
//           TriggerMaterials   Bool    false
//           TriggerSupervisor  Bool    false
//           TriggerSafety      Bool    false
//           IssueNote          String  ""
//           StatusText         String  ""   ← read-only: shown on a label
//           GatewayOnline      Bool    false ← read-only: shown on indicator
//
//   NOTE: A complete FT Optix project (RelayPanel.optix + all Nodes/ YAML) is
//   included in the distribution. Open it directly in Studio via File → Open
//   Project — no manual screen assembly required.
//
//   Buttons on the panel should write true to the Trigger* variables above.
//   See INSTALL.md for the complete step-by-step Studio setup guide.
// --------------------------------------------------------------------------

#pragma warning disable S1481

using System;
using System.Net.Http;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using UAManagedCore;
using OpcUa = UAManagedCore.OpcUa;
using FTOptix.NetLogic;
using FTOptix.Core;

[CustomBehavior]
public class RelayNetLogic : BaseNetLogic
{
    // ── Configurable properties (set in Studio Variables panel or bind from project) ──

    [ExportVariable] public IUAVariable GatewayUrl        { get; set; }
    [ExportVariable] public IUAVariable HmiApiToken       { get; set; }
    [ExportVariable] public IUAVariable MachineName       { get; set; }

    // ── Trigger variables — bind to buttons; write true to trigger a request ──

    [ExportVariable] public IUAVariable TriggerMachineDown  { get; set; }
    [ExportVariable] public IUAVariable TriggerMaintenance  { get; set; }
    [ExportVariable] public IUAVariable TriggerQuality      { get; set; }
    [ExportVariable] public IUAVariable TriggerMaterials    { get; set; }
    [ExportVariable] public IUAVariable TriggerSupervisor   { get; set; }
    [ExportVariable] public IUAVariable TriggerSafety       { get; set; }

    // ── Optional: free-text note field (bind to a string input widget) ──

    [ExportVariable] public IUAVariable IssueNote { get; set; }

    // ── Status feedback — bind to a label and an indicator on the panel ──
    // StatusText and GatewayOnline are written BY this script, not by the user.

    [ExportVariable] public IUAVariable StatusText    { get; set; }
    [ExportVariable] public IUAVariable GatewayOnline { get; set; }

    // ── Private state ────────────────────────────────────────────────────────

    private static readonly HttpClient _http = new HttpClient
    {
        Timeout = TimeSpan.FromSeconds(10),
    };

    // Duplicate-submission guard: ignore a trigger that fires within 3 seconds
    // of the previous successful request for the same category.
    private readonly System.Collections.Generic.Dictionary<string, DateTime> _lastSent
        = new System.Collections.Generic.Dictionary<string, DateTime>();

    // Registered event handlers — stored so we can remove them in Stop().
    private VariableChangeEventHandler _machineDownHandler;
    private VariableChangeEventHandler _maintenanceHandler;
    private VariableChangeEventHandler _qualityHandler;
    private VariableChangeEventHandler _materialsHandler;
    private VariableChangeEventHandler _supervisorHandler;
    private VariableChangeEventHandler _safetyHandler;

    // Health-check task
    private LongRunningTask _healthCheckTask;

    // ── Lifecycle ────────────────────────────────────────────────────────────

    public override void Start()
    {
        // Attach variable-change watchers for each trigger.
        Register(TriggerMachineDown, ref _machineDownHandler, "machine_down");
        Register(TriggerMaintenance,  ref _maintenanceHandler, "maintenance");
        Register(TriggerQuality,      ref _qualityHandler,     "quality");
        Register(TriggerMaterials,    ref _materialsHandler,   "materials");
        Register(TriggerSupervisor,   ref _supervisorHandler,  "supervisor");
        Register(TriggerSafety,       ref _safetyHandler,      "safety");

        SetStatus("Ready", false);

        // Start periodic gateway health check (every 30 s)
        _healthCheckTask = new LongRunningTask(HealthCheckLoop, LogicObject);
        _healthCheckTask.Start();
    }

    public override void Stop()
    {
        // Deregister all variable-change handlers to avoid memory leaks.
        Deregister(TriggerMachineDown, _machineDownHandler);
        Deregister(TriggerMaintenance,  _maintenanceHandler);
        Deregister(TriggerQuality,      _qualityHandler);
        Deregister(TriggerMaterials,    _materialsHandler);
        Deregister(TriggerSupervisor,   _supervisorHandler);
        Deregister(TriggerSafety,       _safetyHandler);

        _healthCheckTask?.Dispose();
    }

    // ── Trigger registration helpers ─────────────────────────────────────────

    private void Register(IUAVariable variable, ref VariableChangeEventHandler handler, string category)
    {
        if (variable == null) return;
        var cat = category; // capture for lambda
        handler = (sender, args) =>
        {
            if (args?.NewValue?.Value is bool triggered && triggered)
            {
                // Reset the trigger immediately so the user can press again.
                try { variable.Value = new UAValue(false); } catch { /* best-effort */ }
                Task.Run(() => SubmitRequest(cat));
            }
        };
        variable.VariableChange += handler;
    }

    private static void Deregister(IUAVariable variable, VariableChangeEventHandler handler)
    {
        if (variable != null && handler != null)
        {
            try { variable.VariableChange -= handler; } catch { /* best-effort on shutdown */ }
        }
    }

    // ── Request submission ───────────────────────────────────────────────────

    private void SubmitRequest(string category)
    {
        // Deduplication: ignore rapid repeat presses within 3 seconds.
        lock (_lastSent)
        {
            if (_lastSent.TryGetValue(category, out var last) &&
                (DateTime.UtcNow - last).TotalSeconds < 3.0)
            {
                Log.Warning("RelayNetLogic",
                    $"[{category}] ignored — duplicate within 3 s. Wait before pressing again.");
                return;
            }
        }

        string gatewayUrl = GetString(GatewayUrl, "http://localhost:3000");
        string machine    = GetString(MachineName, "OptixPanel");
        string note       = GetString(IssueNote, "");

        string url  = gatewayUrl.TrimEnd('/') + "/hmi/api/request";
        string json = BuildJson(category, machine, note);

        SetStatus("Sending…", false);

        try
        {
            using var req = new HttpRequestMessage(HttpMethod.Post, url)
            {
                Content = new StringContent(json, Encoding.UTF8, "application/json"),
            };
            string token = GetString(HmiApiToken, "");
            if (!string.IsNullOrWhiteSpace(token))
                req.Headers.TryAddWithoutValidation("Authorization", "Bearer " + token);
            var response = _http.SendAsync(req).GetAwaiter().GetResult();

            if (response.IsSuccessStatusCode)
            {
                lock (_lastSent) { _lastSent[category] = DateTime.UtcNow; }
                SetStatus($"Sent: {CategoryLabel(category)}", true);
                Log.Info("RelayNetLogic",
                    $"Request submitted: [{category}] machine={machine}");
                // Clear the note field after successful submission.
                try { if (IssueNote != null) IssueNote.Value = new UAValue(""); } catch { }
                // Reset status after 5 s
                Task.Delay(5000).ContinueWith(_ => SetStatus("Ready", true));
            }
            else
            {
                SetStatus($"Error {(int)response.StatusCode}", false);
                Log.Warning("RelayNetLogic",
                    $"Gateway returned HTTP {(int)response.StatusCode} for [{category}]. " +
                    "Check gateway connectivity and device token.");
                Task.Delay(8000).ContinueWith(_ => SetStatus("Ready", false));
            }
        }
        catch (TaskCanceledException)
        {
            SetStatus("Timeout", false);
            Log.Warning("RelayNetLogic",
                $"Timeout reaching Relay gateway at {gatewayUrl} for [{category}]. " +
                "Verify GatewayUrl variable and network connectivity.");
            Task.Delay(8000).ContinueWith(_ => SetStatus("Ready", false));
        }
        catch (Exception ex)
        {
            SetStatus("Offline", false);
            Log.Warning("RelayNetLogic",
                $"Cannot reach Relay gateway at {gatewayUrl}: {ex.Message}");
            Task.Delay(8000).ContinueWith(_ => SetStatus("Ready", false));
        }
    }

    // ── Periodic gateway health check ────────────────────────────────────────

    private void HealthCheckLoop(System.Threading.CancellationToken token)
    {
        while (!token.IsCancellationRequested)
        {
            Task.Delay(30_000, token).GetAwaiter().GetResult();
            if (token.IsCancellationRequested) break;

            string gatewayUrl = GetString(GatewayUrl, "http://localhost:3000");
            try
            {
                var resp = _http.GetAsync(gatewayUrl.TrimEnd('/') + "/health", token)
                               .GetAwaiter().GetResult();
                bool online = resp.IsSuccessStatusCode;
                try { if (GatewayOnline != null) GatewayOnline.Value = new UAValue(online); } catch { }
            }
            catch
            {
                try { if (GatewayOnline != null) GatewayOnline.Value = new UAValue(false); } catch { }
            }
        }
    }

    // ── Helpers ──────────────────────────────────────────────────────────────

    private static string GetString(IUAVariable variable, string fallback) =>
        variable?.Value?.Value as string ?? fallback;

    private static string CategoryLabel(string category) =>
        category switch {
            "machine_down"  => "Machine Down",
            "maintenance"   => "Maintenance",
            "quality"       => "Quality",
            "materials"     => "Materials",
            "supervisor"    => "Supervisor",
            "safety"        => "Safety",
            _               => category,
        };

    private static string BuildJson(string category, string machine, string note)
    {
        var sb = new StringBuilder("{");
        AppendString(sb, "category", category);  sb.Append(",");
        AppendString(sb, "source",   "ftoptix");  sb.Append(",");
        AppendString(sb, "machine",  machine);
        if (!string.IsNullOrWhiteSpace(note)) { sb.Append(","); AppendString(sb, "note", note); }
        sb.Append("}");
        return sb.ToString();
    }

    private static void AppendString(StringBuilder sb, string key, string value)
    {
        sb.Append('"').Append(Escape(key)).Append("\":\"").Append(Escape(value)).Append('"');
    }

    private static string Escape(string s) =>
        (s ?? "").Replace("\\", "\\\\").Replace("\"", "\\\"")
                 .Replace("\n", "\\n").Replace("\r", "\\r")
                 .Trim();

    private void SetStatus(string text, bool online)
    {
        try { if (StatusText    != null) StatusText.Value    = new UAValue(text);   } catch { }
        try { if (GatewayOnline != null) GatewayOnline.Value = new UAValue(online); } catch { }
    }
}
