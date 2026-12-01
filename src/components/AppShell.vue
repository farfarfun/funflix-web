<script setup lang="ts">
import {
  BookOutline,
  CloudDownloadOutline,
  CloudUploadOutline,
  DocumentTextOutline,
  LayersOutline,
  LogInOutline,
  LogOutOutline,
  MenuOutline,
  MoonOutline,
  SearchOutline,
  ShieldCheckmarkOutline,
  SpeedometerOutline,
  SunnyOutline,
} from '@vicons/ionicons5'
import type { DropdownOption, MenuOption } from 'naive-ui'
import { NIcon, useLoadingBar, useMessage } from 'naive-ui'
import type { Component } from 'vue'
import { computed, defineAsyncComponent, h, nextTick, onUnmounted, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'

import { authError, currentUser, isAdmin, isAuthenticated, logout } from '@/api/auth'
import { pageHeading } from '@/composables/usePageHeading'

// 仅管理员使用，按需懒加载以减小访客与登录页首屏体积
const JobsDrawer = defineAsyncComponent(() => import('@/components/JobsDrawer.vue'))

defineProps<{ dark: boolean }>()
defineEmits<{ toggleTheme: [] }>()

const route = useRoute()
const router = useRouter()
const message = useMessage()
const loadingBar = useLoadingBar()

const removeBefore = router.beforeEach(() => {
  loadingBar.start()
})
const removeAfter = router.afterEach(() => {
  loadingBar.finish()
})
const removeError = router.onError(() => {
  loadingBar.error()
})
onUnmounted(() => {
  removeBefore()
  removeAfter()
  removeError()
})

// 登录态探测（fetchMe）遇到网络故障 / 后端 500 时不会悄悄把人判成未登录，
// 而是落到这里——用 toast 把「服务暂不可达」和「确实没登录」区分开给用户看。
watch(
  authError,
  (err) => {
    if (err) message.error(`登录状态检查失败：${err.message}`)
  },
  { immediate: true },
)

const mobileMenuOpen = ref(false)
const jobsDrawerOpen = ref(false)
const activeJobsCount = ref(0)
const isLoginRoute = computed(() => route.name === 'login')

async function handleLogout() {
  try {
    await logout()
  } catch (err) {
    message.warning(`退出接口异常：${err instanceof Error ? err.message : String(err)}`)
  } finally {
    void router.push({ name: 'login' })
  }
}

function renderIcon(icon: Component) {
  return () => h(NIcon, null, { default: () => h(icon) })
}

function link(name: string, label: string) {
  return () => h(RouterLink, { to: { name } }, { default: () => label })
}

interface Entry {
  key: string
  label: string
  icon: Component
}
const GROUPS: { group: string; entries: Entry[] }[] = [
  {
    group: '发现',
    entries: [{ key: 'media', label: '作品检索', icon: SearchOutline }],
  },
  {
    group: '运维',
    entries: [
      { key: 'dashboard', label: '流水线大盘', icon: SpeedometerOutline },
      { key: 'sources', label: '采集源', icon: CloudUploadOutline },
      { key: 'raw', label: '原始文本', icon: DocumentTextOutline },
      { key: 'providers', label: '网盘管理', icon: ShieldCheckmarkOutline },
      { key: 'resources', label: '网盘资源', icon: CloudDownloadOutline },
    ],
  },
]

const visibleGroups = computed(() => GROUPS.filter((g) => g.group !== '运维' || isAdmin.value))

const drawerMenuOptions = computed<MenuOption[]>(() =>
  visibleGroups.value.map((g) => ({
    type: 'group',
    label: g.group,
    key: `g-${g.group}`,
    children: g.entries.map((e) => ({
      label: link(e.key, e.label),
      key: e.key,
      icon: renderIcon(e.icon),
    })),
  })),
)

const activeKey = computed(() => {
  const name = String(route.name ?? '')
  return name === 'media-detail' ? 'media' : name
})

// 只在二级详情页显示顶栏面包屑：一级页面导航项本身已高亮，避免在 1280px 屏下与导航争夺宽度
const detailBreadcrumb = computed(() => {
  if (route.name === 'media-detail') {
    return pageHeading.value ?? '加载中…'
  }
  return null
})

const userInitial = computed(() => {
  const name = currentUser.value?.username?.trim() ?? ''
  return name ? name[0]!.toUpperCase() : 'U'
})

const userMenuOptions = computed<DropdownOption[]>(() => [
  {
    key: 'identity',
    label: `${currentUser.value?.username ?? ''}（${isAdmin.value ? '管理员' : '访客'}）`,
    disabled: true,
  },
  { type: 'divider', key: 'div' },
  {
    key: 'logout',
    label: '退出登录',
    icon: renderIcon(LogOutOutline),
  },
])

function onUserMenuSelect(key: string) {
  if (key === 'logout') void handleLogout()
}

watch(
  () => route.path,
  () => {
    mobileMenuOpen.value = false
    void nextTick(() => {
      document.querySelector<HTMLElement>('#main-content')?.focus({ preventScroll: true })
    })
  },
)
</script>

<template>
  <div class="shell" :class="{ 'shell-auth': isLoginRoute }">
    <a class="skip-link" href="#main-content">跳到主要内容</a>

    <!-- 登录页采用沉浸式无导航布局，仅右上角保留主题切换 -->
    <div v-if="isLoginRoute" class="auth-floating-bar">
      <n-tooltip>
        <template #trigger>
          <n-button
            quaternary
            circle
            :aria-label="dark ? '切换到浅色' : '切换到深色'"
            @click="$emit('toggleTheme')"
          >
            <n-icon size="18">
              <MoonOutline v-if="!dark" />
              <SunnyOutline v-else />
            </n-icon>
          </n-button>
        </template>
        {{ dark ? '切换到浅色' : '切换到深色' }}
      </n-tooltip>
    </div>

    <header v-else class="navbar">
      <div class="navbar-inner">
        <div class="nav-left">
          <RouterLink :to="{ name: 'media' }" class="brand">
            <div class="brand-mark">F</div>
            <span class="brand-name">funflix</span>
          </RouterLink>

          <nav class="nav-links" aria-label="主导航">
            <template v-for="(g, gi) in visibleGroups" :key="g.group">
              <span v-if="gi > 0" class="nav-sep" aria-hidden="true" />
              <RouterLink
                v-for="e in g.entries"
                :key="e.key"
                :to="{ name: e.key }"
                class="nav-link"
                :class="{ active: activeKey === e.key }"
              >
                {{ e.label }}
              </RouterLink>
            </template>
          </nav>
        </div>

        <div class="nav-center">
          <span v-if="detailBreadcrumb" class="crumb">
            <span class="crumb-group">作品检索</span>
            <span class="crumb-sep">/</span>
            <span class="crumb-label">{{ detailBreadcrumb }}</span>
          </span>
        </div>

        <div class="nav-right">
          <n-button
            quaternary
            circle
            class="hamburger"
            aria-label="打开导航"
            aria-controls="mobile-nav"
            :aria-expanded="mobileMenuOpen"
            @click="mobileMenuOpen = true"
          >
            <n-icon size="18"><MenuOutline /></n-icon>
          </n-button>

          <n-space :size="4" align="center">
            <n-tooltip>
              <template #trigger>
                <n-button
                  quaternary
                  circle
                  :aria-label="dark ? '切换到浅色' : '切换到深色'"
                  @click="$emit('toggleTheme')"
                >
                  <n-icon size="18">
                    <MoonOutline v-if="!dark" />
                    <SunnyOutline v-else />
                  </n-icon>
                </n-button>
              </template>
              {{ dark ? '切换到浅色' : '切换到深色' }}
            </n-tooltip>

            <n-tooltip v-if="isAdmin">
              <template #trigger>
                <n-badge :value="activeJobsCount" :max="99" :show="activeJobsCount > 0">
                  <n-button
                    quaternary
                    circle
                    aria-label="打开后台任务中心"
                    @click="jobsDrawerOpen = true"
                  >
                    <n-icon size="18"><LayersOutline /></n-icon>
                  </n-button>
                </n-badge>
              </template>
              后台任务中心
            </n-tooltip>

            <n-tooltip v-if="isAdmin">
              <template #trigger>
                <n-button
                  quaternary
                  circle
                  tag="a"
                  href="/docs"
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="打开接口文档"
                >
                  <n-icon size="18"><BookOutline /></n-icon>
                </n-button>
              </template>
              接口文档
            </n-tooltip>

            <n-dropdown
              v-if="isAuthenticated"
              trigger="click"
              :options="userMenuOptions"
              @select="onUserMenuSelect"
            >
              <button
                type="button"
                class="user-pill"
                :aria-label="`当前账号 ${currentUser?.username ?? ''}`"
              >
                <span class="user-avatar" :class="{ admin: isAdmin }">{{ userInitial }}</span>
                <span class="user-name">{{ currentUser?.username }}</span>
                <span v-if="isAdmin" class="role-dot" title="管理员" />
              </button>
            </n-dropdown>

            <n-tooltip v-else>
              <template #trigger>
                <n-button quaternary circle aria-label="登录" @click="router.push({ name: 'login' })">
                  <n-icon size="18"><LogInOutline /></n-icon>
                </n-button>
              </template>
              登录
            </n-tooltip>
          </n-space>
        </div>
      </div>
    </header>

    <main id="main-content" class="content" :class="{ 'content-auth': isLoginRoute }" tabindex="-1">
      <RouterView v-slot="{ Component }">
        <transition name="fade" mode="out-in">
          <component :is="Component" />
        </transition>
      </RouterView>
    </main>

    <footer v-if="!isLoginRoute" class="site-footer">
      <p>
        本站内容均整理自互联网公开信息，仅提供检索与索引，不存储或上传资源文件。如有侵权，
        <a
          href="https://github.com/farfarfun/funflix/issues/new"
          target="_blank"
          rel="noopener noreferrer"
        >
          联系删除
        </a>。
      </p>
    </footer>

    <n-drawer id="mobile-nav" v-model:show="mobileMenuOpen" placement="left" :width="260" class="mobile-drawer">
      <n-drawer-content title="funflix" closable :native-scrollbar="false">
        <n-menu :value="activeKey" :options="drawerMenuOptions" :indent="16" />
      </n-drawer-content>
    </n-drawer>

    <JobsDrawer
      v-if="isAdmin"
      v-model:show="jobsDrawerOpen"
      @active-count="(n: number) => (activeJobsCount = n)"
    />
  </div>
</template>

<style scoped>
.shell {
  min-height: 100dvh;
  display: flex;
  flex-direction: column;
}
.auth-floating-bar {
  position: fixed;
  top: 16px;
  right: 20px;
  z-index: 20;
}
.skip-link {
  position: fixed;
  z-index: 100;
  top: 8px;
  left: 8px;
  padding: 8px 12px;
  border-radius: var(--radius-sm);
  background: var(--surface-1);
  color: inherit;
  text-decoration: none;
  transform: translateY(-160%);
  transition: transform 0.15s var(--ease);
}
.skip-link:focus {
  transform: translateY(0);
}
.navbar {
  position: sticky;
  top: 0;
  z-index: 10;
  height: 56px;
  border-bottom: 1px solid var(--border-subtle);
  background: var(--nav-surface);
  backdrop-filter: blur(14px);
  box-shadow: var(--rim-highlight);
}
.navbar-inner {
  height: 100%;
  max-width: 1600px;
  margin: 0 auto;
  padding: 0 24px;
  display: flex;
  align-items: center;
  gap: 16px;
}
.brand {
  flex: none;
  display: flex;
  align-items: center;
  gap: 10px;
  text-decoration: none;
  color: inherit;
}
.brand-mark {
  width: 30px;
  height: 30px;
  border-radius: var(--radius-sm);
  background: linear-gradient(135deg, #6d5ef8, #a78bfa);
  color: #fff;
  font-weight: 700;
  font-size: 15px;
  display: flex;
  align-items: center;
  justify-content: center;
  box-shadow: 0 2px 10px var(--accent-glow);
}
.brand-name {
  font-size: 16px;
  font-weight: 700;
  letter-spacing: 0.3px;
}
.nav-left {
  flex: none;
  display: flex;
  align-items: center;
  gap: 24px;
}
.nav-links {
  display: flex;
  align-items: center;
  gap: 6px;
}
.nav-sep {
  width: 1px;
  height: 16px;
  margin: 0 6px;
  background: var(--border-hover);
}
.nav-link {
  display: inline-flex;
  align-items: center;
  padding: 6px 12px;
  border-radius: var(--radius-sm);
  font-size: 13.5px;
  font-weight: 500;
  opacity: 0.68;
  cursor: pointer;
  text-decoration: none;
  color: inherit;
  transition: opacity 0.15s var(--ease), background 0.15s var(--ease), color 0.15s var(--ease);
}
.nav-link:hover {
  opacity: 1;
  background: var(--surface-2);
}
.nav-link.active {
  opacity: 1;
  color: var(--focus-ring);
  background: var(--accent-soft);
  font-weight: 600;
}
.nav-center {
  flex: 1;
  min-width: 0;
  display: flex;
  justify-content: center;
}
.crumb {
  font-size: 13px;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.crumb-group {
  opacity: 0.5;
}
.crumb-sep {
  opacity: 0.3;
  margin: 0 6px;
}
.crumb-label {
  font-weight: 600;
}
.nav-right {
  flex: none;
  display: flex;
  align-items: center;
  gap: 4px;
}
.user-pill {
  appearance: none;
  display: inline-flex;
  align-items: center;
  gap: 7px;
  height: 34px;
  padding: 3px 10px 3px 4px;
  border: 1px solid var(--border-subtle);
  border-radius: 999px;
  background: var(--surface-2);
  color: inherit;
  font: inherit;
  font-size: 12.5px;
  cursor: pointer;
  transition: border-color 0.15s var(--ease), background 0.15s var(--ease);
}
.user-pill:hover {
  border-color: var(--border-hover);
  background: var(--accent-soft);
}
.user-avatar {
  width: 24px;
  height: 24px;
  border-radius: 50%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 12px;
  font-weight: 700;
  color: #fff;
  background: #525866;
}
.user-avatar.admin {
  background: linear-gradient(135deg, #6d5ef8, #9b8afb);
}
.user-name {
  max-width: 96px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: 500;
}
.role-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #18a058;
}
.hamburger {
  display: none;
}
.content {
  width: 100%;
  flex: 1;
  min-width: 0;
  max-width: 1600px;
  margin: 0 auto;
  padding: 28px 24px 48px;
}
.content-auth {
  max-width: none;
  padding: 0;
  display: flex;
}
.content:focus {
  outline: none;
}
.site-footer {
  width: 100%;
  border-top: 1px solid var(--border-subtle);
}
.site-footer p {
  max-width: 1600px;
  margin: 0 auto;
  padding: 16px 24px;
  color: var(--n-text-color-3, #8a8f9d);
  font-size: 12px;
  line-height: 1.6;
  text-align: center;
}
.site-footer a {
  color: inherit;
  text-underline-offset: 2px;
}
.site-footer a:hover {
  color: var(--focus-ring);
}

@media (max-width: 960px) {
  .user-name {
    display: none;
  }
  .user-pill {
    padding: 3px;
  }
}

@media (max-width: 768px) {
  .navbar-inner {
    gap: 8px;
    padding: 0 12px;
  }
  .nav-left {
    gap: 0;
  }
  .nav-links,
  .nav-center {
    display: none;
  }
  .hamburger {
    display: inline-flex;
  }
  .content {
    padding: 16px 16px 32px;
  }
  .content-auth {
    padding: 0;
  }
  .site-footer p {
    padding: 16px;
  }
}
.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.15s ease;
}
.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}
</style>
