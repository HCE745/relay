# Relay — Tulip Connector

Report issues and request assistance from Tulip apps directly to Relay Cloud.

## Setup

1. In your Tulip workspace, go to **Settings → Connectors**.
2. Click **+ Create Connector** and select **HTTP**.
3. Import the `relay-connector.json` configuration, or configure manually:
   - **Name**: Relay
   - **Base URL**: `https://app.getrelay.software/api/ext/v1`
   - **Authentication**: Header → `Authorization: Bearer {deviceToken}`
4. Enter your Relay device token (from Settings → External Devices in Relay).
5. Click **Test** to verify the connection.

## Using in an App

In your Tulip app editor, add a **Connector Function** step:

1. Select the **Relay** connector.
2. Choose the **reportIssue** function.
3. Map your app variables to the inputs:
   - `title` ← your issue description variable
   - `category` ← category variable or constant (e.g. `"EQUIPMENT_BREAKDOWN"`)
   - `stationId` ← machine name or station variable
4. Store the output `issueId` in a variable if you want to reference the issue later.

## Example Button Action

```
On Button Press:
  → Connector Function: Relay.reportIssue
    title: "Quality defect at " + machineId
    category: "GENERAL"
    stationId: machineId
    idempotencyKey: app.recordId + "-" + currentTimestamp
  → Set Variable: issueId ← output.issueId
  → Show Message: "Issue reported: " + issueId
```

## Validation Status

- **Simulation tested**: Yes — connector configuration and API integration verified against the Relay staging API.
- **Physical hardware validation pending**: Testing in a live Tulip workspace has not been performed.
- **Manufacturer approval**: Not required — Tulip supports custom HTTP connectors natively.
