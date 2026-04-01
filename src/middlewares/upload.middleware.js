'use strict'

const multer = require('multer')

const storage = multer.memoryStorage()

const upload = multer({
  storage,
  limits: { fileSize: 8 * 1024 * 1024 }, // thumbnails should be small
  fileFilter: (_req, file, cb) => {
    if (!file?.mimetype || typeof file.mimetype !== 'string') {
      const err = new Error('Invalid file mimetype')
      err.statusCode = 400
      return cb(err)
    }
    if (!file.mimetype.startsWith('image/')) {
      const err = new Error('Only image files are allowed')
      err.statusCode = 400
      return cb(err)
    }
    cb(null, true)
  },
})

module.exports = upload

