import type { Map as MapLibre } from 'maplibre-gl';

const SCALE = 2;
const FONT = '700 13px system-ui, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';

export function pillName(routeName: string, color: string): string {
  return `pill|${color}|${routeName}`;
}

export function arrowName(color: string): string {
  return `arrow|${color}`;
}

export function dotName(color: string): string {
  return `dot|${color}`;
}

export function drawMissingIcon(map: MapLibre, id: string): void {
  const [shape, color, text] = id.split('|');
  if (!color || map.hasImage(id)) return;
  const image =
    shape === 'pill' ? pill(text ?? '', color) : shape === 'arrow' ? arrow(color) : dart(color);
  map.addImage(id, image, { pixelRatio: SCALE });
}

function canvas(width: number, height: number): CanvasRenderingContext2D {
  const element = document.createElement('canvas');
  element.width = Math.ceil(width * SCALE);
  element.height = Math.ceil(height * SCALE);
  const context = element.getContext('2d');
  if (!context) throw new Error('no 2d canvas');
  context.scale(SCALE, SCALE);
  return context;
}

function read(context: CanvasRenderingContext2D): ImageData {
  return context.getImageData(0, 0, context.canvas.width, context.canvas.height);
}

function pill(text: string, color: string): ImageData {
  const measure = canvas(1, 1);
  measure.font = FONT;
  const width = Math.max(28, measure.measureText(text).width + 14);
  const context = canvas(width + 4, 26);
  context.fillStyle = color;
  context.strokeStyle = '#ffffff';
  context.lineWidth = 2;
  context.beginPath();
  context.roundRect(2, 2, width, 22, 7);
  context.fill();
  context.stroke();
  context.fillStyle = '#ffffff';
  context.font = FONT;
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillText(text, width / 2 + 2, 13.5);
  return read(context);
}

function arrow(color: string): ImageData {
  const context = canvas(60, 60);
  context.fillStyle = color;
  context.strokeStyle = '#ffffff';
  context.lineWidth = 2;
  context.lineJoin = 'round';
  context.beginPath();
  context.moveTo(30, 2);
  context.lineTo(37, 13);
  context.lineTo(23, 13);
  context.closePath();
  context.stroke();
  context.fill();
  return read(context);
}

function dart(color: string): ImageData {
  const context = canvas(18, 18);
  context.fillStyle = color;
  context.strokeStyle = '#ffffff';
  context.lineWidth = 1.5;
  context.lineJoin = 'round';
  context.beginPath();
  context.moveTo(9, 1.5);
  context.lineTo(15, 15.5);
  context.lineTo(9, 12);
  context.lineTo(3, 15.5);
  context.closePath();
  context.stroke();
  context.fill();
  return read(context);
}
