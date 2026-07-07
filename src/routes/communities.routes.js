'use strict'

const express = require('express')
const router = express.Router()
const {
  authMiddleware,
  optionalAuthMiddleware,
} = require('../middlewares/auth.middleware')
const { validate } = require('../middlewares/validate')
const {
  assertCommunityMember,
  assertPostOwner,
  assertCommentOwner,
} = require('../middlewares/assertCommunityMember')
const { followRateLimit } = require('../middlewares/rateLimits')
const {
  CreatePostSchema,
  UpdatePostSchema,
  CreateCommentSchema,
  UpdateCommentSchema,
} = require('../schemas/community.schema')
const communitiesController = require('../controllers/communities.controller')
const forumController = require('../controllers/communityForum.controller')

// ── User-created communities (legacy) ─────────────────────
router.get('/mine', authMiddleware, communitiesController.getMyCommunities)
router.post('/', authMiddleware, communitiesController.createCommunity)
router.delete('/:id', authMiddleware, communitiesController.deleteCommunity)

// ── Genre communities — list / detail ─────────────────────
router.get('/', optionalAuthMiddleware, forumController.listCommunities)
router.get('/:communityId', optionalAuthMiddleware, forumController.getCommunity)

// ── Membership ────────────────────────────────────────────
router.post('/:communityId/join', authMiddleware, forumController.joinCommunityForum)
router.post('/:communityId/leave', authMiddleware, forumController.leaveCommunityForum)
router.get('/:communityId/members', optionalAuthMiddleware, forumController.listMembers)

// ── Posts ─────────────────────────────────────────────────
router.get('/:communityId/posts', optionalAuthMiddleware, forumController.listPosts)
router.post(
  '/:communityId/posts',
  authMiddleware,
  assertCommunityMember(),
  validate(CreatePostSchema),
  forumController.createPost,
)
router.get(
  '/:communityId/posts/:postId',
  optionalAuthMiddleware,
  forumController.getPost,
)
router.put(
  '/:communityId/posts/:postId',
  authMiddleware,
  assertPostOwner(),
  validate(UpdatePostSchema),
  forumController.updatePost,
)
router.delete(
  '/:communityId/posts/:postId',
  authMiddleware,
  assertPostOwner(),
  forumController.deletePost,
)
router.post(
  '/:communityId/posts/:postId/like',
  authMiddleware,
  followRateLimit,
  forumController.togglePostLike,
)

// ── Comments ──────────────────────────────────────────────
router.get(
  '/:communityId/posts/:postId/comments',
  optionalAuthMiddleware,
  forumController.listComments,
)
router.post(
  '/:communityId/posts/:postId/comments',
  authMiddleware,
  assertCommunityMember(),
  validate(CreateCommentSchema),
  forumController.createComment,
)
router.put(
  '/:communityId/posts/:postId/comments/:commentId',
  authMiddleware,
  assertCommentOwner(),
  validate(UpdateCommentSchema),
  forumController.updateComment,
)
router.delete(
  '/:communityId/posts/:postId/comments/:commentId',
  authMiddleware,
  assertCommentOwner(),
  forumController.deleteComment,
)
router.post(
  '/:communityId/posts/:postId/comments/:commentId/like',
  authMiddleware,
  followRateLimit,
  forumController.toggleCommentLike,
)

module.exports = router
