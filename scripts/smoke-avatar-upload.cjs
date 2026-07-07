'use strict'
/**
 * Smoke: login + POST /api/assets/upload (tiny PNG avatar).
 * Run: node scripts/smoke-avatar-upload.cjs
 */
require('dotenv').config()
const fs = require('fs')
const path = require('path')
const http = require('http')

const BASE = `http://127.0.0.1:${process.env.PORT || 3000}`
const EMAIL = process.env.TEST_EMAIL || 'test@drawtale.local'
const PASSWORD = process.env.TEST_PASSWORD || 'Test123456'

function request(method, urlPath, { token, body, form } = {}) {
  return new Promise((resolve, reject) => {
    const url = new URL(urlPath, BASE)
    const headers = {}
    if (token) headers.Authorization = `Bearer ${token}`
    let payload = null
    if (form) {
      const boundary = `----drawtale${Date.now()}`
      headers['Content-Type'] = `multipart/form-data; boundary=${boundary}`
      const parts = []
      for (const [key, value] of Object.entries(form.fields || {})) {
        parts.push(
          `--${boundary}\r\nContent-Disposition: form-data; name="${key}"\r\n\r\n${value}\r\n`,
        )
      }
      const file = form.file
      parts.push(
        `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${file.name}"\r\nContent-Type: ${file.type}\r\n\r\n`,
      )
      const tail = Buffer.from(`\r\n--${boundary}--\r\n`)
      payload = Buffer.concat([
        Buffer.from(parts.join('')),
        file.buffer,
        tail,
      ])
      headers['Content-Length'] = String(payload.length)
    } else if (body != null) {
      payload = Buffer.from(JSON.stringify(body))
      headers['Content-Type'] = 'application/json'
      headers['Content-Length'] = String(payload.length)
    }
    const req = http.request(
      {
        hostname: url.hostname,
        port: url.port,
        path: url.pathname + url.search,
        method,
        headers,
      },
      (res) => {
        const chunks = []
        res.on('data', (c) => chunks.push(c))
        res.on('end', () => {
          const raw = Buffer.concat(chunks).toString('utf8')
          let json = null
          try {
            json = JSON.parse(raw)
          } catch {
            json = { raw }
          }
          resolve({ status: res.statusCode, json })
        })
      },
    )
    req.on('error', reject)
    if (payload) req.write(payload)
    req.end()
  })
}

async function main() {
  console.log('Login…')
  const login = await request('POST', '/api/auth/login', {
    body: { email: EMAIL, password: PASSWORD },
  })
  if (login.status !== 200 || !login.json?.data?.accessToken) {
    console.error('Login failed:', login.status, login.json)
    process.exit(1)
  }
  const token = login.json.data.accessToken
  console.log('Login OK')

  const pngPath = path.join(__dirname, '../uploads/smoke-avatar.png')
  fs.mkdirSync(path.dirname(pngPath), { recursive: true })
  if (!fs.existsSync(pngPath)) {
    const sharp = require('sharp')
    await sharp({
      create: { width: 64, height: 64, channels: 3, background: { r: 233, g: 69, b: 96 } },
    })
      .png()
      .toFile(pngPath)
  }
  const buffer = fs.readFileSync(pngPath)

  console.log('Upload avatar…')
  const upload = await request('POST', '/api/assets/upload', {
    token,
    form: {
      fields: { assetType: 'AVATAR' },
      file: { name: 'avatar.png', type: 'image/png', buffer },
    },
  })
  console.log('Upload status:', upload.status)
  console.log('Upload body:', JSON.stringify(upload.json, null, 2))

  const assetUrl =
    upload.json?.data?.asset?.originalUrl ?? upload.json?.data?.asset?.thumbnailUrl
  if (upload.status !== 200 && upload.status !== 201) {
    process.exit(1)
  }
  if (!assetUrl) {
    console.error('No asset URL in response')
    process.exit(1)
  }

  console.log('PATCH profile avatarUrl…')
  const stored =
    assetUrl.startsWith('http') || assetUrl.startsWith('/uploads/')
      ? assetUrl
      : null
  if (!stored) {
    console.error('Unexpected asset URL shape:', assetUrl)
    process.exit(1)
  }
  const patch = await request('PATCH', '/api/users/me', {
    token,
    body: { avatarUrl: stored.slice(0, 255) },
  })
  console.log('Patch status:', patch.status)
  if (patch.status !== 200) {
    console.error(patch.json)
    process.exit(1)
  }
  console.log('Avatar flow OK:', patch.json?.data?.user?.avatarUrl ?? stored)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
