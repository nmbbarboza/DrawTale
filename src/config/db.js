'use strict'

// Re-export getPrisma from lib/prisma.js for backwards compatibility
// Some controllers import from config/db.js, others from lib/prisma.js
const { getPrisma } = require('../lib/prisma')
module.exports = { getPrisma }
