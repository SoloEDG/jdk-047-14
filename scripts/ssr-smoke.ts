import { renderToString } from 'react-dom/server';
import { createElement } from 'react';
import { App } from '../src/app/App';

const html = renderToString(createElement(App));
const markers = [
  '细胞自动机乐队', '规则编辑', '经典 · 八邻域计数', '有向 · 远邻取样模板',
  '方向模板工作台', '自动寻找最少抽头', '观测格锁定地图', '共用模板',
  '冲突观测与实际取样贡献', '载入演示场景', '声部映射', '演出录制', '节奏编排',
];
let missing = 0;
for (const marker of markers) {
  if (!html.includes(marker)) { console.error('MISSING MARKER:', marker); missing++; }
}
if (missing) process.exit(1);
console.log(`SSR smoke OK — ${markers.length} 个关键界面标记全部出现，HTML ${html.length} 字符`);
