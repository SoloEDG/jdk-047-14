import { useEffect, useRef } from 'react';
import type { Grid, ObservationLock } from '../../../shared/types';
import { regionAt } from '../../../shared/grid';

interface Props {
  grid: Grid;
  size: number;
  locks: ObservationLock[];
  disabled?: boolean;
  onCycleLock: (x: number, y: number) => void;
}

const CANVAS_SIZE = 480;
const regionColors = ['#367e89', '#d77b60', '#7472a3', '#af8d4e'];

export function LockGridCanvas({ grid, size, locks, disabled, onCycleLock }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const locksByIndex = new Map(locks.map(lock => [lock.y * size + lock.x, lock]));

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!ctx || !canvas) return;
    const step = CANVAS_SIZE / size;
    ctx.clearRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const index = y * size + x;
        const region = regionAt(x, y, size);
        ctx.fillStyle = grid[index] ? regionColors[region] : '#e9ecf0';
        const inset = grid[index] ? 2 : 1.4;
        ctx.beginPath();
        ctx.roundRect(x * step + inset, y * step + inset, step - inset * 2, step - inset * 2, 3);
        ctx.fill();
        const lock = locksByIndex.get(index);
        if (lock) {
          const cx = x * step + step / 2;
          const cy = y * step + step / 2;
          const ringColor = lock.expected === 1 ? '#c98a2e' : '#c0563f';
          ctx.strokeStyle = ringColor;
          ctx.lineWidth = 2.4;
          ctx.beginPath();
          ctx.arc(cx, cy, step * 0.42, 0, Math.PI * 2);
          ctx.stroke();
          if (lock.expected === 1) {
            ctx.fillStyle = '#fff3d6';
            ctx.beginPath();
            ctx.arc(cx, cy, step * 0.16, 0, Math.PI * 2);
            ctx.fill();
          } else {
            ctx.strokeStyle = '#fff';
            ctx.lineWidth = 2;
            const r = step * 0.2;
            ctx.beginPath();
            ctx.moveTo(cx - r, cy - r); ctx.lineTo(cx + r, cy + r);
            ctx.moveTo(cx + r, cy - r); ctx.lineTo(cx - r, cy + r);
            ctx.stroke();
          }
        }
      }
    }
    // 象限分隔虚线（与主网格一致）
    ctx.strokeStyle = '#bcc4ce';
    ctx.setLineDash([4, 6]);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(CANVAS_SIZE / 2, 0); ctx.lineTo(CANVAS_SIZE / 2, CANVAS_SIZE);
    ctx.moveTo(0, CANVAS_SIZE / 2); ctx.lineTo(CANVAS_SIZE, CANVAS_SIZE / 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }, [grid, size, locks]);

  function locate(event: React.PointerEvent<HTMLCanvasElement>): { x: number; y: number } {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const x = Math.min(size - 1, Math.max(0, Math.floor((event.clientX - rect.left) / rect.width * size)));
    const y = Math.min(size - 1, Math.max(0, Math.floor((event.clientY - rect.top) / rect.height * size)));
    return { x, y };
  }

  return <canvas
    ref={canvasRef}
    width={CANVAS_SIZE}
    height={CANVAS_SIZE}
    className="lock-grid-canvas"
    role="img"
    aria-label="观测格锁定地图：点击格子循环 未锁定、锁定下一代活、锁定下一代死"
    onPointerDown={event => {
      if (disabled || event.button !== 0) return;
      const { x, y } = locate(event);
      onCycleLock(x, y);
    }}
  />;
}
