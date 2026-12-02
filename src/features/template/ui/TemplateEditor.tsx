import { useState } from 'react';
import type { CountingMode, SamplingTemplate, WeightedInterval } from '../../../shared/types';
import {
  COUNTING_DESCRIPTIONS,
  COUNTING_LABELS,
  directionGlyph,
  makeTap,
  rotateTemplate,
  rotateTap,
  templateCode,
} from '../model/template';
import { TemplateMapCanvas } from './TemplateMapCanvas';

interface Props {
  template: SamplingTemplate;
  disabled: boolean;
  onChange: (template: SamplingTemplate) => void;
}

function RangeField({ label, range, disabled, onChange }: {
  label: string; range: WeightedInterval; disabled: boolean; onChange: (next: WeightedInterval) => void;
}) {
  return <div className="range-field">
    <span>{label}</span>
    <label>下限<input aria-label={`${label}下限`} type="number" step={1} value={range.min} disabled={disabled}
      onChange={e => onChange({ min: Number.isFinite(Number(e.target.value)) ? Number(e.target.value) : 0, max: range.max })} /></label>
    <span className="range-tilde">–</span>
    <label>上限<input aria-label={`${label}上限`} type="number" step={1} value={range.max} disabled={disabled}
      onChange={e => onChange({ min: range.min, max: Number.isFinite(Number(e.target.value)) ? Number(e.target.value) : 0 })} /></label>
  </div>;
}

export function TemplateEditor({ template, disabled, onChange }: Props) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = template.taps.find(tap => tap.id === selectedId) ?? null;

  function patch(patchValue: Partial<SamplingTemplate>) {
    onChange({ ...template, ...patchValue });
  }
  function updateTap(id: string, next: Partial<SamplingTemplate['taps'][number]>) {
    const clamped: Partial<SamplingTemplate['taps'][number]> = { ...next };
    if (typeof clamped.dx === 'number') clamped.dx = Math.max(-64, Math.min(64, Number.isFinite(clamped.dx) ? Math.trunc(clamped.dx) : 0));
    if (typeof clamped.dy === 'number') clamped.dy = Math.max(-64, Math.min(64, Number.isFinite(clamped.dy) ? Math.trunc(clamped.dy) : 0));
    if (typeof clamped.weight === 'number') clamped.weight = Math.max(-99, Math.min(99, Number.isFinite(clamped.weight) ? Math.trunc(clamped.weight) : 0));
    patch({ taps: template.taps.map(tap => (tap.id === id ? { ...tap, ...clamped } : tap)) });
  }
  function addTap(dx = 1, dy = 0) {
    const tap = makeTap(dx, dy, 1);
    patch({ taps: [...template.taps, tap] });
    setSelectedId(tap.id);
  }
  function removeTap(id: string) {
    patch({ taps: template.taps.filter(tap => tap.id !== id) });
    if (selectedId === id) setSelectedId(null);
  }
  function rotateAll(turns: number) {
    onChange(rotateTemplate(template, turns));
  }

  return <div className="template-editor">
    <div className="template-code-row"><span className="mono rule-code template-code" title="模板代码">{templateCode(template)}</span></div>

    <fieldset className="counting-field" disabled={disabled}>
      <legend>计数语义（环绕投影后如何累计抽头）</legend>
      <div className="semantic-toggle" role="radiogroup" aria-label="计数语义">
        {(['taps', 'cells'] as CountingMode[]).map(mode =>
          <button key={mode} type="button" role="radio" aria-checked={template.counting === mode}
            className={template.counting === mode ? 'active' : ''}
            onClick={() => patch({ counting: mode })}>{COUNTING_LABELS[mode]}</button>)}
      </div>
      <p className="hint semantic-hint">{COUNTING_DESCRIPTIONS[template.counting]}</p>
    </fieldset>

    <div className="template-rotate-row">
      <span>整体方向</span>
      <button type="button" disabled={disabled} onClick={() => rotateAll(-1)} aria-label="整体逆时针旋转90度">⟲ 逆时针 90°</button>
      <button type="button" disabled={disabled} onClick={() => rotateAll(1)} aria-label="整体顺时针旋转90度">顺时针 90° ⟳</button>
    </div>

    <div className="template-map-wrap">
      <TemplateMapCanvas template={template} disabled={disabled} selectedTapId={selectedId}
        onAddOffset={(dx, dy) => addTap(dx, dy)} onSelectTap={setSelectedId} />
      <p className="hint">地图为偏移坐标（中心是观测格，范围 ±8）· 点击空白添加抽头，点击令牌选中；更远偏移在下方直接填数。</p>
    </div>

    <div className="tap-list">
      <div className="tap-list-head"><span>抽头</span><span>偏移 dx,dy</span><span>整数权</span><span>方向</span><span /></div>
      {template.taps.length === 0 && <p className="empty-taps">还没有抽头：点击地图空白，或点“添加抽头”。</p>}
      {template.taps.map(tap => <div key={tap.id} className={`tap-row ${selectedId === tap.id ? 'selected' : ''} ${tap.weight < 0 ? 'negative' : ''}`}
        onClick={() => setSelectedId(tap.id)}>
        <button type="button" className="tap-rotate" disabled={disabled} title="旋转该抽头方向 90°（偏移同步旋转）"
          aria-label={`旋转抽头 ${tap.dx},${tap.dy} 的方向`}
          onClick={event => { event.stopPropagation(); patch({ taps: template.taps.map(t => t.id === tap.id ? rotateTap(t, 1) : t) }); }}>
          {directionGlyph[tap.dir]}<small>↻</small>
        </button>
        <div className="tap-offset-inputs">
          <input type="number" aria-label={`抽头 ${tap.id} 的 dx 偏移`} min={-64} max={64} step={1} value={tap.dx} disabled={disabled}
            onChange={e => updateTap(tap.id, { dx: Number(e.target.value) })} />
          <input type="number" aria-label={`抽头 ${tap.id} 的 dy 偏移`} min={-64} max={64} step={1} value={tap.dy} disabled={disabled}
            onChange={e => updateTap(tap.id, { dy: Number(e.target.value) })} />
        </div>
        <input className="tap-weight" type="number" step={1} min={-99} max={99} aria-label={`抽头 ${tap.id} 的带符号整数权`} value={tap.weight} disabled={disabled}
          onChange={e => updateTap(tap.id, { weight: Number(e.target.value) })} />
        <span className="tap-dir-badge" title={`方向 ${tap.dir}`}>{directionGlyph[tap.dir]} · {tap.dir}</span>
        <button type="button" className="tap-remove" disabled={disabled} aria-label="删除该抽头"
          onClick={event => { event.stopPropagation(); removeTap(tap.id); }}>×</button>
      </div>)}
    </div>
    <button type="button" className="add-tap-button" disabled={disabled} onClick={() => addTap(1, 0)}>＋ 添加抽头</button>

    <fieldset className="interval-field" disabled={disabled}>
      <legend>出生 / 存活 · 加权和闭区间</legend>
      <RangeField label="出生 B" range={template.birth} disabled={disabled}
        onChange={birth => patch({ birth })} />
      <RangeField label="存活 S" range={template.survive} disabled={disabled}
        onChange={survive => patch({ survive })} />
      <p className="hint">加权和 = Σ（抽头权 × 投影源格值）；当前格死时查出生区间，活时查存活区间。</p>
    </fieldset>
    {selected && <p className="hint selected-tap-note">已选抽头：偏移 ({selected.dx}, {selected.dy})，权 {selected.weight}，方向 {directionGlyph[selected.dir]}；旋转会同步转动偏移向量。</p>}
    <button type="button" className="goto-workbench" disabled={disabled} onClick={() => {
      const target = document.getElementById('template-workbench');
      if (target && typeof target.scrollIntoView === 'function') target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }}>
      前往「方向模板工作台」锁定观测格 · 自动寻找最少抽头 ↓
    </button>
  </div>;
}
