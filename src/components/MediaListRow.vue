<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'

import type { WorkSummary } from '@/api/types'
import { MEDIA_TYPE_COLOR, MEDIA_TYPE_ICON, MEDIA_TYPE_LABEL } from '@/utils/display'
import { posterBackdropStyle } from '@/utils/poster'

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
</script>

<template>
  <RouterLink :to="{ name: 'media-detail', params: { id: item.id } }" class="row">
    <div class="thumb" :style="hasPoster ? undefined : backdropStyle">
      <img
        v-if="hasPoster"
        class="thumb-img"
        :src="item.poster_url!"
        :alt="item.title"
        loading="lazy"
        @error="broken = true"
      />
      <n-icon v-else :size="20" color="rgba(255, 255, 255, 0.82)">
        <component :is="MEDIA_TYPE_ICON[item.media_type]" />
      </n-icon>
    </div>

    <div class="info">
      <div class="title" :title="item.title">{{ item.title }}</div>
      <div class="meta">
        <n-tag
          size="small"
          :color="{
            color: `${MEDIA_TYPE_COLOR[item.media_type]}1f`,
            textColor: MEDIA_TYPE_COLOR[item.media_type],
            borderColor: 'transparent',
          }"
        >
          {{ MEDIA_TYPE_LABEL[item.media_type] }}
        </n-tag>
        <span v-if="item.year">{{ item.year }}</span>
        <span v-if="item.season_count > 1">{{ item.season_count }} 季</span>
        <span>{{ item.resource_count }} 条资源</span>
        <span v-if="item.valid_resource_count > 0" class="valid">
          {{ item.valid_resource_count }} 可用
        </span>
      </div>
    </div>
  </RouterLink>
</template>

<style scoped>
.row {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 10px 12px;
  min-height: 74px;
  border-bottom: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  text-decoration: none;
  color: inherit;
  cursor: pointer;
  transition: background 0.15s var(--ease), transform 0.15s var(--ease);
}
.row:hover {
  background: var(--surface-2);
}
.thumb {
  flex: none;
  width: 44px;
  height: 58px;
  border-radius: var(--radius-sm);
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
  border: 1px solid var(--border-subtle);
  box-shadow: var(--shadow-sm);
}
.thumb-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.info {
  flex: 1;
  min-width: 0;
}
.title {
  font-size: 14.5px;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.meta {
  margin-top: 5px;
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 12px;
  opacity: 0.72;
  white-space: nowrap;
  overflow: hidden;
  font-variant-numeric: tabular-nums;
}
.valid {
  color: #18a058;
  font-weight: 600;
  opacity: 1;
}

@media (max-width: 480px) {
  .row {
    padding: 8px 4px;
  }
  .meta {
    flex-wrap: wrap;
    gap: 4px 8px;
    white-space: normal;
  }
}
</style>
