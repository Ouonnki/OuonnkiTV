import type { Config, Context } from '@netlify/functions'
import { handlePersistenceRequest } from '../../packages/persistence-core/src/platform/web'

export const config: Config = {
  path: [
    '/api/storage-status',
    '/api/auth/login',
    '/api/auth/logout',
    '/api/auth/session',
    '/api/auth/members',
    '/api/sync',
  ],
}

export default function persistence(request: Request, context: Context) {
  return handlePersistenceRequest(request, process.env, context.ip)
}
