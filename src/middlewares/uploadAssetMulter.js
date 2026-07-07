'use strict'

const multer = require('multer')

const storage = multer.memoryStorage()

const uploadAsset = multer({
  storage,
  limits: { fileSize: 30 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (!file.mimetype || !file.mimetype.startsWith('image/')) {
      const err = new Error('Only image files are allowed')
      err.statusCode = 400
      return cb(err)
    }
    cb(null, true)
  },
}).single('file')

module.exports = { uploadAsset }
