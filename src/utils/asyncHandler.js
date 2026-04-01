'use strict'

/**
 * @param {(req: import('express').Request, res: import('express').Response) => Promise<void> | void} fn
 */
function asyncHandler(fn) {
  return function asyncHandlerWrapped(req, res, next) {
    Promise.resolve(fn(req, res, next)).catch(next)
  }
}

module.exports = { asyncHandler }
