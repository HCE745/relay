# Relay — Tulip Connector

Report issues and request assistance from Tulip apps directly to Relay Cloud.

> **Note on the included JSON file:** `relay-connector.json` is a **configuration reference** only. Tulip does not have a JSON connector import feature — connectors must be created manually through the Tulip UI. Use the JSON file as a guide for field values.

## Setup

1. In your Tulip workspace, go to **Settings → Connectors**.
2. Click **+ Create Connector** and select **HTTP**.
3. Enter the following values manually (refer to `relay-connector.json` for the full field list):
   - **Name**: Relay
   - **Base URL**: `https://app.getrelay.software/api/ext/v1`
   - **Authentication**: Header → `Authorization: Bearer {deviceToken}`
4. Enter your Relay device token (from Settings → External Devices in Relay).
5. Under **Functions**, add `reportIssue`:
   - **Method**: POST
   - **Path**: `/report`
   - **Body** (JSON):
     ```json
     {
       "title":          "{ input.title }",
       "category":       "{ input.category }",
       "priority":       "{ input.priority }",
       "stationId":      "{ input.stationId }",
       "idempotencyKey": "{ input.idempotencyKey }"
     }
     ```
   - **Outputs**: map `body.issueId` → `issueId` (string)
6. Click **Test** to verify the connection.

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

- **Simulation tested**: API integration verified against the Relay staging API.
- **Tulip workspace validation**: Not yet performed in an actual Tulip environment.
- **JSON import**: Tulip does NOT support connector import from JSON. The included `relay-connector.json` is a configuration reference document only.
- **Manufacturer approval**: Not required — Tulip supports custom HTTP connectors natively.
