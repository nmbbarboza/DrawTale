'use strict'

const multer = require('multer')
const { ApiResponse } = require('../utils/ApiResponse')

function errorHandler(err, req, res, next) {
  const isDev = process.env.NODE_ENV === 'development'
  console.error('[ERROR]', err.message)
  if (isDev) {
    console.error(err.stack)
  }

  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json(ApiResponse.error('Ficheiro demasiado grande'))
    }
    return res.status(400).json(ApiResponse.error(err.message || 'Upload inválido'))
  }

  if (err.message === 'Only image files are allowed' || err.statusCode === 400) {
    return res.status(400).json(ApiResponse.error(err.message || 'Upload inválido'))
  }

  if (err.code === 'P2002') {
    return res.status(409).json(
      ApiResponse.error(
        'Registo duplicado: ' + (err.meta?.target?.join(', ') || ''),
      ),
    )
  }
  if (err.code === 'P2025') {
    return res.status(404).json(ApiResponse.error('Registo não encontrado'))
  }
  if (err.code === 'P2021' || err.code === 'P2022') {
    return res
      .status(500)
      .json(
        ApiResponse.error(
          'Database schema out of date. Run migrations/schema sync and restart backend.',
        ),
      )
  }

  if (err.name === 'TokenExpiredError') {
    return res.status(401).json(ApiResponse.error('Token expirado'))
  }
  if (err.name === 'JsonWebTokenError') {
    return res.status(401).json(ApiResponse.error('Token inválido'))
  }

  const status = err.status || err.statusCode || 500
  const message = isDev
    ? err.message || 'Erro interno do servidor'
    : status >= 500
      ? 'Internal server error'
      : err.message || 'Erro interno do servidor'

  return res.status(status).json(ApiResponse.error(message))
}

module.exports = { errorHandler }
