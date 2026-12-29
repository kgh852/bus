export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export interface Config {
  tagoKey: string;
  tagoUrl: string;
  databaseUrl: string;
  port: number;
  opsPort: number;
  trustedProxies: number;
  cityCode: string;
  sweepMs: number;
  focusMs: number;
  logLevel: LogLevel;
}

export type Env = Record<string, string | undefined>;

const LOG_LEVELS: readonly LogLevel[] = ['debug', 'info', 'warn', 'error'];
const MIN_INTERVAL_MS = 5_000;

export function loadConfig(env: Env): Config {
  const problems: string[] = [];

  const read = <T>(name: string, fallback: string, parse: (text: string) => T): T => {
    const text = env[name] || fallback;
    try {
      return parse(text);
    } catch (error) {
      problems.push(`${name} ${(error as Error).message}`);
      return undefined as T;
    }
  };

  const config: Config = {
    tagoKey: read('BUS_TAGO_KEY', '', parseRequired),
    tagoUrl: read('BUS_TAGO_URL', 'https://apis.data.go.kr/1613000', parseTagoUrl),
    databaseUrl: read('BUS_DATABASE_URL', '', parseDatabaseUrl),
    port: read('BUS_PORT', '8080', parsePort),
    opsPort: read('BUS_OPS_PORT', '9090', parsePort),
    trustedProxies: read('BUS_TRUSTED_PROXIES', '0', parseCount),
    cityCode: read('BUS_CITY_CODE', '38010', parseCityCode),
    sweepMs: read('BUS_SWEEP_INTERVAL', '3m', parseInterval),
    focusMs: read('BUS_FOCUS_INTERVAL', '5s', parseInterval),
    logLevel: read('BUS_LOG_LEVEL', 'info', parseLogLevel),
  };

  if (config.port !== undefined && config.port === config.opsPort) {
    problems.push('BUS_PORT must differ from BUS_OPS_PORT');
  }
  if (problems.length > 0) {
    throw new Error(`invalid configuration:\n  ${problems.join('\n  ')}`);
  }
  return config;
}

function parseRequired(text: string): string {
  if (text === '') throw new Error('is required');
  return text;
}

function parseTagoUrl(text: string): string {
  const url = URL.canParse(text) ? new URL(text) : null;
  const local = /^([a-z0-9-]+|127\.0\.0\.1)$/.test(url?.hostname ?? '');
  if (url?.protocol !== 'https:' && !(url?.protocol === 'http:' && local)) {
    throw new Error('must be an https:// URL, or http:// to a local name');
  }
  return text;
}

function parseDatabaseUrl(text: string): string {
  parseRequired(text);
  if (!/^postgres(ql)?:\/\//.test(text) || !URL.canParse(text)) {
    throw new Error('must be a postgres:// URL');
  }
  return text;
}

function parsePort(text: string): number {
  const port = Number(text);
  if (!/^\d+$/.test(text) || port < 1 || port > 65535) {
    throw new Error('must be a port from 1 to 65535');
  }
  return port;
}

function parseCount(text: string): number {
  if (!/^\d{1,2}$/.test(text)) throw new Error('must be a number from 0 to 99');
  return Number(text);
}

function parseCityCode(text: string): string {
  if (!/^\d+$/.test(text)) throw new Error('must be a numeric TAGO city code');
  return text;
}

function parseInterval(text: string): number {
  const match = /^(\d+)(s|m)$/.exec(text);
  const ms = match ? Number(match[1]) * (match[2] === 'm' ? 60_000 : 1_000) : 0;
  if (ms < MIN_INTERVAL_MS) throw new Error('must be 5s or more, written like 30s or 3m');
  return ms;
}

function parseLogLevel(text: string): LogLevel {
  const level = LOG_LEVELS.find((candidate) => candidate === text);
  if (!level) throw new Error(`must be one of ${LOG_LEVELS.join(', ')}`);
  return level;
}
