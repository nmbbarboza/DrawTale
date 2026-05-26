# Drawtale Backend

API HTTP REST do ecossistema **Drawtale**: autenticação, sincronização de novels (visual novels), personagens, variáveis, cenas, assets, utilizadores, comunidade (posts e grupos), notificações, runtime/leitura de VN (progresso guardado em slots), contagens de visualizações e moderação. Persistência em **Microsoft SQL Server** via **Prisma** com adapter oficial para MSSQL; ficheiros em **Azure Blob Storage** ou disco local (`uploads/`).

Este serviço é consumido pelo **Drawtale Studio** (desktop) e pela **app Drawtale Android**.

---

## Papel no produto

- **Fonte de verdade** para contas, obras (visual novels), conteúdo editorial, social e metadados.
- **Auth**: registo, verificação de email, login, refresh token, fluxo de aprovação de login desktop via telemóvel.
- **Sync**: endpoints para o Studio sincronizar projetos locais com o servidor (rotas sob `/api/sync`).
- **Leitura / runtime**: payload mínimo para correr uma VN publicada (`GET /api/novels/:id/runtime`), progresso por utilizador com slots (`save` / `load` / `delete`).
- **Assets**: upload com **Multer**, processamento de imagens com **Sharp**, armazenamento configurável (Azure ou pastas locais).
- **Community**: feed de **posts** (`/api/community`), **comunidades** (grupos) em `/api/communities`, comentários em novels, comentários raiz com likes, ratings e favoritos.
- **Notificações**: fila in-app por utilizador em `/api/notifications` (leitura, contagens não lidas).

---

## Stack tecnológica

| Tecnologia | Uso |
|------------|-----|
| **Node.js** | Runtime do servidor HTTP. |
| **Express 5** | Framework HTTP, router, middlewares, JSON body (`limit` elevado para payloads grandes). |
| **Prisma 7** | ORM; schema em `prisma/schema.prisma`; migrações em `prisma/migrations`; cliente gerado e queries tipadas. |
| **@prisma/adapter-mssql** + **mssql** | Driver SQL Server para o cliente Prisma (`DATABASE_URL` estilo `sqlserver://...`). |
| **bcryptjs** | Hash de passwords no registo/login. |
| **jsonwebtoken** | Access token e refresh token (segredos e expiração via env). |
| **cors** | Origens permitidas: `localhost` (dev) + lista em `CLIENT_ORIGIN`. |
| **dotenv** | Carregamento de `.env` em `app.js` / `server.js`. |
| **Multer** | Parsing multipart para uploads. |
| **Sharp** | Redimensionamento / pipelines de imagem nos fluxos de asset. |
| **@azure/storage-blob** | Opcional: upload público de blobs quando a connection string está definida. |
| **resend** | Envio de email (verificação, etc.) quando `RESEND_API_KEY` está definida. |
| **swagger-ui-express** | Documentação interativa em `/api-docs`; especificação em `src/docs/openapi.json`. |

---

## Estrutura de pastas (resumo)

```
drawtale-backend/
├── prisma/
│   ├── schema.prisma           # Modelos (User, VisualNovel, Scene, Character, …)
│   └── migrations/             # Migrações Prisma (histórico da BD)
├── sql/                        # Scripts SQL auxiliares (alinhamento BD / verificação)
├── scripts/                    # Utilitários Node (smoke tests, aplicar patches de schema, …)
├── src/
│   ├── server.js               # Entrada HTTP: porta PORT (default 3000)
│   ├── app.js                  # App Express, CORS, rotas /api, Swagger, 404, errorHandler
│   ├── routes/                 # Routers por domínio (auth, novels, scenes, …)
│   ├── controllers/          # Lógica de pedidos HTTP
│   ├── middlewares/            # auth, roles, upload, errorHandler
│   ├── middleware/             # skipAuthForApiAuthRoutes (catálogo público), multer legado
│   ├── services/               # blob.service, email.service
│   ├── config/                 # jwt, storage, db (compat)
│   ├── lib/                    # prisma singleton, notifications, novelViews, …
│   ├── utils/                  # ApiResponse, asyncHandler, httpError, serializers
│   └── docs/openapi.json        # OpenAPI servida em /openapi.json
├── uploads/                    # Fallback local — criado em runtime
└── prisma.config.ts            # Config Prisma (datasource url via env)
```

---

## Rotas principais (`/api`)

Prefixo global: **`/api`**. Endpoints exatos estão no **OpenAPI** (`GET /openapi.json` ou UI em **`GET /api-docs`**). O middleware **`skipAuthForApiAuthRoutes`** (`src/middleware/auth.middleware.js`) deixa passar sem JWT, entre outros: **`/api/health`**, tudo sob **`/api/auth/*`**, e alguns **GET** de catálogo (lista/detalhe de novels publicadas, runtime read-only, feed **`GET /api/community/posts`**, **`GET /api/communities`**, perfis públicos **`GET /api/users/:id`**, leitura de cenas). O resto exige **Bearer** salvo indicação em contrário nas rotas.

Áreas (conforme `app.js` e routers):

- **`GET /api/health`** — health check.
- **`/api/auth`** — registo, login, refresh, verificação email, resend, desafio login desktop, aprovação, `me`, …
- **`/api/sync`** — sincronização com o Studio.
- **`/api/novels`**, **`/api/novels/:novelId/scenes`**, **`/api/scenes`** — novels e cenas; nas novels: **`/publish`**, **`/mine`**, **`/activity`**, **`GET/PATCH/DELETE`** por id, comentários e ratings em rotas aninhadas; **`GET .../runtime`** e progresso em **`.../runtime/progress/*`**; **`POST .../view`** para registo de visualização (deduplicação; ver `src/lib/novelViews.js`).
- **`/api/assets`** — uploads e metadados de assets.
- **`/api/users`** — utilizadores (`me` autenticado; perfis públicos conforme middleware).
- **`/api/moderation`** — fila de moderação.
- **`/api/community`** — posts do feed (`GET /posts` público; criar/editar com auth).
- **`/api/communities`** — comunidades (grupos): listagem pública opcional com auth fraca, criar, membros, join/leave, apagar.
- **`/api/notifications`** — `mine`, `unread-count`, marcar lidas / todas lidas.
- **`/api/comments`** — apagar comentário, like em comentário (por id).
- **`/api/novels/:novelId/characters`**, **`/api/characters`** — personagens.
- **`/api/novels/:novelId/variables`**, **`/api/variables`** — variáveis de jogo.

### Padrão de resposta

Os controladores devem usar **`ApiResponse.success()`** e **`ApiResponse.error()`** (`src/utils/ApiResponse.js`) para corpo JSON consistente. Erros globais passam pelo **`errorHandler`** (`src/middlewares/errorHandler.js`).

### Async

Controladores usam **`asyncHandler`** para reduzir boilerplate de try/catch (convenção do monorepo).

---

## Autenticação e segurança

- **Access JWT** e **refresh JWT** com segredos distintos opcionais (`JWT_SECRET`, `JWT_REFRESH_SECRET`).
- Durações configuráveis: `JWT_ACCESS_EXPIRES_IN` / `JWT_REFRESH_EXPIRES_IN` (e variantes documentadas em `jwt.js` e `auth.controller.js`).
- **Desktop login**: modelo `DesktopLoginChallenge` associa um `publicId` ao telemóvel; a app aprova com código (pepper opcional `APPROVAL_CODE_PEPPER`).
- Passwords: **bcryptjs** no registo e comparação no login.

---

## Base de dados

- **Provider Prisma**: `sqlserver`.
- **DATABASE_URL** obrigatória (ver `src/lib/prisma.js`): string de conexão para o adapter MSSQL.
- O helper **normaliza** `loginTimeout` / `connectTimeout` na URL: valores < 1000 são assumidos como **segundos** e convertidos para **ms** (evita timeouts de 30 ms por erro de unidade).

Migrações: pasta `prisma/migrations` (definida em `prisma.config.ts`). Comandos habituais Prisma (`migrate`, `generate`) aplicam-se após configurar env. Funcionalidades recentes (ex.: posts de comunidade, views/notifications) têm migrações nomeadas na mesma pasta; scripts adicionais em **`sql/`** servem para alinhar bases já existentes ou verificação manual.

---

## Armazenamento de ficheiros

- **Azure**: se `AZURE_STORAGE_CONNECTION_STRING` estiver definida e válida, uploads vão para o container (`AZURE_STORAGE_CONTAINER`, default `assets`).
- **Local**: caso contrário, ficheiros sob **`uploads/`** com subpastas (`originals`, `thumbnails`, `watermarked`) — ver `src/config/storage.js` e `app.js` (`express.static` em `/uploads`).

**BASE_URL** / **PUBLIC_BASE_URL** influenciam URLs públicas devolvidas ao cliente.

---

## Email

`src/services/email.service.js` usa **Resend** quando **`RESEND_API_KEY`** está definida; **`EMAIL_FROM`** resolve o remetente.

---

## Variáveis de ambiente (referência)

Definir em `.env` na raiz do pacote (nomes inferidos do código — valores concretos são da tua implantação):

| Variável | Função |
|----------|--------|
| `PORT` | Porta HTTP (default `3000`). |
| `DATABASE_URL` | Connection string SQL Server para Prisma adapter. |
| `JWT_SECRET` | Segredo access token (obrigatório para assinar). |
| `JWT_REFRESH_SECRET` | Segredo refresh (fallback: `JWT_SECRET`). |
| `JWT_ACCESS_EXPIRES_IN`, `JWT_REFRESH_EXPIRES_IN` | Duração dos tokens (ex. `15m`, `30d`). |
| `CLIENT_ORIGIN` | Lista separada por vírgulas de origens CORS extra. |
| `BASE_URL` | Base para URLs de ficheiros locais. |
| `PUBLIC_BASE_URL` | Alternativa usada em blob service para URLs públicas. |
| `AZURE_STORAGE_CONNECTION_STRING` | Opcional: ativa Azure Blob. |
| `AZURE_STORAGE_CONTAINER` | Nome do container (default `assets`). |
| `RESEND_API_KEY` | Opcional: envio de email. |
| `EMAIL_FROM` | Remetente para Resend. |
| `APPROVAL_CODE_PEPPER` | Fortalecimento do código de aprovação desktop (fallbacks no auth controller). |
| `NODE_ENV` | `development` ativa logs Prisma mais verbosos. |

---

## Como executar em desenvolvimento

```bash
npm install
# Configurar .env (DATABASE_URL, JWT_SECRET, ...)
npx prisma generate
npm run dev   # node src/server.js
```

### Scripts (`package.json`)

- `npm run dev` / `npm start` — inicia `src/server.js` (sem watcher).
- `npm run smoke:novel-metadata` — smoke test (`scripts/smoke-novel-metadata.cjs`).
- `npm test` — placeholder (`Error: no test specified`).

Na pasta **`scripts/`** existem ainda utilitários como verificação de schema e aplicação de tabelas de notificações (útil se uma BD legada não tiver sido migrada só com Prisma); ver ficheiros `.cjs` e comentários no topo de cada um.

O servidor escuta em **`http://localhost:3000`** (ou `PORT`). A raiz `GET /` devolve JSON com links úteis (Swagger, health, auth).

### Integração com o Studio (CORS)

Por defeito são aceites origens como `http://localhost:5173` (Vite) e `http://localhost:3000`. Para outros clientes, usar **`CLIENT_ORIGIN`**.

---

## Documentação OpenAPI / Swagger

- **UI**: `GET /api-docs`
- **JSON**: `GET /openapi.json`

Útil para contratos estáveis com o Studio e com a app Android. Se o OpenAPI estiver desfasado de rotas novas, a fonte de verdade para caminhos exatos é `src/app.js` e `src/routes/*`.

---

## Relação com outros pacotes

| Cliente | Como usa o backend |
|---------|-------------------|
| **drawtale-studio** | `axios` no renderer (proxy Vite em dev para `/api`) + IPC `sync-to-backend` no processo principal para enviar projeto com token. |
| **drawtale-android** | `axios` contra a mesma API; login, ativação, aprovação desktop, leitura de novels, feed e notificações. |

---

## Tecnologias: porquê (resumo)

- **Prisma + SQL Server**: modelo relacional rico (novels, cenas, personagens, progresso, moderação, comunidades, notificações) com migrations e type-safety no Node.
- **JWT + refresh**: access curto e refresh longo reduzem risco de token roubado; fluxo desktop reforça com segundo factor no dispositivo.
- **Multer + Sharp**: ingestão controlada de ficheiros e derivados (miniaturas, marcas d’água) no mesmo stack.
- **Azure opcional**: escalar storage e CDN sem alterar a API pública dos assets.
- **Swagger**: documentação viva para equipa e integrações.
