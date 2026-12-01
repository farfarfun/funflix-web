/** 全局主题色板单一真相源：供 Naive UI themeOverrides 与样式层复用。 */

export const BRAND_COLORS = {
  primary: '#6D5EF8',
  primaryHover: '#7C6FFA',
  primaryPressed: '#5B4EE5',
  primarySuppl: 'rgba(109, 94, 248, 0.16)',
} as const

export const SURFACE_COLORS = {
  dark: {
    body: '#0a0b10',
    card: '#12141c',
    modal: '#151823',
    popover: '#171a26',
    table: '#12141c',
    border: 'rgba(255, 255, 255, 0.08)',
  },
  light: {
    body: '#f2f4f8',
    card: '#ffffff',
    border: 'rgba(16, 24, 40, 0.09)',
  },
} as const

export const SYSTEM_FONT_FAMILY =
  "-apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif"
