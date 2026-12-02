import { useEffect, useRef } from 'react';
import type { SamplingTemplate } from '../../../shared/types';
import { directionGlyph } from '../model/template';

interface Props {
  template: SamplingTemplate;
  radius?: number;
  disabled?: boolean;
  selectedTapId?: string | null;
  onAddOffset?: (dx: number, dy: number) => void;
  onSelectTap?: (id: string | null) => void;
}

const MAP_SIZE = 360;
const POS_COLOR = '#367e89';
const NEG_COLOR = '#d77b60';
const SELECT_COLOR = '#d99860';

export function TemplateMapCanvas({ template, radius = 8, disabled, selectedTapId, onAddOffset, onSelectTap }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const hitRef = useRef<Array<{ id: string; cx: number; cy: number }>>([]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!ctx || !canvas) return;
    const cells = radius * 2 + 1;
    const step = MAP_SIZE / cells;
    const toX = (dx: number) => (dx + radius + 0.5) * step;
    const toY = (dy: number) => (dy + radius + 0.5) * step;

    ctx.clearRect(0, 0, MAP_SIZE, MAP_SIZE);
    ctx.fillStyle = '#f4f6f7';
    ctx.fillRect(0, 0, MAP_SIZE, MAP_SIZE);

    // 网格
    ctx.strokeStyle = '#dde3e9';
    ctx.lineWidth = 1;
    for (let i = 0; i <= cells; i++) {
      const p = Math.round(i * step) + 0.5;
      ctx.beginPath(); ctx.moveTo(p, 0); ctx.lineTo(p, MAP_SIZE); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, p); ctx.lineTo(MAP_SIZE, p); ctx.stroke();
    }

    // 中心观测格
    const centerPx = radius * step;
    ctx.fillStyle = '#e3e9ef';
    ctx.fillRect(centerPx, centerPx, step, step);
    ctx.strokeStyle = '#5b7185';
    ctx.setLineDash([3, 3]);
    ctx.strokeRect(centerPx + 1, centerPx + 1, step - 2, step - 2);
    ctx.setLineDash([]);
    ctx.fillStyle = '#314b66';
    ctx.beginPath();
    ctx.arc(MAP_SIZE / 2, MAP_SIZE / 2, 3.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#5b7185';
    ctx.font = '600 9px "IBM Plex Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText('观测中心', MAP_SIZE / 2, MAP_SIZE / 2 - 7);

    // 抽头落点（同偏移可能有多个抽头）
    hitRef.current = [];
    const byOffset = new Map<string, typeof template.taps>();
    for (const tap of template.taps) {
      const key = `${tap.dx},${tap.dy}`;
      const list = byOffset.get(key) ?? [];
      list.push(tap);
      byOffset.set(key, list);
    }
    for (const [key, taps] of byOffset) {
      const [dxText, dyText] = key.split(',');
      const dx = Number(dxText);
      const dy = Number(dyText);
      if (Math.abs(dx) > radius || Math.abs(dy) > radius) continue;
      const cx = toX(dx);
      const cy = toY(dy);
      const primary = taps[0];
      const color = primary.weight >= 0 ? POS_COLOR : NEG_COLOR;
      const token = step * 0.72;
      const isSelected = taps.some(t => t.id === selectedTapId);
      hitRef.current.push({ id: primary.id, cx, cy });

      // 方向引线（从中心指向落点方向的小箭头）
      ctx.strokeStyle = color;
      ctx.globalAlpha = 0.35;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(MAP_SIZE / 2, MAP_SIZE / 2);
      const dirAngle = [0, Math.PI / 2, Math.PI, -Math.PI / 2][primary.dir];
      ctx.lineTo(cx - Math.cos(dirAngle) * token * 0.1, cy - Math.sin(dirAngle) * token * 0.1);
      ctx.stroke();
      ctx.globalAlpha = 1;

      // 令牌
      const x0 = cx - token / 2;
      const y0 = cy - token / 2;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.roundRect(x0, y0, token, token, 7);
      ctx.fill();
      if (isSelected) {
        ctx.strokeStyle = SELECT_COLOR;
        ctx.lineWidth = 3;
        ctx.stroke();
      } else {
        ctx.strokeStyle = 'rgba(255,255,255,0.75)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
      ctx.fillStyle = '#ffffff';
      ctx.font = '700 12px "IBM Plex Mono", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${primary.weight >= 0 ? '+' : ''}${primary.weight}`, cx, cy + (taps.length > 1 ? -3 : 0));
      if (taps.length > 1) {
        ctx.font = '700 9px "IBM Plex Mono", monospace';
        ctx.fillText(`×${taps.length}`, cx, cy + token * 0.28);
      }
      // 方向角标
      ctx.fillStyle = '#263d51';
      ctx.beginPath();
      ctx.arc(cx + token / 2 - 2, cy - token / 2 + 2, 7.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.font = '700 10px "Source Sans 3", sans-serif';
      ctx.fillText(directionGlyph[primary.dir], cx + token / 2 - 2, cy - token / 2 + 2.5);
      ctx.textBaseline = 'alphabetic';
    }

    // 窗口外抽头提示
    const outside = template.taps.filter(t => Math.abs(t.dx) > radius || Math.abs(t.dy) > radius);
    if (outside.length) {
      ctx.fillStyle = '#8a6d3b';
      ctx.font = '600 10px "Source Sans 3", sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(`另有 ${outside.length} 个远邻抽头在视野外，可用下方数值精调`, 8, MAP_SIZE - 8);
    }
  }, [template, radius, selectedTapId]);

  function locate(event: React.PointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current;
    if (!canvas) return { dx: 0, dy: 0, px: 0, py: 0 };
    const rect = canvas.getBoundingClientRect();
    const px = ((event.clientX - rect.left) / rect.width) * MAP_SIZE;
    const py = ((event.clientY - rect.top) / rect.height) * MAP_SIZE;
    const cells = radius * 2 + 1;
    const step = MAP_SIZE / cells;
    const cx = Math.min(cells - 1, Math.max(0, Math.floor(px / step)));
    const cy = Math.min(cells - 1, Math.max(0, Math.floor(py / step)));
    return { dx: cx - radius, dy: cy - radius, px, py };
  }

  return <canvas
    ref={canvasRef}
    width={MAP_SIZE}
    height={MAP_SIZE}
    className="template-map-canvas"
    role="img"
    aria-label={`取样模板偏移地图，范围正负${radius}格，点击空白添加抽头，点击令牌选中`}
    onPointerDown={event => {
      if (disabled || event.button !== 0) return;
      const { dx, dy, px, py } = locate(event);
      const hit = hitRef.current.find(h => Math.abs(px - h.cx) <= 16 && Math.abs(py - h.cy) <= 16);
      if (hit) onSelectTap?.(hit.id);
      else onAddOffset?.(dx, dy);
    }}
  />;
}
