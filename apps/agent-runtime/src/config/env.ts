import { z } from 'zod';

const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(3001),
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().min(1),
  S3_ENDPOINT: z.string().url(),
  S3_BUCKET: z.string().min(1),
  AGENT_RUNTIME_SECRET: z.string().min(16).optional(),
});

export const env = {
  port: envSchema.parse(process.env).PORT,
  databaseUrl: envSchema.parse(process.env).DATABASE_URL,
  redisUrl: envSchema.parse(process.env).REDIS_URL,
  s3Endpoint: envSchema.parse(process.env).S3_ENDPOINT,
  s3Bucket: envSchema.parse(process.env).S3_BUCKET,
  agentRuntimeSecret: envSchema.parse(process.env).AGENT_RUNTIME_SECRET,
};
