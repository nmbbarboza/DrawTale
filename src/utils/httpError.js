'use strict'

function httpError(message, statusCode = 400) {
  const err = new Error(message)
  err.statusCode = statusCode
  return err
}

module.exports = { httpError }
