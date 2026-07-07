'use strict'

const express = require('express')
const router = express.Router()
const { authMiddleware } = require('../middlewares/auth.middleware')
const { assertAssetOwnership } = require('../middlewares/assertOwnership')
const assetsController = require('../controllers/assets.controller')
const { uploadBuffer, isAzureConfigured } = require('../services/blob.service')

/** GET /api/assets/test-azure — uploads a tiny blob to verify Azure (auth required) */
router.get('/test-azure', authMiddleware, async (_req, res) => {
  if (!isAzureConfigured) {
    return res.json({
      success: false,
      message: 'Azure not configured — using local fallback',
      configured: false,
    })
  }

  try {
    const testBuffer = Buffer.from(
      `Drawtale Azure test ${new Date().toISOString()}`,
    )
    const result = await uploadBuffer(testBuffer, {
      originalName: 'test.txt',
      mimeType: 'text/plain',
      folder: 'tests',
      userId: 'system',
    })

    return res.json({
      success: true,
      message: 'Azure Blob Storage working!',
      configured: true,
      testUrl: result.url,
      blobName: result.blobName,
    })
  } catch (err) {
    return res.status(500).json({
      success: false,
      message: `Azure connection failed: ${err.message}`,
      configured: true,
    })
  }
})

router.post('/upload', authMiddleware, ...assetsController.uploadAsset)
router.get('/', authMiddleware, assetsController.getAssets)
router.delete(
  '/:id',
  authMiddleware,
  assertAssetOwnership('id'),
  assetsController.deleteAsset,
)

module.exports = router
