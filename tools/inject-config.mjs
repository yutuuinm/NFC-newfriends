/**
 * LinkAura · 配置注入脚本
 * 从环境变量 SUPABASE_ANON_KEY 读取密钥，注入到 config.js。
 * 用法: SUPABASE_ANON_KEY=xxx node tools/inject-config.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const configPath = resolve(__dirname, '..', 'config.js');

const key = process.env.SUPABASE_ANON_KEY;
if (!key) {
  console.error('ERROR: SUPABASE_ANON_KEY 环境变量未设置');
  process.exit(1);
}

let content = readFileSync(configPath, 'utf8');
content = content.replace(/SUPABASE_ANON_KEY:\s*'[^']*'/, `SUPABASE_ANON_KEY: '${key}'`);
writeFileSync(configPath, content, 'utf8');
console.log('OK: 配置已注入 config.js');
