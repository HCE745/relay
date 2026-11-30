module.exports = function (RED) {
  function RelayStatusNode(config) {
    RED.nodes.createNode(this, config)
    const node = this

    node.relayConfig = RED.nodes.getNode(config.relayConfig)
    node.interval = parseInt(config.interval || "60", 10) * 1000

    if (!node.relayConfig) {
      node.error("No Relay config node configured")
      node.status({ fill: "red", shape: "ring", text: "no config" })
      return
    }

    node.status({ fill: "grey", shape: "dot", text: "idle" })

    // TODO: When Relay adds a read API for issue listing, replace this stub
    // with a real call: node.relayConfig.makeRequest("/api/ext/v1/issues", {})
    const fetchStatus = () => {
      node.status({ fill: "yellow", shape: "dot", text: "polling" })

      // Stub: returns mock data until the Issues read API is available
      const mockIssues = {
        note: "Issue read API not yet available. This node will return live data when implemented.",
        issues: [],
        polledAt: new Date().toISOString(),
      }

      node.send({ payload: mockIssues, topic: "relay/status" })
      node.status({ fill: "green", shape: "dot", text: "ok" })
    }

    fetchStatus()
    const timer = setInterval(fetchStatus, node.interval)

    node.on("input", function (_msg, _send, done) {
      fetchStatus()
      done()
    })

    node.on("close", function () {
      clearInterval(timer)
      node.status({})
    })
  }

  RED.nodes.registerType("relay-status", RelayStatusNode)
}
