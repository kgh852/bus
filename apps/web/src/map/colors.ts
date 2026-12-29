const BY_TYPE: Record<string, string> = {
  일반버스: '#1457d9',
  좌석버스: '#d4351c',
  마을버스: '#12803c',
};
const OTHER = '#5b4bc4';

export function routeColor(type: string): string {
  return BY_TYPE[type] ?? OTHER;
}
