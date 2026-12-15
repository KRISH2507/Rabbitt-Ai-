import dotenv from 'dotenv';
import path from 'path';

dotenv.config({ path: path.resolve(process.cwd(), '../.env') });
dotenv.config();

const isVercelRuntime = Boolean(process.env.VERCEL || process.env.VERCEL_URL || process.cwd().startsWith('/var/task'));
const envDbPath = process.env.DATABASE_PATH || '';
const useTmpOnVercel = isVercelRuntime && (!envDbPath || !envDbPath.startsWith('/tmp'));

export const config = {
  port: Number(process.env.PORT || 4000),
  nodeEnv: process.env.NODE_ENV || 'development',
  databasePath: useTmpOnVercel
    ? '/tmp/blackberrys-inventory.db'
    : path.resolve(process.cwd(), envDbPath || './data/inventory.db'),
  jwtSecret: process.env.JWT_SECRET || 'blackberrys-dev-human-secret-change-in-prod',
  agentJwtSecret: process.env.AGENT_JWT_SECRET || 'blackberrys-dev-agent-secret-change-in-prod',
  humanTokenExpiry: process.env.HUMAN_TOKEN_EXPIRY || '12h',
  agentTokenExpiry: process.env.AGENT_TOKEN_EXPIRY || '2h',
  geminiApiKey: process.env.GEMINI_API_KEY || '',
  openaiApiKey: process.env.OPENAI_API_KEY || '',
  brandName: process.env.BRAND_NAME || 'Blackberrys',
  brandUrl: process.env.BRAND_URL || 'https://blackberrys.com',
  corsOrigin: process.env.CORS_ORIGIN || '*',
};
