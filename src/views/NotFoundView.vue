<template>
  <div class="wrap">
    <div class="panel">
      <div class="code">404</div>
      <h1 class="heading">页面不存在</h1>
      <p class="desc">你访问的链接可能已失效或地址有误</p>
      <n-button type="primary" @click="$router.push({ name: 'media' })">回到作品检索</n-button>
    </div>
  </div>
</template>

<style scoped>
.wrap {
  min-height: calc(100dvh - 180px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
}
.panel {
  text-align: center;
  padding: 36px 40px;
  border-radius: var(--radius-lg);
  background: var(--surface-1);
  border: 1px solid var(--border-subtle);
  box-shadow: var(--shadow-md), var(--rim-highlight);
}
.code {
  font-size: 56px;
  font-weight: 800;
  line-height: 1;
  letter-spacing: -0.02em;
  background: linear-gradient(135deg, #6d5ef8, #a78bfa);
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
}
.heading {
  margin: 12px 0 6px;
  font-size: 18px;
  font-weight: 600;
}
.desc {
  margin: 0 0 20px;
  font-size: 13px;
  opacity: 0.65;
}
</style>
