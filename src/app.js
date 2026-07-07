'use strict'

require('dotenv').config()

const path = require('node:path')
const express = require('express')
const helmet = require('helmet')
const swaggerUi = require('swagger-ui-express')
const cors = require('cors')
const authRoutes = require('./routes/auth.routes')
const {
  novelRouter: charactersNovelRouter,
  rootRouter: charactersRootRouter,
} = require('./routes/characters.routes')
const {
  novelRouter: variablesNovelRouter,
  rootRouter: variablesRootRouter,
} = require('./routes/variables.routes')
const { skipAuthForApiAuthRoutes } = require('./middlewares/globalAuth.middleware')
const syncRouter = require('./routes/sync.routes')
const novelsRouter = require('./routes/novels.routes')
const scenesRouter = require('./routes/scenes.routes')
const assetsRouter = require('./routes/assets.routes')
const usersRouter = require('./routes/users.routes')
const moderationRouter = require('./routes/moderation.routes')
const adminRouter = require('./routes/admin.routes')
const communityRouter = require('./routes/community.routes')
const communitiesRouter = require('./routes/communities.routes')
const notificationsRouter = require('./routes/notifications.routes')
const friendsRouter = require('./routes/friends.routes')
const chatRouter = require('./routes/chat.routes')
const commentsRouter = require('./routes/comments.routes')
const { errorHandler } = require('./middlewares/errorHandler')
const { ApiResponse } = require('./utils/ApiResponse')
const openapiSpec = require('./docs/openapi.json')

const app = express()

app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: [
          "'self'",
          'data:',
          'https://drawtalestorage.blob.core.windows.net',
        ],
        connectSrc: ["'self'"],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
      },
    },
    hsts: {
      maxAge: 31536000,
      includeSubDomains: true,
      preload: true,
    },
  }),
)

const clientOrigins = process.env.CLIENT_ORIGIN
  ? process.env.CLIENT_ORIGIN.split(',').map((s) => s.trim()).filter(Boolean)
  : []

app.use(
  cors({
    origin: (origin, callback) => {
      const allowed = [
        'http://localhost:5173',
        'http://localhost:3000',
        ...clientOrigins,
      ]
      if (origin == null || allowed.includes(origin)) {
        callback(null, true)
      } else {
        console.warn('[CORS] Blocked origin:', origin)
        callback(new Error(`CORS blocked: ${origin}`))
      }
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'X-Drawtale-Client',
      'Accept',
    ],
  }),
)
app.use(express.json({ limit: '50mb' }))
app.use(express.urlencoded({ extended: true }))
// Local upload fallback when Azure is not used (blob.service writes under uploads/)
app.use('/uploads', express.static(path.join(process.cwd(), 'uploads')))

app.get('/', (_req, res) => {
  res.json({
    name: 'drawtale-backend',
    hint: 'Rotas HTTP estão sob o prefixo /api',
    swagger: 'GET /api-docs',
    openapiJson: 'GET /openapi.json',
    health: 'GET /api/health',
    auth: {
      register: 'POST /api/auth/register',
      verifyEmail: 'POST /api/auth/verify-email',
      resendCode: 'POST /api/auth/resend-code',
      login: 'POST /api/auth/login',
      refresh: 'POST /api/auth/refresh',
    },
  })
})

app.get('/openapi.json', (_req, res) => {
  res.json(openapiSpec)
})

app.use(
  '/api-docs',
  swaggerUi.serve,
  swaggerUi.setup(openapiSpec, {
    customSiteTitle: 'Drawtale API',
  }),
)

const apiRouter = express.Router()
apiRouter.get('/health', (_req, res) => {
  res.json({ status: 'ok' })
})
apiRouter.use('/auth', authRoutes)
apiRouter.use('/sync', syncRouter)
apiRouter.use('/novels/:novelId/scenes', scenesRouter)
apiRouter.use('/novels', novelsRouter)
apiRouter.use('/scenes', scenesRouter)
apiRouter.use('/assets', assetsRouter)
apiRouter.use('/users', usersRouter)
apiRouter.use('/moderation', moderationRouter)
apiRouter.use('/admin', adminRouter)
apiRouter.use('/community', communityRouter)
apiRouter.use('/communities', communitiesRouter)
apiRouter.use('/notifications', notificationsRouter)
apiRouter.use('/friends', friendsRouter)
apiRouter.use('/chat', chatRouter)
apiRouter.use('/comments', commentsRouter)
apiRouter.use('/novels/:novelId/characters', charactersNovelRouter)
apiRouter.use('/characters', charactersRootRouter)
apiRouter.use('/novels/:novelId/variables', variablesNovelRouter)
apiRouter.use('/variables', variablesRootRouter)

app.use('/api', skipAuthForApiAuthRoutes)
app.use('/api', apiRouter)

app.use((_req, res) => {
  res.status(404).json(ApiResponse.error('Not Found'))
})

app.use(errorHandler)

module.exports = app
