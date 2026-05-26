'use strict'

/**
 * @param {import('@prisma/client').PrismaClient} prisma
 * @param {{
 *   userId: number,
 *   type: string,
 *   message: string,
 *   title?: string | null,
 *   novelId?: bigint | null,
 *   actorId?: number | null,
 *   communityId?: bigint | null,
 *   referenceId?: string | null,
 * }} payload
 */
async function createNotification(prisma, payload) {
  const {
    userId,
    type,
    message,
    title = null,
    novelId = null,
    actorId = null,
    communityId = null,
    referenceId = null,
  } = payload

  if (!userId) return null
  if (actorId != null && actorId === userId) return null

  const data = {
    userId,
    type: String(type).slice(0, 30),
    message: String(message).slice(0, 500),
    title: title ? String(title).slice(0, 200) : null,
    novelId: novelId ?? undefined,
    actorId: actorId ?? undefined,
    communityId: communityId ?? undefined,
    referenceId: referenceId ? String(referenceId).slice(0, 80) : null,
  }

  try {
    if (data.referenceId) {
      const existing = await prisma.notification.findFirst({
        where: { userId, referenceId: data.referenceId },
      })
      if (existing) return existing
    }
    return await prisma.notification.create({ data })
  } catch (err) {
    if (err && typeof err === 'object' && err.code === 'P2002') return null
    throw err
  }
}

/**
 * @param {import('@prisma/client').Prisma.Notification} row
 */
function serializeNotification(row) {
  return {
    id: row.id.toString(),
    type: row.type,
    title: row.title,
    message: row.message,
    novelId: row.novelId != null ? row.novelId.toString() : null,
    actorId: row.actorId ?? null,
    communityId: row.communityId != null ? row.communityId.toString() : null,
    readAt: row.readAt,
    createdAt: row.createdAt,
    actor: row.actor
      ? {
          id: row.actor.id,
          username: row.actor.username,
          avatarUrl: row.actor.avatarUrl ?? null,
        }
      : null,
    novelTitle: row.novel?.title ?? null,
  }
}

module.exports = {
  createNotification,
  serializeNotification,
}
