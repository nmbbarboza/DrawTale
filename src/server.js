'use strict'

require('dotenv').config()

const http = require('http')
const os = require('os')
const app = require('./app')

const port = Number(process.env.PORT) || 3000
const host = process.env.HOST || '0.0.0.0'

function listLanAddresses() {
  const addrs = []
  for (const iface of Object.values(os.networkInterfaces())) {
    if (!iface) continue
    for (const cfg of iface) {
      if (cfg.family === 'IPv4' && !cfg.internal) addrs.push(cfg.address)
    }
  }
  return addrs
}

http.createServer(app).listen(port, host, () => {
  console.log(`Listening on http://localhost:${port}`)
  const lan = listLanAddresses()
  if (lan.length) {
    console.log('LAN (use EXPO_PUBLIC_API_URL on phone):')
    for (const ip of lan) console.log(`  http://${ip}:${port}`)
  }
})
