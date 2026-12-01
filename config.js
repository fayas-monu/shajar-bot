import 'dotenv/config';
import path from 'node:path';
import pino from 'pino';

const asBool = (value, fallback = false) => {
  if (value === undefined || value === null || String(value).trim() === '') return fallback;
  return /^(1|true|yes|on)$/i.test(String(value).trim());
};

const asInt = (value, fallback, { min = 0, max = Number.MAX_SAFE_INTEGER } = {}) => {
  const parsed = Number.parseInt(String(value ?? ''), 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
};

const asJson = (value, fallback) => {
  if (value === undefined || value === null || String(value).trim() === '') return fallback;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
};

const asCleanList = (value) =>
  String(value ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

const cleanJid = (value) => String(value ?? '').trim().replace(/^@/, '').toLowerCase();

const DEFAULT_PRICE_CATEGORIES = [
  {
    category: 'Printing & Documents',
    items: [
      { name: 'Black & white printing', priceAED: null },
      { name: 'Colour printing', priceAED: null },
      { name: 'Binding & finishing', priceAED: null },
    ],
  },
  {
    category: 'PDF & Document Services',
    items: [
      { name: 'PDF to image conversion', priceAED: null },
      { name: 'PDF to text extraction', priceAED: null },
      { name: 'Images to one PDF', priceAED: null },
    ],
  },
  {
    category: 'Image Editing',
    items: [
      { name: 'Crop and straighten', priceAED: null },
      { name: 'Resize and optimize', priceAED: null },
      { name: 'Compress for sharing', priceAED: null },
    ],
  },
  {
    category: 'Stationery & Supplies',
    items: [
      { name: 'Office stationery', priceAED: null },
      { name: 'Business cards and forms', priceAED: null },
      { name: 'Bulk and custom orders', priceAED: null },
    ],
  },
];

const normalizePriceList = (raw) => {
  const source = Array.isArray(raw) && raw.length ? raw : DEFAULT_PRICE_CATEGORIES;
  return source
    .map((group) => ({
      category: String(group?.category ?? '').trim() || 'General Services',
      note: String(group?.note ?? '').trim(),
      items: (Array.isArray(group?.items) ? group.items : [])
        .map((item) => ({
          name: String(item?.name ?? '').trim(),
          priceAED: item?.priceAED === null || item?.priceAED === undefined || item?.priceAED === ''
            ? null
            : Number(item.priceAED),
          note: String(item?.note ?? '').trim(),
        }))
        .filter((item) => item.name),
    }))
    .filter((group) => group.items.length);
};

const normalizeDownloadLinks = (raw) =>
  (Array.isArray(raw) ? raw : [])
    .map((link) => ({
      title: String(link?.title ?? '').trim() || 'Business document',
      url: String(link?.url ?? '').trim(),
      description: String(link?.description ?? '').trim(),
    }))
    .filter((link) => /^https?:\/\//i.test(link.url));

const defaultAiSystemPrompt =
  'You are the AI assistant for AL SHAJAR STATIONERY, a UAE business and stationery operation. ' +
  'Be polite, concise and accurate. Use UAE Dirham (AED) for every price. Never invent prices, ' +
  'operating hours, addresses or service guarantees that were not provided. If a price or detail ' +
  'is not confirmed, invite the customer to request a quote. Offer help with printing, documents, ' +
  'PDF conversion, image editing, stationery and bulk orders. Do not mention competing brands. ' +
  'End replies with the exact footer: Ai assistant AL SHAJAR STATIONERY';

export const config = Object.freeze({
  nodeEnv: process.env.NODE_ENV || 'production',
  logLevel: String(process.env.LOG_LEVEL || 'info').toLowerCase(),

  authFolder: path.resolve(process.cwd(), process.env.AUTH_FOLDER || 'auth_info_baileys'),
  prefix: String(process.env.PREFIX || '').trim(),

  botName: String(process.env.BOT_NAME || 'AL SHAJAR STATIONERY').trim(),
  footer: String(process.env.FOOTER || 'Ai assistant AL SHAJAR STATIONERY').trim(),

  ownerJids: asCleanList(process.env.OWNER_JIDS).map(cleanJid).filter(Boolean),
  allowGroups: asBool(process.env.ALLOW_GROUPS, false),
  groupRequireMention: asBool(process.env.GROUP_REQUIRE_MENTION, true),

  whatsappNumber: String(process.env.WHATSAPP_NUMBER || '+971 56 370 3624').trim(),
  telephone: String(process.env.TELEPHONE || '067043616').trim(),
  email: String(process.env.GMAIL || process.env.EMAIL || 'stationeryalshajar@gmail.com').trim(),
  website: String(process.env.WEBSITE || '').trim(),
  address: String(process.env.ADDRESS || 'UAE — please confirm the current collection point with our team.').trim(),
  businessHours: String(
    process.env.BUSINESS_HOURS || 'Please confirm current operating hours with our team.',
  ).trim(),

  priceList: normalizePriceList(asJson(process.env.PRICE_LIST_JSON, DEFAULT_PRICE_CATEGORIES)),
  catalogNote: String(
    process.env.CATALOG_NOTE ||
      'Prices are shown in AED. Items without a confirmed amount are quoted on request.',
  ).trim(),
  downloadLinks: normalizeDownloadLinks(asJson(process.env.DOWNLOAD_LINKS_JSON, [])),

  maxPendingImages: asInt(process.env.MAX_PENDING_IMAGES, 10, { min: 1, max: 30 }),
  imageQueueTtlMs: asInt(process.env.IMAGE_QUEUE_TTL_MS, 30 * 60 * 1000, { min: 60000, max: 86400000 }),
  maxImageDimension: asInt(process.env.MAX_IMAGE_DIMENSION, 4096, { min: 256, max: 8192 }),
  compressionQuality: asInt(process.env.COMPRESSION_QUALITY, 80, { min: 30, max: 95 }),
  maxInputPixels: asInt(process.env.MAX_INPUT_PIXELS, 40000000, { min: 1000000, max: 100000000 }),

  pdfMaxPages: asInt(process.env.PDF_MAX_PAGES, 10, { min: 1, max: 20 }),
  pdfRenderScale: asInt(process.env.PDF_RENDER_SCALE, 15, { min: 8, max: 30 }) / 10,
  pdfTextMaxChars: asInt(process.env.PDF_TEXT_MAX_CHARS, 3500, { min: 500, max: 20000 }),
  sendDelayMs: asInt(process.env.SEND_DELAY_MS, 700, { min: 0, max: 5000 }),

  rateLimitWindowMs: asInt(process.env.RATE_LIMIT_WINDOW_MS, 1500, { min: 250, max: 60000 }),
  rateLimitMax: asInt(process.env.RATE_LIMIT_MAX, 14, { min: 1, max: 100 }),
  mediaRateLimitWindowMs: asInt(process.env.MEDIA_RATE_LIMIT_WINDOW_MS, 5000, { min: 250, max: 60000 }),
  mediaRateLimitMax: asInt(process.env.MEDIA_RATE_LIMIT_MAX, 30, { min: 1, max: 200 }),

  aiEnabled: asBool(process.env.AI_ENABLED, false),
  aiApiKey: String(process.env.AI_API_KEY || '').trim(),
  aiBaseUrl: String(process.env.AI_BASE_URL || 'https://api.openai.com/v1').trim().replace(/\/+$/, ''),
  aiModel: String(process.env.AI_MODEL || 'gpt-4o-mini').trim(),
  aiSystemPrompt: String(process.env.AI_SYSTEM_PROMPT || defaultAiSystemPrompt).trim(),
  aiTimeoutMs: asInt(process.env.AI_TIMEOUT_MS, 12000, { min: 1000, max: 60000 }),
  aiMaxOutputTokens: asInt(process.env.AI_MAX_OUTPUT_TOKENS, 500, { min: 100, max: 2000 }),
});

export const logger = pino({
  level: config.logLevel,
  base: { service: 'shajar-bot', pid: process.pid },
  redact: {
    paths: ['apiKey', 'aiApiKey', 'authorization', '*.aiApiKey'],
    censor: '[REDACTED]',
  },
});

if (config.aiEnabled && !config.aiApiKey) {
  logger.warn('AI_ENABLED is true but AI_API_KEY is empty; falling back to FAQ guidance.');
}
