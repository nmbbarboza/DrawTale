'use strict'

const { getPrisma } = require('../lib/prisma')
const { ApiResponse } = require('../utils/ApiResponse')
const { parseBigIntParam } = require('./assertOwnership')

/**
 * Verifies the authenticated user is a member of the community.
 * Required before posting or commenting.
 */
function assertCommunityMember() {
  return async (req, res, next) => {
    const prisma = getPrisma()
    const communityId = parseBigIntParam(
      req.params.communityId ?? req.params.id,
    )
    const userId = req.user?.id

    if (communityId == null || !userId) {
      return res
        .status(400)
        .json(ApiResponse.error('Bad request', 400))
    }

    const membership = await prisma.communityMember.findFirst({
      where: { communityId, userId },
      select: { role: true },
    })

    if (!membership) {
      return res.status(403).json({
        success: false,
        error: 'Tens de ser membro desta comunidade para interagir.',
      })
    }

    req.communityId = communityId
    req.memberRole = membership.role
    next()
  }
}

/**
 * Verifies the user owns the post (for edit/delete).
 */
function assertPostOwner() {
  return async (req, res, next) => {
    const prisma = getPrisma()
    const postId = parseBigIntParam(req.params.postId)
    const userId = req.user?.id

    if (postId == null || !userId) {
      return res
        .status(400)
        .json(ApiResponse.error('Bad request', 400))
    }

    const post = await prisma.communityPost.findFirst({
      where: { id: postId, authorId: userId },
      select: { id: true, communityId: true },
    })

    if (!post) {
      return res
        .status(404)
        .json(ApiResponse.error('Not found', 404))
    }

    req.postId = postId
    req.communityId = post.communityId
    next()
  }
}

/**
 * Verifies the user owns the comment (for edit/delete).
 */
function assertCommentOwner() {
  return async (req, res, next) => {
    const prisma = getPrisma()
    const commentId = parseBigIntParam(req.params.commentId)
    const userId = req.user?.id

    if (commentId == null || !userId) {
      return res
        .status(400)
        .json(ApiResponse.error('Bad request', 400))
    }

    const comment = await prisma.postComment.findFirst({
      where: { id: commentId, authorId: userId },
      select: { id: true },
    })

    if (!comment) {
      return res
        .status(404)
        .json(ApiResponse.error('Not found', 404))
    }

    req.commentId = commentId
    next()
  }
}

module.exports = {
  assertCommunityMember,
  assertPostOwner,
  assertCommentOwner,
}
