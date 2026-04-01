'use strict'

require('dotenv').config()

const http = require('http')
const app = require('./app')

const port = Number(process.env.PORT) || 3000

http.createServer(app).listen(port, () => {
  console.log(`Listening on http://localhost:${port}`)
})
