/* ============================================================
   LinkAura · 运行时配置（模板）
   ------------------------------------------------------------
   真实部署时，运行 node tools/inject-config.mjs 并传入环境变量
   SUPABASE_ANON_KEY 注入密钥。anon key 是 Supabase 官方设计为
   可公开的客户端密钥，写入安全由数据库 RLS 策略保障。
   ============================================================ */
window.LINKAURA_CONFIG = {
  SUPABASE_URL: 'https://hvrzilokaezendvolxdk.supabase.co',
  SUPABASE_ANON_KEY: '__SUPABASE_ANON_KEY__'
};
