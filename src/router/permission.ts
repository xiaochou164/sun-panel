import type { Router } from 'vue-router'
import { useUserStore } from '@/store/modules/user'
import { getSetupStatus } from '@/api/setup'

export function setupPageGuard(router: Router) {
  router.beforeEach(async (to, from, next) => {
    if (to.path !== '/setup') {
      try {
        const setupStatus = await getSetupStatus()
        if (setupStatus.code === 0 && setupStatus.data.needsSetup) {
          next({ name: 'setup' })
          return
        }
      }
      catch {
        // The normal route guard below still handles an unavailable API.
      }
    }
    // const authStore = useAuthStoreWithout()
    const userStore = useUserStore()
    // 非管理员路由拦截
    if (userStore.userInfo.role !== 1 && to.path.includes('admin'))
      next({ name: '404' })

    else
      next()
  })
}
