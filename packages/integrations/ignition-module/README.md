# Relay — Inductive Automation Ignition Module

Relay industrial reporting module for Ignition Gateway. Adds `system.relay` scripting functions so tag change scripts, timer scripts and alarm pipelines can report issues to Relay Cloud in one line.

## Requirements

- **Ignition** 8.1.0 or later
- Relay account with External Device API access
- A device token (Settings → External Devices in Relay admin panel)

## Installation

> **Manufacturer approval status**: This module has NOT yet been signed by Inductive Automation's Module Signing Service. Installing an unsigned module requires enabling unsigned module loading in the Ignition Gateway settings (Config → System → Gateway Settings → Allow Unsigned Modules). For production use, the module must be submitted for signing via the [Ignition SDK signing process](https://docs.inductiveautomation.com/docs/8.1/module-development-guide/signing).

1. Download `relay-ignition-module-{version}.modl` from the [Relay Downloads](https://app.getrelay.software/settings/integrations) page.
2. In Ignition Gateway, go to **Config → Modules**.
3. Click **Install or Upgrade a Module**.
4. Upload the `.modl` file.
5. After installation, go to **Config → Relay** to set your device token and API URL.

## Usage

In any Ignition script (Script Console, tag change, timer, alarm pipeline):

```python
# Report an equipment breakdown
issueId = system.relay.report(
    title="Conveyor belt fault — Line 3",
    category="EQUIPMENT_BREAKDOWN",
    priority="HIGH",
    stationId="Line3-Conv1"
)
logger.info("Reported to Relay: " + issueId)
```

```python
# In a tag change event script
def valueChanged(tag, tagPath, previousValue, currentValue, initialChange, missedEvents):
    if currentChange.value == True and not initialChange:
        system.relay.report(
            title="Fault on " + tagPath,
            category="EQUIPMENT_BREAKDOWN",
            stationId=tagPath.split("/")[-2]  # e.g. "Line3"
        )
```

```python
# Check connection health
if system.relay.isConnected():
    logger.info("Relay connection OK")
else:
    logger.warn("Relay unreachable — check device token and network")
```

## Available Categories

`EQUIPMENT_BREAKDOWN` · `MAINTENANCE` · `SAFETY` · `SUPPLY_SHORTAGE` · `INJURY` · `GENERAL` · `FACILITY` · `VEHICLE` · `EMPLOYEE` · `CUSTOMER_COMPLAINT`

## Available Priorities

`LOW` · `MEDIUM` · `HIGH` · `CRITICAL`

## Building from Source

Requires JDK 11+ and Maven 3.8+. The Ignition SDK is downloaded from Inductive Automation's Nexus repository (requires accepting their developer license).

```bash
cd packages/integrations/ignition-module
mvn package
# Output: target/relay-ignition-module-1.0.0.modl
```

> **Note:** `mvn package` requires network access to `nexus.inductiveautomation.com`. The `.modl` file is a renamed ZIP containing the JAR and `module.xml`. Run `mvn clean package -DskipTests` for a faster build during development.

## Validation Status

- **Simulation tested**: Yes — Java compilation and API integration logic verified.
- **Physical hardware validation pending**: Module has not been installed in a running Ignition 8.1 Gateway. The `module.xml` structure and `AbstractGatewayModuleHook` API are based on the publicly available Ignition SDK documentation.
- **Manufacturer approval required**: Unsigned module installation requires explicit Gateway configuration change. Signed distribution requires submission to Inductive Automation.
