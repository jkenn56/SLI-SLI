import express from 'express';
import cors from 'cors';
import multer from 'multer';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import nodemailer from 'nodemailer';
import { get as getBlob, put as putBlob } from '@vercel/blob';
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import { handleUpload } from '@vercel/blob/client';
import seedData from './data-seed.js';
import {
  dbConfigured,
  readCatalog,
  applyStateChange,
  readSettingsFromDb,
  writeSettingsToDb,
  readSubscribersFromDb,
  writeSubscribersToDb,
} from './db.js';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT || 5000);
const runtimeDir = process.env.DATA_DIR || (process.env.VERCEL ? '/tmp/sli-benshi' : __dirname);
const isVercel = Boolean(process.env.VERCEL);
const hasBlobWriteToken = Boolean(process.env.BLOB_READ_WRITE_TOKEN);
const blobDataConfigured = hasBlobWriteToken || Boolean(process.env.BLOB_STORE_ID && process.env.VERCEL_OIDC_TOKEN);
const IMAGEKIT_PRIVATE_KEY = process.env.IMAGEKIT_PRIVATE_KEY || '';
const IMAGEKIT_PUBLIC_KEY = process.env.IMAGEKIT_PUBLIC_KEY || '';
const IMAGEKIT_URL_ENDPOINT = (process.env.IMAGEKIT_URL_ENDPOINT || '').replace(/\/$/, '');
const imagekitConfigured = Boolean(IMAGEKIT_PRIVATE_KEY && IMAGEKIT_PUBLIC_KEY && IMAGEKIT_URL_ENDPOINT);
const useMySql = dbConfigured;
const catalogBlobPath = 'sli-benshii/catalog.json';
const settingsBlobPath = 'sli-benshii/settings.json';
const subscribersBlobPath = 'sli-benshii/reopening-subscribers.json.enc';
const ordersBlobPath = 'sli-benshii/orders.json';
const clothingSizeDefaults = new Map();
const uploadDir = path.join(runtimeDir, 'uploads');
const FRONTEND_URL = (process.env.FRONTEND_URL || (process.env.VERCEL ? '/' : 'http://localhost:5173')).replace(/\/$/, '') || '/';
const JWT_SECRET = process.env.JWT_SECRET;
const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;
const adminConfigured = Boolean(JWT_SECRET && ADMIN_EMAIL && ADMIN_PASSWORD);
const ADMIN_PASSWORD_HASH = adminConfigured ? bcrypt.hashSync(ADMIN_PASSWORD, 10) : null;

fs.mkdirSync(path.join(uploadDir, 'products'), { recursive: true });
fs.mkdirSync(path.join(uploadDir, 'league'), { recursive: true });

const dataPath = path.join(runtimeDir, 'data.json');
let products = [];
let lastLeague = [];
let orders = [];

function applySizeDefaults(items) {
  return items.map(product => {
    const sizes = Array.isArray(product.sizes) ? product.sizes : [];
    const defaults = clothingSizeDefaults.get(product.id);
    return defaults && sizes.length === 0 ? { ...product, sizes: defaults } : { ...product, sizes };
  });
}

async function readData() {
  try {
    let raw;
    let loadedOrders;
    if (useMySql) {
      raw = await readCatalog();
      loadedOrders = raw.orders;
    } else if (isVercel && blobDataConfigured) {
      const [storedResult, storedOrdersResult] = await Promise.allSettled([
        getBlob(catalogBlobPath, { access: 'public', useCache: false }),
        getBlob(ordersBlobPath, { access: 'public', useCache: false }),
      ]);
      if (storedResult.status === 'rejected') throw storedResult.reason;
      const stored = storedResult.value;
      raw = stored?.stream
        ? await new Response(stored.stream).json()
        : fs.existsSync(path.join(__dirname, 'data.json'))
          ? JSON.parse(fs.readFileSync(path.join(__dirname, 'data.json'), 'utf8'))
          : seedData;
      if (storedOrdersResult.status === 'fulfilled') {
        const result = storedOrdersResult.value?.stream ? await new Response(storedOrdersResult.value.stream).json() : [];
        loadedOrders = Array.isArray(result) ? result : [];
      } else {
        const error = storedOrdersResult.reason;
        if (error?.status !== 404 && error?.statusCode !== 404 && error?.code !== 'blob_not_found') {
          console.error('Could not load saved orders:', error?.message);
        }
        loadedOrders = Array.isArray(raw.orders) ? raw.orders : [];
      }
    } else {
      raw = fs.existsSync(dataPath) ? JSON.parse(fs.readFileSync(dataPath, 'utf8')) : seedData;
      loadedOrders = Array.isArray(raw.orders) ? raw.orders : [];
    }
    products = applySizeDefaults(Array.isArray(raw.products) ? raw.products : []);
    lastLeague = Array.isArray(raw.league) ? raw.league : [];
    orders = Array.isArray(loadedOrders) ? loadedOrders : [];
    return { products, league: lastLeague, orders };
  } catch (error) {
    console.error('Could not load saved catalog:', error.message);
    products = applySizeDefaults(Array.isArray(seedData.products) ? seedData.products : []);
    lastLeague = Array.isArray(seedData.league) ? seedData.league : [];
    orders = [];
    throw error;
  }
}

async function writeData(before) {
  if (useMySql) {
    await applyStateChange(before, { products, league: lastLeague, orders });
    return;
  }
  if (isVercel) {
    if (!blobDataConfigured) {
      const error = new Error('Persistent storage is not connected. Connect a public Vercel Blob store and its BLOB_READ_WRITE_TOKEN, then redeploy.');
      error.status = 503;
      throw error;
    }
    await putBlob(catalogBlobPath, JSON.stringify({ products, league: lastLeague }), {
      access: 'public',
      allowOverwrite: true,
      addRandomSuffix: false,
      contentType: 'application/json',
      cacheControlMaxAge: 0,
    });
    if (JSON.stringify(orders) !== JSON.stringify(before?.orders)) {
      await putBlob(ordersBlobPath, JSON.stringify(orders), {
        access: 'public',
        allowOverwrite: true,
        addRandomSuffix: false,
        contentType: 'application/json',
        cacheControlMaxAge: 0,
      });
    }
    return;
  }
  fs.writeFileSync(dataPath, JSON.stringify({ products, league: lastLeague, orders }, null, 2));
}

async function commitData(res, payload, status = 200) {
  try {
    return await withDataWriteLock(async () => {
      await readData();
      const before = { products: [...products], league: [...lastLeague], orders: [...orders] };
      const result = typeof payload === 'function' ? await payload() : { body: payload, status };
      if (result?.error) return res.status(result.error.status || 400).json({ message: result.error.message || 'Could not save changes.' });
      await writeData(before);
      return res.status(result?.status ?? status).json(result?.body ?? payload);
    });
  } catch (error) {
    try { await readData(); } catch (_) {}
    return res.status(error.status || 500).json({ message: error.message || 'Could not save changes.' });
  }
}

let dataReady = readData().catch(error => {
  console.error('Initial catalog load failed:', error.message);
  if (useMySql) {
    console.error('Configure the MySQL database with database.sql and set DB_HOST, DB_USER, DB_PASSWORD, DB_NAME (or DATABASE_URL) in .env.local.');
  }
});
let dataWriteLock = Promise.resolve();

async function withDataWriteLock(task) {
  const run = dataWriteLock.then(task, task);
  dataWriteLock = run.catch(() => {});
  return run;
}

function safeUnlink(relUrl) {
  try {
    const filePath = path.join(runtimeDir, String(relUrl || '').replace(/^\//, ''));
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch (error) {}
}

const settingsPath = path.join(runtimeDir, 'settings.json');
const subscribersPath = path.join(runtimeDir, 'reopening-subscribers.json');
const defaultSettings = { siteOffline: false, storeOffline: false, leagueOffline: false, reopeningAt: '' };
const reopeningSubscriptionEnabled = useMySql || !isVercel || (blobDataConfigured && Boolean(JWT_SECRET));
const smtpHost = process.env.SMTP_HOST;
const smtpPort = process.env.SMTP_PORT ? Number(process.env.SMTP_PORT) : 587;
const smtpFrom = process.env.SMTP_FROM;
const smtpUser = process.env.SMTP_USER;
const smtpPass = process.env.SMTP_PASS;
const mailerConfigured = Boolean(
  smtpHost &&
  smtpFrom &&
  Number.isInteger(smtpPort) &&
  smtpPort > 0 &&
  smtpPort <= 65535 &&
  Boolean(smtpUser) === Boolean(smtpPass)
);
const mailer = mailerConfigured ? nodemailer.createTransport({
  host: smtpHost,
  port: smtpPort,
  secure: process.env.SMTP_SECURE === 'true' || smtpPort === 465,
  ...(smtpUser ? { auth: { user: smtpUser, pass: smtpPass } } : {}),
}) : null;

async function readSettings() {
  try {
    if (useMySql) return await readSettingsFromDb(defaultSettings);
    if (isVercel && blobDataConfigured) {
      const stored = await getBlob(settingsBlobPath, { access: 'public' });
      return stored?.stream ? { ...defaultSettings, ...await new Response(stored.stream).json() } : { ...defaultSettings };
    }
    return { ...defaultSettings, ...JSON.parse(fs.readFileSync(settingsPath, 'utf8')) };
  } catch (error) {
    return { ...defaultSettings };
  }
}

async function writeSettings(settings) {
  if (useMySql) {
    await writeSettingsToDb(settings);
    return;
  }
  if (isVercel) {
    if (!blobDataConfigured) {
      const error = new Error('Persistent storage is not connected. Connect Vercel Blob, then redeploy.');
      error.status = 503;
      throw error;
    }
    await putBlob(settingsBlobPath, JSON.stringify(settings), {
      access: 'public', allowOverwrite: true, addRandomSuffix: false,
      contentType: 'application/json', cacheControlMaxAge: 60,
    });
    return;
  }
  fs.writeFileSync(settingsPath, JSON.stringify(settings, null, 2));
}

function subscriberEncryptionKey() {
  if (!JWT_SECRET) throw new Error('JWT_SECRET is required to protect reopening subscriber addresses.');
  return createHash('sha256').update(JWT_SECRET).digest();
}

function parseSubscriberList(raw) {
  if (!Array.isArray(raw) || raw.some(email => typeof email !== 'string')) {
    throw new Error('Reopening subscriber data must be an array of email addresses.');
  }
  return [...new Set(raw.map(email => email.trim().toLowerCase()).filter(Boolean))];
}

async function readSubscribers() {
  if (useMySql) return readSubscribersFromDb();
  if (isVercel) {
    let stored;
    try {
      stored = await getBlob(subscribersBlobPath, { access: 'public' });
    } catch (error) {
      if (error.status === 404 || error.statusCode === 404 || error.code === 'blob_not_found') return [];
      throw error;
    }
    if (!stored?.stream) return [];
    const encrypted = await new Response(stored.stream).json();
    const decipher = createDecipheriv('aes-256-gcm', subscriberEncryptionKey(), Buffer.from(encrypted.iv, 'base64'));
    decipher.setAuthTag(Buffer.from(encrypted.tag, 'base64'));
    const plaintext = Buffer.concat([
      decipher.update(Buffer.from(encrypted.data, 'base64')),
      decipher.final(),
    ]).toString('utf8');
    return parseSubscriberList(JSON.parse(plaintext));
  }

  try {
    return parseSubscriberList(JSON.parse(fs.readFileSync(subscribersPath, 'utf8')));
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}

async function writeSubscribers(subscribers) {
  if (useMySql) {
    await writeSubscribersToDb(subscribers);
    return;
  }
  if (isVercel) {
    // Vercel Blob objects are public, so encrypt addresses before persisting them.
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', subscriberEncryptionKey(), iv);
    const encrypted = Buffer.concat([cipher.update(JSON.stringify(subscribers)), cipher.final()]);
    await putBlob(subscribersBlobPath, JSON.stringify({
      iv: iv.toString('base64'),
      tag: cipher.getAuthTag().toString('base64'),
      data: encrypted.toString('base64'),
    }), {
      access: 'public',
      allowOverwrite: true,
      addRandomSuffix: false,
      contentType: 'application/json',
      cacheControlMaxAge: 0,
    });
    return;
  }
  fs.writeFileSync(subscribersPath, JSON.stringify(subscribers, null, 2));
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, character => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[character]));
}

function orderItemsText(order) {
  return order.items.map(item => `- ${item.name}${item.size ? ` | Size: ${item.size}` : ''} | Qty: ${item.qty} | RWF ${Number(item.price).toLocaleString()} each`).join('\n');
}

function orderEmailHtml(order, recipient) {
  const rows = order.items.map(item => `
    <tr>
      <td>${escapeHtml(item.name)}${item.size ? `<br/><small>Size: ${escapeHtml(item.size)}</small>` : ''}</td>
      <td>${Number(item.qty)}</td>
      <td style="color:#FF3E3E;font-weight:bold">RWF ${Number(item.price).toLocaleString()}</td>
      <td style="color:#FF3E3E;font-weight:bold">RWF ${Number(item.price * item.qty).toLocaleString()}</td>
    </tr>`).join('');
  return `<!doctype html>
<html><body style="margin:0;background:#FFFFFF;color:#11171D;font-family:Arial,sans-serif">
  <div style="max-width:620px;margin:0 auto;padding:28px 18px">
    <div style="border:1px solid #D6D3CA;border-radius:8px;overflow:hidden">
      <div style="padding:22px;background:#080808;color:#FFFFFF">
        <strong style="letter-spacing:.18em">SLI-BENSHII</strong>
        <h1 style="margin:14px 0 0;font-size:24px;letter-spacing:.08em">${recipient === 'admin' ? 'NEW ORDER RECEIVED' : 'ORDER CONFIRMED'}</h1>
      </div>
      <div style="padding:22px">
        <p style="margin:0 0 18px;color:#606060;font-size:13px">Order <strong style="color:#FF3E3E">${escapeHtml(order.id)}</strong></p>
        <table style="width:100%;border-collapse:collapse;font-size:13px">
          <thead><tr><th style="padding:10px;border-bottom:2px solid #FF3E3E;text-align:left">ITEM</th><th style="padding:10px;border-bottom:2px solid #FF3E3E">QTY</th><th style="padding:10px;border-bottom:2px solid #FF3E3E;text-align:right">PRICE</th><th style="padding:10px;border-bottom:2px solid #FF3E3E;text-align:right">TOTAL</th></tr></thead>
          <tbody>${rows}</tbody>
          <tfoot><tr><td colspan="3" style="padding:14px 10px;border-top:1px solid #D6D3CA;font-weight:bold">TOTAL</td><td style="padding:14px 10px;border-top:1px solid #D6D3CA;text-align:right;font-weight:bold;color:#FF3E3E">RWF ${Number(order.total).toLocaleString()}</td></tr></tfoot>
        </table>
        <div style="margin-top:22px;padding:16px;border:1px solid #D6D3CA;background:#FFFFFF">
          <strong style="display:block;margin-bottom:10px;color:#FF3E3E;letter-spacing:.08em">CUSTOMER DETAILS</strong>
          <p style="margin:5px 0;font-size:13px"><strong>Name:</strong> ${escapeHtml(order.customerName)}</p>
          <p style="margin:5px 0;font-size:13px"><strong>Email:</strong> ${escapeHtml(order.email)}</p>
          <p style="margin:5px 0;font-size:13px"><strong>Phone:</strong> ${escapeHtml(order.phone)}</p>
          <p style="margin:5px 0;font-size:13px"><strong>Shipping address:</strong> ${escapeHtml(order.address)}</p>
          <p style="margin:5px 0;font-size:13px"><strong>Billing address:</strong> ${escapeHtml(order.billingAddress)}</p>
          <p style="margin:5px 0;font-size:13px"><strong>MTN reference:</strong> ${escapeHtml(order.paymentReference)}</p>
          ${order.message ? `<p style="margin:5px 0;font-size:13px"><strong>Message:</strong> ${escapeHtml(order.message)}</p>` : ''}
        </div>
        ${recipient === 'admin' && order.paymentScreenshot ? `<div style="margin-top:22px;padding:16px;border:1px solid #D6D3CA;background:#FFFFFF"><strong style="display:block;margin-bottom:10px;color:#FF3E3E;letter-spacing:.08em">PAYMENT SCREENSHOT</strong><img src="cid:payment-screenshot" alt="Payment screenshot" style="display:block;max-width:100%;max-height:420px;object-fit:contain;border:1px solid #D6D3CA"/></div>` : ''}
      </div>
    </div>
  </div>
</body></html>`;
}

async function notifyOrderContacts(order) {
  if (!mailer || !ADMIN_EMAIL) return 'Order placed, but email notifications are not configured.';
  const failures = [];
  const messages = [
    {
      to: ADMIN_EMAIL,
      subject: `NEW ORDER ${order.id} - RWF ${Number(order.total).toLocaleString()}`,
      text: `New SLI-BENSHII order ${order.id}\n\n${orderItemsText(order)}\n\nTotal: RWF ${Number(order.total).toLocaleString()}\nCustomer: ${order.customerName}\nEmail: ${order.email}\nPhone: ${order.phone}\nShipping address: ${order.address}\nBilling address: ${order.billingAddress}\nMTN reference: ${order.paymentReference}${order.message ? `\nMessage: ${order.message}` : ''}`,
      recipient: 'admin',
    },
    {
      to: order.email,
      subject: `SLI-BENSHII order ${order.id} confirmed`,
      text: `Thank you, ${order.customerName}. Your order has been received.\n\n${orderItemsText(order)}\n\nTotal: RWF ${Number(order.total).toLocaleString()}\nShipping address: ${order.address}\nBilling address: ${order.billingAddress}\nMTN reference: ${order.paymentReference}${order.message ? `\nMessage: ${order.message}` : ''}\nWe will contact you about delivery.`,
      recipient: 'customer',
    },
  ];
  for (const message of messages) {
    try {
      await mailer.sendMail({
        from: smtpFrom,
        to: message.to,
        subject: message.subject,
        text: message.text,
        html: orderEmailHtml(order, message.recipient),
        ...(message.recipient === 'admin' && order.paymentScreenshot
          ? { attachments: [{ filename: `payment-${order.id}.${order.paymentScreenshotMime === 'image/png' ? 'png' : order.paymentScreenshotMime === 'image/webp' ? 'webp' : 'jpg'}`, content: Buffer.from(order.paymentScreenshot, 'base64'), cid: 'payment-screenshot' }] }
          : {}),
      });
    } catch (error) {
      failures.push(message.recipient);
      console.error(`Could not send ${message.recipient} order email:`, error.code || error.name || 'unknown error');
    }
  }
  if (failures.length) return `Order placed, but the ${failures.join(' and ')} email notification could not be sent.`;
  return '';
}

async function notifyReopeningSubscribers() {
  const reopeningSubscribers = await readSubscribers();
  const pending = [];
  for (const email of reopeningSubscribers) {
    try {
      await mailer.sendMail({
        from: smtpFrom,
        to: email,
        subject: 'SLI-BENSHII is back online',
        text: `SLI-BENSHII is back online. Visit ${process.env.PUBLIC_SITE_URL || (FRONTEND_URL === '/' ? 'http://localhost:5173/' : FRONTEND_URL)} to see what's new.`,
      });
    } catch (error) {
      pending.push(email);
      console.error('Reopening email delivery failed:', error.code || error.name || 'unknown error');
    }
  }
  const sent = reopeningSubscribers.length - pending.length;
  if (sent > 0) {
    await writeSubscribers(pending);
  }
  return { sent, failed: pending.length };
}

app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(async (req, res, next) => {
  try { await dataReady; next(); }
  catch (error) { next(error); }
});
app.use('/uploads', express.static(uploadDir));
app.use('/uploads', express.static(path.join(__dirname, 'public', 'uploads')));
const publicDir = path.join(__dirname, 'public');
app.use(express.static(publicDir));

const uploadProduct = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => cb(null, path.join(uploadDir, 'products')),
    filename: (req, file, cb) => {
      const ext = path.extname(file.originalname) || '.png';
      cb(null, `product-${Date.now()}-${Math.round(Math.random() * 100000)}${ext}`);
    },
  }),
  limits: { fileSize: 950 * 1024, files: 4 },
});



function generateToken(user) {
  return jwt.sign({ sub: user.id, email: user.email, role: user.role }, JWT_SECRET, { expiresIn: '12h' });
}

function discardUploadedFiles(files = []) {
  for (const file of files) {
    try { fs.unlinkSync(file.path); } catch (error) {}
  }
}

function requireAdmin(req, res, next) {
  if (!adminConfigured) {
    return res.status(503).json({ message: 'Admin login is disabled. Add ADMIN_EMAIL, ADMIN_PASSWORD, and JWT_SECRET in Vercel Project Settings > Environment Variables, then redeploy.' });
  }
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;

  if (!token) {
    return res.status(401).json({ message: 'Authentication required.' });
  }

  try {
    const payload = jwt.verify(token, JWT_SECRET);
    req.user = payload;
    if (payload.role !== 'admin') {
      return res.status(403).json({ message: 'Admin access only.' });
    }
    return next();
  } catch (error) {
    return res.status(401).json({ message: 'Invalid or expired token.' });
  }
}

function requirePersistentStorage(req, res, next) {
  if (useMySql) return next();
  if (isVercel && !blobDataConfigured) {
    return res.status(503).json({ message: 'Persistent storage is not connected. Connect a public Vercel Blob store and its BLOB_READ_WRITE_TOKEN, then redeploy.' });
  }
  return next();
}

function requireRemoteUploads(req, res, next) {
  if (isVercel && !imagekitConfigured && !hasBlobWriteToken) {
    return res.status(503).json({ message: 'Image storage is not connected. Configure IMAGEKIT_PUBLIC_KEY, IMAGEKIT_URL_ENDPOINT, and IMAGEKIT_PRIVATE_KEY, then redeploy.' });
  }
  return next();
}

function verifyAdminToken(token) {
  if (!adminConfigured || !token) throw new Error('Admin authentication required.');
  const payload = jwt.verify(token, JWT_SECRET);
  if (payload.role !== 'admin') throw new Error('Admin access only.');
  return payload;
}

app.get('/api/health', (req, res) => {
  res.json({ ok: true, message: 'SLI-BENSHII backend is running.' });
});

app.get('/api/storage/status', (req, res) => {
  res.json({
    persistentCatalog: useMySql || !isVercel || blobDataConfigured,
    database: useMySql,
    uploadProvider: imagekitConfigured ? 'imagekit' : (hasBlobWriteToken ? 'blob' : 'local'),
    imagekitConfigured,
    imagekitPublicKey: IMAGEKIT_PUBLIC_KEY,
    imagekitUrlEndpoint: IMAGEKIT_URL_ENDPOINT,
    directUploads: imagekitConfigured || (isVercel && hasBlobWriteToken),
    remoteUploadsRequired: isVercel,
  });
});

app.get('/api/imagekit-auth', requireAdmin, (req, res) => {
  if (!imagekitConfigured) {
    return res.status(503).json({ message: 'ImageKit is not configured. Set IMAGEKIT_PUBLIC_KEY, IMAGEKIT_URL_ENDPOINT, and IMAGEKIT_PRIVATE_KEY, then redeploy.' });
  }
  const token = randomUUID();
  const expire = Math.floor(Date.now() / 1000) + 1800;
  const signature = createHmac('sha1', IMAGEKIT_PRIVATE_KEY).update(token + expire).digest('hex');
  return res.json({ token, expire, signature, publicKey: IMAGEKIT_PUBLIC_KEY, urlEndpoint: IMAGEKIT_URL_ENDPOINT });
});

app.post('/api/blob-upload', async (req, res) => {
  if (!isVercel || !hasBlobWriteToken) {
    return res.status(503).json({ message: 'Vercel Blob uploads are not connected. Add a Blob store and BLOB_READ_WRITE_TOKEN, then redeploy.' });
  }
  try {
    const response = await handleUpload({
      body: req.body,
      request: req,
      onBeforeGenerateToken: async (pathname, clientPayload) => {
        const payload = JSON.parse(clientPayload || '{}');
        verifyAdminToken(payload.token);
        const folder = payload.folder === 'league' ? 'league' : payload.folder === 'products' ? 'products' : '';
        if (!folder || !pathname.startsWith(`uploads/${folder}/`)) throw new Error('Invalid upload destination.');
        return {
          addRandomSuffix: true,
          allowedContentTypes: folder === 'league'
            ? ['video/mp4', 'video/webm', 'video/quicktime']
            : ['image/jpeg', 'image/png', 'image/webp', 'image/avif'],
          maximumSizeInBytes: folder === 'league' ? 500 * 1024 * 1024 : 8 * 1024 * 1024,
          tokenPayload: JSON.stringify({ folder }),
        };
      },
    });
    return res.json(response);
  } catch (error) {
    return res.status(400).json({ message: error.message || 'Blob upload could not be authorized.' });
  }
});

app.get('/api/settings', async (req, res) => {
  res.json({
    ...await readSettings(),
    emailNotificationsEnabled: mailerConfigured,
    reopeningSubscriptionEnabled,
  });
});

app.put('/api/settings', requireAdmin, requirePersistentStorage, async (req, res) => {
  const previousSettings = await readSettings();
  const reopeningAtInput = typeof req.body?.reopeningAt === 'string' ? req.body.reopeningAt.trim() : '';
  const reopeningAtDate = reopeningAtInput ? new Date(reopeningAtInput) : null;
  if (reopeningAtInput && (Number.isNaN(reopeningAtDate.getTime()) || reopeningAtDate.getTime() <= Date.now())) {
    return res.status(400).json({ message: 'Enter an estimated reopening date and time in the future.' });
  }
  const settings = {
    siteOffline: Boolean(req.body?.siteOffline),
    storeOffline: Boolean(req.body?.storeOffline),
    leagueOffline: Boolean(req.body?.leagueOffline),
    reopeningAt: reopeningAtDate ? reopeningAtDate.toISOString() : '',
  };
  try {
    await writeSettings(settings);
    let notificationWarning = '';
    if (previousSettings.siteOffline && !settings.siteOffline) {
      if (!mailer) {
        notificationWarning = 'The site is online, but reopening emails could not be sent because SMTP is not configured.';
      } else {
        try {
          const result = await notifyReopeningSubscribers();
          if (result.failed) {
            notificationWarning = `${result.sent} reopening email(s) sent; ${result.failed} could not be sent and remain saved for retry.`;
          }
        } catch (error) {
          console.error('Could not send reopening notifications:', error.code || error.name || 'unknown error');
          notificationWarning = 'The site is online, but reopening notifications could not be processed. Subscriber addresses remain saved.';
        }
      }
    }
    res.json({ ...settings, emailNotificationsEnabled: mailerConfigured, reopeningSubscriptionEnabled, notificationWarning });
  } catch (error) {
    console.error('Could not save site settings:', error.message);
    res.status(500).json({ message: 'Could not save site settings or update reopening notifications.' });
  }
});

app.post('/api/notifications/subscribe', async (req, res) => {
  if (!reopeningSubscriptionEnabled) {
    return res.status(503).json({ message: 'Email sign-ups are unavailable because secure persistent storage is not configured.' });
  }
  if (!(await readSettings()).siteOffline) {
    return res.status(409).json({ message: 'The site is online; no reopening alert is needed.' });
  }
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  if (!/^\S+@\S+\.\S+$/.test(email)) {
    return res.status(400).json({ message: 'Enter a valid email address.' });
  }
  try {
    const reopeningSubscribers = await readSubscribers();
    if (!reopeningSubscribers.includes(email)) {
      reopeningSubscribers.push(email);
      await writeSubscribers(reopeningSubscribers);
    }
    res.json({
      message: mailer
        ? 'You’re signed up for one email when the site reopens.'
        : 'Your email is saved. The store admin must configure email delivery before a reopening alert can be sent.',
    });
  } catch (error) {
    console.error('Could not save reopening email subscription:', error.code || error.name || 'unknown error');
    res.status(503).json({ message: 'Email alerts are temporarily unavailable. Please try again later.' });
  }
});

app.post('/api/auth/login', (req, res) => {
  if (!adminConfigured) {
    return res.status(503).json({ message: 'Admin login is disabled. Add ADMIN_EMAIL, ADMIN_PASSWORD, and JWT_SECRET in Vercel Project Settings > Environment Variables, then redeploy.' });
  }
  const { email = '', password = '' } = req.body || {};
  const normalizedEmail = String(email).trim().toLowerCase();

  if (!normalizedEmail || !password) {
    return res.status(400).json({ message: 'Email and password are required.' });
  }

  if (normalizedEmail !== ADMIN_EMAIL || !bcrypt.compareSync(password, ADMIN_PASSWORD_HASH)) {
    return res.status(401).json({ message: 'Invalid admin credentials.' });
  }

  const user = { id: 'admin', email: ADMIN_EMAIL, role: 'admin' };
  return res.json({
    token: generateToken(user),
    user,
    message: 'Admin access granted.',
  });
});

app.get('/api/auth/session', requireAdmin, (req, res) => {
  res.json({ user: { email: req.user.email, role: req.user.role } });
});

app.get('/api/products', async (req, res) => {
  try {
    const data = await readData();
    res.json(data.products.map(({ description, ...product }) => ({ ...product, sizes: Array.isArray(product.sizes) ? product.sizes : [], fullDescription: product.fullDescription || '' })));
  } catch (error) {
    res.status(500).json({ message: 'Could not load products.' });
  }
});

function parseSizes(value, fallback = []) {
  if (value === undefined) return fallback;
  let parsed;
  try { parsed = typeof value === 'string' ? JSON.parse(value || '[]') : value; } catch { return null; }
  if (!Array.isArray(parsed) || parsed.length > 24 || parsed.some(size => typeof size !== 'string' || !size.trim() || size.trim().length > 32)) return null;
  return [...new Set(parsed.map(size => size.trim()))];
}

function parseStock(value) {
  if ((typeof value !== 'string' && typeof value !== 'number') || String(value).trim() === '') return null;
  const stock = Number(value);
  return Number.isSafeInteger(stock) && stock >= 0 ? stock : null;
}

app.post('/api/products', requireAdmin, requirePersistentStorage, requireRemoteUploads, uploadProduct.array('photos', 4), (req, res) => {
  const { name, price, stock: stockInput, tag } = req.body;
  const stock = parseStock(stockInput);
  const sizes = parseSizes(req.body.sizes);
  const uploadedPhotos = req.files || [];
  const photoUrls = Array.isArray(req.body.photoUrls) ? req.body.photoUrls.filter(url => typeof url === 'string' && (/^https:\/\//i.test(url) || /^\/uploads\/(?:products|league)\/[A-Za-z0-9._-]+$/.test(url))) : [];

  if (!name || !price) {
    discardUploadedFiles(uploadedPhotos);
    return res.status(400).json({ message: 'Product name and price are required.' });
  }
  if (stock === null) {
    discardUploadedFiles(uploadedPhotos);
    return res.status(400).json({ message: 'Enter a whole-number quantity in stock (0 or more).' });
  }
  if (!sizes) { discardUploadedFiles(uploadedPhotos); return res.status(400).json({ message: 'Choose valid product sizes.' }); }
  if (uploadedPhotos.length < 1 && photoUrls.length < 1) {
    discardUploadedFiles(uploadedPhotos);
    return res.status(400).json({ message: 'Upload at least 1 product photo.' });
  }
  if ((uploadedPhotos.length && uploadedPhotos.length > 4) || (photoUrls.length && photoUrls.length > 4)) {
    discardUploadedFiles(uploadedPhotos);
    return res.status(400).json({ message: 'Upload no more than 4 product photos.' });
  }

  const sourceName = uploadedPhotos[0]?.originalname || '';
  return commitData(res, () => {
    const duplicate = products.find((item) => item.name === name && item.price === (Number(price) || 0) && JSON.stringify(item.sizes || []) === JSON.stringify(sizes) && item.sourceName === sourceName);
    if (duplicate) {
      discardUploadedFiles(uploadedPhotos);
      const { description, ...safeDuplicate } = duplicate;
      return { status: 200, body: { ...safeDuplicate, sizes: Array.isArray(safeDuplicate.sizes) ? safeDuplicate.sizes : [], fullDescription: safeDuplicate.fullDescription || '', duplicate: true } };
    }

    const product = {
      id: `product-${Date.now()}`,
      name,
      sizes,
      price: Number(price) || 0,
      stock,
      tag: tag || 'DROP',
      photoUrl: photoUrls[0] || `/uploads/products/${uploadedPhotos[0].filename}`,
      photos: photoUrls.length > 0 ? photoUrls : uploadedPhotos.map((file) => `/uploads/products/${file.filename}`),
      sourceName: req.body.sourceName || sourceName,
    };

    products.unshift(product);
    return { status: 201, body: { ...product, fullDescription: '' } };
  });
});

app.put('/api/products/:id', requireAdmin, requirePersistentStorage, requireRemoteUploads, uploadProduct.array('photos', 4), (req, res) => {
  const { name, price, stock: stockInput, tag } = req.body;
  const stock = stockInput === undefined ? undefined : parseStock(stockInput);
  const uploadedPhotos = req.files || [];
  const photoUrls = Array.isArray(req.body.photoUrls) ? req.body.photoUrls.filter(url => typeof url === 'string' && (/^https:\/\//i.test(url) || /^\/uploads\/(?:products|league)\/[A-Za-z0-9._-]+$/.test(url))) : [];

  if (stockInput !== undefined && stock === null) {
    discardUploadedFiles(uploadedPhotos);
    return res.status(400).json({ message: 'Enter a whole-number quantity in stock (0 or more).' });
  }

  return commitData(res, () => {
    const product = products.find((p) => p.id === req.params.id);
    if (!product) {
      discardUploadedFiles(uploadedPhotos);
      return { error: { status: 404, message: 'Product not found.' } };
    }

    const sizes = parseSizes(req.body.sizes, product.sizes || []);
    if (!sizes) { discardUploadedFiles(uploadedPhotos); return { error: { status: 400, message: 'Choose valid product sizes.' } }; }

    if ((uploadedPhotos.length && (uploadedPhotos.length < 1 || uploadedPhotos.length > 4)) || (photoUrls.length && (photoUrls.length < 1 || photoUrls.length > 4))) {
      discardUploadedFiles(uploadedPhotos);
      return { error: { status: 400, message: 'Choose between 1 and 4 photos when replacing the gallery.' } };
    }
    if (uploadedPhotos.length > 0 || photoUrls.length > 0) {
      const oldPhotos = new Set([product.photoUrl, ...(Array.isArray(product.photos) ? product.photos : [])].filter(Boolean));
      oldPhotos.forEach(safeUnlink);
      product.photos = photoUrls.length > 0 ? photoUrls : uploadedPhotos.map((file) => `/uploads/products/${file.filename}`);
      product.photoUrl = product.photos[0];
      product.sourceName = req.body.sourceName || uploadedPhotos[0]?.originalname || '';
    }
    if (name) product.name = name;
    if (price !== undefined) product.price = Number(price) || 0;
    if (stock !== undefined) product.stock = stock;
    if (tag) product.tag = tag;
    product.sizes = sizes;

    const { description, ...safeProduct } = product;
    return { status: 200, body: { ...safeProduct, sizes: Array.isArray(safeProduct.sizes) ? safeProduct.sizes : [], fullDescription: safeProduct.fullDescription || '' } };
  });
});

app.delete('/api/products/:id', requireAdmin, requirePersistentStorage, (req, res) => {
  return commitData(res, () => {
    const idx = products.findIndex((p) => p.id === req.params.id);
    if (idx === -1) return { error: { status: 404, message: 'Product not found.' } };

    const [removed] = products.splice(idx, 1);
    new Set([removed.photoUrl, ...(Array.isArray(removed.photos) ? removed.photos : [])].filter(Boolean)).forEach(safeUnlink);
    return { status: 200, body: { success: true } };
  });
});

app.delete('/api/products', requireAdmin, requirePersistentStorage, (req, res) => {
  return commitData(res, () => {
    for (const product of products) {
      new Set([product.photoUrl, ...(Array.isArray(product.photos) ? product.photos : [])].filter(Boolean)).forEach(safeUnlink);
    }
    products = [];
    return { status: 200, body: { success: true, deleted: true } };
  });
});

app.get('/api/last-league', async (req, res) => {
  try {
    const data = await readData();
    res.json(data.league);
  } catch (error) {
    res.status(500).json({ message: 'Could not load broadcasts.' });
  }
});

const uploadLeague = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => {
      if (file.fieldname === 'productPhoto') {
        cb(null, path.join(uploadDir, 'products'));
      } else {
        cb(null, path.join(uploadDir, 'league'));
      }
    },
    filename: (req, file, cb) => {
      const ext = path.extname(file.originalname) || (file.fieldname === 'video' ? '.mp4' : '.png');
      const prefix = file.fieldname === 'video' ? 'league' : 'product';
      cb(null, `${prefix}-${Date.now()}-${Math.round(Math.random() * 100000)}${ext}`);
    },
  }),
  limits: { fileSize: 500 * 1024 * 1024 },
});

app.post('/api/last-league', requireAdmin, requirePersistentStorage, requireRemoteUploads, uploadLeague.fields([{ name: 'video', maxCount: 1 }, { name: 'productPhoto', maxCount: 1 }]), (req, res) => {
  const { episodeTitle, description, name, productDescription, price, tag } = req.body;

  if (!episodeTitle) {
    return res.status(400).json({ message: 'Episode title is required.' });
  }

  const videoFile = req.files?.video?.[0];
  const photoFile = req.files?.productPhoto?.[0];
  const videoUrl = typeof req.body.videoUrl === 'string' && /^https:\/\//i.test(req.body.videoUrl) ? req.body.videoUrl : '';
  const productPhotoUrl = typeof req.body.productPhotoUrl === 'string' && /^https:\/\//i.test(req.body.productPhotoUrl) ? req.body.productPhotoUrl : '';
  if (!videoFile && !videoUrl) return res.status(400).json({ message: 'Choose an episode video before publishing.' });

  const item = {
    id: `league-${Date.now()}`,
    episodeTitle,
    description: description || '',
    videoUrl: videoUrl || (videoFile ? `/uploads/league/${videoFile.filename}` : ''),
    product: {
      id: `league-product-${Date.now()}`,
      name: name || '',
      description: productDescription || '',
      price: Number(price) || 0,
      tag: tag || 'SPECIAL',
      photoUrl: productPhotoUrl || (photoFile ? `/uploads/products/${photoFile.filename}` : ''),
    },
  };

  return commitData(res, () => {
    lastLeague.unshift(item);
    return { status: 201, body: item };
  });
});

app.put('/api/last-league/:id', requireAdmin, requirePersistentStorage, requireRemoteUploads, uploadLeague.fields([{ name: 'video', maxCount: 1 }, { name: 'productPhoto', maxCount: 1 }]), (req, res) => {
  return commitData(res, () => {
    const item = lastLeague.find((l) => l.id === req.params.id);
    if (!item) return { error: { status: 404, message: 'Broadcast not found.' } };

    const { episodeTitle, description, name, productDescription, price, tag } = req.body;
    const videoFile = req.files?.video?.[0];
    const photoFile = req.files?.productPhoto?.[0];
    const videoUrl = typeof req.body.videoUrl === 'string' && /^https:\/\//i.test(req.body.videoUrl) ? req.body.videoUrl : '';
    const productPhotoUrl = typeof req.body.productPhotoUrl === 'string' && /^https:\/\//i.test(req.body.productPhotoUrl) ? req.body.productPhotoUrl : '';

    if (videoUrl || videoFile) {
      if (item.videoUrl) safeUnlink(item.videoUrl);
      item.videoUrl = videoUrl || `/uploads/league/${videoFile.filename}`;
    }
    if (productPhotoUrl || photoFile) {
      item.product = item.product || {};
      if (item.product.photoUrl) safeUnlink(item.product.photoUrl);
      item.product.photoUrl = productPhotoUrl || `/uploads/products/${photoFile.filename}`;
    }
    if (episodeTitle) item.episodeTitle = episodeTitle;
    if (description !== undefined) item.description = description || '';

    item.product = item.product || {};
    if (name !== undefined) item.product.name = name || '';
    if (productDescription !== undefined) item.product.description = productDescription || '';
    if (price !== undefined) item.product.price = Number(price) || 0;
    if (tag) item.product.tag = tag;

    return { status: 200, body: item };
  });
});

app.delete('/api/last-league/:id', requireAdmin, requirePersistentStorage, (req, res) => {
  return commitData(res, () => {
    const idx = lastLeague.findIndex((l) => l.id === req.params.id);
    if (idx === -1) return { error: { status: 404, message: 'Broadcast not found.' } };

    const [removed] = lastLeague.splice(idx, 1);
    if (removed.videoUrl) safeUnlink(removed.videoUrl);
    if (removed.product?.photoUrl) safeUnlink(removed.product.photoUrl);
    return { status: 200, body: { success: true } };
  });
});

function findCartItem(id) {
  if (!id) return null;
  for (const p of products) if (p.id === id) return p;
  for (const l of lastLeague) if (l.product && l.product.id === id) return l.product;
  return null;
}

app.post('/api/checkout/session', async (req, res) => {
  return withDataWriteLock(async () => {
  const {
    customerName = '',
    email = '',
    phone = '',
    address = '',
    billingAddress = '',
    paymentReference = '',
    paymentScreenshot = '',
    message = '',
    items = [],
  } = req.body || {};

  const normalizedCustomerName = String(customerName).trim();
  const normalizedEmail = String(email).trim().toLowerCase();
  const normalizedPhone = String(phone).replace(/\D/g, '');
  const normalizedAddress = String(address).trim();
  const normalizedBillingAddress = String(billingAddress).trim() || normalizedAddress;
  const normalizedPaymentReference = String(paymentReference).trim();
  const screenshotMatch = String(paymentScreenshot).match(/^data:(image\/(?:png|jpeg|webp));base64,(.+)$/i);
  const normalizedMessage = String(message).trim();

  if (!normalizedCustomerName || !normalizedEmail || !normalizedPhone || !normalizedAddress || !normalizedBillingAddress || !normalizedPaymentReference || !screenshotMatch) {
    return res.status(400).json({ message: 'Complete every checkout field.' });
  }
  const paymentScreenshotBuffer = Buffer.from(screenshotMatch[2], 'base64');
  if (!paymentScreenshotBuffer.length || paymentScreenshotBuffer.length > 3 * 1024 * 1024) {
    return res.status(400).json({ message: 'The payment screenshot must be 3 MB or smaller.' });
  }
  if (!/^\S+@\S+\.\S+$/.test(normalizedEmail)) {
    return res.status(400).json({ message: 'A valid email is required.' });
  }
  if (!/^07\d{8}$/.test(normalizedPhone)) {
    return res.status(400).json({ message: 'Enter a valid Rwandan phone number.' });
  }
  if (!Array.isArray(items) || !items.length) {
    return res.status(400).json({ message: 'Your cart is empty.' });
  }

  await readData();
  const before = { products: [...products], league: [...lastLeague], orders: [...orders] };
  const lineItems = [];
  const requestedStock = new Map();
  for (const line of items) {
    const qty = Math.max(1, Math.min(99, Number(line?.qty) || 1));
    const item = findCartItem(line?.id);
    if (!item) {
      return res.status(400).json({ message: 'One of your items is no longer available.' });
    }
    const size = typeof line?.size === 'string' ? line.size.trim() : '';
    const availableSizes = Array.isArray(item.sizes) ? item.sizes : [];
    if (availableSizes.length && !availableSizes.includes(size)) return res.status(400).json({ message: `Choose a valid size for "${item.name}".` });
    if (Number.isSafeInteger(item.stock) && item.stock >= 0) {
      const requested = (requestedStock.get(item.id) || 0) + qty;
      if (requested > item.stock) {
        return res.status(400).json({
          message: item.stock === 0 ? `"${item.name}" is sold out.` : `"${item.name}" only has ${item.stock} left in stock.`,
        });
      }
      requestedStock.set(item.id, requested);
    }
    lineItems.push({ id: item.id, name: item.name, ...(size ? { size } : {}), price: Number(item.price) || 0, qty });
  }

  const total = lineItems.reduce((s, l) => s + l.price * l.qty, 0);
  const order = {
    id: `order-${Date.now()}`,
    customerName: normalizedCustomerName,
    email: normalizedEmail,
    phone: normalizedPhone,
    address: normalizedAddress,
    billingAddress: normalizedBillingAddress,
    paymentReference: normalizedPaymentReference,
    paymentScreenshot: paymentScreenshotBuffer.toString('base64'),
    paymentScreenshotMime: screenshotMatch[1].toLowerCase(),
    message: normalizedMessage,
    items: lineItems,
    total,
    status: 'payment pending',
    createdAt: new Date().toISOString(),
  };

  for (const [productId, quantity] of requestedStock) {
    const product = products.find((item) => item.id === productId);
    if (product) product.stock -= quantity;
  }

  orders.unshift(order);
  try {
    await writeData(before);
    const notificationWarning = await notifyOrderContacts(order);
    return res.status(201).json({ url: `/checkout/success?order=${order.id}`, order, notificationWarning });
  } catch (error) {
    console.error('Could not save order:', error.message);
    return res.status(500).json({ message: 'Your order could not be saved. Please try again.' });
  }
  });
});

app.get('/api/orders', requireAdmin, async (req, res) => {
  try {
    const data = await readData();
    res.json(data.orders);
  } catch (error) {
    res.status(500).json({ message: 'Could not load orders.' });
  }
});

app.delete('/api/orders/:id', requireAdmin, (req, res) => {
  return commitData(res, () => {
    const idx = orders.findIndex((o) => o.id === req.params.id);
    if (idx === -1) return { error: { status: 404, message: 'Order not found.' } };
    orders.splice(idx, 1);
    return { status: 200, body: { success: true } };
  });
});

app.get('/checkout/success', async (req, res) => {
  let order;
  try {
    const data = await readData();
    order = data.orders.find((o) => o.id === req.query.order);
  } catch (error) {
    return res.status(500).send('Could not load order.');
  }
  if (!order) return res.status(404).send('Order not found.');

  res.type('html').send(`<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1.0"/>
<title>ORDER CONFIRMED | SLI-BENSHII</title>
<style>
  @font-face{font-family:'Veteran Typewriter';src:url('/assets/veteran-typewriter.ttf') format('truetype');font-style:normal;font-weight:400;font-display:swap}
  :root{font-family:'Veteran Typewriter',monospace;color:#f2f0eb;background:#080808}
  body{margin:0;min-height:100vh;display:grid;place-items:center;background:radial-gradient(ellipse at 50% 0%,#FF3E3E22,transparent 57%)}
  .card{max-width:520px;width:calc(100% - 40px);padding:48px 32px;text-align:center;border:1px solid #303030;background:#080808}
  h1{font-size:11px;letter-spacing:.3em;color:#a0a0a0}
  h2{font-size:22px;letter-spacing:.08em;margin:14px 0}
  h2 span{color:#FF3E3E}
  .order-id{font-size:10px;color:#a0a0a0;letter-spacing:.14em;word-break:break-all}
  table{width:100%;border-collapse:collapse;margin:26px 0;font-size:11px}
  td,th{padding:10px 8px;border-bottom:1px solid #303030;text-align:left}
  th{color:#a0a0a0;font-size:9px;letter-spacing:.14em;font-weight:400}
  .total td{font-size:13px;font-weight:700;border-bottom:0;border-top:2px solid #FF3E3E;color:#FF3E3E}
  .ok{display:inline-block;margin-top:8px;padding:13px 28px;background:#FF3E3E;color:#FFFFFF;text-decoration:none;font-size:10px;letter-spacing:.18em}
  p.note{color:#a0a0a0;font-size:10px;line-height:1.8}
</style>
</head>
<body>
  <div class="card">
    <h1>SLI-BENSHII</h1>
    <h2>ORDER <span>CONFIRMED</span></h2>
    <div class="order-id">${order.id}</div>
    <table>
      <tr><th>ITEM</th><th>PRICE</th><th>QTY</th><th>TOTAL</th></tr>
      ${order.items.map(i => `<tr><td>${i.name}${i.size ? ` (${i.size})` : ''}</td><td>RWF ${Number(i.price).toLocaleString()}</td><td>${i.qty}</td><td>RWF ${(i.price * i.qty).toLocaleString()}</td></tr>`).join('')}
      <tr class="total"><td colspan="3">TOTAL</td><td>RWF ${Number(order.total).toLocaleString()}</td></tr>
    </table>
    <p class="note">Your order was received for <b>${escapeHtml(order.email)}</b>.<br/>We'll be in touch about shipping.</p>
    <a class="ok" href="${FRONTEND_URL}">BACK TO STORE</a>
  </div>
</body>
</html>`);
});

app.get(['/admin', '/admin.html'], (req, res) => {
  res.sendFile(path.join(publicDir, 'admin.html'));
});

// Client routes are rendered by the root React app; keep direct links and refreshes working.
app.get(['/product/:id', '/checkout'], (req, res) => {
  res.sendFile(path.join(publicDir, 'index.html'));
});

app.use((err, req, res, next) => {
  console.error(err);
  if (err instanceof multer.MulterError) {
    return res.status(400).json({ message: `Upload failed: ${err.message}` });
  }
  return res.status(500).json({ message: 'Unexpected server error.' });
});

if (!process.env.VERCEL) {
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SLI-BENSHII API running on http://localhost:${PORT}`);
  });
}

export default app;
