import { upload as uploadToImageKitApi } from '@imagekit/javascript';

const API = `${window.location.origin}/api`;
const MEDIA = window.location.origin;
const mediaUrl = path => /^https?:\/\//i.test(String(path || '')) ? path : `${MEDIA}${path || ''}`;
const uploadToImageKit = async (file, folder, onProgress = () => {}) => {
  const authResponse = await fetch(`${API}/imagekit-auth`, {
    headers: { Authorization: `Bearer ${state.token}` },
  });
  const auth = await authResponse.json();
  if (!authResponse.ok) throw new Error(auth.message || 'ImageKit upload authorization failed.');
  const filename = `${Date.now()}-${file.name.replace(/[^a-zA-Z0-9._-]+/g, '-')}`;
  return uploadToImageKitApi({
    file,
    fileName: filename,
    folder: `/sli-benshii/${folder}`,
    publicKey: auth.publicKey,
    token: auth.token,
    expire: auth.expire,
    signature: auth.signature,
    useUniqueFileName: true,
    onProgress: event => onProgress(event.total ? Math.round((event.loaded / event.total) * 100) : 0),
  });
};
const root = document.getElementById('admin-root');
const KEY = 'sliAdminToken';
const CATALOG_CHANNEL = 'sli-benshii-catalog';
const broadcastCatalogChange = () => {
  try { new BroadcastChannel(CATALOG_CHANNEL).postMessage('refresh'); } catch (_) {}
};

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const localDateTimeParts = (value) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return { date: '', time: '' };
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString();
  return { date: local.slice(0, 10), time: local.slice(11, 16) };
};
const localDateValue = (date) => {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString();
  return local.slice(0, 10);
};

const state = {
  token: localStorage.getItem(KEY),
  tab: 'store',
  dark: true,
  editing: null,
  settings: { siteOffline: false, storeOffline: false, leagueOffline: false, reopeningAt: '', emailNotificationsEnabled: false },
  storage: { persistentCatalog: true, directUploads: false, imagekitConfigured: false },
  products: [],
  league: [],
  orders: [],
  ordersLoaded: false,
  orderNotificationPermission: 'Notification' in window ? Notification.permission : 'unsupported',
  mutations: 0,
};
let deleteInFlight = false;
const beginMutation = () => { state.mutations += 1; };
const endMutation = () => { state.mutations = Math.max(0, state.mutations - 1); };

function msg(text, type = 'err') {
  document.querySelectorAll('[data-msg]').forEach(el => { el.textContent = text; el.className = type; });
}

function storageNotice() {
  if (!state.storage.remoteUploadsRequired) return '';
  if (!state.storage.persistentCatalog || !state.storage.imagekitConfigured) {
    return '<div class="storage-warning" role="status"><strong>IMAGE STORAGE NOT CONNECTED</strong><span>Set IMAGEKIT_PUBLIC_KEY, IMAGEKIT_URL_ENDPOINT, and IMAGEKIT_PRIVATE_KEY in Vercel, then redeploy. Admin uploads cannot be saved reliably until then.</span></div>';
  }
  return '';
}

async function optimizeProductPhoto(file) {
  if (!file.type.startsWith('image/')) return file;
  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
    const maxSide = 1200;
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d');
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const preserveTransparency = file.type === 'image/png' || file.type === 'image/webp';
    const outputType = preserveTransparency ? file.type : 'image/jpeg';
    const extension = preserveTransparency ? (file.type === 'image/png' ? 'png' : 'webp') : 'jpg';
    const blob = await new Promise(resolve => canvas.toBlob(resolve, outputType, preserveTransparency ? 0.92 : 0.68));
    if (!blob) return file;
    return new File([blob], `${file.name.replace(/\.[^.]+$/, '')}.${extension}`, { type: outputType });
  } catch (error) {
    return file;
  } finally {
    bitmap?.close();
  }
}

function applyTheme() {
  document.body.className = state.dark ? '' : 'light';
  document.querySelectorAll('[data-theme-btn]').forEach(b => b.textContent = state.dark ? '☀ LIGHT' : '☾ DARK');
}

/* ── LOGIN ── */
function renderLogin() {
  root.innerHTML = `
    <div class="login-wrap">
      <a href="/" class="back-home">← HOME</a>
      <div class="login-card">
        <p class="kicker">SLI-BENSHII / PRIVATE ACCESS</p>
        <h1>ADMIN<br/><span>SIGN IN</span></h1>
        <p class="sub">Manage store, Last League broadcasts and site availability.</p>
        <form id="lf">
          <label>EMAIL<input name="email" type="email" autocomplete="username" required value="slibenshii.btr@gmail.com"/></label>
          <label>PASSWORD<input name="password" type="password" autocomplete="current-password" required/></label>
          <button class="btn-primary" type="submit">SIGN IN</button>
        </form>
        <span data-msg aria-live="polite"></span>
      </div>
    </div>`;
  applyTheme();

  document.getElementById('lf').addEventListener('submit', async e => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const btn = e.currentTarget.querySelector('button');
    btn.disabled = true;
    msg('Signing in...', 'ok');
    try {
      const res = await fetch(`${API}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: fd.get('email').trim(), password: String(fd.get('password') || '').trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Unable to sign in.');
      state.token = data.token;
      localStorage.setItem(KEY, state.token);
      await renderDashboard();
    } catch (err) {
      msg(err.message);
      btn.disabled = false;
    }
  });
}

/* ── DASHBOARD ── */
async function renderDashboard() {
  try {
    const sessionResponse = await fetch(`${API}/auth/session`, {
      headers: { Authorization: `Bearer ${state.token}` },
    });
    if (!sessionResponse.ok) throw new Error('Your admin session has expired.');
  } catch (_) {
    localStorage.removeItem(KEY);
    state.token = null;
    renderLogin();
    return;
  }

  try {
    const storageResponse = await fetch(`${API}/storage/status`);
    if (storageResponse.ok) state.storage = await storageResponse.json();
  } catch (_) {}
  root.innerHTML = `
    <div class="admin-topbar">
      <button class="admin-brand">SLI<span style="color:var(--danger)">-</span>BENSHII</button>
      <div class="admin-topbar-right">
        <button class="theme-btn" data-theme-btn>☀ LIGHT</button>
        <button class="logout-btn" data-logout>LOG OUT</button>
      </div>
    </div>
    <div class="admin-tabs">
      <button data-tab="store" class="${state.tab==='store'?'active':''}">SLI-STORE</button>
      <button data-tab="league" class="${state.tab==='league'?'active':''}">LAST LEAGUE</button>
      <button data-tab="orders" class="${state.tab==='orders'?'active':''}">ORDERS</button>
      <button data-tab="settings" class="${state.tab==='settings'?'active':''}">SETTINGS</button>
    </div>
    <div class="admin-body" id="tab-body"></div>`;

  applyTheme();

  document.querySelector('[data-logout]').addEventListener('click', () => {
    localStorage.removeItem(KEY); state.token = null; renderLogin();
  });
  document.querySelector('[data-theme-btn]').addEventListener('click', () => {
    state.dark = !state.dark; applyTheme();
  });
  document.querySelectorAll('[data-tab]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.tab = btn.dataset.tab;
      state.editing = null;
      document.querySelectorAll('[data-tab]').forEach(b => b.classList.toggle('active', b.dataset.tab === state.tab));
      renderTab();
    });
  });

  try {
    const [sr, lr, setr] = await Promise.all([
      fetch(`${API}/products`),
      fetch(`${API}/last-league`),
      fetch(`${API}/settings`),
    ]);
    if (sr.ok) state.products = await sr.json();
    if (lr.ok) state.league = await lr.json();
    if (setr.ok) state.settings = await setr.json();
  } catch (_) {}

  await loadOrders(false);
  startOrderPolling();
  startCatalogSync();
  renderTab();
}

function renderTab() {
  const body = document.getElementById('tab-body');
  if (!body) return;
  if (state.tab === 'store') renderStoreTab(body);
  else if (state.tab === 'league') renderLeagueTab(body);
  else if (state.tab === 'orders') renderOrdersTab(body);
  else renderSettingsTab(body);
}

/* ── ORDERS TAB ── */
async function deleteItem(type, id) {
  if (deleteInFlight) return;
  if (!confirm('Delete this item permanently? This cannot be undone.')) return;
  deleteInFlight = true;
  beginMutation();
  const url = type === 'product' ? `${API}/products/${encodeURIComponent(id)}` : `${API}/last-league/${encodeURIComponent(id)}`;
  try {
    const res = await fetch(url, { method: 'DELETE', headers: { Authorization: `Bearer ${state.token}` } });
    const data = await res.json();
    if (!res.ok) throw new Error(data.message || 'Could not delete item.');
    if (type === 'product') state.products = state.products.filter(p => p.id !== id);
    else state.league = state.league.filter(l => l.id !== id);
    if (state.editing && state.editing.id === id) state.editing = null;
    msg('Item deleted.', 'ok');
    renderTab();
    broadcastCatalogChange();
  } catch (err) {
    msg(err.message);
  } finally {
    endMutation();
    deleteInFlight = false;
  }
}

function startEdit(type, id) {
  state.editing = { type, id };
  renderTab();
}

function cancelEdit() {
  state.editing = null;
  renderTab();
}

async function setProductSoldOut(product, soldOut) {
  let stock = 0;
  if (!soldOut) {
    const quantity = window.prompt('Enter the quantity now in stock:', '1');
    if (quantity === null) return;
    stock = Number(quantity);
    if (!Number.isSafeInteger(stock) || stock < 1) {
      msg('Enter a whole-number quantity of at least 1.');
      return;
    }
  }
  beginMutation();
  try {
    const response = await fetch(`${API}/products/${encodeURIComponent(product.id)}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${state.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ stock }),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Could not update stock.');
    state.products = state.products.map(item => item.id === product.id ? data : item);
    msg(soldOut ? 'Product marked sold out.' : 'Product marked available.', 'ok');
    renderTab();
    broadcastCatalogChange();
  } catch (error) {
    msg(error.message);
  } finally {
    endMutation();
  }
}

/* ── STORE TAB ── */
function renderStoreTab(body) {
  const editing = state.editing?.type === 'product' ? state.products.find(p => p.id === state.editing.id) : null;

  body.innerHTML = `
    ${storageNotice()}
    <div class="upload-panel">
      ${editing ? `<button class="cancel-edit" data-cancel-edit>← CANCEL EDIT</button>` : ''}
      <p class="kicker">${editing ? 'EDIT PRODUCT' : 'UPLOAD PRODUCT'}</p>
      <h3>${editing ? esc(editing.name) : 'Add to SLI-Store'}</h3>
      ${editing ? `<div class="product-edit-gallery" aria-label="Current product photos">${(Array.isArray(editing.photos) && editing.photos.length ? editing.photos : [editing.photoUrl].filter(Boolean)).slice(0, 4).map((photo, index) => `<figure><img src="${mediaUrl(photo)}" alt="${esc(editing.name)} photo ${index + 1}"/><figcaption>PHOTO ${index + 1}</figcaption></figure>`).join('')}</div><p class="photo-help">Saved gallery photos. Select 1 to 4 images below to replace this gallery.</p>` : ''}
      <form id="store-form">
        <div class="field"><label>PRODUCT PHOTOS (${editing ? '1–4 TO REPLACE' : '1–4 PHOTOS'})</label><input name="photos" type="file" accept="image/*" multiple ${editing ? '' : 'required'}/></div>
        <div class="field"><label>PRODUCT NAME</label><input name="name" value="${esc(editing?.name || '')}" placeholder="Product name" required/></div>
        <div class="field"><label>PRICE (RWF)</label><input name="price" type="number" min="1" value="${editing ? editing.price : ''}" required/></div>
        <div class="field"><label for="product-stock">QUANTITY IN STOCK</label><input id="product-stock" name="stock" type="number" min="0" step="1" value="${editing?.stock ?? ''}" required/><span class="size-availability-help">Orders reduce stock automatically.</span></div>
        <div class="field"><label>AVAILABLE SIZES</label><span class="size-availability-help">Choose the sizes in stock. These are saved with the product and shown to customers; unavailable clothing sizes appear crossed out.</span><div class="admin-size-options">${['XS','S','M','L','XL','XXL','One size'].map(size => `<label><input type="checkbox" name="size-choice" value="${size}" ${(editing?.sizes || []).includes(size) ? 'checked' : ''}/><span>${size}</span></label>`).join('')}</div><div class="size-preset-row"><button type="button" class="row-btn" id="set-sm-sizes">SET SMALL + MEDIUM</button></div><input type="hidden" name="sizes" id="product-sizes" value="${esc(JSON.stringify(editing?.sizes || []))}"/></div>
        <button class="btn-primary" type="submit">${editing ? 'SAVE CHANGES' : 'PUBLISH TO STORE'}</button>
        <span data-msg aria-live="polite"></span>
      </form>
    </div>
    <p class="section-label">PUBLISHED PRODUCTS (${state.products.length}) <button class="row-btn" type="button" data-sync-store>SAVE CHANGES TO STORE</button>${state.products.length ? ' <button class="row-btn delete-all-products" type="button" data-delete-all-products>DELETE ALL PRODUCTS</button>' : ''}</p>
    ${state.products.length ? `
      <div class="product-list" data-list="product">
        ${state.products.map(p => {
          const photos = (Array.isArray(p.photos) && p.photos.length ? p.photos : [p.photoUrl].filter(Boolean)).slice(0, 4);
          const trackedStock = Number.isSafeInteger(p.stock) && p.stock >= 0;
          const stockLabel = trackedStock ? (p.stock === 0 ? 'SOLD OUT' : `IN STOCK: ${p.stock}`) : 'STOCK NOT TRACKED';
          return `
          <div class="product-row">
            ${photos.length
              ? `<div class="product-row-gallery" aria-label="${photos.length} product photos">${photos.map((photo, index) => `<img src="${mediaUrl(photo)}" alt="${esc(p.name)} photo ${index + 1}"/>`).join('')}</div>`
              : `<div class="product-row-thumb">NO IMG</div>`}
            <div class="product-row-info">
              <strong>${esc(p.name)}</strong>
              <span class="admin-price">RWF ${Number(p.price).toLocaleString()}</span>
              <span class="product-stock-summary${p.stock === 0 ? ' is-sold-out' : ''}">${stockLabel}</span>
              <span class="product-size-summary">AVAILABLE SIZES: ${Array.isArray(p.sizes) && p.sizes.length ? p.sizes.map(esc).join(', ') : 'NONE SET'}</span>
              <div class="row-actions">
                <button class="row-btn" data-edit="${p.id}">EDIT</button>
                <button class="row-btn${p.stock === 0 ? '' : ' danger'}" data-stock="${p.id}" data-sold-out="${p.stock === 0 ? 'false' : 'true'}">${p.stock === 0 ? 'MARK AVAILABLE' : 'MARK SOLD OUT'}</button>
                <button class="row-btn danger" data-delete="${p.id}">DELETE</button>
              </div>
            </div>
          </div>`;
        }).join('')}
      </div>` : `
      <div class="empty-state">
        <strong>NO PRODUCTS YET</strong>
        <span>Upload your first product above.</span>
      </div>`}`;

  const sizeInput = document.getElementById('product-sizes');
  const refreshSizes = () => {
    const selected = [...document.querySelectorAll('[name="size-choice"]:checked')].map(input => input.value);
    const values = [...new Set(selected)];
    sizeInput.value = JSON.stringify(values);
  };
  document.querySelectorAll('[name="size-choice"]').forEach(input => input.addEventListener('change', refreshSizes));
  document.getElementById('set-sm-sizes').addEventListener('click', () => {
    document.querySelectorAll('[name="size-choice"]').forEach(input => { input.checked = ['S', 'M'].includes(input.value); });
    refreshSizes();
  });
  refreshSizes();
  if (editing) document.querySelector('[data-cancel-edit]').addEventListener('click', cancelEdit);

  const list = document.querySelector('[data-list="product"]');
  if (list) list.addEventListener('click', e => {
    const editBtn = e.target.closest('[data-edit]');
    const delBtn = e.target.closest('[data-delete]');
    const stockBtn = e.target.closest('[data-stock]');
    if (editBtn) return startEdit('product', editBtn.dataset.edit);
    if (delBtn) return deleteItem('product', delBtn.dataset.delete);
    if (stockBtn) {
      const product = state.products.find(item => item.id === stockBtn.dataset.stock);
      if (product) return setProductSoldOut(product, stockBtn.dataset.soldOut === 'true');
    }
  });
  body.querySelector('[data-sync-store]')?.addEventListener('click', async () => {
    beginMutation();
    try {
      const [sr, lr, setr] = await Promise.all([
        fetch(`${API}/products`, { cache: 'no-store' }),
        fetch(`${API}/last-league`, { cache: 'no-store' }),
        fetch(`${API}/settings`, { cache: 'no-store' }),
      ]);
      if (sr.ok) state.products = await sr.json();
      if (lr.ok) state.league = await lr.json();
      if (setr.ok) state.settings = await setr.json();
      renderTab();
      broadcastCatalogChange();
      msg('Changes saved and synced to the store.', 'ok');
    } catch (error) {
      msg('Could not sync changes: ' + error.message);
    } finally {
      endMutation();
    }
  });
  body.querySelector('[data-delete-all-products]')?.addEventListener('click', async () => {
    if (deleteInFlight) return;
    if (!confirm('Delete every published product? This cannot be undone.')) return;
    deleteInFlight = true;
    beginMutation();
    try {
      const response = await fetch(`${API}/products`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${state.token}` },
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Could not delete products.');
      state.products = [];
      state.editing = null;
      msg('All products deleted.', 'ok');
      renderTab();
      broadcastCatalogChange();
    } catch (error) {
      msg(error.message);
    } finally {
      endMutation();
      deleteInFlight = false;
    }
  });

  document.getElementById('store-form').addEventListener('submit', async e => {
    e.preventDefault();
    const btn = e.currentTarget.querySelector('button');
    btn.disabled = true;
    const selectedPhotos = e.currentTarget.elements.photos.files;
    if ((!editing && (selectedPhotos.length < 1 || selectedPhotos.length > 4)) || (editing && selectedPhotos.length > 4)) {
      msg(editing ? 'Choose between 1 and 4 photos to replace the current gallery.' : 'Choose between 1 and 4 product photos.');
      btn.disabled = false;
      return;
    }
    msg(editing ? 'Saving...' : 'Uploading...', 'ok');
    beginMutation();
    try {
      const form = e.currentTarget;
      const directUpload = state.storage.imagekitConfigured;
      let body = new FormData(form);
      let headers = { Authorization: `Bearer ${state.token}` };
      if (directUpload) {
        const files = Array.from(selectedPhotos);
        const photoUrls = await Promise.all(files.map(async (file, index) => {
          const optimized = await optimizeProductPhoto(file);
          const result = await uploadToImageKit(optimized, 'products', percentage => msg(`Uploading photo ${index + 1} of ${files.length}: ${percentage}%`, 'ok'));
          return result.url;
        }));
        body = JSON.stringify({
          name: form.elements.name.value.trim(),
          price: form.elements.price.value,
          stock: form.elements.stock.value,
          sizes: form.elements.sizes.value,
          tag: form.elements.tag?.value || '',
          photoUrls,
          sourceName: files[0]?.name || editing?.sourceName || '',
        });
        headers = { ...headers, 'Content-Type': 'application/json' };
      }
      const res = await fetch(editing ? `${API}/products/${editing.id}` : `${API}/products`, {
        method: editing ? 'PUT' : 'POST',
        headers,
        body,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Save failed.');
      if (editing) {
        state.products = state.products.map(p => p.id === editing.id ? data : p);
        state.editing = null;
        msg('Product updated!', 'ok');
      } else {
        const exists = state.products.some(p => p.id === data.id);
        if (!exists) state.products.unshift(data);
        form.reset();
        msg(data.duplicate ? 'Product already exists (no duplicate created).' : 'Product published!', data.duplicate ? 'err' : 'ok');
      }
      renderTab();
      broadcastCatalogChange();
      if (!editing) document.querySelector('.section-label')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (err) {
      msg(err.message);
    } finally {
      endMutation();
      btn.disabled = false;
    }
  });
}

/* ── LEAGUE TAB ── */
function renderLeagueTab(body) {
  const editing = state.editing?.type === 'league' ? state.league.find(l => l.id === state.editing.id) : null;

  body.innerHTML = `
    ${storageNotice()}
    <div class="upload-panel">
      ${editing ? `<button class="cancel-edit" data-cancel-edit>← CANCEL EDIT</button>` : ''}
      <p class="kicker">${editing ? 'EDIT BROADCAST' : 'UPLOAD BROADCAST'}</p>
      <h3>Last League Radio</h3>
      <form id="league-form">
        <div class="field"><label>EPISODE VIDEO ${editing ? '(LEAVE EMPTY TO KEEP CURRENT)' : ''}</label><input name="video" type="file" accept="video/*" ${editing ? '' : 'required'}/></div>
        <div class="field"><label>EPISODE TITLE</label><input name="episodeTitle" value="${esc(editing?.episodeTitle || '')}" placeholder="LAST LEAGUE EP. 06" required/></div>
        <div class="field"><label>EPISODE DESCRIPTION</label><textarea name="description" placeholder="What happened this episode...">${esc(editing?.description || '')}</textarea></div>
        <p class="kicker" style="margin-top:8px;border-top:1px solid var(--line);padding-top:16px">SPECIAL PRODUCT ${editing && editing.product?.name ? `— ${esc(editing.product.name)}` : ''}</p>
        <div class="field"><label>PRODUCT PHOTO ${editing ? '(LEAVE EMPTY TO KEEP CURRENT)' : ''}</label><input name="productPhoto" type="file" accept="image/*"/></div>
        <div class="field"><label>PRODUCT NAME</label><input name="name" value="${esc(editing?.product?.name || '')}" placeholder="LAST LEAGUE SPECIAL TEE"/></div>
        <div class="field"><label>PRICE (RWF)</label><input name="price" type="number" min="0" value="${editing ? editing.product?.price ?? 0 : 0}"/></div>
        <button class="btn-primary" type="submit">${editing ? 'SAVE CHANGES' : 'PUBLISH BROADCAST'}</button>
        <span data-msg aria-live="polite"></span>
      </form>
    </div>
    <p class="section-label">PUBLISHED BROADCASTS (${state.league.length})</p>
    ${state.league.length ? `
      <div class="product-list" data-list="league">
        ${state.league.map(l => `
          <div class="product-row">
            ${l.product?.photoUrl
              ? `<img src="${mediaUrl(l.product.photoUrl)}" alt="${esc(l.product.name || '')}"/>`
              : `<div class="product-row-thumb">▶ VIDEO</div>`}
            <div class="product-row-info">
              <strong>${esc(l.episodeTitle)}</strong>
              <span>${l.description ? esc(l.description.slice(0, 60)) + '...' : 'No description'} · Special: ${esc(l.product?.name || '—')}</span>
              <div class="row-actions">
                <button class="row-btn" data-edit="${l.id}">EDIT</button>
                <button class="row-btn danger" data-delete="${l.id}">DELETE</button>
              </div>
            </div>
          </div>`).join('')}
      </div>` : `
      <div class="empty-state">
        <strong>NO BROADCASTS YET</strong>
        <span>Upload your first Last League broadcast above.</span>
      </div>`}`;

  if (editing) document.querySelector('[data-cancel-edit]').addEventListener('click', cancelEdit);

  const list = document.querySelector('[data-list="league"]');
  if (list) list.addEventListener('click', e => {
    const editBtn = e.target.closest('[data-edit]');
    const delBtn = e.target.closest('[data-delete]');
    if (editBtn) return startEdit('league', editBtn.dataset.edit);
    if (delBtn) return deleteItem('league', delBtn.dataset.delete);
  });

  document.getElementById('league-form').addEventListener('submit', async e => {
    e.preventDefault();
    const btn = e.currentTarget.querySelector('button');
    btn.disabled = true;
    msg(editing ? 'Saving...' : 'Uploading...', 'ok');
    beginMutation();
    try {
      const form = e.currentTarget;
      let body = new FormData(form);
      let headers = { Authorization: `Bearer ${state.token}` };
      if (state.storage.imagekitConfigured) {
        const videoFile = form.elements.video.files[0];
        const photoFile = form.elements.productPhoto.files[0];
        let videoUrl = '';
        let productPhotoUrl = '';
        if (videoFile) {
          const result = await uploadToImageKit(videoFile, 'league', percentage => msg(`Uploading episode video: ${percentage}%`, 'ok'));
          videoUrl = result.url;
        }
        if (photoFile) {
          const optimized = await optimizeProductPhoto(photoFile);
          const result = await uploadToImageKit(optimized, 'products', percentage => msg(`Uploading product photo: ${percentage}%`, 'ok'));
          productPhotoUrl = result.url;
        }
        body = JSON.stringify({
          episodeTitle: form.elements.episodeTitle.value.trim(),
          description: form.elements.description.value,
          name: form.elements.name.value.trim(),
          price: form.elements.price.value,
          videoUrl,
          productPhotoUrl,
        });
        headers = { ...headers, 'Content-Type': 'application/json' };
      }
      const res = await fetch(editing ? `${API}/last-league/${editing.id}` : `${API}/last-league`, {
        method: editing ? 'PUT' : 'POST',
        headers,
        body,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Save failed.');
      if (editing) {
        state.league = state.league.map(l => l.id === editing.id ? data : l);
        state.editing = null;
        msg('Broadcast updated!', 'ok');
      } else {
        state.league.unshift(data);
        form.reset();
        msg('Broadcast published!', 'ok');
      }
      renderTab();
      broadcastCatalogChange();
    } catch (err) {
      msg(err.message);
    } finally {
      endMutation();
      btn.disabled = false;
    }
  });
}

/* ── SETTINGS TAB ── */

async function renderOrdersTab(body) {
  body.innerHTML = '<p class="section-label">CUSTOMER ORDERS</p><div class="empty-state"><strong>LOADING ORDERS...</strong></div>';
  try {
    await loadOrders(false);
    renderOrdersList(body, state.orders);
  } catch (error) { body.innerHTML = `<div class="empty-state"><strong>ORDERS COULD NOT LOAD</strong><span>${esc(error.message)}</span></div>`; }
}

async function loadOrders(announce) {
  const response = await fetch(`${API}/orders`, { headers: { Authorization: `Bearer ${state.token}` } });
  const orders = await response.json();
  if (!response.ok) throw new Error(orders.message || 'Could not load orders.');
  const hadLoadedOrders = state.ordersLoaded;
  const previousLatest = state.orders[0]?.id;
  state.orders = Array.isArray(orders) ? orders : [];
  state.ordersLoaded = true;
  if (announce && hadLoadedOrders && state.orders[0]?.id !== previousLatest && state.orderNotificationPermission === 'granted') {
    const order = state.orders[0];
    const notification = new Notification('New SLI-BENSHII order', {
      body: `${order.customerName || order.email} • RWF ${Number(order.total).toLocaleString()}`,
      tag: order.id,
      icon: '/logo.png',
    });
    notification.onclick = () => {
      window.focus();
      state.tab = 'orders';
      document.querySelectorAll('[data-tab]').forEach(button => button.classList.toggle('active', button.dataset.tab === 'orders'));
      renderOrdersTab(document.getElementById('tab-body'));
    };
  }
  return state.orders;
}

async function deleteOrder(orderId) {
  if (!confirm('Delete this completed order? This cannot be undone.')) return;
  try {
    const response = await fetch(`${API}/orders/${encodeURIComponent(orderId)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${state.token}` },
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Could not delete order.');
    state.orders = state.orders.filter(order => order.id !== orderId);
    renderOrdersList(document.getElementById('tab-body'), state.orders);
  } catch (error) {
    msg(error.message);
  }
}

function startOrderPolling() {
  window.setInterval(async () => {
    try {
      await loadOrders(true);
      if (state.tab === 'orders') renderOrdersList(document.getElementById('tab-body'), state.orders);
    } catch (error) {
      console.error('Could not refresh customer orders:', error.message);
    }
  }, 15000);
}

function startCatalogSync() {
  const refresh = async () => {
    if (state.editing || state.mutations > 0) return;
    try {
      const [sr, lr, setr] = await Promise.all([
        fetch(`${API}/products`, { cache: 'no-store' }),
        fetch(`${API}/last-league`, { cache: 'no-store' }),
        fetch(`${API}/settings`, { cache: 'no-store' }),
      ]);
      let changed = false;
      if (sr.ok) {
        const products = await sr.json();
        if (Array.isArray(products) && JSON.stringify(products) !== JSON.stringify(state.products)) {
          state.products = products;
          changed = true;
        }
      }
      if (lr.ok) {
        const league = await lr.json();
        if (Array.isArray(league) && JSON.stringify(league) !== JSON.stringify(state.league)) {
          state.league = league;
          changed = true;
        }
      }
      if (setr.ok) {
        const settings = await setr.json();
        if (settings && JSON.stringify(settings) !== JSON.stringify(state.settings)) {
          state.settings = settings;
          changed = true;
        }
      }
      if (changed && (state.tab === 'store' || state.tab === 'league' || state.tab === 'settings')) renderTab();
    } catch (_) {}
  };
  window.setInterval(refresh, 5000);
  window.addEventListener('focus', refresh);
  try {
    const channel = new BroadcastChannel(CATALOG_CHANNEL);
    channel.onmessage = refresh;
  } catch (_) {}
}

async function enableOrderNotifications() {
  if (!('Notification' in window)) {
    msg('Device notifications are not supported by this browser.');
    return;
  }
  state.orderNotificationPermission = Notification.permission;
  if (state.orderNotificationPermission === 'denied') {
    msg('Notifications are blocked in this browser. Open the site controls beside the address, set Notifications to Allow, then reload this page.', 'err');
    return;
  }
  state.orderNotificationPermission = await Notification.requestPermission();
  localStorage.setItem('sliOrderNotificationsEnabled', state.orderNotificationPermission === 'granted' ? 'true' : 'false');
  if (state.tab === 'orders') renderOrdersTab(document.getElementById('tab-body'));
  msg(state.orderNotificationPermission === 'granted' ? 'Order notifications enabled.' : 'Notification permission was not granted.', state.orderNotificationPermission === 'granted' ? 'ok' : 'err');
}

function renderOrdersList(body, orders) {
  state.orderNotificationPermission = 'Notification' in window ? Notification.permission : 'unsupported';
  const permissionLabel = state.orderNotificationPermission === 'granted'
    ? 'DEVICE NOTIFICATIONS ON'
    : state.orderNotificationPermission === 'denied'
      ? 'NOTIFICATIONS BLOCKED — RECHECK'
      : 'ENABLE DEVICE NOTIFICATIONS';
  body.innerHTML = `
    <div class="order-toolbar">
      <p class="section-label">CUSTOMER ORDERS (${orders.length})</p>
      <div class="order-toolbar-actions">
        <button class="btn-primary" data-enable-order-alerts ${state.orderNotificationPermission === 'granted' ? 'disabled' : ''}>${permissionLabel}</button>
      </div>
    </div>
    ${state.orderNotificationPermission === 'denied' ? '<p class="notification-help">Notifications are blocked by this browser. Click the lock/site-controls icon beside the address, set Notifications to Allow, then reload this admin page.</p>' : ''}
    ${orders.length ? `<div class="product-list">${orders.map(order => `<article class="product-row order-row">
      <div class="product-row-info">
        <div class="order-card-heading">
          <strong>${esc(order.customerName || order.email || 'Customer')}</strong>
          <span>${esc(order.status || 'payment pending')}</span>
        </div>
        <span class="order-date">${new Date(order.createdAt).toLocaleString()}</span>
        <div class="order-detail-grid">
          <section><b>CONTACT</b><span>${esc(order.email || '')}</span><span>${esc(order.phone || '')}</span></section>
          <section><b>SHIPPING</b><span>${esc(order.address || '')}</span></section>
          <section><b>BILLING</b><span>${esc(order.billingAddress || order.address || '')}</span></section>
          <section><b>PAYMENT</b><span>MTN REFERENCE: ${esc(order.paymentReference || 'Not provided')}</span></section>
          ${order.message ? `<section class="order-message"><b>CUSTOMER MESSAGE</b><span>${esc(order.message)}</span></section>` : ''}
        </div>
        <section class="order-items">
          <b>ORDER ITEMS</b>
          ${(order.items || []).map(item => `<div><span>${esc(item.name)}${item.size ? ` • SIZE ${esc(item.size)}` : ''}</span><span>QTY ${Number(item.qty) || 1}</span><strong class="admin-price">RWF ${Number(item.price).toLocaleString()} EACH</strong></div>`).join('')}
          <div class="order-total-row"><span>TOTAL</span><strong class="admin-price">RWF ${Number(order.total).toLocaleString()}</strong></div>
        </section>
        ${order.paymentScreenshot ? `<section class="order-proof"><b>PAYMENT SCREENSHOT</b><a href="data:${esc(order.paymentScreenshotMime || 'image/jpeg')};base64,${esc(order.paymentScreenshot)}" target="_blank" rel="noopener noreferrer"><img src="data:${esc(order.paymentScreenshotMime || 'image/jpeg')};base64,${esc(order.paymentScreenshot)}" alt="Payment screenshot for ${esc(order.customerName || 'customer')}" /></a><a class="order-payment-proof" href="data:${esc(order.paymentScreenshotMime || 'image/jpeg')};base64,${esc(order.paymentScreenshot)}" target="_blank" rel="noopener noreferrer">OPEN FULL-SIZE SCREENSHOT</a></section>` : '<section class="order-proof"><b>PAYMENT SCREENSHOT</b><span>Not provided</span></section>'}
        <button class="delete-order-button" data-delete-order="${esc(order.id)}">DELETE COMPLETED ORDER</button>
      </div>
    </article>`).join('')}</div>` : '<div class="empty-state"><strong>NO ORDERS YET</strong><span>New customer orders will appear here.</span></div>'}
    <span data-msg aria-live="polite"></span>`;
  body.querySelector('[data-enable-order-alerts]')?.addEventListener('click', enableOrderNotifications);
  body.querySelectorAll('[data-delete-order]').forEach(button => button.addEventListener('click', () => deleteOrder(button.dataset.deleteOrder)));
}

function renderSettingsTab(body) {
  const s = state.settings;
  const reopeningParts = localDateTimeParts(s.reopeningAt);
  body.innerHTML = `
    <p class="section-label">SERVICE AVAILABILITY</p>
    <div class="settings-grid">
      <div class="setting-card">
        <strong>SITE</strong>
        <span>Take the entire public site offline (admin panel stays reachable).</span>
        <div class="switch-row">
          <small>${s.siteOffline?'OFFLINE':'ONLINE'}</small>
          <input type="checkbox" class="switch" data-setting="siteOffline" ${s.siteOffline?'checked':''}/>
        </div>
      </div>
      <div class="setting-card">
        <strong>STORE</strong>
        <span>Disable the SLI-Store product section.</span>
        <div class="switch-row">
          <small>${s.storeOffline?'OFFLINE':'ONLINE'}</small>
          <input type="checkbox" class="switch" data-setting="storeOffline" ${s.storeOffline?'checked':''}/>
        </div>
      </div>
      <div class="setting-card">
        <strong>LEAGUE</strong>
        <span>Pause the Last League Radio section.</span>
        <div class="switch-row">
          <small>${s.leagueOffline?'OFFLINE':'ONLINE'}</small>
          <input type="checkbox" class="switch" data-setting="leagueOffline" ${s.leagueOffline?'checked':''}/>
        </div>
      </div>
    </div>
    <div class="field reopening-setting">
      <label for="reopening-at">ESTIMATED REOPENING DATE AND TIME</label>
      <div class="reopening-date-time">
        <label for="reopening-date">DATE<input id="reopening-date" type="date" min="${localDateValue(new Date())}" value="${esc(reopeningParts.date)}"/></label>
        <label for="reopening-time">TIME<input id="reopening-time" type="time" step="60" value="${esc(reopeningParts.time)}"/></label>
      </div>
      <span>Use the date picker and time selector. Visitors see the countdown and this estimate in their local time. Leave both blank if you do not have an estimate.</span>
    </div>
    <p class="email-alert-setting">
      Email alerts: <strong>${s.emailNotificationsEnabled ? 'CONFIGURED' : 'NOT CONFIGURED'}</strong>
      ${s.emailNotificationsEnabled
        ? ' Visitors can subscribe for one email when you bring the site back online.'
        : ' Visitor emails can be saved, but configure SMTP on the server before taking the site offline so reopening alerts can be delivered.'}
    </p>
    <div class="save-row">
      <button class="btn-primary" id="save-settings">SAVE CHANGES</button>
    </div>
    <span data-msg aria-live="polite"></span>`;

  document.getElementById('save-settings').addEventListener('click', async () => {
    const btn = document.getElementById('save-settings');
    btn.disabled = true;
    const settings = Object.fromEntries(
      [...document.querySelectorAll('[data-setting]')].map(i => [i.dataset.setting, i.checked])
    );
    const reopeningDate = document.getElementById('reopening-date').value;
    const reopeningTime = document.getElementById('reopening-time').value;
    if (Boolean(reopeningDate) !== Boolean(reopeningTime)) {
      msg('Choose both a reopening date and time, or leave both blank.');
      btn.disabled = false;
      return;
    }
    if (reopeningDate) {
      const reopeningAt = new Date(`${reopeningDate}T${reopeningTime}`);
      if (Number.isNaN(reopeningAt.getTime()) || reopeningAt.getTime() <= Date.now()) {
        msg('Estimated reopening must be a future date and time.');
        btn.disabled = false;
        return;
      }
      settings.reopeningAt = reopeningAt.toISOString();
    } else {
      settings.reopeningAt = '';
    }
    beginMutation();
    try {
      const res = await fetch(`${API}/settings`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${state.token}` },
        body: JSON.stringify(settings),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Could not save.');
      state.settings = data;
      msg(data.notificationWarning || 'Settings saved!', data.notificationWarning ? 'err' : 'ok');
      broadcastCatalogChange();
    } catch (err) {
      if (/token|auth|expired/i.test(err.message)) { localStorage.removeItem(KEY); state.token = null; renderLogin(); return; }
      msg(err.message);
    } finally {
      endMutation();
      btn.disabled = false;
    }
  });
}

/* ── BOOT ── */
if (state.token) renderDashboard();
else renderLogin();
