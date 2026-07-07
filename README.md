# Drawtale Backend — Documentação técnica completa

API HTTP REST do ecossistema **Drawtale**: autenticação, sincronização de projetos do Studio, catálogo e runtime de visual novels, assets, perfis (banner, presença), social (posts, grupos, comentários, ratings, favoritos, **amizades**, **chat privado**), notificações, visualizações, moderação e administração.

**Clientes:** [drawtale-studio](../drawtale-studio/README.md) (desktop) · [drawtale-android](../drawtale-android/README.md) (móvel)

---

## Guia rápido de entrega (novo colaborador)

1. **Clonar** o monorepo e entrar em `drawtale-backend/`.
2. **Copiar** `.env.example` → `.env` e preencher credenciais (`DATABASE_URL`, `JWT_*`, Azure opcional).
3. **Instalar e gerar Prisma:** `npm install` (corre `postinstall` → `prisma generate`).
4. **Alinhar BD** (SQL Server legado ou BD nova sem patches recentes):
   ```bash
   npm run db:align-all
   ```
   Equivalente manual: `sql/prisma_align_online.sql` no SSMS **ou** `prisma_align_online_nogo.sql` via `prisma db execute`.
5. **Verificar:** `npm run db:check` e `npm run db:verify-recent`.
6. **Arrancar:** `npm run dev` → `http://localhost:3000` · Swagger `GET /api-docs`.
7. **Smoke (com `TEST_EMAIL` / `TEST_PASSWORD` no `.env`):** `npm run smoke:reactions` · `npm run smoke:novel-metadata`.
8. **Clientes:** Studio `npm run dev:stack` na pasta studio; Android `npx expo start --dev-client` com `EXPO_PUBLIC_API_URL` apontando ao LAN do backend.

**Nota:** `novel_reactions`, `scene_ratings`, `reading_structure`, patches de fórum (`community_forum_posts`, `post_comments` com `parent_id`, …) e **perfil social** (`banner_url`, `presence_status`, `friend_requests`, `friendships`, `direct_conversations`, `direct_messages`) **não** estão só em `prisma migrate deploy` — usar sempre `db:align-all` após clone ou restore de BD antiga.

**E2E entrega:** checklist completo em [docs/E2E_ENTREGA.md](../docs/E2E_ENTREGA.md).

---

## Índice

1. [Visão geral e responsabilidades](#1-visão-geral-e-responsabilidades)
2. [Stack e dependências](#2-stack-e-dependências)
3. [Arranque, estrutura de pastas e entrypoints](#3-arranque-estrutura-de-pastas-e-entrypoints)
4. [Camada HTTP: app, CORS, estáticos, Swagger](#4-camada-http-app-cors-estáticos-swagger)
5. [Autenticação em duas camadas](#5-autenticação-em-duas-camadas)
6. [Catálogo completo de rotas HTTP](#6-catálogo-completo-de-rotas-http)
7. [Controladores e lógica de domínio](#7-controladores-e-lógica-de-domínio)
8. [Modelo de dados (Prisma / SQL Server)](#8-modelo-de-dados-prisma--sql-server) — incl. [8.7 Revisão BD](#87-revisão--tabelas-pouco-ou-não-usadas-na-api-jun2026)
9. [Serviços transversais](#9-serviços-transversais)
10. [Bibliotecas e utilitários](#10-bibliotecas-e-utilitários)
11. [Sincronização Studio (`/api/sync`)](#11-sincronização-studio-apisync)
12. [Fluxos de autenticação (detalhe)](#12-fluxos-de-autenticação-detalhe)
13. [Runtime VN e progresso](#13-runtime-vn-e-progresso)
14. [Publicação e moderação](#14-publicação-e-moderação)
15. [Armazenamento de ficheiros](#15-armazenamento-de-ficheiros)
16. [Email](#16-email)
17. [Variáveis de ambiente](#17-variáveis-de-ambiente)
18. [Scripts, SQL auxiliar e migrações](#18-scripts-sql-auxiliar-e-migrações)
19. [Padrões de código e respostas API](#19-padrões-de-código-e-respostas-api)
20. [Integração com Studio e Android](#20-integração-com-studio-e-android)
21. [Limitações e lacunas conhecidas](#21-limitações-e-lacunas-conhecidas)

---

## 1. Visão geral e responsabilidades

| Área | O que o backend garante |
|------|-------------------------|
| **Contas** | Registo, verificação por código, login, refresh JWT, perfis, roles, dispositivos de confiança |
| **Login desktop** | Desafio no PC + aprovação no telemóvel (`DesktopLoginChallenge`) |
| **Obras (VN)** | CRUD, listagem pública, destaques (`featured`), sugestões, metadados de publicação |
| **Cenas** | Slides sincronizados do Studio (`Scene` + `textContent` JSON) |
| **Runtime** | Payload mínimo para jogar VN publicada + slots de gravação (`VnProgress`) |
| **Assets** | Upload imagem → Sharp → Azure Blob ou `uploads/` local |
| **Social** | Comentários, **gostos/não gostos** (`novel_reactions`), **favoritos** (`novel_favorites`), ratings por obra ou por capítulo, seguir utilizadores, **amizades** (`friend_requests` / `friendships`), **chat 1:1** entre amigos (`direct_messages`) |
| **Perfil** | Avatar, **banner**, bio, **presença** (`online` \| `away` \| `offline`) + `last_seen_at` (heartbeat) |
| **Comunidade** | Posts editoriais (`/api/community/posts`); **fórum** por género (`/api/communities/:id/posts`, comentários, likes) |
| **Notificações** | Fila in-app por utilizador com deduplicação por `referenceId` |
| **Views** | Contagem de visualizações com dedupe ~24h por `viewerKey` |
| **Moderação** | Fila `ModerationQueue`, aprovação/rejeição por moderadores |
| **Admin** | Estatísticas, utilizadores, destaques, logs de moderação (role `admin`) |

O backend é a **fonte de verdade** para dados persistidos. O Studio mantém projetos `.drawtale` locais e sincroniza; o Android consome leitura, social e auth.

---

## 2. Stack e dependências

| Pacote | Versão (`package.json`) | Função |
|--------|-------------------------|--------|
| **Node.js** | (runtime) | Servidor HTTP |
| **express** | ^5.2.1 | Router, middlewares, JSON body até **50 MB** |
| **helmet** | ^8.2.0 | CSP, HSTS e headers de segurança HTTP |
| **express-rate-limit** | ^8.5.2 | Limites em auth, publish e follow |
| **zod** | ^4.4.3 | Validação de body em rotas críticas |
| **file-type** | ^16.5.4 | Magic-byte check em uploads de assets |
| **@prisma/client** + **prisma** | ^7.6.0 | ORM, migrações |
| **@prisma/adapter-mssql** + **mssql** | ^7.6.0 / ^12.2.1 | SQL Server |
| **bcryptjs** | ^3.0.3 | Hash de passwords |
| **jsonwebtoken** | ^9.0.3 | Access + refresh tokens |
| **cors** | ^2.8.6 | Origens dev + `CLIENT_ORIGIN` |
| **dotenv** | ^17.3.1 | `.env` |
| **multer** | ^2.1.1 | Multipart (sync thumbnails, assets) |
| **sharp** | ^0.34.5 | Processamento de imagens |
| **@azure/storage-blob** | ^12.31.0 | Storage opcional |
| **resend** | ^6.9.4 | Email opcional |
| **swagger-ui-express** | ^5.0.1 | UI em `/api-docs` |

**Tipo de módulo:** `"type": "commonjs"`.

---

## 3. Arranque, estrutura de pastas e entrypoints

### Entrypoints

| Ficheiro | Função |
|----------|--------|
| `src/server.js` | Cria servidor HTTP na porta `PORT` (default **3000**) |
| `src/app.js` | Monta Express: CORS, JSON, rotas `/api`, Swagger, 404, `errorHandler` |
| `prisma.config.ts` | Configuração Prisma (datasource via env) |

### Árvore relevante

```
drawtale-backend/
├── prisma/
│   ├── schema.prisma              # 38 modelos de domínio + sysdiagrams
│   └── migrations/              # Histórico Prisma
├── sql/                         # Patches SQL idempotentes (bases legadas)
├── scripts/                     # Smoke tests e utilitários BD
├── src/
│   ├── server.js
│   ├── app.js
│   ├── routes/                  # 16 routers (ver §6)
│   ├── controllers/             # Lógica HTTP por domínio
│   ├── middlewares/             # auth, globalAuth, upload, validate, rateLimits, roles, assertOwnership, assertCommunityMember, errorHandler
│   ├── schemas/                 # Zod: auth, novel, user, comment, community
│   ├── services/                # blob, email, moderation, recommendation, creatorSupport
│   ├── config/                  # jwt, storage, db
│   ├── lib/                     # prisma, tokens, authTokens, tokenRevocation, notifications, novelViews, businessRules, validatePublish
│   ├── utils/                   # ApiResponse, asyncHandler, serializers, …
│   └── docs/openapi.json        # Especificação OpenAPI
├── uploads/                     # Criado em runtime se Azure não estiver ativo
└── package.json
```

### Scripts npm

| Script | Comando | Descrição |
|--------|---------|-----------|
| `dev` | `node --watch src/server.js` | Desenvolvimento com reinício automático |
| `start` | `node src/server.js` | Produção sem watcher |
| `postinstall` | `prisma generate` | Gera cliente Prisma após `npm install` |
| `db:align-all` | `scripts/db-align-all.cjs` | **Recomendado:** ratings + reactions + fórum (`parent_id`) + **perfil social/amizades/chat** + verify |
| `db:align-ratings` | `apply-ratings-schema.cjs` | `reading_structure` + `scene_ratings` |
| `db:align-reactions` | `apply-reactions-schema.cjs` | `novel_reactions` (like/dislike) |
| `apply-community-comment-replies.cjs` | — | `parent_id` em `post_comments` (corre dentro de `db:align-all`) |
| `apply-social-schema.cjs` | — | `banner_url`, presença, `friend_*`, `direct_*` (corre dentro de `db:align-all`) |
| `db:verify-recent` | `verify-recent-schema.cjs` | Verifica schema recente + Prisma |
| `db:check` | `check-db-schema.cjs` | Diagnóstico tabelas/colunas core |
| `db:fix-vnassets-trigger` | `fix-vnassets-trigger.cjs` | Remove trigger que bloqueia upload avatar |
| `smoke:reactions` | `smoke-reactions.cjs` | Login → like/dislike/favourite → GET novel |
| `smoke:novel-metadata` | `smoke-novel-metadata.cjs` | Login → patch/publish metadados |
| `smoke:avatar-upload` | `smoke-avatar-upload.cjs` | Upload avatar multipart |
| `test` | verify + smoke:reactions | Verificação mínima de entrega |

### Desenvolvimento local

```bash
cd drawtale-backend
npm install
# Criar .env com DATABASE_URL, JWT_SECRET, …
npx prisma generate
npm run dev
```

- URL base: `http://localhost:3000`
- `GET /` — JSON com links (health, swagger, auth)
- Documentação interativa: `GET /api-docs` · JSON: `GET /openapi.json`

---

## 4. Camada HTTP: app, CORS, estáticos, Swagger

### Helmet (`src/app.js`)

- **CSP** restritiva: scripts/estilos próprios; imagens `self`, `data:` e Azure Blob (`drawtalestorage.blob.core.windows.net`).
- **HSTS** com `maxAge` 1 ano, `includeSubDomains`, `preload`.

### CORS (`src/app.js`)

Callback de origem — permitidas:

- `http://localhost:5173` (Vite Studio)
- `http://localhost:3000`
- Valores extra em **`CLIENT_ORIGIN`** (lista separada por vírgulas)

Pedidos **sem** header `Origin` (ex.: curl, apps móveis) passam. Origem desconhecida → erro CORS com log `[CORS] Blocked origin`.

`credentials: true`. Métodos: GET, POST, PUT, PATCH, DELETE, OPTIONS. Headers: `Content-Type`, `Authorization`.

### Rate limiting (`src/middlewares/rateLimits.js`)

| Middleware | Janela | Máx. | Rotas |
|------------|--------|------|-------|
| `authRateLimit` | 15 min | 10 / IP | `POST /api/auth/register`, `login`, `refresh`, `verify-email`, `resend-code` |
| `publishRateLimit` | 1 h | 10 / user | `POST /api/novels/publish` |
| `followRateLimit` | 1 h | 60 / user | `POST /api/users/:id/follow`, `POST /api/friends/request/:userId` |

Resposta **429**: `{ success: false, error: '...' }`.

### Estáticos

- **`/uploads`** — `express.static` sobre `uploads/` na raiz do processo (fallback local quando Azure não está configurado).

### Rotas fora de `/api`

| Método | Caminho | Descrição |
|--------|---------|-----------|
| GET | `/` | Índice da API |
| GET | `/openapi.json` | OpenAPI |
| GET | `/api-docs` | Swagger UI (`customSiteTitle: Drawtale API`) |

### Router `/api`

Todas as rotas de negócio passam por `apiRouter` montado em **`/api`**, precedido por **`skipAuthForApiAuthRoutes`** (ver §5).

---

## 5. Autenticação em duas camadas

O projeto usa **dois** middlewares de auth com responsabilidades diferentes.

### Camada global — `src/middlewares/globalAuth.middleware.js`

Aplicado com: `app.use('/api', skipAuthForApiAuthRoutes)`.

- Valida JWT Bearer (mesmo segredo que access token).
- Carrega utilizador da BD em `req.user` (sem `passwordHash`).
- **Não** exige `isVerified`.
- Respostas de erro: `{ error: '...' }` (não `ApiResponse`).

**Caminhos que saltam esta verificação** (passam direto ao router):

| Condição | Caminhos |
|----------|----------|
| Sempre | `/api/auth/*`, `GET /api/health` |
| GET apenas | `/api/novels` (lista exata) |
| GET apenas | `/api/community/posts` |
| GET apenas | `/api/communities` (lista) |
| GET apenas | `/api/novels/:id` se `:id` ≠ `mine` |
| GET apenas | `/api/novels/:id/runtime` |
| GET apenas | `/api/novels/:id/comments` |
| GET apenas | `/api/users/:username` se segmento ≠ `me` |
| GET apenas | `/api/users/:username/profile`, `/api/users/:username/novels` |
| GET apenas | `/api/scenes/:id`, `/api/scenes/:id/full` |
| GET apenas | `/api/novels/:novelId/scenes` e sub-rotas `/:id`, `/:id/full` |

Sub-rotas de fórum (`GET /api/communities/:id`, posts, comentários) **exigem** JWT na camada global; a lista `GET /api/communities` é pública.

Todo o resto em `/api` exige JWT válido nesta camada.

### Camada por rota — `src/middlewares/auth.middleware.js`

| Middleware | Comportamento |
|------------|---------------|
| **`authMiddleware`** | JWT + utilizador **verificado** (`isVerified === true`); `req.user` reduzido |
| **`optionalAuthMiddleware`** | Se token válido e verificado → `req.user`; senão continua anónimo |

### Roles — `src/middlewares/role.middleware.js`

| Helper | Roles aceites |
|--------|----------------|
| `requireModerator` | `moderator`, `admin` |
| `requireAdmin` | `admin` |
| `requireCreator` | `creator`, `moderator`, `admin` (exportado; uso limitado nas rotas) |

`req.user.roleName` vem do join com `Role`.

---

## 6. Catálogo completo de rotas HTTP

Legenda **Auth global**: JWT obrigatório (camada global). **Auth rota**: middleware adicional na rota.

### 6.1 Health

| Método | Caminho | Auth global | Auth rota |
|--------|---------|-------------|-----------|
| GET | `/api/health` | Público | — |

Resposta: `{ status: 'ok' }`.

### 6.2 Auth — `src/routes/auth.routes.js` → `/api/auth`

| Método | Caminho | Auth rota | Descrição |
|--------|---------|-----------|-----------|
| POST | `/api/auth/register` | Público | Registo; código de verificação no JSON |
| POST | `/api/auth/login` | Público | Login; fluxo desktop se Studio + mobile ativado |
| GET | `/api/auth/login-challenge/:publicId` | Público | Poll do desafio desktop |
| POST | `/api/auth/refresh` | Público | Novo access token |
| POST | `/api/auth/verify-email` | Público | Ativa conta; emite tokens |
| POST | `/api/auth/resend-code` | Público | Novo código |
| POST | `/api/auth/approve-desktop-login` | `authMiddleware` | Android aprova código |
| GET | `/api/auth/me` | `authMiddleware` | Perfil da sessão |
| POST | `/api/auth/logout` | `authMiddleware` | Revoga access JTI + apaga refresh tokens do user |
| POST | `/api/auth/logout-all` | `authMiddleware` | Revoga todos os tokens do user (`user_revoke_all`) |
| POST | `/api/auth/change-password` | `authMiddleware` | Altera password; invalida sessões |

Rotas `POST` de auth público usam **`authRateLimit`** + validação **Zod** (`src/schemas/auth.schema.js`).

### 6.3 Sync — `src/routes/sync.routes.js` → `/api/sync`

| Método | Caminho | Auth | Body / notas |
|--------|---------|------|----------------|
| POST | `/api/sync/project` | Global JWT | JSON `{ project: { title, novelId?, slides[] } }` |
| POST | `/api/sync/thumbnail/:slideId` | Global JWT | Multipart `thumbnail` (imagem, máx. 8 MB) |

### 6.4 Novels — `src/routes/novels.routes.js` → `/api/novels`

| Método | Caminho | Auth rota |
|--------|---------|-----------|
| GET | `/api/novels` | `optionalAuthMiddleware` — query: `featured`, `search`, `genre`, `sort`, paginação |
| GET | `/api/novels/suggestions` | `optionalAuthMiddleware` |
| GET | `/api/novels/mine` | `authMiddleware` |
| GET | `/api/novels/activity` | `authMiddleware` |
| POST | `/api/novels/publish` | `authMiddleware` |
| POST | `/api/novels/:id/publish-check` | `authMiddleware` |
| GET | `/api/novels/:id/runtime` | `optionalAuthMiddleware` |
| GET | `/api/novels/:id/runtime/progress` | `authMiddleware` |
| POST | `/api/novels/:id/runtime/progress/save` | `authMiddleware` |
| POST | `/api/novels/:id/runtime/progress/load` | `authMiddleware` |
| POST | `/api/novels/:id/runtime/progress/delete` | `authMiddleware` |
| POST | `/api/novels/:id/view` | `optionalAuthMiddleware` |
| GET | `/api/novels/:id` | `optionalAuthMiddleware` |
| GET | `/api/novels/:id/comments` | `optionalAuthMiddleware` |
| POST | `/api/novels` | `authMiddleware` |
| PATCH | `/api/novels/:id` | `authMiddleware` |
| DELETE | `/api/novels/:id` | `authMiddleware` |
| POST | `/api/novels/:id/comments` | `authMiddleware` |
| POST | `/api/novels/:id/like` | `authMiddleware` — toggle gosto (`novel_reactions`) |
| POST | `/api/novels/:id/dislike` | `authMiddleware` — toggle não gosto |
| POST | `/api/novels/:id/favourite` | `authMiddleware` — toggle favorito biblioteca (separado) |
| POST | `/api/novels/:id/rate` | `authMiddleware` — rating 1–5 obra (`continuous` apenas) |
| POST | `/api/novels/:id/scenes/:sceneId/rate` | `authMiddleware` — rating por capítulo (`anthology` / Drawtale) |

### 6.5 Scenes — `src/routes/scenes.routes.js`

Montado em **`/api/novels/:novelId/scenes`** e **`/api/scenes`** (mesmos handlers; no segundo caso o `novelId` resolve-se pelo id da cena).

| Método | Caminho (relativo ao mount) | Auth rota |
|--------|----------------------------|-----------|
| GET | `/` | `optionalAuthMiddleware` |
| GET | `/:id` | `optionalAuthMiddleware` |
| GET | `/:id/full` | `optionalAuthMiddleware` |
| POST | `/` | `authMiddleware` |
| PATCH | `/:id` | `authMiddleware` |
| DELETE | `/:id` | `authMiddleware` |

### 6.6 Assets — `src/routes/assets.routes.js` → `/api/assets`

| Método | Caminho | Auth rota |
|--------|---------|-----------|
| GET | `/api/assets/test-azure` | `authMiddleware` |
| POST | `/api/assets/upload` | `authMiddleware` + multer campo `file` (30 MB); validação **file-type** (magic bytes) |
| GET | `/api/assets` | `authMiddleware` |
| DELETE | `/api/assets/:id` | `authMiddleware` |

### 6.7 Users — `src/routes/users.routes.js` → `/api/users`

Handlers inline (sem controller dedicado).

| Método | Caminho | Auth rota |
|--------|---------|-----------|
| GET | `/api/users?search=&limit=` | `optionalAuthMiddleware` |
| GET | `/api/users/me` | `authMiddleware` — inclui `bannerUrl`, `presenceStatus`, `lastSeenAt` |
| GET | `/api/users/me/profile` | `authMiddleware` — perfil tipado (Android `ProfileScreen`) |
| PATCH | `/api/users/me` | `authMiddleware` — `bio`, `avatarUrl`, **`bannerUrl`** (`UpdateProfileSchema`) |
| PATCH | `/api/users/me/presence` | `authMiddleware` — body `{ status: online \| away \| offline }` |
| PATCH | `/api/users/me/presence/heartbeat` | `authMiddleware` — atualiza `lastSeenAt` sem mudar status |
| GET | `/api/users/:username` | `optionalAuthMiddleware` — perfil + `friendRelation` se viewer autenticado |
| GET | `/api/users/:username/profile` | `optionalAuthMiddleware` — perfil + contagens + `friendRelation` |
| GET | `/api/users/:username/novels` | `optionalAuthMiddleware` — obras publicadas; `_count.likes/dislikes` de reações |
| POST | `/api/users/:username/follow` | `authMiddleware` + `followRateLimit` — toggle seguir |
| POST | `/api/users/:id/follow` | `authMiddleware` + `followRateLimit` — toggle por id numérico |

### 6.8 Moderation — `src/routes/moderation.routes.js` → `/api/moderation`

Todas: `authMiddleware` + `requireModerator`.

| Método | Caminho |
|--------|---------|
| GET | `/api/moderation/queue` |
| POST | `/api/moderation/queue/:id/approve` |
| POST | `/api/moderation/queue/:id/reject` |
| GET | `/api/moderation/reports` | *(lista vazia placeholder)* |

### 6.9 Admin — `src/routes/admin.routes.js` → `/api/admin`

Router inteiro: `authMiddleware` + `requireAdmin`.

| Método | Caminho | Descrição |
|--------|---------|-----------|
| GET | `/api/admin/stats` | totalUsers, publishedNovels, openReports, averageScore |
| GET | `/api/admin/users` | Paginação; query `page`, `limit`, `role`, `search` |
| PATCH | `/api/admin/users/:id/role` | Body `role` ou `roleId` |
| DELETE | `/api/admin/users/:id` | Ban: desativa verificação e limpa códigos |
| GET | `/api/admin/activity` | Registos e publicações por dia (30 dias) |
| GET | `/api/admin/featured` | Lista novels em destaque |
| PATCH | `/api/admin/featured` | Body `{ novelIds: string[] }` — ordem = índice |
| GET | `/api/admin/moderation-logs` | Histórico da fila; query `status`, paginação |

### 6.10 Community (posts) — `src/routes/community.routes.js` → `/api/community`

| Método | Caminho | Auth |
|--------|---------|------|
| GET | `/api/community/posts` | Público (lista) |
| POST | `/api/community/posts` | `authMiddleware` |
| PATCH | `/api/community/posts/:id` | `authMiddleware` |

Tipos de post (`postType`): `ART`, `GRAPHIC_NOVEL`, `FANFIC`, etc.

### 6.11 Communities — `src/routes/communities.routes.js` → `/api/communities`

Dois domínios no mesmo router: **comunidades criadas por utilizadores** (`communities.controller.js`) e **fórum por género/comunidade** (`communityForum.controller.js`). Validação Zod em `src/schemas/community.schema.js`; membership em `middlewares/assertCommunityMember.js`.

#### Comunidades utilizador (legacy)

| Método | Caminho | Auth rota |
|--------|---------|-----------|
| GET | `/api/communities/mine` | `authMiddleware` |
| POST | `/api/communities` | `authMiddleware` — criar grupo |
| DELETE | `/api/communities/:id` | `authMiddleware` — apagar grupo próprio |

#### Fórum — listagem e detalhe

| Método | Caminho | Auth rota |
|--------|---------|-----------|
| GET | `/api/communities` | `optionalAuthMiddleware` — lista géneros/comunidades seed + `isMember` |
| GET | `/api/communities/:communityId` | `optionalAuthMiddleware` |
| GET | `/api/communities/:communityId/members` | `optionalAuthMiddleware` |

#### Membership

| Método | Caminho | Auth rota |
|--------|---------|-----------|
| POST | `/api/communities/:communityId/join` | `authMiddleware` |
| POST | `/api/communities/:communityId/leave` | `authMiddleware` |

#### Posts do fórum (`community_forum_posts`)

| Método | Caminho | Auth rota |
|--------|---------|-----------|
| GET | `/api/communities/:communityId/posts` | `optionalAuthMiddleware` — paginação cursor |
| POST | `/api/communities/:communityId/posts` | `authMiddleware` + membro + `CreatePostSchema` |
| GET | `/api/communities/:communityId/posts/:postId` | `optionalAuthMiddleware` |
| PUT | `/api/communities/:communityId/posts/:postId` | `authMiddleware` + dono |
| DELETE | `/api/communities/:communityId/posts/:postId` | `authMiddleware` + dono |
| POST | `/api/communities/:communityId/posts/:postId/like` | `authMiddleware` + `followRateLimit` |

#### Comentários do fórum (`post_comments`, respostas via `parent_id`)

| Método | Caminho | Auth rota |
|--------|---------|-----------|
| GET | `.../posts/:postId/comments` | `optionalAuthMiddleware` — cursor |
| POST | `.../posts/:postId/comments` | `authMiddleware` + membro |
| PUT | `.../comments/:commentId` | `authMiddleware` + dono |
| DELETE | `.../comments/:commentId` | `authMiddleware` + dono |
| POST | `.../comments/:commentId/like` | `authMiddleware` + `followRateLimit` |

Imagens em posts: upload `POST /api/assets/upload` → URL no body do post (Android: `uploadCommunityPostImage`).

**Nota:** `GET /api/community/posts` (§6.10) são **posts editoriais** (`community_posts` / `EditorialPost`); o fórum Android usa **`/api/communities/:id/posts`**.

### 6.12 Notifications — `src/routes/notifications.routes.js` → `/api/notifications`

Todas com `authMiddleware`.

| Método | Caminho |
|--------|---------|
| GET | `/api/notifications/mine` |
| GET | `/api/notifications/unread-count` |
| PATCH | `/api/notifications/:id/read` |
| POST | `/api/notifications/read-all` |

### 6.13 Comments (raiz) — `src/routes/comments.routes.js` → `/api/comments`

| Método | Caminho | Auth |
|--------|---------|------|
| DELETE | `/api/comments/:id` | Global JWT |
| POST | `/api/comments/:id/like` | Global JWT |

### 6.14 Characters — `src/routes/characters.routes.js`

| Mount | Métodos |
|-------|---------|
| `/api/novels/:novelId/characters` | GET `/`, POST `/` |
| `/api/characters` | PATCH `/:id`, DELETE `/:id` |

Auth: apenas camada global (owner verificado no controller).

### 6.15 Variables — `src/routes/variables.routes.js`

Igual a characters: novel-scoped + `/api/variables/:id`. Tipos: `integer`, `boolean`, `string`.

### 6.16 Friends — `src/routes/friends.routes.js` → `/api/friends`

Todas com `authMiddleware`. Pedidos usam **`followRateLimit`**.

| Método | Caminho | Descrição |
|--------|---------|-----------|
| GET | `/api/friends` | Lista amigos com presença |
| GET | `/api/friends/requests` | Pedidos recebidos (`pending`) |
| GET | `/api/friends/relation/:userId` | Estado: `friends`, `pending_in`, `pending_out`, `none` |
| POST | `/api/friends/request/:userId` | Envia pedido; notificação `friend_request` |
| POST | `/api/friends/requests/:requestId/accept` | Aceita → cria `friendships` + **follow mútuo** |
| POST | `/api/friends/requests/:requestId/decline` | Recusa pedido |
| DELETE | `/api/friends/:userId` | Remove amizade |

Lógica partilhada: `src/lib/friendships.js` (`orderedUserPair`, `areFriends`, `getFriendRelation`, `ensureMutualFollow`).

### 6.17 Chat — `src/routes/chat.routes.js` → `/api/chat`

Todas com `authMiddleware`. Só entre **amigos** (`403` caso contrário).

| Método | Caminho | Descrição |
|--------|---------|-----------|
| GET | `/api/chat/conversations` | Inbox com última mensagem e peer |
| GET | `/api/chat/with/:userId` | Abre ou cria conversa 1:1 com amigo |
| GET | `/api/chat/conversations/:conversationId/messages` | Histórico paginado (`cursor`, `limit`) |
| POST | `/api/chat/conversations/:conversationId/messages` | Envia mensagem (`body`, máx. 2000 chars); notifica peer |

Conversas em `direct_conversations` (par ordenado `user_a_id < user_b_id`, id UUID).

---

## 7. Controladores e lógica de domínio

| Ficheiro | Responsabilidade principal |
|----------|----------------------------|
| `auth.controller.js` | Registo, verify, resend, login (+ desktop challenge), approve, refresh, me |
| `sync.controller.js` | Projeto Studio → cenas; thumbnails em `textContent` |
| `novels.controller.js` | CRUD, listagens, publish, publish-check, views, featured filter |
| `vnRuntime.controller.js` | Montagem runtime; slots `VnProgress` save/load/delete |
| `scenes.controller.js` | CRUD cenas; visibilidade publicado vs autor |
| `assets.controller.js` | Upload Sharp, dedup por hash, URLs públicas |
| `characters.controller.js` | Personagens por novel |
| `variables.controller.js` | Variáveis de jogo |
| `social.controller.js` | Comentários novel, **like/dislike** (`novel_reactions`), rate obra/capítulo, favourite |
| `community.controller.js` | Posts editoriais (`/api/community/posts`) |
| `communities.controller.js` | Grupos criados por utilizador |
| `communityForum.controller.js` | Fórum: comunidades seed, posts, comentários, likes |
| `notifications.controller.js` | CRUD leitura notificações |
| `friends.controller.js` | Pedidos de amizade, lista, aceitar/recusar, remover |
| `chat.controller.js` | Conversas 1:1, mensagens, notificações de chat |

**Inline nas rotas (sem controller separado):** `users.routes.js`, `moderation.routes.js` (approve/reject), `admin.routes.js`.

---

## 8. Modelo de dados (Prisma / SQL Server)

Provider: **`sqlserver`**. Cliente: singleton em `src/lib/prisma.js` com **`@prisma/adapter-mssql`**.

### 8.1 Modelos de domínio

| Modelo | Tabela | Propósito |
|--------|--------|-----------|
| **Role** | `roles` | `reader`, `creator`, `moderator`, `admin`, … |
| **User** | `users` | Conta, verificação, `mobileActivatedAt`, `originalityScore`, **`bannerUrl`**, **`presenceStatus`**, **`lastSeenAt`** |
| **TrustedDevice** | `trusted_devices` | Par `(userId, deviceId)` para login Studio sem novo desafio |
| **DesktopLoginChallenge** | `desktop_login_challenges` | `publicId`, `codeHash`, tokens temporários após aprovação |
| **VisualNovel** | `visual_novels` | Obra; `status`, `featured`, `localProjectId`, metadados publish |
| **EditorialPost** | `community_posts` | Post editorial Studio (`/api/community/posts`) |
| **Community** | `communities` | Comunidade por género (seed) ou criada por utilizador |
| **CommunityPost** | `community_forum_posts` | Publicação no fórum (`/api/communities/:id/posts`) |
| **PostComment** | `post_comments` | Comentário em post do fórum; `parentId` para threads |
| **PostLike** | `post_likes` | Gosto em post do fórum |
| **PostCommentLike** | `post_comment_likes` | Gosto em comentário do fórum |
| **CommunityMember** | `community_members` | Membro + `role` (`member`, …) |
| **NovelView** | `novel_views` | View com `viewerKey` para estatísticas |
| **Notification** | `notifications` | In-app; `type`, `message`, `referenceId` |
| **VnAsset** | `vn_assets` | Ficheiro com `assetHash` único, URLs, dimensões |
| **Character** | `characters` | Nome, sprite default, cor |
| **Scene** | `scenes` | `sceneCode` estável, `sceneType`, `textContent` (JSON) |
| **Dialogue** | `dialogues` | Linhas VN ordenadas |
| **Choice** | `choices` | Ramificações + `nextSceneId` |
| **Variable** | `variables` | Estado de jogo |
| **Condition** | `conditions` | Condições em choices |
| **ModerationQueue** | `moderation_queue` | Item pendente; `aiResult` JSON opcional |
| **Report** | `reports` | Denúncias de utilizadores |
| **VnProgress** | `vn_progress` | Slot de gravação: `variablesState`, `unlockedEndings` JSON |
| **DownloadOffline** | `downloads_offline` | Marca download offline + watermark |
| **NovelRating** | `novel_ratings` | Score 1–5 por (novel, user) — obras **continuous** |
| **SceneRating** | `scene_ratings` | Score 1–5 por (scene, user) — obras **anthology** (Drawtale) |
| **NovelReaction** | `novel_reactions` | Gosto / não gosto (`like` \| `dislike`), um por (novel, user) |
| **NovelFavorite** | `novel_favorites` | Favorito biblioteca (separado de reações) |
| **NovelComment** | `novel_comments` | Thread com `parentId` |
| **CommentLike** | `comment_likes` | Like em comentário |
| **UserFollow** | `user_follows` | Seguir criador |
| **FriendRequest** | `friend_requests` | Pedido `pending` / `accepted` / `declined` |
| **Friendship** | `friendships` | Par de amigos (ordenado) |
| **DirectConversation** | `direct_conversations` | Chat 1:1 entre amigos (UUID) |
| **DirectMessage** | `direct_messages` | Mensagem com `readAt` opcional |
| **RefreshToken** | `refresh_tokens` | JTI de refresh ativo (rotação) |
| **RevokedToken** | `revoked_tokens` | Access/refresh revogados antes do `exp` |
| **UserRevokeAll** | `user_revoke_all` | Marca “logout em todos os dispositivos” |

### 8.2 Campos importantes em `VisualNovel`

- **`status`**: `draft`, `published`, `pending_review`, etc.
- **`featured` / `featuredOrder`**: destaque na home Android / catálogo
- **`localProjectId`**: ligação ao projeto Studio (único por autor)
- **`tagsJson`**, **`ageRating`**, **`language`**, **`visibility`**
- **`readingStructure`**: `continuous` (história única) ou `anthology` (várias obras/capítulos — tipo **Drawtale** na app)
- Unicidade: `(authorId, title)` e `(authorId, localProjectId)` quando definido

### 8.3 Engajamento social (resumo)

| Conceito | Tabela | Endpoints |
|----------|--------|-----------|
| Gosto / não gosto | `novel_reactions` | `POST /novels/:id/like`, `/dislike` |
| Favorito biblioteca | `novel_favorites` | `POST /novels/:id/favourite` |
| Rating obra | `novel_ratings` | `POST /novels/:id/rate` (só `continuous`) |
| Rating capítulo | `scene_ratings` | `POST /novels/:id/scenes/:sceneId/rate` (só `anthology`) |

`GET /api/novels/:id` devolve `userReaction`, `isFavourited`, `reactionScore`, `_count.likes/dislikes`, `reads` (views), `ratingsCount` (continuous), e por cena `avgRating`/`userRating` em anthology.

### 8.4 Amizades e chat (resumo)

| Conceito | Tabela | Endpoints |
|----------|--------|-----------|
| Pedido de amizade | `friend_requests` | `POST /api/friends/request/:userId` |
| Amizade aceite | `friendships` | `GET /api/friends`, aceitar pedido |
| Conversa privada | `direct_conversations` | `GET /api/chat/with/:userId` |
| Mensagem | `direct_messages` | `POST/GET .../messages` |

Aceitar amizade cria **follow mútuo** (`ensureMutualFollow`). Perfis públicos expõem `friendRelation` para o viewer autenticado.

### 8.5 `Scene.textContent`

JSON que espelha o slide Studio:

- Texto: `textData`
- Ilustração: `illustrationData` (camadas Konva serializadas)
- Capa: `coverData`
- VN: `vnData` / script

O sync e o runtime leem/escrevem este blob.

### 8.6 Connection string

**`DATABASE_URL`** obrigatória. O helper em `prisma.js` **normaliza timeouts**: valores &lt; 1000 em `loginTimeout` / `connectTimeout` são tratados como **segundos** e convertidos para milissegundos.

### 8.7 Revisão — tabelas pouco ou não usadas na API (jun/2026)

Auditoria estática do código em `src/` face ao schema Prisma. **Não apagar** sem validar dados em produção — esta secção serve para revisão futura.

| Tabela / modelo | Estado na API | Notas |
|-----------------|---------------|-------|
| **`dialogues`** | **Sem uso** em controladores | Diálogos VN vivem em `Scene.textContent` (JSON). Tabela legada do modelo relacional inicial. |
| **`choices`** | **Sem uso** | Ramos VN no JSON do slide; `nextSceneId` relacional não é escrito. |
| **`conditions`** | **Sem uso** | Condições de ramo no runtime JSON; sem `prisma.condition.*`. |
| **`downloads_offline`** | **Só delete** | Apagada em `deleteVisualNovel.js`; **sem** `create`/`findMany` — feature offline Android não persiste aqui. |
| **`reports`** | **Quase vazio** | `GET /api/moderation/reports` devolve `[]`; admin só faz `count` de `status: open`. Sem `POST` de denúncia. |
| **`sysdiagrams`** | **Ignorar** | Artefacto SQL Server Management Studio; não é domínio Drawtale. |
| **`characters`** (tabela) | **API legada** | CRUD em `characters.controller.js`; Studio/Android usam personagens no JSON (`vnData`). Pode coexistir com sync antigo. |
| **`variables`** (tabela) | **API legada** | CRUD em `variables.controller.js`; estado de jogo principal em `VnProgress.variablesState` JSON. |

**Parcialmente usados / duplicados conceitualmente**

| Item | Notas |
|------|-------|
| **`EditorialPost`** (`community_posts`) vs **`CommunityPost`** (`community_forum_posts`) | Editorial = feed Studio `/api/community/posts`; fórum = `/api/communities/:id/posts`. Nomes de tabela confundem — ambos activos. |
| **`Scene` + filhos SQL** vs **`textContent` JSON** | Sync e runtime leem o blob JSON; tabelas `dialogues`/`choices` não são populadas pelo fluxo actual do Studio. |

**Em uso confirmado** (amostra): `users`, `refresh_tokens`, `visual_novels`, `scenes`, `vn_assets`, `vn_progress`, `novel_reactions`, `novel_ratings`, `scene_ratings`, `communities`, `community_forum_posts`, `post_comments`, `notifications`, `novel_views`, `moderation_queue` (publish), `user_follows`, `trusted_devices`, `desktop_login_challenges`.

---

## 9. Serviços transversais

| Serviço | Ficheiro | Função |
|---------|----------|--------|
| **Blob** | `blob.service.js` | Azure se `AZURE_STORAGE_CONNECTION_STRING` válida; senão `uploads/originals`, `thumbnails`, `watermarked` |
| **Email** | `email.service.js` | Resend + `EMAIL_FROM`; registo atual devolve código no JSON (email opcional) |
| **Moderação** | `moderation.service.js` | Heurísticas de risco etário no publish |
| **Recomendações** | `recommendation.service.js` | Scoring para `/novels/suggestions` |
| **Apoio criador** | `creatorSupport.service.js` | Relatório de prontidão para `publish-check` |

---

## 10. Bibliotecas e utilitários

### `src/lib/`

| Módulo | Função |
|--------|--------|
| `prisma.js` | `getPrisma()` singleton |
| `tokens.js` | Geração/verificação JWT access + refresh (`jti`, `tokenUse`) |
| `authTokens.js` | `issueTokenPair`, `clearUserRefreshTokens` |
| `tokenRevocation.js` | `revokeToken`, `isTokenRevoked`, `revokeAllUserTokens` |
| `businessRules.js` | Limites de domínio (ex. tamanho upload) |
| `validatePublish.js` | Regras de prontidão para publicação |
| `notifications.js` | `createNotification`, dedupe, serialização |
| `friendships.js` | Pares ordenados, relação amizade, follow mútuo ao aceitar |
| `novelViews.js` | `recordNovelView`, dedupe 24h, contagens agregadas |

### `src/utils/`

| Módulo | Função |
|--------|--------|
| `ApiResponse.js` | `{ success, data }` / `{ success: false, error }` |
| `asyncHandler.js` | Wrapper async Express |
| `httpError.js` | Erros com `statusCode` |
| `serializePrisma.js` | BigInt → string nos DTOs |
| `novelTitleUnique.js` | Título único por autor |
| `deleteVisualNovel.js` | Apagar novel com FKs |

### Upload middlewares

| Ficheiro | Limite | Uso |
|----------|--------|-----|
| `middlewares/upload.middleware.js` | 8 MB, imagens | Sync thumbnail |
| `middleware/uploadAssetMulter.js` | 30 MB, campo `file` | Assets |

### Validação Zod

`middlewares/validate.js` — aplica schemas em `src/schemas/`; body validado em `req.validated`.

| Schema | Rotas |
|--------|-------|
| `auth.schema.js` | register, login, refresh, verify, resend, approve-desktop, change-password |
| `novel.schema.js` | create, update, publish |
| `user.schema.js` | `PATCH /api/users/me` |
| `comment.schema.js` | (preparado para comentários) |
| `community.schema.js` | posts/comentários do fórum (`CreatePostSchema`, …) |

### Ownership e comunidade

`middlewares/assertOwnership.js` — `assertNovelOwnership` em rotas sensíveis (ex. `publish-check`).

`middlewares/assertCommunityMember.js` — `assertCommunityMember`, `assertPostOwner`, `assertCommentOwner` no fórum.

### Error handler

`middlewares/errorHandler.js` — Multer, Prisma P2002/P2025/P2021/P2022, erros JWT, `httpError`.

---

## 11. Sincronização Studio (`/api/sync`)

### `POST /api/sync/project`

1. Requer `req.user.id` (JWT global).
2. Body: `{ project: { title, description?, novelId?, slides[] } }` (máx. ~1000 slides).
3. **Novel**: atualiza por `novelId` se autor; senão match `(authorId, title)` ou cria draft.
4. **Por slide**: mapeia tipo Studio → `sceneType` (`manga` legado → `illustration`).
5. Identidade de cena: `backendId` existente ou `sceneCode` = hash estável `sha1(novelId:localId)`.
6. `textContent` = JSON do payload do slide.
7. Resposta: `{ novelId, syncedSlides: [{ localId, backendId }], syncedAt }`.

### `POST /api/sync/thumbnail/:slideId`

1. Multipart `thumbnail` (imagem).
2. `:slideId` = id numérico da cena na BD.
3. Upload via blob service; merge `thumbnailUrl` no JSON `textContent`.

O Studio usa sobretudo **axios** em `sync.service.js`; existe também IPC `sync-to-backend` no Electron (opcional).

---

## 12. Fluxos de autenticação (detalhe)

### Registo — `POST /api/auth/register`

- Body: `username` (3–50), `email`, `password` (≥8).
- Cria user com `isVerified: false`, código 6 dígitos, expiração ~2h.
- **Resposta inclui código de ativação** (fluxo dev; email via Resend é opcional).
- 409 se username/email duplicados.

### Verificação — `POST /api/auth/verify-email`

- Body: `email`, `code`.
- Ativa conta; limpa campos de verificação.
- Header/body `x-drawtale-client: android` (ou `clientType`) → define **`mobileActivatedAt`**.
- Devolve **access + refresh** tokens.

### Login — `POST /api/auth/login`

- Conta tem de estar verificada (403 caso contrário).
- **Studio** (`x-drawtale-client: studio` ou `electron`): exige `deviceId`.
- Se `mobileActivatedAt` e dispositivo **não** está em `trusted_devices`:
  - Cria `DesktopLoginChallenge` (15 min).
  - Resposta: `needsDeviceApproval`, `challengePublicId`, `approvalCode` (plaintext uma vez).
- Caso contrário: emite tokens; Studio regista dispositivo em `trusted_devices`.

### Aprovação desktop

1. Studio: **`GET /api/auth/login-challenge/:publicId`** → `pending` | `expired` | `complete` (tokens uma vez) | `consumed`.
2. Android autenticado: **`POST /api/auth/approve-desktop-login`** com `approvalCode` → grava tokens no challenge, confia dispositivo.

### Refresh — `POST /api/auth/refresh`

- Body: `refreshToken`; valida `tokenUse: 'refresh'`.
- **Validade por defeito:** refresh **32 dias** (`JWT_REFRESH_EXPIRES`) — sessão mantém-se com até ~1 mês de inatividade; cada refresh bem-sucedido renova o prazo (sliding).
- Consulta tabela **`refresh_tokens`** por `jti`; deteta reutilização (token roubado) e revoga família.
- Em rotação bem-sucedida devolve **novo access token** e **novo refresh token**; cliente deve persistir o refresh atualizado (Studio: `safeStorage` via IPC; Android: `expo-secure-store`).
- Se a tabela ainda não existir (BD legada), emite par de tokens sem rotação estrita.

### Cabeçalhos de cliente

| Header | Uso |
|--------|-----|
| `Authorization: Bearer <access>` | Sessão |
| `x-drawtale-client` | `studio` / `android` / `electron` — fluxos específicos |
| `x-viewer-key` | Anónimo nas views (`novelViews`) |

---

## 13. Runtime VN e progresso

### `GET /api/novels/:id/runtime`

- Payload mínimo para executar VN publicada (cenas, diálogos, choices, variáveis, URLs de media).
- Público com JWT opcional.

### Progresso — autenticado

| Endpoint | Função |
|----------|--------|
| GET `.../runtime/progress` | Lista slots guardados |
| POST `.../runtime/progress/save` | Grava estado (variáveis, cena atual, endings) |
| POST `.../runtime/progress/load` | Carrega slot |
| POST `.../runtime/progress/delete` | Apaga slot |

Usado pelo leitor Android em `novel/[id]/read.tsx` e `useVnRuntimeStore`.

---

## 14. Publicação e moderação

### Estados da obra (`visual_novels.status`)

| Status | Significado | Visível no feed / leitor |
|--------|-------------|---------------------------|
| `draft` | Rascunho; autor ainda edita | Não (só autor) |
| `pending_review` | Submetida; aguarda moderador | Não até aprovação |
| `published` | Aprovada e pública | Sim |

### Publicar — `POST /api/novels/publish`

1. Validação (`validateNovelForPublish`) **antes** de alterar o status — falha devolve **422** e a obra mantém-se `draft`.
2. Se o cliente pede `status: published`:
   - **Auto-aprovação** (`resolveAutoApprovePublish` em `src/lib/businessRules.js`) → obra fica **`published`** de imediato; **não** entra na fila.
   - Caso contrário → obra fica **`pending_review`** e é criado registo em **`ModerationQueue`** (`type: age_review`, resultado de `computeAgeRisk`).

### Auto-aprovação vs fila (configuração)

| Ambiente | Comportamento default | Como forçar |
|----------|----------------------|-------------|
| **Local** (`NODE_ENV=development`) | Auto-aprova (sem fila) | `DEV_AUTO_APPROVE_PUBLISH=false` ou `AUTO_APPROVE_PUBLISH=false` para testar `pending_review` |
| **Produção** (ex. Azure `vn-backend`) | **Fila de moderação** (`pending_review`) | Definir **`AUTO_APPROVE_PUBLISH=true`** nas Application Settings do App Service |

**Nota para o projeto (PAP):** enquanto a moderação manual não estiver activa, manter `AUTO_APPROVE_PUBLISH=true` no backend de produção para publicar directo a partir do Studio/Android. Quando quiseres activar revisão humana, remover ou definir `AUTO_APPROVE_PUBLISH=false` — as obras passam a `pending_review` até um admin aprovar em `/api/moderation/queue`.

Variáveis (ver também secção 17):

- **`AUTO_APPROVE_PUBLISH`** — `true`/`false`; aplica-se em **qualquer** `NODE_ENV` (recomendado em Azure).
- **`DEV_AUTO_APPROVE_PUBLISH`** — legado; só relevante se `AUTO_APPROVE_PUBLISH` não estiver definido; em `development` o default implícito é auto-aprovar.

### Studio / Android — o que o utilizador vê

- Resposta de publish inclui `novel.status` (`published` ou `pending_review`).
- No dashboard Studio, badge **「Em revisão」** quando `pending_review` (filtro «Publicadas» inclui ambos).
- Mensagem de sucesso distinta (`pendingReview` nos locales) quando a API devolve `pending_review`.

### `POST /api/novels/:id/publish-check`

- Relatório de prontidão (cenas vazias, ratings, apoio criador) sem publicar.

### Fila moderador — `/api/moderation/queue`

- Lista entradas `pending`; **approve** → novel `published` (+ post comunidade opcional); **reject** → novel permanece fora do feed.
- Só é populada quando **não** há auto-aprovação.

---

## 15. Armazenamento de ficheiros

| Modo | Condição | Localização |
|------|----------|-------------|
| **Azure** | `AZURE_STORAGE_CONNECTION_STRING` válida | Container `AZURE_STORAGE_CONTAINER` (default `assets`) |
| **Local** | Caso contrário | `uploads/` + subpastas em `config/storage.js` |

URLs públicas: **`BASE_URL`** / **`PUBLIC_BASE_URL`**.

Servidas em dev/prod local via **`GET /uploads/...`**.

---

## 16. Email

`email.service.js` — **Resend** quando `RESEND_API_KEY` e `EMAIL_FROM` estão definidos.

O fluxo de registo **atual** devolve o código na resposta JSON; o serviço de email existe para integração futura ou ambientes que o activem explicitamente.

---

## 17. Variáveis de ambiente

| Variável | Obrigatória | Função |
|----------|-------------|--------|
| `DATABASE_URL` | Sim | SQL Server para Prisma |
| `JWT_SECRET` | Sim | Assinatura access (fallback se `JWT_ACCESS_SECRET` ausente) |
| `JWT_ACCESS_SECRET` | Não | Access token (preferido; ver `.env.example`) |
| `JWT_REFRESH_SECRET` | Não | Refresh (default: `JWT_ACCESS_SECRET` → `JWT_SECRET`) |
| `JWT_ACCESS_EXPIRES` / `JWT_ACCESS_EXPIRES_IN` | Não | Ex.: `15m` |
| `JWT_REFRESH_EXPIRES` / `JWT_REFRESH_EXPIRES_IN` | Não | Ex.: `30d` |
| `PORT` | Não | Default `3000` |
| `NODE_ENV` | Não | Logs Prisma em `development` |
| `AUTO_APPROVE_PUBLISH` | Não | `true` → publish imediato (`published`) em qualquer ambiente; omitido em produção → fila `pending_review` |
| `DEV_AUTO_APPROVE_PUBLISH` | Não | Legado; em `development` default auto-aprova se `AUTO_APPROVE_PUBLISH` omitido |
| `CLIENT_ORIGIN` | Não | CORS extra (vírgulas) |
| `BASE_URL` / `PUBLIC_BASE_URL` | Não | URLs de ficheiros |
| `AZURE_STORAGE_CONNECTION_STRING` | Não | Ativa Blob |
| `AZURE_STORAGE_CONTAINER` | Não | Default `assets` |
| `RESEND_API_KEY` | Não | Email |
| `EMAIL_FROM` | Não | Remetente |
| `APPROVAL_CODE_PEPPER` | Não | HMAC do código desktop |
| `TEST_EMAIL` / `TEST_PASSWORD` | Smoke | Credenciais do script smoke |
| `SMOKE_API_BASE` | Smoke | URL da API no teste (default localhost) |

Ver **`.env.example`** na raiz do pacote para lista completa com placeholders.

---

## 18. Scripts, SQL auxiliar e migrações

### `scripts/`

| Script | npm | Uso |
|--------|-----|-----|
| `db-align-all.cjs` | `db:align-all` | **Entrada única:** ratings + reactions + community replies + **social** + verify |
| `apply-ratings-schema.cjs` | `db:align-ratings` | `reading_structure` + `scene_ratings` |
| `apply-reactions-schema.cjs` | `db:align-reactions` | `novel_reactions` |
| `apply-community-comment-replies.cjs` | — | `parent_id` + FK/index em `post_comments` |
| `apply-social-schema.cjs` | — | Perfil social, amizades, chat (`sql/add_social_profile_friends_chat_2026_06_24.sql`) |
| `verify-recent-schema.cjs` | `db:verify-recent` | Verificação schema recente |
| `check-db-schema.cjs` | `db:check` | Tabelas/colunas core |
| `fix-vnassets-trigger.cjs` | `db:fix-vnassets-trigger` | Remove trigger `trg_vn_assets_generate_hash` |
| `smoke-reactions.cjs` | `smoke:reactions` | Smoke API reações |
| `smoke-novel-metadata.cjs` | `smoke:novel-metadata` | Smoke publish/patch |
| `smoke-avatar-upload.cjs` | `smoke:avatar-upload` | Smoke avatar |
| `apply-notifications-table.cjs` | — | Cria `notifications` se em falta (BD muito antiga) |

### `sql/` (patches manuais)

| Ficheiro | Conteúdo |
|----------|-----------|
| `prisma_align_online.sql` | **Canónico** — alinhamento completo (SSMS, com `GO`) |
| `prisma_align_online_nogo.sql` | Igual sem `GO` — para `prisma db execute` |
| `auth_activation_and_desktop.sql` | `mobile_activated_at`, trusted devices, desktop challenges |
| `add_views_and_notifications.sql` | `novel_views`, `notifications` |
| `add_admin_featured_order_2026_05_25.sql` | Favoritos, `featured_order` |
| `add_social_profile_friends_chat_2026_06_24.sql` | Banner, presença, amizades, chat privado |
| `verify_schema_for_features.sql` | Verificação tabelas/colunas (incl. reactions/ratings) |
| `check_tables.sql` | Existência de tabelas comunidade |
| `security_hardening.sql` | Endurecimento opcional |

Migrações Prisma oficiais: **`prisma/migrations/`** (comunidade, views, fórum `20260611120000_add_community`, etc.). Features **reactions/ratings/reading_structure** e patch **`parent_id`** em comentários exigem **`npm run db:align-all`** além de migrate.

---

## 19. Padrões de código e respostas API

- Controladores: **`asyncHandler`** — sem try/catch inline repetido.
- Sucesso/erro de negócio: **`ApiResponse.success()` / `ApiResponse.error()`**.
- Erros de auth global: `{ error: string }` (legado da camada `middleware/auth.middleware.js`).
- Rotas novas devem documentar-se em **`src/docs/openapi.json`** (fonte viva com Swagger).

---

## 20. Integração com Studio e Android

| Cliente | Integração |
|---------|------------|
| **Studio** | Proxy Vite `/api`; header `X-Drawtale-Client: studio`; refresh em `userData/auth/refresh-token.dat` (encriptado); `POST /api/auth/logout` no sign-out; sync projeto; login desktop; **perfil** (banner), **presença** (`usePresenceManager`), **amigos** (`/friends`), **chat** (`/chat`) |
| **Android** | `EXPO_PUBLIC_API_URL`; header `android`; refresh em **SecureStore** (`lib/secureStorage.ts`); runtime VN; approve desktop; **fórum** `/api/communities/*`; **perfil** com banner + presença (`usePresenceStore`); amigos/chat **só API** (UI ainda não); tablet **não** passa pelo backend |

Portas tablet (fora da API): TCP **18766**, UDP **18767** — ver READMEs Studio/Android.

---

## 21. Limitações e lacunas conhecidas

| Item | Estado |
|------|--------|
| `POST /api/progress` | Chamado pelo Android (`useLibraryStore.syncProgressWithBackend`) — **rota não implementada**; usar progresso VN por novel (`/runtime/progress/*`) |
| `GET /api/users/me/favourites` | **Não existe** — biblioteca Android é local + `GET /novels/:id` |
| `GET /api/novels` (lista) | Não inclui `userReaction` / `isFavourited` por item |
| `GET /api/moderation/reports` | Devolve lista vazia |
| Email no registo | Código no JSON por defeito |
| `avgRating` em cards | Com reações ativas, espelha `reactionScore` (ratio gostos); rating 1–5 legado só sem reações |
| Pacote `uuid` | Dependência transitiva (Azure SDK) |
| Schema reactions/ratings/fórum/social | Patches em `db:align-all` além de migrate isolado — usar após clone/restore |
| Amigos/chat no Android | API pronta; ecrãs dedicados ainda não existem (Studio tem `/friends` e `/chat`) |

---

## Referência rápida — tecnologias e motivação

- **Prisma + SQL Server**: modelo relacional rico com migrações tipadas.
- **JWT + refresh**: access curto; refresh longo; desktop com segundo factor no telemóvel.
- **Multer + Sharp**: ingestão controlada e derivados de imagem.
- **Azure opcional**: escalar storage sem mudar contratos HTTP.
- **Swagger**: contrato partilhado entre equipa e clientes.

Documentação irmã: [drawtale-studio/README.md](../drawtale-studio/README.md) · [drawtale-android/README.md](../drawtale-android/README.md) · regras do monorepo [`.cursor/rules/drawtale.mdc`](../.cursor/rules/drawtale.mdc).
