import * as Joi from 'joi';

export const configValidationSchema = Joi.object({
  // App
  NODE_ENV: Joi.string()
    .valid('development', 'production', 'test')
    .default('development'),
  PORT: Joi.number().default(3000),
  CORS_ORIGIN: Joi.string().default('http://localhost:3001'),

  // Primary Database
  DB_HOST: Joi.string().required(),
  DB_PORT: Joi.number().default(5432),
  DB_USERNAME: Joi.string().required(),
  DB_PASSWORD: Joi.string().required(),
  DB_NAME: Joi.string().required(),
  DB_SSL: Joi.boolean().default(false),

  // Redis (Queue)
  QUEUE_REDIS_HOST: Joi.string().default('localhost'),
  QUEUE_REDIS_PORT: Joi.number().default(6381),
  QUEUE_REDIS_PASSWORD: Joi.string().optional().allow(''),
  QUEUE_REDIS_TLS: Joi.string().optional().allow(''),

  // Redis (Cache)
  REDIS_CACHE_HOST: Joi.string().default('localhost'),
  REDIS_CACHE_PORT: Joi.number().default(6379),
  REDIS_CACHE_PASSWORD: Joi.string().optional().allow(''),
  REDIS_CACHE_TLS: Joi.string().optional().allow(''),

  // Redis (Geo)
  REDIS_GEO_HOST: Joi.string().default('localhost'),
  REDIS_GEO_PORT: Joi.number().default(6380),
  REDIS_GEO_PASSWORD: Joi.string().optional().allow(''),
  REDIS_GEO_TLS: Joi.string().optional().allow(''),
  REDIS_GEO_BRANCH_KEY: Joi.string().default('geo:clinic_branch'),

  // JWT
  ACCESS_TOKEN_SECRET: Joi.string().required(),
  REFRESH_TOKEN_SECRET: Joi.string().required(),

  // SMTP (required in production)
  SMTP_HOST: Joi.string().when('NODE_ENV', {
    is: 'production',
    then: Joi.required(),
    otherwise: Joi.optional().allow(''),
  }),
  SMTP_PORT: Joi.number().optional().default(587),
  SMTP_USER: Joi.string().when('NODE_ENV', {
    is: 'production',
    then: Joi.required(),
    otherwise: Joi.optional().allow(''),
  }),
  SMTP_PASS: Joi.string().when('NODE_ENV', {
    is: 'production',
    then: Joi.required(),
    otherwise: Joi.optional().allow(''),
  }),

  // Twilio (required in production)
  TWILIO_ACCOUNT_SID: Joi.string().when('NODE_ENV', {
    is: 'production',
    then: Joi.required(),
    otherwise: Joi.optional().allow(''),
  }),
  TWILIO_AUTH_TOKEN: Joi.string().when('NODE_ENV', {
    is: 'production',
    then: Joi.required(),
    otherwise: Joi.optional().allow(''),
  }),
  TWILIO_PHONE_NUMBER: Joi.string().when('NODE_ENV', {
    is: 'production',
    then: Joi.required(),
    otherwise: Joi.optional().allow(''),
  }),

  // Firebase (optional in dev)
  FIREBASE_PROJECT_ID: Joi.string().optional().allow(''),
  FIREBASE_PRIVATE_KEY: Joi.string().optional().allow(''),

  // Encryption
  ENCRYPTION_KEY: Joi.string().optional().allow(''),
  ENCRYPTION_KEY_VERSION: Joi.string().optional().default('1'),

  // Elasticsearch
  ELASTICSEARCH_NODE: Joi.string().default('http://localhost:9200'),
  ELASTICSEARCH_CLINIC_INDEX: Joi.string().default('clinics'),
  ELASTICSEARCH_DOCTOR_INDEX: Joi.string().default('doctors'),
  ELASTICSEARCH_BRANCH_INDEX: Joi.string().default('branches'),

  // ── File Storage (SeaweedFS / S3-compatible) ─────────────────────────────
  // Point at any S3-compatible store: local SeaweedFS, Cloudflare R2, AWS S3, etc.
  STORAGE_ENDPOINT: Joi.string().default('http://localhost:8333'),
  STORAGE_ACCESS_KEY: Joi.string().default('shiffa_local_access_key'),
  STORAGE_SECRET_KEY: Joi.string().default('shiffa_local_secret_key_32chars!!'),
  STORAGE_REGION: Joi.string().default('us-east-1'),
  // Public base URL used to build direct links for public buckets (profile).
  // In prod this should be https://storage.yourdomain.com or your reverse-proxy URL.
  STORAGE_PUBLIC_BASE_URL: Joi.string().default('http://localhost:8333'),
}).options({ allowUnknown: true });

