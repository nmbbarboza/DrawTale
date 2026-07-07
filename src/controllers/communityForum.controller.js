'use strict'

const { getPrisma } = require('../lib/prisma')
const { asyncHandler } = require('../utils/asyncHandler')
const { ApiResponse } = require('../utils/ApiResponse')
const { httpError } = require('../utils/httpError')

const PAGE_SIZE = 20

function parseCommunityId(param) {
  try {
    return BigInt(param)
  } catch {
    throw httpError('ID de comunidade inválido', 400)
  }
}

function parsePostId(param) {
  try {
    return BigInt(param)
  } catch {
    throw httpError('ID de publicação inválido', 400)
  }
}

function parseCommentId(param) {
  try {
    return BigInt(param)
  } catch {
    throw httpError('ID de comentário inválido', 400)
  }
}

function serializeCommunityRow(c, extras = {}) {
  const id = c.id?.toString?.() ?? String(c.id)
  const memberCount = c._count?.members ?? extras.memberCount ?? 0
  const postCount = c._count?.posts ?? extras.postCount ?? 0
  return {
    id,
    slug: c.slug ?? null,
    name: c.name,
    description: c.description ?? null,
    genre: c.genre ?? null,
    coverUrl: c.coverUrl ?? null,
    iconUrl: c.iconUrl ?? c.avatarUrl ?? null,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt ?? null,
    memberCount,
    postCount,
    ...extras,
  }
}

const listCommunities = asyncHandler(async (req, res) => {
  const prisma = getPrisma()
  const genre = req.query.genre?.toString().trim() || undefined
  const search = req.query.q?.toString().trim() || undefined

  const communities = await prisma.community.findMany({
    where: {
      ...(genre ? { genre } : {}),
      ...(search ? { name: { contains: search } } : {}),
    },
    select: {
      id: true,
      slug: true,
      name: true,
      description: true,
      genre: true,
      coverUrl: true,
      iconUrl: true,
      avatarUrl: true,
      createdAt: true,
      updatedAt: true,
      _count: { select: { members: true, posts: true } },
    },
    orderBy: { members: { _count: 'desc' } },
    take: 50,
  })

  if (req.user) {
    const memberships = await prisma.communityMember.findMany({
      where: { userId: req.user.id },
      select: { communityId: true },
    })
    const memberSet = new Set(memberships.map((m) => m.communityId.toString()))
    return res.json(
      ApiResponse.success(
        communities.map((c) =>
          serializeCommunityRow(c, {
            isMember: memberSet.has(c.id.toString()),
          }),
        ),
      ),
    )
  }

  res.json(
    ApiResponse.success(
      communities.map((c) => serializeCommunityRow(c, { isMember: false })),
    ),
  )
})

const getCommunity = asyncHandler(async (req, res) => {
  const prisma = getPrisma()
  const communityId = parseCommunityId(req.params.communityId ?? req.params.id)

  const community = await prisma.community.findUnique({
    where: { id: communityId },
    select: {
      id: true,
      slug: true,
      name: true,
      description: true,
      genre: true,
      coverUrl: true,
      iconUrl: true,
      avatarUrl: true,
      createdAt: true,
      updatedAt: true,
      _count: { select: { members: true, posts: true } },
    },
  })
  if (!community) throw httpError('Comunidade não encontrada', 404)

  let isMember = false
  let role = null
  if (req.user) {
    const m = await prisma.communityMember.findFirst({
      where: { communityId, userId: req.user.id },
      select: { role: true },
    })
    isMember = !!m
    role = m?.role ?? null
  }

  res.json(
    ApiResponse.success(
      serializeCommunityRow(community, { isMember, role }),
    ),
  )
})

const joinCommunityForum = asyncHandler(async (req, res) => {
  const prisma = getPrisma()
  const communityId = parseCommunityId(req.params.communityId ?? req.params.id)
  const userId = req.user.id

  const community = await prisma.community.findUnique({
    where: { id: communityId },
    select: { id: true, isPublic: true },
  })
  if (!community) throw httpError('Comunidade não encontrada', 404)
  if (!community.isPublic) {
    throw httpError('Esta comunidade é privada', 403)
  }

  await prisma.communityMember.upsert({
    where: { communityId_userId: { communityId, userId } },
    create: { communityId, userId, role: 'member' },
    update: {},
  })

  res.json(ApiResponse.success({ isMember: true }))
})

const leaveCommunityForum = asyncHandler(async (req, res) => {
  const prisma = getPrisma()
  const communityId = parseCommunityId(req.params.communityId ?? req.params.id)
  const userId = req.user.id

  const community = await prisma.community.findUnique({
    where: { id: communityId },
    select: { creatorId: true },
  })
  if (!community) throw httpError('Comunidade não encontrada', 404)
  if (community.creatorId === userId) {
    throw httpError(
      'O criador não pode sair da comunidade. Elimina-a em vez disso.',
      400,
    )
  }

  await prisma.communityMember.deleteMany({
    where: { communityId, userId },
  })

  res.json(ApiResponse.success({ isMember: false }))
})

const listMembers = asyncHandler(async (req, res) => {
  const prisma = getPrisma()
  const communityId = parseCommunityId(req.params.communityId ?? req.params.id)

  const members = await prisma.communityMember.findMany({
    where: { communityId },
    select: {
      role: true,
      joinedAt: true,
      user: { select: { id: true, username: true, avatarUrl: true } },
    },
    orderBy: { joinedAt: 'asc' },
    take: 100,
  })

  res.json(ApiResponse.success(members))
})

const listPosts = asyncHandler(async (req, res) => {
  const prisma = getPrisma()
  const communityId = parseCommunityId(req.params.communityId ?? req.params.id)
  const cursor =
    req.query.cursor != null && String(req.query.cursor).trim()
      ? parsePostId(String(req.query.cursor).trim())
      : undefined
  const sort = req.query.sort === 'top' ? 'likeCount' : 'createdAt'

  const posts = await prisma.communityPost.findMany({
    where: { communityId },
    select: {
      id: true,
      title: true,
      body: true,
      imageUrl: true,
      likeCount: true,
      isPinned: true,
      isLocked: true,
      createdAt: true,
      updatedAt: true,
      author: { select: { id: true, username: true, avatarUrl: true } },
      _count: { select: { comments: true } },
    },
    orderBy: [{ isPinned: 'desc' }, { [sort]: 'desc' }],
    take: PAGE_SIZE + 1,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
  })

  const hasMore = posts.length > PAGE_SIZE
  const page = hasMore ? posts.slice(0, PAGE_SIZE) : posts
  const nextCursor = hasMore ? page[page.length - 1].id.toString() : null

  let likedSet = new Set()
  if (req.user && page.length) {
    const likes = await prisma.postLike.findMany({
      where: {
        userId: req.user.id,
        postId: { in: page.map((p) => p.id) },
      },
      select: { postId: true },
    })
    likedSet = new Set(likes.map((l) => l.postId.toString()))
  }

  res.json({
    success: true,
    data: page.map((p) => ({
      ...p,
      id: p.id.toString(),
      isLiked: likedSet.has(p.id.toString()),
      commentCount: p._count.comments,
    })),
    meta: { nextCursor, hasMore },
  })
})

const getPost = asyncHandler(async (req, res) => {
  const prisma = getPrisma()
  const postId = parsePostId(req.params.postId)
  const communityId = parseCommunityId(req.params.communityId ?? req.params.id)

  const post = await prisma.communityPost.findFirst({
    where: { id: postId, communityId },
    select: {
      id: true,
      title: true,
      body: true,
      imageUrl: true,
      likeCount: true,
      isPinned: true,
      isLocked: true,
      createdAt: true,
      updatedAt: true,
      author: { select: { id: true, username: true, avatarUrl: true } },
      _count: { select: { comments: true } },
    },
  })
  if (!post) throw httpError('Publicação não encontrada', 404)

  let isLiked = false
  if (req.user) {
    const like = await prisma.postLike.findFirst({
      where: { postId, userId: req.user.id },
    })
    isLiked = !!like
  }

  res.json(
    ApiResponse.success({
      ...post,
      id: post.id.toString(),
      isLiked,
      commentCount: post._count.comments,
    }),
  )
})

const createPost = asyncHandler(async (req, res) => {
  const prisma = getPrisma()

  const post = await prisma.communityPost.create({
    data: {
      communityId: req.communityId,
      authorId: req.user.id,
      title: req.validated.title,
      body: req.validated.body,
      imageUrl: req.validated.imageUrl ?? null,
    },
    select: {
      id: true,
      title: true,
      body: true,
      imageUrl: true,
      likeCount: true,
      createdAt: true,
      author: { select: { id: true, username: true, avatarUrl: true } },
    },
  })

  res.status(201).json(
    ApiResponse.success({
      ...post,
      id: post.id.toString(),
    }),
  )
})

const updatePost = asyncHandler(async (req, res) => {
  const prisma = getPrisma()

  const post = await prisma.communityPost.update({
    where: { id: req.postId },
    data: {
      ...(req.validated.title !== undefined
        ? { title: req.validated.title }
        : {}),
      ...(req.validated.body !== undefined ? { body: req.validated.body } : {}),
      ...(req.validated.imageUrl !== undefined
        ? { imageUrl: req.validated.imageUrl }
        : {}),
    },
    select: {
      id: true,
      title: true,
      body: true,
      imageUrl: true,
      updatedAt: true,
    },
  })

  res.json(
    ApiResponse.success({
      ...post,
      id: post.id.toString(),
    }),
  )
})

const deletePost = asyncHandler(async (req, res) => {
  const prisma = getPrisma()
  await prisma.communityPost.delete({ where: { id: req.postId } })
  res.json(ApiResponse.success(null))
})

const togglePostLike = asyncHandler(async (req, res) => {
  const prisma = getPrisma()
  const postId = parsePostId(req.params.postId)
  const userId = req.user.id

  const existing = await prisma.postLike.findFirst({
    where: { postId, userId },
  })

  if (existing) {
    await prisma.postLike.delete({ where: { id: existing.id } })
    await prisma.communityPost.update({
      where: { id: postId },
      data: { likeCount: { decrement: 1 } },
    })
    return res.json(ApiResponse.success({ isLiked: false }))
  }

  await prisma.postLike.create({ data: { postId, userId } })
  await prisma.communityPost.update({
    where: { id: postId },
    data: { likeCount: { increment: 1 } },
  })
  res.json(ApiResponse.success({ isLiked: true }))
})

const listComments = asyncHandler(async (req, res) => {
  const prisma = getPrisma()
  const postId = parsePostId(req.params.postId)
  const cursor =
    req.query.cursor != null && String(req.query.cursor).trim()
      ? parseCommentId(String(req.query.cursor).trim())
      : undefined

  const comments = await prisma.postComment.findMany({
    where: { postId },
    select: {
      id: true,
      body: true,
      parentId: true,
      likeCount: true,
      createdAt: true,
      updatedAt: true,
      author: { select: { id: true, username: true, avatarUrl: true } },
    },
    orderBy: { createdAt: 'asc' },
    take: PAGE_SIZE + 1,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
  })

  const hasMore = comments.length > PAGE_SIZE
  const page = hasMore ? comments.slice(0, PAGE_SIZE) : comments
  const nextCursor = hasMore ? page[page.length - 1].id.toString() : null

  let likedSet = new Set()
  if (req.user && page.length) {
    const likes = await prisma.postCommentLike.findMany({
      where: {
        userId: req.user.id,
        commentId: { in: page.map((c) => c.id) },
      },
      select: { commentId: true },
    })
    likedSet = new Set(likes.map((l) => l.commentId.toString()))
  }

  res.json({
    success: true,
    data: page.map((c) => ({
      ...c,
      id: c.id.toString(),
      parentId: c.parentId != null ? c.parentId.toString() : null,
      isLiked: likedSet.has(c.id.toString()),
    })),
    meta: { nextCursor, hasMore },
  })
})

const createComment = asyncHandler(async (req, res) => {
  const prisma = getPrisma()
  const postId = parsePostId(req.params.postId)

  const post = await prisma.communityPost.findFirst({
    where: { id: postId, communityId: req.communityId },
    select: { isLocked: true },
  })
  if (!post) throw httpError('Post não encontrado', 404)
  if (post.isLocked) {
    throw httpError('Post bloqueado para comentários', 403)
  }

  let parentId = null
  if (req.validated.parentId) {
    parentId = parseCommentId(req.validated.parentId)
    const parent = await prisma.postComment.findFirst({
      where: { id: parentId, postId },
      select: { id: true, parentId: true },
    })
    if (!parent) throw httpError('Comentário pai não encontrado', 404)
    if (parent.parentId != null) {
      throw httpError('Só é possível responder a comentários de primeiro nível', 400)
    }
  }

  const body = req.validated.body
  const recentDuplicate = await prisma.postComment.findFirst({
    where: {
      postId,
      authorId: req.user.id,
      body,
      parentId: parentId ?? null,
      createdAt: { gte: new Date(Date.now() - 5000) },
    },
    select: {
      id: true,
      body: true,
      parentId: true,
      likeCount: true,
      createdAt: true,
      author: { select: { id: true, username: true, avatarUrl: true } },
    },
  })
  if (recentDuplicate) {
    return res.status(201).json(
      ApiResponse.success({
        ...recentDuplicate,
        id: recentDuplicate.id.toString(),
        parentId:
          recentDuplicate.parentId != null
            ? recentDuplicate.parentId.toString()
            : null,
      }),
    )
  }

  const comment = await prisma.postComment.create({
    data: {
      postId,
      authorId: req.user.id,
      parentId: parentId ?? undefined,
      body,
    },
    select: {
      id: true,
      body: true,
      parentId: true,
      likeCount: true,
      createdAt: true,
      author: { select: { id: true, username: true, avatarUrl: true } },
    },
  })

  res.status(201).json(
    ApiResponse.success({
      ...comment,
      id: comment.id.toString(),
      parentId: comment.parentId != null ? comment.parentId.toString() : null,
    }),
  )
})

const updateComment = asyncHandler(async (req, res) => {
  const prisma = getPrisma()

  const comment = await prisma.postComment.update({
    where: { id: req.commentId },
    data: { body: req.validated.body },
    select: { id: true, body: true, updatedAt: true },
  })

  res.json(
    ApiResponse.success({
      ...comment,
      id: comment.id.toString(),
    }),
  )
})

const deleteComment = asyncHandler(async (req, res) => {
  const prisma = getPrisma()
  await prisma.postComment.delete({ where: { id: req.commentId } })
  res.json(ApiResponse.success(null))
})

const toggleCommentLike = asyncHandler(async (req, res) => {
  const prisma = getPrisma()
  const commentId = parseCommentId(req.params.commentId)
  const userId = req.user.id

  const existing = await prisma.postCommentLike.findFirst({
    where: { commentId, userId },
  })

  if (existing) {
    await prisma.postCommentLike.delete({ where: { id: existing.id } })
    await prisma.postComment.update({
      where: { id: commentId },
      data: { likeCount: { decrement: 1 } },
    })
    return res.json(ApiResponse.success({ isLiked: false }))
  }

  await prisma.postCommentLike.create({ data: { commentId, userId } })
  await prisma.postComment.update({
    where: { id: commentId },
    data: { likeCount: { increment: 1 } },
  })
  res.json(ApiResponse.success({ isLiked: true }))
})

module.exports = {
  listCommunities,
  getCommunity,
  joinCommunityForum,
  leaveCommunityForum,
  listMembers,
  listPosts,
  getPost,
  createPost,
  updatePost,
  deletePost,
  togglePostLike,
  listComments,
  createComment,
  updateComment,
  deleteComment,
  toggleCommentLike,
}
