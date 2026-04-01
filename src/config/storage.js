'use strict'

const path = require('path')
const fs = require('fs')

const UPLOADS_ROOT = path.join(__dirname, '../../uploads')
const FOLDERS = {
  originals: path.join(UPLOADS_ROOT, 'originals'),
  thumbnails: path.join(UPLOADS_ROOT, 'thumbnails'),
  watermarked: path.join(UPLOADS_ROOT, 'watermarked'),
}

// Create folders if they don't exist
Object.values(FOLDERS).forEach((dir) => {
  fs.mkdirSync(dir, { recursive: true })
})

const BASE_URL =
  process.env.BASE_URL ||
  `http://localhost:${process.env.PORT || 3000}`

function getPublicUrl(folder, filename) {
  return `${BASE_URL}/uploads/${folder}/${filename}`
}

module.exports = { UPLOADS_ROOT, FOLDERS, BASE_URL, getPublicUrl }
