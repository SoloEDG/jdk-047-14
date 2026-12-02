/**
 * jsdom 真实交互冒烟：npx tsx scripts/ui-smoke.tsx
 * 验证 React 接线：模式切换、演示载入、联合求解、旋转复验、模板进入单步演化。
 * canvas 在 jsdom 下无 2d 上下文，组件按守卫安全跳过绘制。
 */
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

(globalThis as unknown as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
  url: 'http://localhost:1234/',
  pretendToBeVisual: true,
});
// jsdom 不实现 canvas 2d：统一返回 null，组件内已有守卫会跳过绘制
dom.window.HTMLCanvasElement.prototype.getContext = () => null as unknown as CanvasRenderingContext2D;
globalThis.window = dom.window as unknown as typeof globalThis.window;
globalThis.document = dom.window.document;
globalThis.HTMLElement = dom.window.HTMLElement;
globalThis.Element = dom.window.Element;
globalThis.Node = dom.window.Node;
globalThis.Event = dom.window.Event;
globalThis.PointerEvent = dom.window.PointerEvent;
globalThis.localStorage = dom.window.localStorage;
globalThis.requestAnimationFrame = (cb: FrameRequestCallback) => setTimeout(() => cb(Date.now()), 0) as unknown as number;
globalThis.cancelAnimationFrame = (id: number) => clearTimeout(id);
(globalThis as unknown as Record<string, unknown>).ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };

const { createRoot } = await import('react-dom/client');
const { act } = await import('react');
const { createElement } = await import('react');
const { App } = await import('../src/app/App');

const container = document.getElementById('root')!;
const root = createRoot(container);
await act(async () => { root.render(createElement(App)); });

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
function buttons(): HTMLButtonElement[] {
  return [...document.querySelectorAll('button')];
}
function clickByText(text: string, exact = false): HTMLButtonElement {
  const button = buttons().find(b => exact ? b.textContent?.trim() === text : b.textContent?.includes(text));
  assert.ok(button, `找不到按钮：${text}；现有：${buttons().map(b => b.textContent?.trim().slice(0, 12)).join(' | ')}`);
  return button;
}
async function click(text: string, exact = false) {
  const button = clickByText(text, exact);
  await act(async () => { button.click(); });
  return button;
}
const bodyText = () => document.body.textContent ?? '';

// 1. 初始为经典模式
assert.ok(bodyText().includes('经典 · 八邻域计数'));
assert.equal(document.querySelectorAll('.tap-row').length, 0);
console.log('  ✓ 初始渲染经典八邻域规则');

// 2. 切换到模板模式，默认模板 5 个抽头
await click('有向 · 远邻取样模板');
assert.ok(document.querySelector('.template-editor'), '模板编辑器应出现');
assert.equal(document.querySelectorAll('.tap-row').length, 5, '默认模板应有 5 个抽头行');
assert.ok(bodyText().includes('计数语义'));
console.log('  ✓ 切换到有向模板模式，默认 5 抽头编辑器渲染');

// 3. 载入演示场景：4 个锁定 + 预置模板应立即 4/4 通过
await click('载入演示场景');
assert.equal(document.querySelectorAll('.lock-row').length, 4, '应有 4 条观测锁定');
assert.ok(bodyText().includes('复验：4/4 个锁定一致'), bodyText().match(/复验：[^）]*/)?.[0] ?? '缺少复验状态');
assert.equal(document.querySelectorAll('.verify-row.ok').length, 4);
console.log('  ✓ 载入演示场景，预置共用模板 4/4 锁定通过，贡献表渲染');
assert.ok(document.querySelector('.contrib-table'), '应显示取样贡献表');

// 4. 自动求解（固定区间），应得到最少共用模板并写入规则
const solveButton = document.querySelector<HTMLButtonElement>('.solve-button')!;
assert.ok(solveButton, '应存在求解按钮');
await act(async () => { solveButton.click(); await sleep(200); });
const banner = document.querySelector('.solve-banner.ok');
assert.ok(banner, '求解成功横幅应出现：' + (document.querySelector('.solve-banner')?.textContent ?? ''));
assert.match(banner.textContent ?? '', /共用模板/);
const okRows = document.querySelectorAll('.verify-row.ok').length;
const badRows = document.querySelectorAll('.verify-row.bad').length;
assert.equal(badRows, 0, '求解后不应有冲突行');
assert.ok(okRows >= 4, `求解后全部检验行通过，实际 ok=${okRows}`);
console.log('  ✓ 联合求解完成并写回共用模板，冲突行为 0（', banner.textContent?.slice(0, 42), '…）');

// 5. 旋转后重新检验：把求解模板转 4 次回到原方向，过程中状态会刷新；最终应恢复全过
for (let i = 0; i < 4; i++) {
  await click('旋转 ⟳', true);
  await act(async () => { await sleep(30); });
}
assert.ok(bodyText().includes('复验：4/4 个锁定一致'), '四次旋转回到原方向后应重新全部通过：' + (bodyText().match(/复验：[^）]*/)?.[0] ?? ''));
console.log('  ✓ 整体旋转后自动重新检验，四圈还原后 4/4 通过');

// 6. 模板进入真实演化：单步一次，GEN 推进到 0001，且不抛错
await click('单步 →');
assert.ok(bodyText().includes('GEN 0001'), '单步后代数应为 0001：' + (bodyText().match(/GEN\s*\d+/)?.[0] ?? ''));
console.log('  ✓ 模板规则驱动真实演化，运输代数推进到 GEN 0001，事件进入音高映射链路');

// 7. 切回经典模式后旧控件与八邻域仍可用
await click('经典 · 八邻域计数');
assert.ok(document.querySelector('.count-buttons'), '经典计数选择器应恢复');
assert.equal(document.querySelectorAll('.tap-row').length, 0);
console.log('  ✓ 切回经典八邻域模式，旧编辑器完好');

console.log('\nUI 交互冒烟全部通过 ✅');
root.unmount();
