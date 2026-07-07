'use strict'

/**
 * @param {number} a
 * @param {number} b
 */
function orderedUserPair(a, b) {
  if (a === b) throw new Error('orderedUserPair: same user')
  return a < b ? { userAId: a, userBId: b } : { userAId: b, userBId: a }
}

/**
 * @param {import('@prisma/client').PrismaClient} prisma
 * @param {number} userId
 * @param {number} otherId
 */
async function areFriends(prisma, userId, otherId) {
  const { userAId, userBId } = orderedUserPair(userId, otherId)
  const row = await prisma.friendship.findUnique({
    where: { userAId_userBId: { userAId, userBId } },
    select: { id: true },
  })
  return Boolean(row)
}

/**
 * @param {import('@prisma/client').PrismaClient} prisma
 * @param {number} userId
 * @param {number} otherId
 * @returns {Promise<'friends' | 'pending_out' | 'pending_in' | null>}
 */
async function getFriendRelation(prisma, userId, otherId) {
  if (await areFriends(prisma, userId, otherId)) return 'friends'

  const outgoing = await prisma.friendRequest.findFirst({
    where: { senderId: userId, receiverId: otherId, status: 'pending' },
    select: { id: true },
  })
  if (outgoing) return 'pending_out'

  const incoming = await prisma.friendRequest.findFirst({
    where: { senderId: otherId, receiverId: userId, status: 'pending' },
    select: { id: true },
  })
  if (incoming) return 'pending_in'

  return null
}

/**
 * Garante follow mútuo (seguidor + seguido).
 * @param {import('@prisma/client').PrismaClient} prisma
 * @param {number} a
 * @param {number} b
 */
async function ensureMutualFollow(prisma, a, b) {
  const pairs = [
    { followerId: a, followingId: b },
    { followerId: b, followingId: a },
  ]
  for (const p of pairs) {
    await prisma.userFollow.upsert({
      where: {
        followerId_followingId: {
          followerId: p.followerId,
          followingId: p.followingId,
        },
      },
      create: p,
      update: {},
    })
  }
}

/**
 * @param {import('@prisma/client').PrismaClient} prisma
 * @param {number} userId
 */
async function listFriendIds(prisma, userId) {
  const rows = await prisma.friendship.findMany({
    where: {
      OR: [{ userAId: userId }, { userBId: userId }],
    },
    select: { userAId: true, userBId: true },
  })
  return rows.map((r) => (r.userAId === userId ? r.userBId : r.userAId))
}

module.exports = {
  orderedUserPair,
  areFriends,
  getFriendRelation,
  ensureMutualFollow,
  listFriendIds,
}
