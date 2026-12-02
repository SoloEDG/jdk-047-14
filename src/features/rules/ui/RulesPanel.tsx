import type { Rule } from '../../../shared/types';
import { rulePresets } from '../model/presets';
import { ruleLabel, toggleCount, isTemplateRule } from '../lib/rule';
import { createDefaultTemplate, templateCode, TemplateEditor } from '../../template';
import { CountSelector } from './CountSelector';

interface Props { rule: Rule; disabled: boolean; onChange: (rule: Rule) => void }
export function RulesPanel({ rule, disabled, onChange }: Props) {
  const templateMode = isTemplateRule(rule);
  const template = rule.template ?? null;
  return <section className="panel rules-panel" aria-label="规则编辑">
    <div className="section-heading">
      <h2>规则编辑</h2>
      <span className="mono rule-code">{templateMode && template ? templateCode(template) : ruleLabel(rule)}</span>
    </div>

    <div className="rule-mode-switch" role="tablist" aria-label="规则模式">
      <button type="button" role="tab" aria-selected={!templateMode} className={!templateMode ? 'active' : ''} disabled={disabled}
        onClick={() => onChange({ ...rule, template: null })}>经典 · 八邻域计数</button>
      <button type="button" role="tab" aria-selected={templateMode} className={templateMode ? 'active' : ''} disabled={disabled}
        onClick={() => onChange({ ...rule, template: createDefaultTemplate() })}>有向 · 远邻取样模板</button>
    </div>

    {!templateMode && <>
      <div className="preset-row">{rulePresets.map(preset => <button key={preset.name} disabled={disabled} className={ruleLabel(preset.rule) === ruleLabel(rule) ? 'active' : ''} onClick={() => onChange({ ...preset.rule, boundary: rule.boundary, template: null })}>{preset.name}</button>)}</div>
      <CountSelector label="出生 · 相邻存活数" values={rule.birth} disabled={disabled} onToggle={n => onChange(toggleCount(rule, 'birth', n))} />
      <CountSelector label="存活 · 相邻存活数" values={rule.survive} disabled={disabled} onToggle={n => onChange(toggleCount(rule, 'survive', n))} />
    </>}

    {templateMode && template && <TemplateEditor template={template} disabled={disabled} onChange={next => onChange({ ...rule, template: next })} />}

    <label className="inline-label boundary-label">边界
      <select aria-label="边界" disabled={disabled} value={rule.boundary} onChange={e => onChange({ ...rule, boundary: e.target.value as Rule['boundary'] })}>
        <option value="wrap">环绕相接（偏移投到同格会按计数语义处理）</option>
        <option value="wall">边缘外全为空</option>
      </select>
    </label>
  </section>;
}
