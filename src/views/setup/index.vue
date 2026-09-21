<script setup lang="ts">
import { NButton, NCard, NForm, NFormItem, NGradientText, NInput, useMessage } from 'naive-ui'
import { ref } from 'vue'
import { createInitialAdmin } from '@/api/setup'
import { useAuthStore } from '@/store'
import { router } from '@/router'

const authStore = useAuthStore()
const message = useMessage()
const loading = ref(false)
const form = ref({ username: '', name: '', password: '', confirmPassword: '' })

async function submit() {
  if (form.value.password.length < 8 || form.value.password !== form.value.confirmPassword) {
    message.error('Use a password of at least 8 characters and confirm it exactly.')
    return
  }
  loading.value = true
  try {
    const result = await createInitialAdmin({ username: form.value.username, name: form.value.name || form.value.username, password: form.value.password })
    if (result.code !== 0)
      return
    authStore.setToken(result.data.token)
    authStore.setUserInfo(result.data)
    message.success('Administrator created.')
    await router.push('/')
  }
  finally {
    loading.value = false
  }
}
</script>

<template>
  <div class="login-container">
    <NCard class="login-card" style="border-radius: 20px;">
      <div class="login-title mb-5">
        <NGradientText :size="30" type="success" class="!font-bold">Sun-Panel setup</NGradientText>
      </div>
      <p class="mb-5 text-slate-500">Create the first administrator. No default production password is created.</p>
      <NForm :model="form" @submit.prevent="submit">
        <NFormItem label="Username"><NInput v-model:value="form.username" autocomplete="username" /></NFormItem>
        <NFormItem label="Display name"><NInput v-model:value="form.name" autocomplete="name" /></NFormItem>
        <NFormItem label="Password"><NInput v-model:value="form.password" type="password" autocomplete="new-password" /></NFormItem>
        <NFormItem label="Confirm"><NInput v-model:value="form.confirmPassword" type="password" autocomplete="new-password" /></NFormItem>
        <NButton type="primary" block :loading="loading" @click="submit">Create administrator</NButton>
      </NForm>
    </NCard>
  </div>
</template>

<style scoped>
.login-container { padding: 20px; display: flex; justify-content: center; align-items: center; min-height: 100vh; background-color: #f2f6ff; }
.login-card { width: min(520px, 100%); }
.login-title { text-align: center; }
</style>
