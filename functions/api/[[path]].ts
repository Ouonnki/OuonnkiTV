import { handlePersistenceRequest } from '../../packages/persistence-core/src/platform/web'

interface Context {
  request: Request
  env: Record<string, string | undefined>
}

export function onRequest({ request, env }: Context) {
  return handlePersistenceRequest(request, env, request.headers.get('CF-Connecting-IP'))
}
