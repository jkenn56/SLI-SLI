import mysql from 'mysql2/promise';

const DB_HOST = process.env.DB_HOST;
const DB_PORT = Number(process.env.DB_PORT || 3306);
const DB_USER = process.env.DB_USER;
const DB_PASSWORD = process.env.DB_PASSWORD || '';
const DB_NAME = process.env.DB_NAME || 'sli_benshii';
const DATABASE_URL = process.env.DATABASE_URL;

export const dbConfigured = Boolean(DATABASE_URL || (DB_HOST && DB_USER && DB_NAME));

let pool;

export function getPool() {
  if (!pool && dbConfigured) {
    pool = DATABASE_URL
      ? mysql.createPool(DATABASE_URL)
      : mysql.createPool({
          host: DB_HOST,
          port: Number.isInteger(DB_PORT) && DB_PORT > 0 ? DB_PORT : 3306,
          user: DB_USER,
          password: DB_PASSWORD,
          database: DB_NAME,
          ...(process.env.DB_SSL === 'false' ? {} : {
            ssl: {
              minVersion: 'TLSv1.2',
              rejectUnauthorized: process.env.DB_SSL_REJECT_UNAUTHORIZED !== 'false',
            },
          }),
          waitForConnections: true,
          connectionLimit: 10,
          decimalNumbers: true,
          charset: 'utf8mb4',
        });
  }
  return pool;
}

function groupBy(rows, key) {
  const map = new Map();
  for (const row of rows) {
    const id = row[key];
    if (!map.has(id)) map.set(id, []);
    map.get(id).push(row);
  }
  return map;
}

export async function readCatalog() {
  const connection = getPool();
  const [productRows, photoRows, sizeRows, leagueRows, leagueProductRows, orderRows, orderItemRows] = await Promise.all([
    connection.query('SELECT * FROM products ORDER BY sort_order DESC, created_at DESC, id DESC'),
    connection.query('SELECT product_id, url FROM product_photos ORDER BY product_id, position, id'),
    connection.query('SELECT product_id, size FROM product_sizes ORDER BY product_id, position'),
    connection.query('SELECT * FROM league_broadcasts ORDER BY sort_order DESC, created_at DESC, id DESC'),
    connection.query('SELECT * FROM league_products'),
    connection.query('SELECT * FROM orders ORDER BY sort_order DESC, id DESC'),
    connection.query('SELECT * FROM order_items ORDER BY order_id, id'),
  ]);

  const photosByProduct = groupBy(photoRows[0], 'product_id');
  const sizesByProduct = groupBy(sizeRows[0], 'product_id');
  const leagueProductMap = new Map(leagueProductRows[0].map(row => [row.broadcast_id, row]));
  const itemsByOrder = groupBy(orderItemRows[0], 'order_id');

  const products = productRows[0].map(row => {
    const photos = (photosByProduct.get(row.id) || []).map(photo => photo.url);
    return {
      id: row.id,
      name: row.name,
      sizes: (sizesByProduct.get(row.id) || []).map(entry => entry.size),
      price: Number(row.price),
      stock: Number(row.stock),
      tag: row.tag,
      photoUrl: row.photo_url || photos[0] || '',
      photos: photos.length > 0 ? photos : [row.photo_url].filter(Boolean),
      sourceName: row.source_name || '',
      ...(row.full_description ? { fullDescription: row.full_description } : {}),
    };
  });

  const league = leagueRows[0].map(row => {
    const product = leagueProductMap.get(row.id);
    return {
      id: row.id,
      episodeTitle: row.episode_title,
      description: row.description || '',
      videoUrl: row.video_url || '',
      product: product
        ? {
            id: product.id,
            name: product.name || '',
            description: product.description || '',
            price: Number(product.price),
            tag: product.tag,
            photoUrl: product.photo_url || '',
          }
        : { id: `league-product-${row.id}`, name: '', description: '', price: 0, tag: 'SPECIAL', photoUrl: '' },
    };
  });

  const orders = orderRows[0].map(row => ({
    id: row.id,
    customerName: row.customer_name,
    email: row.email,
    phone: row.phone,
    address: row.address,
    billingAddress: row.billing_address,
    paymentReference: row.payment_reference,
    paymentScreenshot: row.payment_screenshot || '',
    paymentScreenshotMime: row.payment_screenshot_mime || '',
    message: row.message || '',
    items: (itemsByOrder.get(row.id) || []).map(item => ({
      id: item.product_id,
      name: item.name,
      ...(item.size ? { size: item.size } : {}),
      price: Number(item.price),
      qty: Number(item.qty),
    })),
    total: Number(row.total),
    status: row.status,
    createdAt: row.created_at,
  }));

  return { products, league, orders };
}

async function insertProduct(conn, product, sortOrder) {
  await conn.execute(
    'INSERT INTO products (id, name, price, stock, tag, photo_url, source_name, full_description, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [product.id, product.name, Number(product.price) || 0, Number(product.stock) || 0, product.tag || 'DROP', product.photoUrl || '', product.sourceName || '', product.fullDescription || '', sortOrder]
  );
  await replaceProductChildren(conn, product);
}

async function replaceProductChildren(conn, product) {
  await conn.execute('DELETE FROM product_photos WHERE product_id = ?', [product.id]);
  await conn.execute('DELETE FROM product_sizes WHERE product_id = ?', [product.id]);
  const photos = Array.isArray(product.photos) && product.photos.length ? product.photos : [product.photoUrl].filter(Boolean);
  for (let index = 0; index < photos.length; index += 1) {
    await conn.execute('INSERT INTO product_photos (product_id, url, position) VALUES (?, ?, ?)', [product.id, photos[index], index]);
  }
  const sizes = Array.isArray(product.sizes) ? product.sizes : [];
  for (let index = 0; index < sizes.length; index += 1) {
    await conn.execute('INSERT INTO product_sizes (product_id, size, position) VALUES (?, ?, ?)', [product.id, sizes[index], index]);
  }
}

async function insertLeague(conn, item, sortOrder) {
  await conn.execute(
    'INSERT INTO league_broadcasts (id, episode_title, description, video_url, sort_order) VALUES (?, ?, ?, ?, ?)',
    [item.id, item.episodeTitle || '', item.description || '', item.videoUrl || '', sortOrder]
  );
  await replaceLeagueProduct(conn, item);
}

async function replaceLeagueProduct(conn, item) {
  const product = item.product;
  if (!product) return;
  await conn.execute('DELETE FROM league_products WHERE broadcast_id = ?', [item.id]);
  await conn.execute(
    'INSERT INTO league_products (id, broadcast_id, name, description, price, tag, photo_url) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [product.id || `league-product-${item.id}`, item.id, product.name || '', product.description || '', Number(product.price) || 0, product.tag || 'SPECIAL', product.photoUrl || '']
  );
}

async function insertOrder(conn, order, sortOrder) {
  await conn.execute(
    `INSERT INTO orders (id, customer_name, email, phone, address, billing_address, payment_reference,
      payment_screenshot, payment_screenshot_mime, message, total, status, created_at, sort_order)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [order.id, order.customerName || '', order.email || '', order.phone || '', order.address || '',
      order.billingAddress || '', order.paymentReference || '', order.paymentScreenshot || '',
      order.paymentScreenshotMime || '', order.message || '', Number(order.total) || 0,
      order.status || 'payment pending', order.createdAt || new Date().toISOString(), sortOrder]
  );
  await replaceOrderItems(conn, order);
}

async function replaceOrderItems(conn, order) {
  await conn.execute('DELETE FROM order_items WHERE order_id = ?', [order.id]);
  for (const item of Array.isArray(order.items) ? order.items : []) {
    await conn.execute(
      'INSERT INTO order_items (order_id, product_id, name, size, price, qty) VALUES (?, ?, ?, ?, ?, ?)',
      [order.id, item.id || '', item.name || '', item.size || '', Number(item.price) || 0, Number(item.qty) || 1]
    );
  }
}

async function nextSortOrder(conn, table) {
  const [rows] = await conn.query(`SELECT COALESCE(MAX(sort_order), 0) AS max_sort FROM ${table}`);
  return Number(rows[0]?.max_sort) || 0;
}

export async function applyStateChange(before, after) {
  const connection = getPool();
  const conn = await connection.getConnection();
  try {
    await conn.beginTransaction();

    const beforeProducts = new Map(before.products.map(item => [item.id, item]));
    const afterProducts = new Map(after.products.map(item => [item.id, item]));
    let productSort = await nextSortOrder(conn, 'products');
    for (const id of beforeProducts.keys()) {
      if (!afterProducts.has(id)) await conn.execute('DELETE FROM products WHERE id = ?', [id]);
    }
    for (const product of after.products) {
      if (!beforeProducts.has(product.id)) {
        productSort += 1;
        await insertProduct(conn, product, productSort);
      } else if (JSON.stringify(beforeProducts.get(product.id)) !== JSON.stringify(product)) {
        await conn.execute(
          'UPDATE products SET name = ?, price = ?, stock = ?, tag = ?, photo_url = ?, source_name = ?, full_description = ? WHERE id = ?',
          [product.name, Number(product.price) || 0, Number(product.stock) || 0, product.tag || 'DROP', product.photoUrl || '', product.sourceName || '', product.fullDescription || '', product.id]
        );
        await replaceProductChildren(conn, product);
      }
    }

    const beforeLeague = new Map(before.league.map(item => [item.id, item]));
    const afterLeague = new Map(after.league.map(item => [item.id, item]));
    let leagueSort = await nextSortOrder(conn, 'league_broadcasts');
    for (const id of beforeLeague.keys()) {
      if (!afterLeague.has(id)) await conn.execute('DELETE FROM league_broadcasts WHERE id = ?', [id]);
    }
    for (const item of after.league) {
      if (!beforeLeague.has(item.id)) {
        leagueSort += 1;
        await insertLeague(conn, item, leagueSort);
      } else if (JSON.stringify(beforeLeague.get(item.id)) !== JSON.stringify(item)) {
        await conn.execute(
          'UPDATE league_broadcasts SET episode_title = ?, description = ?, video_url = ? WHERE id = ?',
          [item.episodeTitle || '', item.description || '', item.videoUrl || '', item.id]
        );
        await replaceLeagueProduct(conn, item);
      }
    }

    const beforeOrders = new Map(before.orders.map(item => [item.id, item]));
    const afterOrders = new Map(after.orders.map(item => [item.id, item]));
    let orderSort = await nextSortOrder(conn, 'orders');
    for (const id of beforeOrders.keys()) {
      if (!afterOrders.has(id)) await conn.execute('DELETE FROM orders WHERE id = ?', [id]);
    }
    for (const order of after.orders) {
      if (!beforeOrders.has(order.id)) {
        orderSort += 1;
        await insertOrder(conn, order, orderSort);
      }
    }

    await conn.commit();
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}

export async function readSettingsFromDb(defaultSettings) {
  const [rows] = await getPool().query('SELECT * FROM settings WHERE id = 1');
  const row = rows[0];
  if (!row) return { ...defaultSettings };
  return {
    siteOffline: Boolean(row.site_offline),
    storeOffline: Boolean(row.store_offline),
    leagueOffline: Boolean(row.league_offline),
    reopeningAt: row.reopening_at || '',
  };
}

export async function writeSettingsToDb(settings) {
  await getPool().execute(
    `INSERT INTO settings (id, site_offline, store_offline, league_offline, reopening_at)
     VALUES (1, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE site_offline = VALUES(site_offline), store_offline = VALUES(store_offline),
       league_offline = VALUES(league_offline), reopening_at = VALUES(reopening_at)`,
    [settings.siteOffline ? 1 : 0, settings.storeOffline ? 1 : 0, settings.leagueOffline ? 1 : 0, settings.reopeningAt || '']
  );
}

export async function readSubscribersFromDb() {
  const [rows] = await getPool().query('SELECT email FROM reopening_subscribers ORDER BY created_at, email');
  return rows.map(row => row.email.trim().toLowerCase());
}

export async function writeSubscribersToDb(subscribers) {
  const connection = getPool();
  const conn = await connection.getConnection();
  try {
    await conn.beginTransaction();
    if (subscribers.length === 0) {
      await conn.execute('DELETE FROM reopening_subscribers');
    } else {
      await conn.execute(`DELETE FROM reopening_subscribers WHERE email NOT IN (${subscribers.map(() => '?').join(',')})`, subscribers);
      for (const email of subscribers) {
        await conn.execute('INSERT IGNORE INTO reopening_subscribers (email) VALUES (?)', [email]);
      }
    }
    await conn.commit();
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}
