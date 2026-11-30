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

    const fetchStatus = () => {
      node.status({ fill: "yellow", shape: "dot", text: "polling" })

      const axios = require("axios")
      const headers = {
        Authorization: `Bearer ${node.relayConfig.deviceToken}`,
        "Content-Type": "application/json",
        "User-Agent": "node-red-contrib-relay/1.0.0",
      }
      const body = {
        integrationPackage: "NODE_RED",
        softwareVersion: require("../../package.json").version,
      }

      axios
        .post(`${node.relayConfig.apiUrl}/api/ext/v1/heartbeat`, body, {
          headers,
          timeout: 10000,
        })
        .then((res) => {
          const data = res.data
          const updateText = data.updateAvailable
            ? ` (update: ${data.latestVersion})`
            : ""
          node.status({
            fill: "green",
            shape: "dot",
            text: `online${updateText}`,
          })
          node.send({
            payload: data,
            topic: "relay/status",
          })
        })
        .catch((err) => {
          const status = err.response?.status
          const isOffline = !err.response
          if (status === 401 || status === 403) {
            node.status({ fill: "red", shape: "ring", text: `auth error (${status})` })
            node.error(`Relay auth error: ${err.message}`)
          } else if (isOffline) {
            node.status({ fill: "red", shape: "ring", text: "offline" })
          } else {
            node.status({ fill: "yellow", shape: "ring", text: `error (${status ?? "?"})` })
          }
          node.send([
            null,
            {
              payload: {
                ok: false,
                online: false,
                error: err.message,
                status,
                polledAt: new Date().toISOString(),
              },
              topic: "relay/status/error",
            },
          ])
        })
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
