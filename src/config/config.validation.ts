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

  // Global Database
  GLOBAL_DB_HOST: Joi.string().required(),
  GLOBAL_DB_PORT: Joi.number().default(5433),
  GLOBAL_DB_USERNAME: Joi.string().required(),
  GLOBAL_DB_PASSWORD: Joi.string().required(),
  GLOBAL_DB_NAME: Joi.string().required(),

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

  // EmailJS (optional in dev)
  EMAILJS_SERVICE_ID: Joi.string().optional().allow(''),
  EMAILJS_TEMPLATE_ID: Joi.string().optional().allow(''),
  EMAILJS_PUBLIC_KEY: Joi.string().optional().allow(''),
  EMAILJS_PRIVATE_KEY: Joi.string().optional().allow(''),

  // SMTP (optional in dev)
  SMTP_HOST: Joi.string().optional().allow(''),
  SMTP_PORT: Joi.number().optional().default(587),
  SMTP_USER: Joi.string().optional().allow(''),
  SMTP_PASS: Joi.string().optional().allow(''),

  // Twilio (optional in dev)
  TWILIO_ACCOUNT_SID: Joi.string().optional().allow(''),
  TWILIO_AUTH_TOKEN: Joi.string().optional().allow(''),
  TWILIO_PHONE_NUMBER: Joi.string().optional().allow(''),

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
}).options({ allowUnknown: true });