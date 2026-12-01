<script setup lang="ts">
import type { GlobalThemeOverrides } from 'naive-ui'
import { darkTheme, dateZhCN, zhCN } from 'naive-ui'
import { computed, ref, watchEffect } from 'vue'

import AppShell from '@/components/AppShell.vue'
import { BRAND_COLORS, SURFACE_COLORS, SYSTEM_FONT_FAMILY } from '@/styles/theme'
import { storageGet, storageSet } from '@/utils/storage'

const STORAGE_KEY = 'funflix.theme'

// 媒体站默认深色（Netflix/Plex/Jellyfin 都是），只有用户明确存过「浅色」才用浅色
const storedTheme = storageGet(STORAGE_KEY)
const dark = ref(storedTheme ? storedTheme === 'dark' : true)
const theme = computed(() => (dark.value ? darkTheme : null))

// 海报网格/详情页 hero 是自绘区域，拿不到 naive-ui 的主题变量，
// 靠这个 class 驱动 tokens.css 里的 --bg-canvas 等自定义变量切换
watchEffect(() => {
  document.documentElement.classList.toggle('dark', dark.value)
})

function toggleTheme() {
  dark.value = !dark.value
  storageSet(STORAGE_KEY, dark.value ? 'dark' : 'light')
}

const themeOverrides = computed<GlobalThemeOverrides>(() => {
  const palette = dark.value ? SURFACE_COLORS.dark : SURFACE_COLORS.light
  return {
    common: {
      primaryColor: BRAND_COLORS.primary,
      primaryColorHover: BRAND_COLORS.primaryHover,
      primaryColorPressed: BRAND_COLORS.primaryPressed,
      primaryColorSuppl: BRAND_COLORS.primarySuppl,
      borderRadius: '10px',
      borderRadiusSmall: '6px',
      fontFamily: SYSTEM_FONT_FAMILY,
      bodyColor: palette.body,
      cardColor: palette.card,
      borderColor: palette.border,
      ...(dark.value
        ? {
            modalColor: SURFACE_COLORS.dark.modal,
            popoverColor: SURFACE_COLORS.dark.popover,
            tableColor: SURFACE_COLORS.dark.table,
          }
        : {}),
    },
    Card: {
      borderRadius: '14px',
      borderColor: palette.border,
    },
    Button: { borderRadiusMedium: '8px', borderRadiusSmall: '6px', borderRadiusTiny: '6px' },
    Input: { borderRadius: '8px' },
    Tag: { borderRadius: '6px' },
    Menu: {
      itemColorActive: BRAND_COLORS.primarySuppl,
      itemColorActiveHover: BRAND_COLORS.primarySuppl,
      itemTextColorActive: BRAND_COLORS.primary,
      itemTextColorActiveHover: BRAND_COLORS.primary,
      itemIconColorActive: BRAND_COLORS.primary,
      itemIconColorActiveHover: BRAND_COLORS.primary,
      borderRadius: '8px',
    },
  }
})
</script>

<template>
  <!-- message / dialog 的 use* 组合式 API 要求调用方在对应 Provider 内部，
       所以真正的界面放在 AppShell 里，这一层只负责套 Provider。 -->
  <n-config-provider :theme="theme" :theme-overrides="themeOverrides" :locale="zhCN" :date-locale="dateZhCN">
    <n-global-style />
    <n-loading-bar-provider>
      <n-dialog-provider>
        <n-message-provider>
          <AppShell :dark="dark" @toggle-theme="toggleTheme" />
        </n-message-provider>
      </n-dialog-provider>
    </n-loading-bar-provider>
  </n-config-provider>
</template>
