'use strict'

const ApiResponse = {
  success(data) {
    return { success: true, data }
  },

  error(message, details) {
    const body = { success: false, error: message }
    if (details !== undefined) body.details = details
    return body
  },
}

module.exports = { ApiResponse }
