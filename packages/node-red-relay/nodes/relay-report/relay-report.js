const crypto = require("crypto")

module.exports = function (RED) {
  const VALID_CATEGORIES = [
    "EQUIPMENT_BREAKDOWN", "MAINTENANCE", "SAFETY", "SUPPLY_SHORTAGE",
    "CUSTOMER_COMPLAINT", "GENERAL", "FACILITY", "VEHICLE", "EMPLOYEE", "INJURY",
  ]
  const VALID_PRIORITIES = ["LOW", "MEDIUM", "HIGH", "CRITICAL"]

  function RelayReportNode(config) {
    RED.nodes.createNode(this, config)
    const node = this

    node.relayConfig = RED.nodes.getNode(config.relayConfig)
    node.defaultCategory = config.category || "GENERAL"
    node.defaultPriority = config.priority || "MEDIUM"
    node.defaultTitle = config.title || ""

    if (!node.relayConfig) {
      node.error("No Relay config node configured")
      node.status({ fill: "red", shape: "ring", text: "no config" })
      return
    }

    node.status({ fill: "grey", shape: "dot", text: "idle" })

    node.on("input", function (msg, send, done) {
      // Resolve payload — accept flat or nested
      const p = msg.payload || {}
      const title = p.title || (typeof msg.topic === "string" ? msg.topic : "") || node.defaultTitle

      if (!title) {
        node.error("relay-report: msg.payload.title or msg.topic is required", msg)
        node.status({ fill: "red", shape: "ring", text: "missing title" })
        done()
        return
      }

      const category = p.category || node.defaultCategory
      const priority = p.priority || node.defaultPriority
      const description = p.description || undefined
      const locationId = p.locationId || undefined
      const departmentId = p.departmentId || undefined
      const stationId = p.stationId || undefined
      const idempotencyKey = p.idempotencyKey || msg._msgid || crypto.randomUUID()

      if (!VALID_CATEGORIES.includes(category)) {
        node.warn(`Invalid category '${category}', using GENERAL`)
      }
      if (!VALID_PRIORITIES.includes(priority)) {
        node.warn(`Invalid priority '${priority}', using MEDIUM`)
      }

      node.status({ fill: "yellow", shape: "dot", text: "sending" })

      const body = {
        title,
        ...(description && { description }),
        category: VALID_CATEGORIES.includes(category) ? category : "GENERAL",
        priority: VALID_PRIORITIES.includes(priority) ? priority : "MEDIUM",
        ...(locationId && { locationId }),
        ...(departmentId && { departmentId }),
        ...(stationId && { stationId }),
      }

      node.relayConfig.makeRequest("/api/ext/v1/report", body, idempotencyKey)
        .then((res) => {
          const result = res.data
          msg.payload = { ok: true, issueId: result.issueId, duplicate: result.duplicate || false }
          delete msg.error
          send(msg)
          node.status({ fill: "green", shape: "dot", text: result.duplicate ? "duplicate" : `issue ${result.issueId?.slice(-6)}` })
          done()
        })
        .catch((err) => {
          const statusCode = err.response?.status
          const errMsg = err.response?.data?.error || err.message
          msg.error = { statusCode, message: errMsg }
          msg.payload = { ok: false, error: errMsg }
          send([null, msg])
          node.status({ fill: "red", shape: "ring", text: `error ${statusCode || ""}` })
          done(err)
        })
    })

    node.on("close", function () {
      node.status({})
    })
  }

  RED.nodes.registerType("relay-report", RelayReportNode)
}
