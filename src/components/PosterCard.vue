<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'

import type { WorkSummary } from '@/api/types'
import { MEDIA_TYPE_COLOR, MEDIA_TYPE_ICON, MEDIA_TYPE_LABEL } from '@/utils/display'
import { posterBackdropStyle, posterMonogram } from '@/utils/poster'

const props = defineProps<{ item: WorkSummary }>()

const broken = ref(false)
watch(
  () => props.item.poster_url,
  () => {
    broken.value = false
  },
)

const hasPoster = computed(() => Boolean(props.item.poster_url) && !broken.value)
const backdropStyle = computed(() => posterBackdropStyle(props.item.id, props.item.media_type))
const monogram = computed(() => posterMonogram(props.item.title))
</script>

<template>
  <RouterLink :to="{ name: 'media-detail', params: { id: item.id } }" class="poster-card">
    <div class="poster" :style="hasPoster ? undefined : backdropStyle">
      <img
        v-if="hasPoster"
        class="poster-img"
        :src="item.poster_url!"
        :alt="item.title"
        loading="lazy"
        @error="broken = true"
      />
      <!-- 无封面时的排版海报：字标水印 + 类型标识，告别单调的空图标占位 -->
      <div v-else class="typo-cover" aria-hidden="true">
        <span class="typo-chip">
          <n-icon :size="12" :color="MEDIA_TYPE_COLOR[item.media_type]">
            <component :is="MEDIA_TYPE_ICON[item.media_type]" />
          </n-icon>
          {{ MEDIA_TYPE_LABEL[item.media_type] }}
        </span>
        <span class="typo-monogram">{{ monogram }}</span>
      </div>

      <div v-if="item.valid_resource_count > 0" class="badge">
        {{ item.valid_resource_count }} 可用
      </div>

      <div class="scrim">
        <div class="scrim-title" :title="item.title">{{ item.title }}</div>
        <div class="scrim-meta">
          <span>{{ MEDIA_TYPE_LABEL[item.media_type] }}</span>
          <span v-if="item.year">· {{ item.year }}</span>
          <span v-if="item.season_count > 1">· {{ item.season_count }} 季</span>
          <span class="scrim-count">· {{ item.resource_count }} 条</span>
        </div>
      </div>
    </div>
  </RouterLink>
</template>

<style scoped>
.poster-card {
  display: block;
  text-decoration: none;
  color: inherit;
  cursor: pointer;
}
.poster {
  position: relative;
  aspect-ratio: 2 / 3;
  border-radius: var(--radius-md);
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
  background-color: var(--poster-surface);
  border: 1px solid var(--border-subtle);
  box-shadow: var(--shadow-sm), var(--rim-highlight);
  transition:
    transform 0.2s var(--ease),
    box-shadow 0.2s var(--ease),
    border-color 0.2s var(--ease);
}
@media (hover: hover) {
  .poster-card:hover .poster {
    transform: translateY(-4px) scale(1.015);
    border-color: var(--border-hover);
    box-shadow: var(--shadow-lg), 0 0 24px var(--accent-soft);
  }
}
.poster-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.typo-cover {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  padding: 10px;
  overflow: hidden;
}
.typo-chip {
  align-self: flex-start;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 600;
  color: rgba(255, 255, 255, 0.92);
  background: rgba(10, 12, 20, 0.45);
  border: 1px solid rgba(255, 255, 255, 0.14);
  backdrop-filter: blur(8px);
}
.typo-monogram {
  position: absolute;
  top: 42%;
  left: 50%;
  transform: translate(-50%, -50%);
  font-size: clamp(28px, 4.2vw, 48px);
  font-weight: 800;
  letter-spacing: 0.04em;
  color: rgba(255, 255, 255, 0.2);
  white-space: nowrap;
  user-select: none;
  text-shadow: 0 6px 24px rgba(0, 0, 0, 0.25);
}
.badge {
  position: absolute;
  top: 8px;
  right: 8px;
  z-index: 2;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 11.5px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: #fff;
  background: rgba(24, 160, 88, 0.9);
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.25);
  backdrop-filter: blur(6px);
}
.scrim {
  position: absolute;
  inset: auto 0 0 0;
  z-index: 2;
  padding: 28px 10px 10px;
  background: linear-gradient(
    to top,
    var(--scrim-strong) 0%,
    var(--scrim-strong) 22%,
    transparent 100%
  );
  color: #fff;
}
.scrim-title {
  font-size: 13.5px;
  font-weight: 600;
  line-height: 1.35;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  overflow: hidden;
  text-shadow: 0 1px 4px rgba(0, 0, 0, 0.5);
}
.scrim-meta {
  margin-top: 4px;
  font-size: 11.5px;
  opacity: 0.84;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  font-variant-numeric: tabular-nums;
}
.scrim-count {
  opacity: 0.78;
}
</style>
