import { get, post } from '@/utils/request'

export function getSetupStatus() {
  return get<{ needsSetup: boolean; allowRegistration: boolean }>({ url: '/setup/status' })
}

export function createInitialAdmin(data: { username: string; password: string; name: string }) {
  return post<{ id: number; username: string; name: string; token: string }>({ url: '/setup', data })
}
