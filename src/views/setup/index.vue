<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { AuthShell, LineIcon } from '@/components/common'
import { createInitialAdmin, getSetupStatus } from '@/api/setup'
import { useAuthStore } from '@/store'
import { router } from '@/router'
import { t } from '@/locales'

const authStore = useAuthStore()
const loading = ref(false)
const error = ref('')
const showPassword = ref(false)
const form = ref({ username: '', name: '', password: '', confirmPassword: '' })

const subtitle = computed(() => t('ange.setup.subtitle'))

onMounted(async () => {
  try {
    const status = await getSetupStatus()
    if (status.code === 0 && !status.data.needsSetup)
      await router.replace({ path: '/login' })
  }
  catch {
    // The setup form can still submit; the API enforces one-time initialization.
  }
})

async function submit() {
  if (loading.value)
    return
  error.value = ''
  const username = form.value.username.trim()
  const name = form.value.name.trim()
  if (username.length < 3) {
    error.value = t('ange.setup.usernameHint')
    return
  }
  if (form.value.password.length < 8) {
    error.value = t('ange.setup.passwordHint')
    return
  }
  if (form.value.password !== form.value.confirmPassword) {
    error.value = t('ange.setup.passwordMismatch')
    return
  }

  loading.value = true
  try {
    const result = await createInitialAdmin({
      username,
      name: name || username,
      password: form.value.password,
    })
    if (result.code !== 0) {
      const key = `apiErrorCode.${result.code}`
      const translated = t(key)
      error.value = translated === key ? t('ange.setup.failed') : translated
      return
    }
    authStore.setToken(result.data.token)
    authStore.setUserInfo(result.data)
    await router.push('/')
  }
  catch {
    error.value = t('common.networkError')
  }
  finally {
    loading.value = false
  }
}
</script>

<template>
  <AuthShell :subtitle="subtitle" :show-public-link="false">
    <form class="auth-form" novalidate @submit.prevent="submit">
      <div class="auth-field">
        <label class="auth-label" for="setup-username">{{ $t('ange.auth.username') }}</label>
        <div class="auth-input-wrap">
          <LineIcon name="user-round" :size="16" />
          <input
            id="setup-username"
            v-model.trim="form.username"
            type="text"
            name="username"
            autocomplete="username"
            autocapitalize="off"
            spellcheck="false"
            :placeholder="$t('ange.setup.usernamePlaceholder')"
          >
        </div>
      </div>

      <div class="auth-field">
        <label class="auth-label" for="setup-name">{{ $t('ange.setup.name') }}</label>
        <div class="auth-input-wrap">
          <LineIcon name="type" :size="16" />
          <input
            id="setup-name"
            v-model.trim="form.name"
            type="text"
            name="name"
            autocomplete="name"
            :placeholder="$t('ange.setup.namePlaceholder')"
          >
        </div>
      </div>

      <div class="auth-field">
        <label class="auth-label" for="setup-password">{{ $t('ange.auth.password') }}</label>
        <div class="auth-input-wrap">
          <LineIcon name="lock" :size="16" />
          <input
            id="setup-password"
            v-model="form.password"
            :type="showPassword ? 'text' : 'password'"
            name="new-password"
            autocomplete="new-password"
            :placeholder="$t('ange.setup.passwordPlaceholder')"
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

      <div class="auth-field">
        <label class="auth-label" for="setup-confirm">{{ $t('ange.setup.confirm') }}</label>
        <div class="auth-input-wrap">
          <LineIcon name="shield-check" :size="16" />
          <input
            id="setup-confirm"
            v-model="form.confirmPassword"
            :type="showPassword ? 'text' : 'password'"
            name="confirm-password"
            autocomplete="new-password"
            :placeholder="$t('ange.setup.confirmPlaceholder')"
          >
        </div>
      </div>

      <div v-if="error" class="auth-error" role="alert">
        <LineIcon name="circle-alert" :size="15" />
        <span>{{ error }}</span>
      </div>

      <button type="submit" class="auth-submit" :disabled="loading">
        <span v-if="loading" class="auth-spinner" aria-hidden="true" />
        <LineIcon v-else name="shield-check" :size="16" />
        {{ loading ? $t('ange.setup.creating') : $t('ange.setup.submit') }}
      </button>

      <p class="auth-hint">{{ $t('ange.setup.hint') }}</p>
    </form>
  </AuthShell>
</template>
