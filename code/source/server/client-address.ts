import { isIP } from 'node:net'
import type { IncomingMessage } from 'node:http'
import { ServiceError } from './store.ts'

/** Enable proxy mode only after verifying gateway overwrite behavior and disabling direct ingress. */
export function clientAddress(
  request: IncomingMessage,
  trustedHeader?: string,
) {
  if (!trustedHeader) return request.socket.remoteAddress ?? 'unknown'
  const value = request.headers[trustedHeader]
  if (typeof value !== 'string' || value.length > 1024)
    throw new ServiceError(503, '网关来源校验未就绪。')
  const address = value.split(',').at(-1)?.trim() ?? ''
  if (!isIP(address)) throw new ServiceError(503, '网关来源校验未就绪。')
  return address
}
