const axios = require("axios")

module.exports = function (RED) {
  function RelayConfigNode(n) {
    RED.nodes.createNode(this, n)
    this.name = n.name
    this.apiUrl = n.apiUrl || "https://app.getrelay.software"
    this.deviceToken = this.credentials.deviceToken || ""

    this.makeRequest = async (path, body, idempotencyKey) => {
      const headers = {
        Authorization: `Bearer ${this.deviceToken}`,
        "Content-Type": "application/json",
        "User-Agent": "node-red-contrib-relay/1.0.0",
      }
      if (idempotencyKey) {
        headers["Idempotency-Key"] = idempotencyKey
      }
      return axios.post(`${this.apiUrl}${path}`, body, { headers, timeout: 10000 })
    }
  }

  RED.nodes.registerType("relay-config", RelayConfigNode, {
    credentials: {
      deviceToken: { type: "password" },
    },
  })
}
