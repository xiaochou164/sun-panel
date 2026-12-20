<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { login } from '@/api'
import { useAuthStore } from '@/store'
import { AuthShell, LineIcon } from '@/components/common'
import { router } from '@/router'
import { t } from '@/locales'
import { getProviders } from '@/api/system/sso'
import type { SsoProvider } from '@/api/system/sso'
import { post } from '@/utils/request'
import { getSetupStatus } from '@/api/setup'

const authStore = useAuthStore()
const loading = ref(false)
const error = ref('')
const showPassword = ref(false)
const ssoProviders = ref<SsoProvider[]>([])

const subtitle = computed(() => t('ange.auth.tagline'))

const form = ref<Login.LoginReqest>({
  username: '',
  password: '',
})

onMounted(async () => {
  try {
    const setupStatus = await getSetupStatus()
    if (setupStatus.code === 0 && setupStatus.data.needsSetup) {
      await router.replace({ path: '/setup' })
      return
    }
  }
  catch {
    // Keep the login form available if the status endpoint is temporarily unreachable.
  }

  // Check for SSO callback token in URL hash
  const hash = window.location.hash
  if (hash.includes('?')) {
    const searchParams = new URLSearchParams(hash.split('?')[1])
    const ssoToken = searchParams.get('ssoToken')
    const ssoError = searchParams.get('ssoError')

    if (ssoError) {
      if (ssoError === 'Bind success') {
        router.push({ path: '/' })
      }
      else {
        error.value = decodeURIComponent(ssoError)
      }
    }

    if (ssoToken) {
      loading.value = true
      authStore.setToken(ssoToken)

      try {
        const userInfoRes = await post<any>({ url: '/user/getInfo' })
        if (userInfoRes.code === 0) {
          authStore.setUserInfo(userInfoRes.data)
          router.push({ path: '/' })
        }
        else {
          error.value = t('ange.auth.ssoFailed')
          authStore.removeToken()
        }
      }
      catch {
        authStore.removeToken()
      }
      finally {
        loading.value = false
      }
    }
  }

  try {
    const res = await getProviders()
    if (res.code === 0 && res.data)
      ssoProviders.value = res.data
  }
  catch {
    // SSO is optional.
  }
})

function goSsoLogin(provider: string) {
  window.location.href = `/api/system/sso/login/${provider}`
}

async function loginPost() {
  error.value = ''
  if (!form.value.username.trim() || !form.value.password) {
    error.value = t('ange.auth.required')
    return
  }
  loading.value = true
  try {
    const res = await login<Login.LoginResponse>(form.value)
    if (res.code === 0) {
      authStore.setToken(res.data.token)
      authStore.setUserInfo(res.data)
      await router.push({ path: '/' })
    }
    else if (res.code !== 1001) {
      const key = `apiErrorCode.${res.code}`
      const translated = t(key)
      error.value = translated === key ? t('ange.auth.failed') : translated
    }
  }
  catch {
    error.value = t('common.networkError')
  }
  finally {
    loading.value = false
  }
}

function handleSubmit() {
  if (loading.value)
    return
  loginPost()
}
</script>

<template>
  <AuthShell :subtitle="subtitle">
    <form class="auth-form" novalidate @submit.prevent="handleSubmit">
      <div class="auth-field">
        <label class="auth-label" for="login-username">{{ $t('ange.auth.username') }}</label>
        <div class="auth-input-wrap">
          <LineIcon name="user-round" :size="16" />
          <input
            id="login-username"
            v-model.trim="form.username"
            type="text"
            name="username"
            autocomplete="username"
            autocapitalize="off"
            spellcheck="false"
            :placeholder="$t('login.usernamePlaceholder')"
            :aria-invalid="Boolean(error)"
          >
        </div>
      </div>

      <div class="auth-field">
        <label class="auth-label" for="login-password">{{ $t('ange.auth.password') }}</label>
        <div class="auth-input-wrap">
          <LineIcon name="lock" :size="16" />
          <input
            id="login-password"
            v-model="form.password"
            :type="showPassword ? 'text' : 'password'"
            name="password"
            autocomplete="current-password"
            :placeholder="$t('login.passwordPlaceholder')"
            :aria-invalid="Boolean(error)"
          >
          <button
            type="button"
            class="auth-eye"
            :aria-label="showPassword ? $t('ange.auth.hidePassword') : $t('ange.auth.showPassword')"
            :title="showPassword ? $t('ange.auth.hidePassword') : $t('ange.auth.showPassword')"
            @click="showPassword = !showPassword"
          >
            <LineIcon :name="showPassword ? 'eye-off' : 'eye'" :size="16" />
          </button>
        </div>
      </div>

      <div v-if="error" class="auth-error" role="alert">
        <LineIcon name="circle-alert" :size="15" />
        <span>{{ error }}</span>
      </div>

      <button type="submit" class="auth-submit" :disabled="loading">
        <span v-if="loading" class="auth-spinner" aria-hidden="true" />
        <LineIcon v-else name="log-in" :size="16" />
        {{ loading ? $t('ange.auth.loggingIn') : $t('login.loginButton') }}
      </button>

      <template v-if="ssoProviders.length > 0">
        <div class="auth-divider">{{ $t('ange.auth.or') }}</div>
        <div class="auth-sso">
          <button
            v-for="provider in ssoProviders"
            :key="provider.provider"
            type="button"
            class="auth-sso-btn"
            @click="goSsoLogin(provider.provider)"
          >
            <LineIcon :name="provider.provider === 'github' ? 'key-round' : 'shield'" :size="15" />
            {{ provider.name }}
          </button>
        </div>
      </template>
    </form>
  </AuthShell>
</template>
