'use strict'

const path = require('node:path')
const fs = require('node:fs')
const fsp = require('node:fs/promises')

const { BlobServiceClient } = require('@azure/storage-blob')
const sharp = require('sharp')
const { v4: uuid } = require('uuid')

const CONN_STR = process.env.AZURE_STORAGE_CONNECTION_STRING
const CONTAINER = process.env.AZURE_STORAGE_CONTAINER || 'assets'

const isAzureConfigured = !!(
  CONN_STR &&
  CONN_STR.includes('AccountName=') &&
  CONN_STR.includes('AccountKey=')
)

if (isAzureConfigured) {
  console.log('[BlobService] Azure Blob Storage configured ✓')
  console.log('[BlobService] Container:', CONTAINER)
} else {
  console.warn(
    '[BlobService] Azure NOT configured — using local storage fallback',
  )
}

async function getContainerClient() {
  const blobServiceClient = BlobServiceClient.fromConnectionString(CONN_STR)
  const containerClient = blobServiceClient.getContainerClient(CONTAINER)

  const exists = await containerClient.exists()
  if (!exists) {
    await containerClient.create({ access: 'blob' })
    console.log('[BlobService] Container created:', CONTAINER)
  }

  return containerClient
}

/**
 * Upload a Buffer to Azure Blob or local fallback.
 * @param {Buffer} buffer
 * @param {{
 *  originalName?: string
 *  mimeType?: string
 *  folder?: string
 *  userId?: string | number | null
 * }} [options]
 */
async function uploadBuffer(buffer, options = {}) {
  const {
    originalName = 'file.bin',
    mimeType = 'application/octet-stream',
    folder = 'uploads',
    userId = 'anonymous',
  } = options

  if (!isAzureConfigured) {
    return uploadBufferLocal(buffer, options)
  }

  const ext = path.extname(originalName) || '.bin'
  const blobName = `${folder}/${userId}/${uuid()}${ext}`

  try {
    const containerClient = await getContainerClient()
    const blockBlobClient = containerClient.getBlockBlobClient(blobName)

    await blockBlobClient.uploadData(buffer, {
      blobHTTPHeaders: {
        blobContentType: mimeType,
        blobCacheControl: 'public, max-age=31536000',
      },
    })

    console.log(
      '[BlobService] Uploaded:',
      blobName,
      '(',
      buffer.length,
      'bytes)',
    )

    return {
      url: blockBlobClient.url,
      blobName,
      size: buffer.length,
    }
  } catch (err) {
    console.error('[BlobService] Upload failed:', err.message)
    console.error('[BlobService] Falling back to local storage')
    return uploadBufferLocal(buffer, options)
  }
}

/**
 * Resize then upload as JPEG thumbnail.
 * @param {Buffer} buffer
 * @param {{ originalName?: string, folder?: string, userId?: string | number | null }} [options]
 */
async function uploadThumbnail(buffer, options = {}) {
  let thumbBuffer
  try {
    thumbBuffer = await sharp(buffer)
      .resize(400, 600, { fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 80 })
      .toBuffer()
  } catch {
    thumbBuffer = buffer
  }

  return uploadBuffer(thumbBuffer, {
    ...options,
    folder: 'thumbnails',
    mimeType: 'image/jpeg',
    originalName:
      options.originalName?.replace(/\.[^.]+$/, '.jpg') || 'thumb.jpg',
  })
}

function uploadBufferLocal(buffer, options = {}) {
  const {
    originalName = 'file.bin',
    mimeType = 'application/octet-stream',
    folder = 'uploads',
  } = options

  const uploadsDir = path.join(__dirname, '../../uploads', folder)
  fs.mkdirSync(uploadsDir, { recursive: true })

  const ext = path.extname(originalName) || '.bin'
  const filename = `${uuid()}${ext}`
  const filePath = path.join(uploadsDir, filename)

  fs.writeFileSync(filePath, buffer)

  const port = process.env.PORT || 3000
  const baseUrl =
    process.env.PUBLIC_BASE_URL ||
    process.env.BASE_URL ||
    `http://localhost:${port}`
  const relativeUrl = `/uploads/${folder}/${filename}`
  const url = `${String(baseUrl).replace(/\/$/, '')}${relativeUrl}`

  console.log('[BlobService] Saved locally:', url)
  return { url: relativeUrl, publicUrl: url, blobName: `${folder}/${filename}`, size: buffer.length }
}

/**
 * Upload from a local file path.
 * @param {string} filePath
 * @param {{ originalName?: string, mimeType?: string, folder?: string, userId?: string | number | null }} [options]
 */
async function uploadFile(filePath, options = {}) {
  const buffer = await fsp.readFile(filePath)
  return uploadBuffer(buffer, {
    ...options,
    originalName: options.originalName || path.basename(filePath),
  })
}

async function deleteBlob(blobName) {
  if (!isAzureConfigured || !blobName) return
  try {
    const containerClient = await getContainerClient()
    await containerClient.getBlockBlobClient(blobName).deleteIfExists()
    console.log('[BlobService] Deleted:', blobName)
  } catch (err) {
    console.error('[BlobService] Delete failed:', err.message)
  }
}

module.exports = {
  uploadBuffer,
  uploadFile,
  uploadThumbnail,
  deleteBlob,
  isAzureConfigured,
}
