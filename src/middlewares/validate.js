'use strict'

const { ApiResponse } = require('../utils/ApiResponse')

/**
 * Zod validation middleware factory.
 * @param {import('zod').ZodTypeAny} schema
 * @param {'body' | 'query' | 'params'} [source='body']
 */
function validate(schema, source = 'body') {
  return (req, res, next) => {
    const result = schema.safeParse(req[source])
    if (!result.success) {
      return res.status(422).json({
        success: false,
        errors: result.error.errors.map((e) => ({
          field: e.path.join('.'),
          message: e.message,
        })),
      })
    }
    req.validated = result.data
    next()
  }
}

module.exports = { validate }
