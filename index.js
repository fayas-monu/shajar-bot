import { mkdir } from 'node:fs/promises';
import makeWASocket, {
  Browsers,
  DisconnectReason,
  fetchLatestBaileysVersion,
  makeCacheableSignalKeyStore,
  useMultiFileAuthState,
} from '@whiskeysockets/baileys';
import qrcode from 'qrcode-terminal';
import { config, logger } from './config.js';
import { state, startStateCleanup } from './lib/state.js';
import { CommandRegistry } from './lib/registry.js';
import { createEngine } from './lib/engine.js';
import { loadPlugins } from './plugins/index.js';
import * as ui from './lib/ui.js';
import * as media from './lib/media.js';
import * as pdf from './lib/pdf.js';

let sock = null;
let shuttingDown = false;
let reconnectAttempt = 0;
let cleanupTimer = null;
let reconnectTimer = null;

const registry = new CommandRegistry();
const appContext = {
  registry,
  config,
  logger,
  state,
  ui,
  media,
  pdf,
  getSock: () => sock,
};

loadPlugins(appContext);
const engine = createEngine(appContext);
logger.info(
  { plugins: registry.listPlugins().length, commands: registry.list().length },
  'plugin registry loaded',
);

const reconnect = (reason) => {
  if (shuttingDown) return;
  const waitMs = Math.min(30000, 1000 * 2 ** reconnectAttempt);
  reconnectAttempt += 1;
  logger.warn({ err: reason?.message, waitMs, attempt: reconnectAttempt }, 'scheduling reconnect');
  reconnectTimer = setTimeout(() => {
    connect().catch((error) => {
      logger.error({ err: error }, 'reconnect attempt failed');
      reconnect(error);
    });
  }, waitMs);
  reconnectTimer.unref?.();
};

const connect = async () => {
  await mkdir(config.authFolder, { recursive: true });
  const { state: authState, saveCreds } = await useMultiFileAuthState(config.authFolder);

  let version;
  try {
    version = (await fetchLatestBaileysVersion()).version;
  } catch (error) {
    logger.warn({ err: error?.message }, 'using pinned fallback WhatsApp Web version');
    version = [2, 3000, 1029771812];
  }

  sock = makeWASocket({
    version,
    auth: {
      creds: authState.creds,
      keys: makeCacheableSignalKeyStore(authState.keys, logger),
    },
    logger,
    browser: Browsers.windows('Desktop'),
    connectTimeoutMs: 60000,
    keepAliveIntervalMs: 15000,
    emitOwnEvents: false,
    generateHighQualityLinkPreview: false,
  });

  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('connection.update', async (update) => {
    const { connection, lastDisconnect, qr } = update;

    if (qr) {
      logger.info('Scan this QR code with WhatsApp → Linked Devices');
      qrcode.generate(qr, { small: true });
    }

    if (connection === 'connecting') {
      logger.info('connecting to WhatsApp…');
    }

    if (connection === 'open') {
      reconnectAttempt = 0;
      state.connected = true;
      state.botJid = String(sock.user?.id || '');
      logger.info(
        { jid: state.botJid, footer: config.footer, authFolder: config.authFolder },
        'WhatsApp connection open',
      );
    }

    if (connection === 'close') {
      state.connected = false;
      const error = lastDisconnect?.error;
      const statusCode = error?.output?.statusCode ?? error?.statusCode;
      if (statusCode === DisconnectReason.loggedOut) {
        logger.warn({ statusCode }, 'session logged out — stopping until a fresh QR login');
        return;
      }
      if (shuttingDown) return;
      reconnect(error || new Error('connection closed'));
    }
  });

  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type !== 'notify' || !Array.isArray(messages)) return;
    for (const message of messages) {
      await engine.handleMessage(message);
    }
  });
};

const shutdown = async (signal) => {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, 'graceful shutdown requested');
  clearInterval(cleanupTimer);
  clearTimeout(reconnectTimer);
  try {
    await sock?.end?.(undefined);
  } catch (error) {
    logger.warn({ err: error?.message }, 'socket close during shutdown reported an error');
  }
  logger.info('shutdown complete');
  setTimeout(() => process.exit(0), 250).unref?.();
};

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('uncaughtException', (error) => {
  logger.fatal({ err: error }, 'uncaught exception');
});
process.on('unhandledRejection', (error) => {
  logger.error({ err: error }, 'unhandled rejection');
});

cleanupTimer = startStateCleanup(logger, config.imageQueueTtlMs);

logger.info(
  {
    business: config.botName,
    authFolder: config.authFolder,
    aiEnabled: config.aiEnabled && Boolean(config.aiApiKey),
    footer: config.footer,
  },
  'starting business bot',
);

connect().catch((error) => {
  logger.fatal({ err: error }, 'initial connection failed');
  reconnect(error);
});
