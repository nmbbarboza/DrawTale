'use strict'

const { httpError } = require('./httpError')

/**
 * @param {import('@prisma/client').PrismaClient} prisma
 * @param {number} authorId
 * @param {string} title
 * @param {bigint | null} [excludeNovelId]
 */
async function assertUniqueTitleForAuthor(prisma, authorId, title, excludeNovelId = null) {
  const other = await prisma.visualNovel.findFirst({
    where: {
      authorId,
      title,
      ...(excludeNovelId != null ? { id: { not: excludeNovelId } } : {}),
    },
    select: { id: true },
  })
  if (other) {
    throw httpError('Já existe um projeto com este título', 409)
  }
}

module.exports = { assertUniqueTitleForAuthor }
