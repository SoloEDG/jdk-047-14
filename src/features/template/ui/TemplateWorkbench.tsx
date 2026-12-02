import { useMemo, useState } from 'react';
import type { Grid, ObservationLock, Rule } from '../../../shared/types';
import { COUNTING_LABELS, directionGlyph, rotateTemplate } from '../model/template';
import { verifyLocks, type LockVerification } from '../lib/verify';
import { synthesizeTemplate, type SynthesisResult } from '../lib/synthesize';
import { LockGridCanvas } from './LockGridCanvas';

interface Props {
  size: number;
  grid: Grid;
  rule: Rule;
  locks: ObservationLock[];
  disabled: boolean;
  onRuleChange: (rule: Rule) => void;
  onLocksChange: (locks: ObservationLock[]) => void;
  onLoadDemo: () => void;
}

function ContributionTrace({ verification }: { verification: LockVerification }) {
  const sample = verification.transition.sample;
  return <div className="contrib-trace">
    <div className="contrib-title">
      实际取样贡献 · 格 ({verification.x}, {verification.y}) · {verification.branch === 'birth' ? '出生' : '存活'}区间
      [{verification.interval.min}..{verification.interval.max}]
    </div>
    <div className="contrib-table-scroll">
      <table className="contrib-table">
        <thead><tr><th>抽头</th><th>方向 · 偏移 · 权</th><th>投影源格</th><th>源值</th><th>原始 w×v</th><th>计入和</th></tr></thead>
        <tbody>
          {sample.contributions.length === 0 && <tr><td colSpan={6} className="hint">模板没有抽头，加权和恒为 0。</td></tr>}
          {sample.contributions.map(c => <tr key={c.tapId} className={c.aliasedTapIds.length > 0 ? 'aliased-row' : ''}>
            <td className="mono">#{c.tapId.slice(-5)}</td>
            <td className="mono">{directionGlyph[c.dir]} ({c.dx}, {c.dy}) w{c.weight >= 0 ? '+' : ''}{c.weight}</td>
            <td className="mono">{c.inside ? `(${c.sx}, ${c.sy})` : '界外·0'}</td>
            <td>{c.sourceValue}</td>
            <td className={`mono ${c.raw < 0 ? 'num-neg' : c.raw > 0 ? 'num-pos' : ''}`}>{c.raw}</td>
            <td className="mono strong">{c.counted}</td>
          </tr>)}
        </tbody>
      </table>
    </div>
    <div className="contrib-equation">
      加权和 <strong className="mono">Σ = {sample.sum}</strong>
      <span className={verification.ok ? 'verdict-ok' : 'verdict-bad'}>
        → {verification.predicted === 1 ? '落入区间，下一代活' : '不在区间，下一代死'}
        （锁定期望：{verification.expected === 1 ? '活' : '死'}）
      </span>
    </div>
    {sample.groups.filter(group => group.tapIds.length > 1).map(group =>
      <div key={group.sourceIndex} className="alias-note">
        环绕/边界投影同格 ({group.sx}, {group.sy})：{group.tapIds.length} 个抽头落在此格，权重净和
        <strong className="mono"> {group.netWeight}</strong>
        {group.canceled ? '，正负权相消为 0；上表仍保留每个原始抽头的来源。' : '，按“源格合并”语义只计一次净权。'}
      </div>)}
  </div>;
}

export function TemplateWorkbench({ size, grid, rule, locks, disabled, onRuleChange, onLocksChange, onLoadDemo }: Props) {
  const template = rule.template ?? null;
  const [selectedLockId, setSelectedLockId] = useState<string | null>(null);
  const [autoFit, setAutoFit] = useState(false);
  const [solving, setSolving] = useState(false);
  const [solveResult, setSolveResult] = useState<SynthesisResult | null>(null);
  const [solveMessage, setSolveMessage] = useState<string>('');

  const report = useMemo(
    () => verifyLocks(grid, size, template, locks, rule.boundary),
    [grid, size, template, locks, rule.boundary],
  );

  const selected: LockVerification | null = useMemo(() => {
    if (!report || report.results.length === 0) return null;
    return report.results.find(result => result.lock.id === selectedLockId)
      ?? report.conflicts[0]
      ?? report.results[0];
  }, [report, selectedLockId]);

  function cycleLock(x: number, y: number) {
    const existing = locks.find(lock => lock.x === x && lock.y === y);
    if (!existing) {
      onLocksChange([...locks, { id: `lock-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`, x, y, expected: 1 }]);
    } else if (existing.expected === 1) {
      onLocksChange(locks.map(lock => lock.id === existing.id ? { ...lock, expected: 0 } : lock));
    } else {
      onLocksChange(locks.filter(lock => lock.id !== existing.id));
    }
  }

  function rotateShared(turns: number) {
    if (!template) return;
    onRuleChange({ ...rule, template: rotateTemplate(template, turns) });
  }

  function runSolve() {
    if (!template || solving || locks.length === 0) return;
    setSolving(true);
    setSolveMessage('');
    // 让按钮状态先渲染，再执行同步穷举
    window.setTimeout(() => {
      try {
        const result = synthesizeTemplate({
          size,
          grid,
          locks: locks.map(lock => ({ x: lock.x, y: lock.y, expected: lock.expected })),
          boundary: rule.boundary,
          counting: template.counting,
          autoFit,
          birthInterval: template.birth,
          surviveInterval: template.survive,
          individual: true,
        });
        setSolveResult(result);
        setSolveMessage(result.message);
        if (result.ok && result.template) {
          onRuleChange({ ...rule, template: result.template });
          setSelectedLockId(locks[0]?.id ?? null);
        }
      } catch (error) {
        setSolveMessage(error instanceof Error ? `求解失败：${error.message}` : '求解失败，请调整锁定或区间。');
      } finally {
        setSolving(false);
      }
    }, 40);
  }

  return <section id="template-workbench" className="panel template-workbench" aria-label="模板求解与观测锁定">
    <div className="section-heading workbench-heading">
      <div><h2>方向模板工作台</h2><p className="hint">在观测格锁定下一代结果 · 联合寻找所有观测共用且抽头最少的模板 · 旋转后自动重新检验</p></div>
      <div className="workbench-actions">
        <button type="button" disabled={disabled} onClick={onLoadDemo}>载入演示场景</button>
        <button type="button" disabled={disabled || locks.length === 0} onClick={() => { onLocksChange([]); setSelectedLockId(null); }}>清空锁定</button>
        <button type="button" className="solve-button" disabled={disabled || solving || locks.length === 0 || !template} onClick={runSolve}>
          {solving ? '正在穷举最少抽头…' : '自动寻找最少抽头'}
        </button>
      </div>
    </div>

    <div className="workbench-grid">
      <div className="wb-col wb-locks">
        <div className="wb-col-title"><span>观测格锁定地图</span><span className="wb-count">{locks.length} 格</span></div>
        <LockGridCanvas grid={grid} size={size} locks={locks} disabled={disabled} onCycleLock={cycleLock} />
        <div className="lock-legend">
          <span><i className="lock-key key-birth" />锁定下一代活</span>
          <span><i className="lock-key key-death" />锁定下一代死</span>
          <span className="hint">点击格子循环三种状态</span>
        </div>
        <ul className="lock-list">
          {locks.map(lock => {
            const result = report?.results.find(item => item.lock.id === lock.id);
            const isSelected = selected?.lock.id === lock.id || (!report && selectedLockId === lock.id);
            return <li key={lock.id}
              className={`lock-row ${result ? (result.ok ? 'is-ok' : 'is-conflict') : ''} ${isSelected ? 'is-selected' : ''}`}
              onClick={() => setSelectedLockId(lock.id)}>
              <span className="mono lock-coord">({lock.x},{lock.y})</span>
              <span className="lock-state">{result ? (result.currentAlive ? '当前活' : '当前死') : '观测格'}</span>
              <span>锁{lock.expected === 1 ? '生/存' : '灭/不生'}</span>
              <span className={`lock-verdict ${result ? (result.ok ? 'ok' : 'bad') : ''}`}>
                {result ? (result.ok ? '✓ 一致' : `✗ 预测${result.predicted}`) : '待模板检验'}
              </span>
              <button type="button" aria-label={`移除观测格 ${lock.x},${lock.y}`} disabled={disabled}
                onClick={event => { event.stopPropagation(); onLocksChange(locks.filter(item => item.id !== lock.id)); }}>×</button>
            </li>;
          })}
          {locks.length === 0 && <li className="hint lock-empty">尚未锁定观测格：在左侧地图点击若干格子。</li>}
        </ul>
      </div>

      <div className="wb-col wb-shared">
        <div className="wb-col-title"><span>共用模板（全观测同一套）</span><span className="wb-count">{template?.taps.length ?? 0} 抽头</span></div>
        {template ? <>
          <div className="shared-tap-chips">
            {template.taps.map(tap => <span key={tap.id} className={`tap-chip ${tap.weight < 0 ? 'chip-neg' : 'chip-pos'}`}
              title={`方向 ${directionGlyph[tap.dir]} · 偏移 (${tap.dx},${tap.dy}) · 权 ${tap.weight}`}>
              <b>{directionGlyph[tap.dir]}</b><span className="mono">({tap.dx},{tap.dy})</span><em>{tap.weight >= 0 ? `+${tap.weight}` : tap.weight}</em>
            </span>)}
            {template.taps.length === 0 && <p className="hint">空模板：任意格加权和为 0，完全由区间决定生死。</p>}
          </div>
          <div className="shared-meta">
            <div>计数语义：<strong>{COUNTING_LABELS[template.counting]}</strong></div>
            <div className="mono">B 区间 [{template.birth.min}..{template.birth.max}] · S 区间 [{template.survive.min}..{template.survive.max}]</div>
          </div>
          <div className="wb-rotate-row">
            <button type="button" disabled={disabled} onClick={() => rotateShared(-1)} aria-label="共用模板逆时针旋转90度">⟲ 旋转</button>
            <button type="button" disabled={disabled} onClick={() => rotateShared(1)} aria-label="共用模板顺时针旋转90度">旋转 ⟳</button>
            <label className="auto-fit-label"><input type="checkbox" checked={autoFit} disabled={disabled} onChange={e => setAutoFit(e.target.checked)} />求解时自动拟合区间</label>
          </div>
          {report && <div className={`reverify-status ${report.allPass ? 'ok' : 'bad'}`} role="status">
            旋转/编辑后复验：{report.passed}/{report.total} 个锁定一致{report.failed > 0 ? `，${report.failed} 个冲突` : '，全部通过'}
          </div>}
          {solveMessage && <div className={`solve-banner ${solveResult?.ok ? 'ok' : 'fail'}`} role="status">{solveMessage}</div>}
          {solveResult && solveResult.individual.length > 0 && <details className="individual-box">
            <summary>逐格单独求解对照（{solveResult.individual.length} 格）</summary>
            <ul>
              {solveResult.individual.map(item => <li key={`${item.x}-${item.y}`} className={item.ok ? '' : 'bad'}>
                <span className="mono">({item.x},{item.y}) 期望{item.expected}</span>
                <span>{item.ok ? `单格最少 ${item.tapCount} 抽头${item.minimal ? '（已证最少）' : ''}` : '无解'}</span>
              </li>)}
            </ul>
            <p className="hint">逐格各自合法的模板不能同时用于一个规则；上方求解强制所有观测共用同一套抽头，并在真实环绕棋盘上投影计算。</p>
          </details>}
        </> : <p className="hint">当前是经典八邻域规则。在上方“规则编辑”选择“方向远邻模板”后，即可设计抽头并在此锁定求解。</p>}
      </div>

      <div className="wb-col wb-inspect">
        <div className="wb-col-title"><span>冲突观测与实际取样贡献</span>{selected && <span className="wb-count">选中 ({selected.x},{selected.y})</span>}</div>
        {report && report.results.length > 0 ? <>
          <div className={`verify-summary ${report.allPass ? 'all-pass' : 'has-conflict'}`}>
            {report.allPass ? '✓ 共用模板满足全部锁定' : `⚠ ${report.failed} 个观测与当前模板冲突（红色行）`}
          </div>
          <div className="verify-table">
            <div className="verify-row verify-head"><span>观测</span><span>分支</span><span>加权和</span><span>区间</span><span>期望→预测</span></div>
            {report.results.map(result => <button type="button" key={result.lock.id}
              className={`verify-row ${result.ok ? 'ok' : 'bad'} ${selected?.lock.id === result.lock.id ? 'is-selected' : ''}`}
              onClick={() => setSelectedLockId(result.lock.id)}>
              <span className="mono">({result.x},{result.y})</span>
              <span>{result.branch === 'birth' ? '出生' : '存活'}{result.currentAlive ? '·活' : '·死'}</span>
              <span className="mono strong">{result.sum}</span>
              <span className="mono">[{result.interval.min},{result.interval.max}]</span>
              <span className="mono">{result.expected} → {result.predicted} {result.ok ? '✓' : '✗'}</span>
            </button>)}
          </div>
          {selected && <ContributionTrace verification={selected} />}
        </> : <p className="hint inspect-empty">锁定观测后，这里逐格列出加权和、区间判定、冲突，以及每个抽头投影到真实棋盘格的贡献与相消来源。</p>}
      </div>
    </div>
  </section>;
}
