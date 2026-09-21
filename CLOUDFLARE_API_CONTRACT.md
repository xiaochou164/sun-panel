# Cloudflare API contract

The Worker keeps the legacy `/api` prefix, HTTP methods, request field names, and `{ code, msg, data }` envelope. `data.list` and `data.count` are retained for list endpoints.

| Legacy route family | Worker handler | Auth | Status |
| --- | --- | --- | --- |
| `/login`, `/logout` | `worker/routes/api.ts` | public/session | migrated |
| `/user/*` | `worker/routes/api.ts` | session/public mode | migrated |
| `/panel/itemIconGroup/*` | `worker/routes/api.ts` | public mode/session | migrated |
| `/panel/itemIcon/*` | `worker/routes/api.ts` | public mode/session | migrated |
| `/panel/userConfig/*` | `worker/routes/api.ts` | public mode/session | migrated |
| `/system/moduleConfig/*` | `worker/routes/api.ts` | public mode/session | migrated |
| `/file/*` and `/uploads/*` | `worker/routes/api.ts`, `worker/index.ts` | session/opaque R2 URL | migrated |
| `/openness/*`, `/about`, `/notice/*` | `worker/routes/api.ts` | public | migrated |
| `/system/sso/*` | `worker/routes/api.ts` | public/session/admin | migrated with secret bindings |
| `/system/monitor/*` | `worker/routes/api.ts` | public/session | platform adapted: host monitoring unsupported |
| `/openapi/*` | `worker/routes/api.ts` | session/API key | migrated |
| `/mcp` | `worker/routes/mcp.ts` | API key | migrated |

The legacy `token` header and `Authorization: Bearer` are both accepted. Production secrets are read from Wrangler/Cloudflare Secret bindings and never from D1.
