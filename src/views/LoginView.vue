<script setup lang="ts">
import { LogInOutline, PersonAddOutline } from '@vicons/ionicons5'
import { useMessage } from 'naive-ui'
import { onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { isAdmin, login, register } from '@/api/auth'
import { ApiError, api } from '@/api/client'

const route = useRoute()
const router = useRouter()
const message = useMessage()

const tab = ref<'login' | 'register'>('login')
const username = ref('')
const password = ref('')

const regUsername = ref('')
const regPassword = ref('')
const regInviteCode = ref('')

const submitting = ref(false)
const configLoading = ref(true)
const registrationEnabled = ref(false)
const oidcEnabled = ref(false)

onMounted(async () => {
  try {
    const [oidcRes, authRes] = await Promise.all([
      api.oidcConfig().catch(() => ({ enabled: false })),
      api.authConfig().catch(() => ({ registration_enabled: false })),
    ])
    oidcEnabled.value = oidcRes.enabled
    registrationEnabled.value = !oidcRes.enabled && authRes.registration_enabled
  } finally {
    configLoading.value = false
  }
})

/** 仅放行站内相对路径，拦截外部跳转（//evil.com）与 /login 自循环。 */
function safeRedirect(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  if (!raw.startsWith('/') || raw.startsWith('//')) return null
  if (raw === '/login' || raw.startsWith('/login?')) return null
  return raw
}

function loginWithOidc() {
  const safe = safeRedirect(route.query.redirect)
  const next = safe ? `/web${safe}` : '/web/'
  window.location.assign(`/api/v1/auth/oidc/login?next=${encodeURIComponent(next)}`)
}

function land(fallback: 'media' | 'dashboard') {
  const safe = safeRedirect(route.query.redirect)
  void router.push(safe ?? { name: fallback })
}

async function submitLogin() {
  if (!username.value || !password.value) {
    message.warning('请输入用户名和密码')
    return
  }
  submitting.value = true
  try {
    await login(username.value, password.value)
    land(isAdmin.value ? 'dashboard' : 'media')
  } catch (e) {
    message.error(e instanceof ApiError ? e.message : '登录失败')
  } finally {
    submitting.value = false
  }
}

async function submitRegister() {
  if (!regUsername.value || !regPassword.value || !regInviteCode.value) {
    message.warning('请填写用户名、密码和邀请码')
    return
  }
  submitting.value = true
  try {
    await register(regUsername.value, regPassword.value, regInviteCode.value)
    land('media')
  } catch (e) {
    message.error(e instanceof ApiError ? e.message : '注册失败')
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <div class="auth-stage">
    <div class="ambient-glow" aria-hidden="true" />
    <div class="auth-panel">
      <div class="brand-lockup">
        <div class="brand-badge">F</div>
        <h1 class="brand-title">funflix</h1>
        <p class="brand-sub">影视网盘资源聚合检索与可用性索引</p>
      </div>

      <n-card size="large" class="card">
        <div v-if="configLoading" style="display: flex; justify-content: center; padding: 32px 0">
          <n-spin size="medium" />
        </div>
        <n-button v-else-if="oidcEnabled" type="primary" size="large" block @click="loginWithOidc">
          <template #icon><n-icon><LogInOutline /></n-icon></template>
          使用统一账号登录
        </n-button>
        <n-tabs v-else v-model:value="tab" type="line" animated>
          <n-tab-pane name="login" tab="登录">
            <n-form @submit.prevent="submitLogin">
              <n-form-item label="用户名" :show-feedback="false">
                <n-input
                  v-model:value="username"
                  placeholder="用户名"
                  :input-props="{ autocomplete: 'username' }"
                />
              </n-form-item>
              <n-form-item label="密码" :show-feedback="false" class="mt">
                <n-input
                  v-model:value="password"
                  type="password"
                  show-password-on="click"
                  placeholder="密码"
                  :input-props="{ autocomplete: 'current-password' }"
                />
              </n-form-item>
              <n-button
                type="primary"
                attr-type="submit"
                size="large"
                block
                class="mt-lg"
                :loading="submitting"
              >
                <template #icon><n-icon><LogInOutline /></n-icon></template>
                进入站点
              </n-button>
            </n-form>
            <n-text depth="3" class="hint">
              本站需要口令访问。「运维」区按账号角色开放，管理员登录后自动可见。
            </n-text>
          </n-tab-pane>

          <n-tab-pane v-if="registrationEnabled" name="register" tab="注册">
            <n-form @submit.prevent="submitRegister">
              <n-form-item label="用户名" :show-feedback="false">
                <n-input
                  v-model:value="regUsername"
                  placeholder="用户名"
                  :input-props="{ autocomplete: 'username' }"
                />
              </n-form-item>
              <n-form-item label="密码" :show-feedback="false" class="mt">
                <n-input
                  v-model:value="regPassword"
                  type="password"
                  show-password-on="click"
                  placeholder="至少 6 位"
                  :input-props="{ autocomplete: 'new-password' }"
                />
              </n-form-item>
              <n-form-item label="邀请码" :show-feedback="false" class="mt">
                <n-input
                  v-model:value="regInviteCode"
                  placeholder="邀请码"
                  :input-props="{ autocomplete: 'off' }"
                />
              </n-form-item>
              <n-button
                type="primary"
                attr-type="submit"
                size="large"
                block
                class="mt-lg"
                :loading="submitting"
              >
                <template #icon><n-icon><PersonAddOutline /></n-icon></template>
                注册并进入
              </n-button>
            </n-form>
            <n-text depth="3" class="hint">注册需要邀请码，向站点维护者索取。</n-text>
          </n-tab-pane>
        </n-tabs>
      </n-card>
    </div>
  </div>
</template>

<style scoped>
.auth-stage {
  position: relative;
  flex: 1;
  min-height: 100dvh;
  width: 100%;
  padding: 24px 16px;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
}
.ambient-glow {
  position: absolute;
  width: 640px;
  height: 640px;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -56%);
  background: radial-gradient(
    circle,
    var(--accent-glow) 0%,
    rgba(109, 94, 248, 0.06) 45%,
    transparent 72%
  );
  pointer-events: none;
  filter: blur(20px);
}
.auth-panel {
  position: relative;
  z-index: 1;
  width: 100%;
  max-width: 390px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 22px;
}
.brand-lockup {
  text-align: center;
}
.brand-badge {
  width: 48px;
  height: 48px;
  margin: 0 auto 12px;
  border-radius: 14px;
  background: linear-gradient(135deg, #6d5ef8, #a78bfa);
  color: #fff;
  font-size: 22px;
  font-weight: 800;
  display: flex;
  align-items: center;
  justify-content: center;
  box-shadow: 0 10px 28px var(--accent-glow);
}
.brand-title {
  margin: 0;
  font-size: 24px;
  font-weight: 700;
  letter-spacing: 0.4px;
}
.brand-sub {
  margin: 6px 0 0;
  font-size: 13px;
  opacity: 0.62;
}
.card {
  width: 100%;
  box-shadow: var(--shadow-lg), var(--rim-highlight);
}
.mt {
  margin-top: 14px;
}
.mt-lg {
  margin-top: 20px;
}
.hint {
  display: block;
  margin-top: 16px;
  font-size: 12px;
  line-height: 1.6;
}
</style>
