import { useState, useEffect, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';
import './background-tuning.css';
import logoUrl from './assets/logo.png';
import darkBackgroundUrl from './assets/sli-logo3d-dark.mp4';
import lightBackgroundUrl from './assets/sli-logo3d-light.mp4';

const API = (import.meta.env.VITE_API_URL || '/api').replace(/\/$/, '');
const API_ORIGIN = /^https?:\/\//i.test(API) ? API.replace(/\/api$/, '') : '';
const CATALOG_CHANNEL = 'sli-benshii-catalog';
const mediaUrl = path => /^https?:\/\//i.test(String(path || '')) ? path : `${API_ORIGIN}${path || ''}`;
const fmt = (n) => `RWF ${Number(n || 0).toLocaleString()}`;
const calculateCartSubtotal = items => items.reduce((sum, item) => sum + Number(item.price) * Number(item.qty), 0);
const MOBILE_MONEY_NUMBER = '0791744472';
const MOBILE_MONEY_USSD = `*182*1*1*${MOBILE_MONEY_NUMBER}`;
const MOBILE_MONEY_NAMES = ['BYIRINGIRO Pierrot', 'Luron Lune'];

function routeFromLocation() {
  const productMatch = window.location.pathname.match(/^\/product\/([^/]+)\/?$/);
  if (productMatch) return { kind: 'product', productId: decodeURIComponent(productMatch[1]) };
  if (window.location.pathname === '/checkout') return { kind: 'checkout' };
  const section = window.location.hash.slice(1);
  return { kind: 'section', section: ['store', 'league'].includes(section) ? section : 'store' };
}

function readSavedCart() {
  try {
    const saved = JSON.parse(window.localStorage.getItem('sli-benshi-cart') || '[]');
    if (!Array.isArray(saved)) return [];
    return saved
      .filter(item => item && item.id != null && typeof item.name === 'string' && Number.isFinite(Number(item.price)) && Number.isInteger(Number(item.qty)) && Number(item.qty) > 0)
      .map(item => ({ ...item, price: Number(item.price), qty: Number(item.qty), size: typeof item.size === 'string' ? item.size : '' }));
  } catch {
    return [];
  }
}

/* â”€â”€â”€ INTRO â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */
function Intro({ onDone }) {
  const canvas = useRef(null);
  const [phase, setPhase] = useState('glitch'); // glitch → out

  useEffect(() => {
    if (phase !== 'glitch') return;
    const el = canvas.current;
    if (!el) return;
    const ctx = el.getContext('2d');
    const buf = document.createElement('canvas');
    buf.width = 160; buf.height = 90;
    const bx = buf.getContext('2d');
    let raf;
    const resize = () => { el.width = el.offsetWidth; el.height = el.offsetHeight; };
    function draw() {
      const img = bx.createImageData(buf.width, buf.height);
      const px = new Uint32Array(img.data.buffer);
      for (let i = 0; i < px.length; i++) { const v = Math.random() * 255 | 0; px[i] = 255 << 24 | v << 16 | v << 8 | v; }
      bx.putImageData(img, 0, 0);
      ctx.clearRect(0, 0, el.width, el.height);
      ctx.imageSmoothingEnabled = false;
      ctx.globalAlpha = 0.8;
      ctx.drawImage(buf, 0, 0, el.width, el.height);
      ctx.globalAlpha = 1;
      ctx.fillStyle = 'rgba(0,0,0,.3)';
      for (let y = 0; y < el.height; y += 4) ctx.fillRect(0, y, el.width, 1);
      if (Math.random() < 0.6) {
        ctx.fillStyle = '#ffffff55'; ctx.fillRect(0, Math.random() * el.height, el.width, 16);
      }
      raf = requestAnimationFrame(draw);
    }
    resize(); draw();
    window.addEventListener('resize', resize);
    return () => { cancelAnimationFrame(raf); window.removeEventListener('resize', resize); };
  }, [phase]);

  // phase sequencer
  useEffect(() => {
    let t;
    if (phase === 'glitch') t = setTimeout(() => setPhase('out'), 600);
    if (phase === 'out') t = setTimeout(onDone, 250);
    return () => clearTimeout(t);
  }, [phase, onDone]);

  return (
    <div className="intro">
      {/* tv-noise glitch behind everything */}
      <canvas ref={canvas} style={{ position:'absolute', inset:0, width:'100%', height:'100%', zIndex:1 }} />

      <button onClick={onDone} style={{ position:'absolute', right:25, bottom:25, zIndex:10, color:'#aaa', border:'1px solid #444', background:'transparent', padding:'9px 14px', fontSize:10, letterSpacing:'.12em', cursor:'pointer' }}>SKIP</button>
    </div>
  );
}

/* â”€â”€â”€ PRODUCT CARD â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */
function ProductCard({ product, onAdd, onOpen }) {
  const cover = product.photos?.[0] || product.photoUrl;
  const soldOut = Number.isSafeInteger(product.stock) && product.stock === 0;
  return (
    <article className="product-card product-card-clickable" role="link" tabIndex={0} onClick={() => onOpen(product)} onKeyDown={event => { if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); onOpen(product); } }}>
      <div className={`product-image${soldOut ? ' is-sold-out' : ''}`}>
        {cover
          ? <img src={mediaUrl(cover)} alt={product.name} />
          : null}
        {soldOut && <div className="sold-out-stamp" role="img" aria-label="Sold out"><span aria-hidden="true">SOLD OUT</span></div>}
      </div>
      <div className="product-info">
        <h3>{product.name}</h3>
        <strong>{fmt(product.price)}</strong>
        <div className="product-actions">
          <button className="solid" disabled={soldOut} onClick={event => { event.stopPropagation(); onAdd(product); }}>{soldOut ? 'SOLD OUT' : 'ADD TO CART'}</button>
        </div>
      </div>
    </article>
  );
}

function ProductDetails({ product, onAdd, onBuy, onBack }) {
  const photos = (Array.isArray(product.photos) && product.photos.length ? product.photos : [product.photoUrl].filter(Boolean)).slice(0, 4);
  const sizes = Array.isArray(product.sizes) ? product.sizes : [];
  const standardSizes = ['XS', 'S', 'M', 'L', 'XL', 'XXL'];
  const isGarment = /\b(?:tee|t-?shirt|shirt|hoodie|sweatshirt|jacket|coat|pants|trousers|shorts)\b/i.test(product.name);
  const sizeOptions = sizes.some(option => standardSizes.includes(option)) || isGarment
    ? [...standardSizes, ...sizes.filter(option => !standardSizes.includes(option))]
    : sizes;
  const hasTrackedStock = Number.isSafeInteger(product.stock) && product.stock >= 0;
  const soldOut = hasTrackedStock && product.stock === 0;
  const maxQuantity = hasTrackedStock ? Math.min(99, product.stock) : 99;
  const [activePhoto, setActivePhoto] = useState(0);
  const [photoViewerOpen, setPhotoViewerOpen] = useState(false);
  const [size, setSize] = useState('');
  const [quantity, setQuantity] = useState(1);
  useEffect(() => { setActivePhoto(0); setSize(''); setQuantity(1); }, [product.id]);
  useEffect(() => {
    if (photos.length < 2 || photoViewerOpen) return undefined;
    const timer = window.setInterval(() => {
      setActivePhoto(current => (current + 1) % photos.length);
    }, 15000);
    return () => window.clearInterval(timer);
  }, [product.id, photos.length, photoViewerOpen]);
  useEffect(() => {
    if (!photoViewerOpen) return undefined;
    const onKeyDown = event => {
      if (event.key === 'Escape') setPhotoViewerOpen(false);
      if (event.key === 'ArrowLeft') setActivePhoto(current => (current - 1 + photos.length) % photos.length);
      if (event.key === 'ArrowRight') setActivePhoto(current => (current + 1) % photos.length);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [photoViewerOpen, photos.length]);
  const needsSize = sizeOptions.length > 0;
  const valid = (!needsSize || sizes.includes(size)) && !soldOut;
  return (
    <main className="product-page">
      <button type="button" className="product-page-back" onClick={onBack}>BACK TO STORE</button>
      <div className="product-glass-shell product-details-shell">
        <section className="product-details" aria-label={`${product.name} details`}>
          <div className="product-details-gallery product-glass-card">
            <div className={`product-details-main-image${soldOut ? ' is-sold-out' : ''}`}>
              {photos.length ? <button type="button" className="product-image-zoom" onClick={() => setPhotoViewerOpen(true)} aria-label={`Enlarge ${product.name} photo ${activePhoto + 1}`}><img src={mediaUrl(photos[activePhoto])} alt={`${product.name} view ${activePhoto + 1}`} /><span className="product-image-zoom-hint">CLICK TO ENLARGE</span></button> : <span>NO PRODUCT PHOTOS</span>}
              {soldOut && <div className="sold-out-stamp" role="img" aria-label="Sold out"><span aria-hidden="true">SOLD OUT</span></div>}
            </div>
            {photos.length > 1 && <div className="product-details-thumbnails" aria-label="Product photos">{photos.map((photo, index) => <button type="button" key={photo} className={index === activePhoto ? 'active' : ''} onClick={() => setActivePhoto(index)} aria-label={`Show product photo ${index + 1}`}><img src={mediaUrl(photo)} alt="" /></button>)}</div>}
          </div>
          <div className="product-details-info product-glass-card">
            <h1>{product.name}</h1><strong className="product-details-price">{fmt(product.price)}</strong>
            {hasTrackedStock && !soldOut && <span className="product-details-stock">{product.stock} IN STOCK</span>}
            {product.fullDescription && <p className="product-full-description">{product.fullDescription}</p>}
            {needsSize && <fieldset className="product-size-field"><legend>SIZE</legend><div className="product-size-options">{sizeOptions.map(option => {
              const available = sizes.includes(option);
              return <button type="button" key={option} disabled={!available} aria-pressed={size === option} aria-label={`${option}${available ? '' : ', unavailable'}`} title={available ? option : `${option} is unavailable`} className={`${size === option ? 'selected' : ''}${available ? '' : ' unavailable'}`} onClick={() => setSize(option)}>{option}</button>;
            })}</div>{!size && <span className="select-size-hint">Select an available size. Crossed-out sizes are sold out.</span>}</fieldset>}
            <div className="product-quantity"><span>QUANTITY</span><div className="product-quantity-controls"><button type="button" aria-label="Decrease quantity" disabled={quantity <= 1} onClick={() => setQuantity(value => Math.max(1, value - 1))}>&minus;</button><output aria-live="polite">{quantity}</output><button type="button" aria-label="Increase quantity" disabled={quantity >= maxQuantity} onClick={() => setQuantity(value => Math.min(maxQuantity, value + 1))}>+</button></div></div>
            <button type="button" className="product-details-order whatsapp-order" disabled={!valid} onClick={() => onBuy(product, size, quantity)}>BUY NOW</button>
            <button type="button" className="product-details-add" disabled={!valid} onClick={() => onAdd(product, size, quantity)}>ADD TO CART</button>
          </div>
        </section>
      </div>
      {photoViewerOpen && <div className="product-photo-viewer" role="dialog" aria-modal="true" aria-label={`${product.name} photo viewer`} onClick={() => setPhotoViewerOpen(false)}><button type="button" className="product-photo-viewer-close" aria-label="Close enlarged photo" onClick={() => setPhotoViewerOpen(false)}>&times;</button>{photos.length > 1 && <button type="button" className="product-photo-viewer-arrow previous" aria-label="Previous photo" onClick={event => { event.stopPropagation(); setActivePhoto(current => (current - 1 + photos.length) % photos.length); }}>&lsaquo;</button>}<img src={mediaUrl(photos[activePhoto])} alt={`${product.name}, enlarged photo ${activePhoto + 1} of ${photos.length}`} onClick={event => event.stopPropagation()} />{photos.length > 1 && <button type="button" className="product-photo-viewer-arrow next" aria-label="Next photo" onClick={event => { event.stopPropagation(); setActivePhoto(current => (current + 1) % photos.length); }}>&rsaquo;</button>}<span className="product-photo-viewer-count">{activePhoto + 1} / {photos.length} &middot; ESC TO CLOSE</span></div>}
    </main>
  );
}

function CheckoutPage({ items, total, onBack, onOrderPlaced }) {
  const [copyStatus, setCopyStatus] = useState('');
  const [submitStatus, setSubmitStatus] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [differentBillingAddress, setDifferentBillingAddress] = useState(false);

  async function copyPaymentNumber() {
    try {
      await navigator.clipboard.writeText(MOBILE_MONEY_USSD);
      setCopyStatus('NUMBER COPIED');
    } catch {
      setCopyStatus(`COPY THIS CODE: ${MOBILE_MONEY_USSD}`);
    }
  }

  async function placeOrder(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const formData = new FormData(form);
    const customerName = String(formData.get('customerName') || '').trim();
    const email = String(formData.get('email') || '').trim().toLowerCase();
    const phone = String(formData.get('phone') || '').replace(/\D/g, '');
    const address = String(formData.get('address') || '').trim();
    const paymentReference = String(formData.get('paymentReference') || '').trim();
    const message = String(formData.get('message') || '').trim();
    const billingAddress = differentBillingAddress ? String(formData.get('billingAddress') || '').trim() : address;
    const paymentScreenshot = formData.get('paymentScreenshot');

    if (!customerName || !email || !phone || !address || !paymentReference || !billingAddress || !(paymentScreenshot instanceof File) || !paymentScreenshot.size) {
      setSubmitStatus('Complete every checkout field before placing your order.');
      return;
    }
    if (!paymentScreenshot.type.startsWith('image/')) {
      setSubmitStatus('Upload a valid payment screenshot image.');
      return;
    }
    if (paymentScreenshot.size > 3 * 1024 * 1024) {
      setSubmitStatus('The payment screenshot must be 3 MB or smaller.');
      return;
    }
    if (!/^\S+@\S+\.\S+$/.test(email)) {
      setSubmitStatus('Enter a valid email address.');
      return;
    }
    if (!/^07\d{8}$/.test(phone)) {
      setSubmitStatus('Enter a valid Rwandan phone number.');
      return;
    }

    setSubmitting(true);
    setSubmitStatus('Saving your order...');
    try {
      const paymentScreenshotData = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('The payment screenshot could not be read.'));
        reader.readAsDataURL(paymentScreenshot);
      });
      const response = await fetch(`${API}/checkout/session`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName,
          email,
          phone,
          address,
          billingAddress,
          paymentReference,
          paymentScreenshot: paymentScreenshotData,
          message,
          items,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Your order could not be placed.');
      onOrderPlaced();
      setSubmitStatus(data.notificationWarning || 'Order placed successfully.');
      window.setTimeout(() => window.location.assign(data.url), data.notificationWarning ? 1800 : 500);
    } catch (error) {
      setSubmitStatus(error.message || 'Your order could not be placed.');
      setSubmitting(false);
    }
  }

  return (
    <main className="checkout-page cart-checkout-page">
      <button type="button" className="product-page-back" onClick={onBack}>BACK TO STORE</button>
      <section className="cart-checkout-card">
        <p className="eyebrow">SLI-BENSHII / YOUR ORDER</p>
        <h1>ORDER SUMMARY</h1>
        {items.length ? <div className="cart-checkout-list">
          {items.map((item, index) => <article className="cart-checkout-item" key={`${item.id}-${item.size || ''}-${index}`}>
            <div><strong>{item.name}</strong>{item.size && <span>SIZE {item.size}</span>}<small>QUANTITY {item.qty} · <b className="price-value">{fmt(item.price)}</b> EACH</small></div>
            <b>{fmt(item.price * item.qty)}</b>
          </article>)}
          <div className="cart-checkout-total"><span>TOTAL</span><strong>{fmt(total)}</strong></div>
          <div className="payment-panel">
            <p className="payment-label">PAY WITH MTN MOBILE MONEY</p>
            <div className="payment-recipient">
              <span>RECEIVER</span>
              <div className="payment-recipient-names">
                <strong>{MOBILE_MONEY_NAMES[0]}</strong>
                <strong>{MOBILE_MONEY_NAMES[1]}</strong>
              </div>
              <b>{MOBILE_MONEY_NUMBER}</b>
              <button type="button" onClick={copyPaymentNumber}>COPY NUMBER</button>
              <small aria-live="polite">{copyStatus}</small>
            </div>
            <p className="payment-instructions">Send <strong>{fmt(total)}</strong> to the number above, then complete the form below with your MTN payment reference.</p>
          </div>
          <form className="checkout-form" onSubmit={placeOrder}>
            <label>SHIPPING METHOD<div className="shipping-method"><strong>STANDARD SHIPPING</strong><small>3 to 5 business days</small></div></label>
            <label>FULL NAME<input name="customerName" type="text" autoComplete="name" placeholder="Enter your full name" required /></label>
            <label>EMAIL<input name="email" type="email" autoComplete="email" placeholder="you@example.com" required /></label>
            <label>PHONE NUMBER<input name="phone" type="tel" inputMode="tel" autoComplete="tel" placeholder="Enter your phone number" required /></label>
            <label>DELIVERY ADDRESS<textarea name="address" rows="3" autoComplete="street-address" placeholder="Enter your delivery address" required /></label>
            <label className="checkout-checkbox"><input type="checkbox" checked={differentBillingAddress} onChange={event => setDifferentBillingAddress(event.target.checked)} /> USE A DIFFERENT BILLING ADDRESS</label>
            {differentBillingAddress && <label>BILLING ADDRESS<textarea name="billingAddress" rows="3" autoComplete="billing street-address" placeholder="Enter your billing address" required /></label>}
            <label>MTN PAYMENT REFERENCE<input name="paymentReference" type="text" autoComplete="off" placeholder="Enter your MTN transaction reference" required /></label>
            <label>PAYMENT SCREENSHOT<input name="paymentScreenshot" type="file" accept="image/*" required /></label>
            <label>MESSAGE<textarea name="message" rows="3" placeholder="Add a message for SLI-BENSHII (optional)" /></label>
            <button className="cart-checkout-order" type="submit" disabled={submitting}>{submitting ? 'PLACING ORDER...' : 'CONFIRM PAYMENT & PLACE ORDER'}</button>
            <p className="checkout-status" role="status">{submitStatus}</p>
          </form>
        </div> : <div className="empty-state"><strong>YOUR CART IS EMPTY</strong><span>Add items before placing an order.</span></div>}
      </section>
    </main>
  );
}

/* â”€â”€â”€ CART DRAWER â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */
function Cart({ items, total, onClose, onCheckout, onSetSize, onViewProduct, onRemoveItem }) {
  return (
    <>
      <div className="shade" onClick={onClose} />
      <aside className="drawer">
        <div className="drawer-head">
          <h2>YOUR CART</h2>
          <button type="button" className="cart-close" aria-label="Close cart and continue shopping" onClick={onClose}><span aria-hidden="true">&times;</span><span>CONTINUE SHOPPING</span></button>
        </div>
        {items.length
          ? items.map(it => (
            <div className="cart-row" key={`${it.id}-${it.size || ''}`}>
              <div className="cart-row-content">
                <div className="cart-product-heading">
                  <strong className="cart-product-name">{it.name}</strong>
                  <a
                    className="cart-product-details"
                    href={`/product/${encodeURIComponent(it.id)}`}
                    aria-label={`View details for ${it.name}`}
                    onClick={event => {
                      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
                      event.preventDefault();
                      onViewProduct(it);
                    }}
                  >
                    VIEW PRODUCT DETAILS
                  </a>
                </div>
                {it.sizes?.length ? (
                  <label className="cart-size-choice">
                    <span>CHOOSE PRODUCT SIZE</span>
                    <select aria-label={`Choose size for ${it.name}`} value={it.size || ''} onChange={event => onSetSize(it.id, it.size || '', event.target.value)}>
                      <option value=''>SELECT SIZE</option>
                      {it.sizes.map(size => <option key={size} value={size}>{size}</option>)}
                    </select>
                  </label>
                ) : null}
                {it.size && <small>SIZE: {it.size}</small>}
                <button
                  type="button"
                  className="cart-remove-item"
                  aria-label={`Remove ${it.name}${it.size ? ` size ${it.size}` : ''} from cart`}
                  onClick={() => onRemoveItem(it.id, it.size || '')}
                >
                  REMOVE FROM CART
                </button>
              </div>
            </div>
          ))
          : <p className="empty">Your cart is empty.</p>}
        <div className="drawer-foot">
          <div><span>SUBTOTAL</span><b>{fmt(total)}</b></div>
          <button className="solid" onClick={onCheckout} disabled={!items.length || items.some(item => item.sizes?.length && !item.size)}>CONTINUE TO CHECKOUT</button>
        </div>
      </aside>
    </>
  );
}

/* â”€â”€â”€ LEAGUE OPENING VIDEO â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */
function PlaybackRateVideo({ src, playbackRate = 1, ...videoProps }) {
  const videoRef = useRef(null);
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return undefined;
    const setPlaybackRate = () => {
      if (video.defaultPlaybackRate !== playbackRate) video.defaultPlaybackRate = playbackRate;
      if (video.playbackRate !== playbackRate) video.playbackRate = playbackRate;
    };
    setPlaybackRate();
    video.addEventListener('loadedmetadata', setPlaybackRate);
    video.addEventListener('ratechange', setPlaybackRate);
    return () => {
      video.removeEventListener('loadedmetadata', setPlaybackRate);
      video.removeEventListener('ratechange', setPlaybackRate);
    };
  }, [src, playbackRate]);
  return <video {...videoProps} ref={videoRef} src={src} />;
}

function LeagueOpeningVideo() {
  const [done, setDone] = useState(false);
  const [started, setStarted] = useState(false);
  useEffect(() => {
    if (done || started) return undefined;
    const fallback = window.setTimeout(() => setDone(true), 10000);
    return () => window.clearTimeout(fallback);
  }, [done, started]);
  if (done) return null;
  return (
    <div className="league-cinematic">
      <PlaybackRateVideo
        className="league-cinematic-video"
        src="/last-league-final.mp4"
        playbackRate={1.5}
        autoPlay
        muted
        playsInline
        onPlaying={() => setStarted(true)}
        onError={() => setDone(true)}
        onEnded={() => setDone(true)}
      />
    </div>
  );
}

/* â”€â”€â”€ LEAGUE PAGE â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */
function LeaguePage({ onAdd, onBuy, offline }) {
  const [items, setItems] = useState([]);
  const [feedStatus, setFeedStatus] = useState('loading');

  useEffect(() => {
    let active = true;
    const controllers = new Set();
    const load = () => {
      const controller = new AbortController();
      controllers.add(controller);
      const timeout = window.setTimeout(() => controller.abort(), 12000);
      fetch(`${API}/last-league`, { signal: controller.signal, cache: 'no-store' })
        .then(response => {
          if (!response.ok) throw new Error('Broadcast feed is unavailable.');
          return response.json();
        })
        .then(data => { if (active) { setItems(Array.isArray(data) ? data : []); setFeedStatus('ready'); } })
        .catch(() => { if (active) setFeedStatus('error'); })
        .finally(() => { window.clearTimeout(timeout); controllers.delete(controller); });
    };
    load();
    const timer = window.setInterval(load, 5000);
    const onVisibility = () => { if (!document.hidden) load(); };
    window.addEventListener('focus', load);
    document.addEventListener('visibilitychange', onVisibility);
    let channel;
    try {
      channel = new BroadcastChannel(CATALOG_CHANNEL);
      channel.onmessage = load;
    } catch (_) {}
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener('focus', load);
      document.removeEventListener('visibilitychange', onVisibility);
      controllers.forEach(controller => controller.abort());
      if (channel) channel.close();
    };
  }, []);

  if (offline) {
    return (
      <main className="league-page">
        <section className="section">
          <div className="section-head">
            <h2>LAST LEAGUE RADIO</h2>
          </div>
          <div className="empty-state">
            <strong>SIGNAL PAUSED</strong>
            <span>The Last League Radio is temporarily offline.<br />Check back soon.</span>
          </div>
        </section>
      </main>
    );
  }

  return (
    <main className="league-page">
      {/* opening cinematic video - fullscreen, plays once, then hides */}
      <LeagueOpeningVideo />

      <section className="section">
        <div className="section-head">
          <h2>LAST LEAGUE RADIO</h2>
          <span>{items.length} broadcasts</span>
        </div>

        {feedStatus === 'loading' && <div className="empty-state"><strong>CONNECTING TO BROADCASTS</strong><span>Loading the Last League feed…</span></div>}
        {feedStatus === 'error' && (
          <div className="empty-state">
            <strong>BROADCAST FEED UNAVAILABLE</strong>
            <span>Try again in a moment, or open the admin page to check published broadcasts.</span>
            <a href={`${API_ORIGIN}/admin.html`}>OPEN ADMIN</a>
          </div>
        )}
        {feedStatus === 'ready' && items.length === 0 && (
          <div className="empty-state">
            <strong>SIGNAL LOST</strong>
            <span>No broadcasts have been published yet.<br />Check back soon - the Last League Radio is coming.</span>
          </div>
        )}

        {items.map(item => (
          <div className="league-item" key={item.id}>
            {/* video */}
            <div className="league-video-wrap">
              {item.videoUrl
                ? <StandardSpeedVideo
                    src={mediaUrl(item.videoUrl)}
                    controls
                    playsInline
                  />
                : <div className="league-no-video"><span>NO SIGNAL</span></div>}
            </div>

            {/* info */}
            <div className="league-item-info">
              <span className="eyebrow red">LAST LEAGUE RADIO</span>
              <h2>{item.episodeTitle}</h2>
              {item.description && <p>{item.description}</p>}

              {/* special product */}
              {item.product?.name && (
                <div className="league-product">
                  <div className="league-product-img">
                    {item.product.photos?.[0] || item.product.photoUrl
                      ? <img src={mediaUrl(item.product.photos?.[0] || item.product.photoUrl)} alt={item.product.name} />
                      : null}
                  </div>
                  <div className="league-product-info">
                    <h3>{item.product.name}</h3>
                    <strong>{fmt(item.product.price)}</strong>
                    <div className="product-actions" style={{ marginTop: 12 }}>
                      <button onClick={() => onAdd(item.product)}>ADD TO CART</button>
                      <button className="solid" onClick={() => onBuy(item.product)}>BUY NOW</button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        ))}
      </section>
    </main>
  );
}

/* â”€â”€â”€ COMMUNITY PAGE â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */
/* â”€â”€â”€ APP â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */
/* â”€â”€â”€ SOCIALS â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */
const MENU_PAGES = [
  { id: 'store', label: 'SLI-STORE' },
  { id: 'league', label: 'LAST LEAGUE RADIO' },
];

const FOOTER_PAGES = [
  { id: 'store', label: 'SLI-STORE' },
  { id: 'league', label: 'LAST LEAGUE RADIO' },
];

const SOCIALS = [
  {
    label: 'WHATSAPP', span: 'WHATSAPP',
    href: 'https://whatsapp.com/channel/0029Vb8ISZRIyPtMl50rfi1i',
    icon: <path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 2a8 8 0 1 1-4.2 14.8l-.4-.2-2.6.7.7-2.5-.2-.4A8 8 0 0 1 12 4Zm-3.3 4.3c-.2 0-.5.1-.7.4-.2.3-.9.9-.9 2.1s.9 2.4 1 2.6c.1.2 1.7 2.7 4.2 3.7 2.1.8 2.5.7 2.9.6.6-.1 1.6-.7 1.8-1.3.2-.7.2-1.2.2-1.3-.1-.1-.3-.2-.6-.3l-1.7-.8c-.2-.1-.4-.1-.6.1l-.7.9c-.1.2-.3.2-.5.1-.2-.1-1-.4-2-1.2-.7-.7-1.2-1.5-1.4-1.7-.1-.2 0-.4.1-.5l.4-.5.3-.5v-.5l-.8-1.9c-.2-.4-.4-.4-.6-.4Z"/>,
  },
  {
    label: 'INSTAGRAM', span: '@sli_benshii',
    href: 'https://www.instagram.com/sli_benshii',
    icon: <><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.2" cy="6.8" r="1" fill="currentColor" stroke="none"/></>,
  },
  {
    label: 'X / TWITTER', span: '@slibenshiibtr',
    href: 'https://x.com/slibenshiibtr',
    icon: <path d="M3 3h4.2l4.6 6.3L17.4 3H21l-7 8.2L21.4 21H17l-5-6.9L6.2 21H2.5l7.5-8.8L3 3Z" fill="currentColor" stroke="none"/>,
  },
  {
    label: 'EMAIL', span: 'slibenshii.btr@gmail.com',
    href: 'mailto:slibenshii.btr@gmail.com',
    icon: <><rect x="2.5" y="4.5" width="19" height="15" rx="2.5"/><path d="m3 7 9 6 9-6"/></>,
  },
];

/* â”€â”€â”€ SITE FOOTER â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */
function SiteFooter({ tab, onNavigate }) {
  const pages = FOOTER_PAGES;
  return (
    <footer className="site-footer">
      <div className="footer-socials">
        {SOCIALS.map(s => (
          <a key={s.label} href={s.href} target="_blank" rel="noreferrer" title={s.label}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">{s.icon}</svg>
            <span>{s.span}</span>
          </a>
        ))}
      </div>
      <div className="footer-nav">
        {pages.map(p => (
          <button key={p.id} className={tab === p.id ? 'active' : ''} onClick={() => onNavigate(p.id)}>
            {p.label}
          </button>
        ))}
        <a className="footer-admin-link" href={`${API_ORIGIN}/admin.html`}>ADMIN</a>
      </div>
      <strong>SLI-BENSHII &copy; {new Date().getFullYear()}</strong>
    </footer>
  );
}

/* â”€â”€â”€ APP â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */
function ReopeningNotificationForm({ emailNotificationsEnabled }) {
  const [email, setEmail] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);

  async function subscribe(e) {
    e.preventDefault();
    setBusy(true);
    setStatus('');
    try {
      const response = await fetch(`${API}/notifications/subscribe`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Could not save your email.');
      setEmail('');
      setStatus(data.message);
    } catch (error) {
      setStatus(error.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="reopening-form" onSubmit={subscribe}>
      <label htmlFor="reopening-email">Get one email when the site is back</label>
      <div className="reopening-form-row">
        <input
          id="reopening-email"
          type="email"
          autoComplete="email"
          placeholder="Your email"
          value={email}
          onChange={e => setEmail(e.target.value)}
          required
        />
        <button type="submit" disabled={busy}>{busy ? 'SAVING...' : 'NOTIFY ME'}</button>
      </div>
      <span className="reopening-form-note">Your address is used only for this reopening alert.</span>
      {!emailNotificationsEnabled && <span className="reopening-form-note">Email delivery is not configured yet. The store admin must finish email setup before alerts can be sent.</span>}
      {status && <span className="reopening-form-status" role="status">{status}</span>}
    </form>
  );
}

function ReopeningCountdown({ reopeningAt }) {
  const target = new Date(reopeningAt).getTime();
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!Number.isFinite(target)) return undefined;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [target]);

  if (!Number.isFinite(target)) return null;
  const remaining = Math.max(0, target - now);
  const units = [
    ['DAYS', Math.floor(remaining / 86400000)],
    ['HOURS', Math.floor((remaining / 3600000) % 24)],
    ['MINUTES', Math.floor((remaining / 60000) % 60)],
    ['SECONDS', Math.floor((remaining / 1000) % 60)],
  ];

  return (
    <div className="reopening-countdown" aria-label="Estimated time until reopening">
      {units.map(([label, value]) => (
        <div className="reopening-countdown-unit" key={label}>
          <strong>{String(value).padStart(2, '0')}</strong>
          <span>{label}</span>
        </div>
      ))}
    </div>
  );
}

export default function App() {
  const [products, setProducts] = useState([]);
  const [cart, setCart] = useState(readSavedCart);
  const [cartOpen, setCartOpen] = useState(false);
  const [route, setRoute] = useState(routeFromLocation);
  const [productsLoaded, setProductsLoaded] = useState(false);
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [intro, setIntro] = useState(true);
  const [tab, setTab] = useState('store');
  const [dark, setDark] = useState(true);
  const [menuOpen, setMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [settings, setSettings] = useState({
    siteOffline: false,
    storeOffline: false,
    leagueOffline: false,
    reopeningAt: '',
    emailNotificationsEnabled: false,
    reopeningSubscriptionEnabled: false,
  });
  const navRef = useRef(null);

  useEffect(() => {
    const handlePopState = () => {
      const nextRoute = routeFromLocation();
      setRoute(nextRoute);
      if (nextRoute.kind === 'section') setTab(nextRoute.section);
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  useEffect(() => {
    const onScroll = () => {
      const y = window.scrollY;
      setScrolled(y > 40);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // Keep the background mark clear of the sticky navigation.
  useEffect(() => {
    const el = navRef.current;
    if (!el) return;
    const setVar = () => document.documentElement.style.setProperty('--nav-h', `${el.offsetHeight}px`);
    setVar();
    const ro = new ResizeObserver(setVar);
    ro.observe(el);
    window.addEventListener('resize', setVar);
    return () => { ro.disconnect(); window.removeEventListener('resize', setVar); };
  }, []);

  useEffect(() => {
    let active = true;
    const refreshProducts = async () => {
      try {
        const response = await fetch(`${API}/products`, { cache: 'no-store' });
        if (response.ok && active) {
          const data = await response.json();
          if (Array.isArray(data)) setProducts(data);
        }
      } catch (_) {}
      finally { if (active) setProductsLoaded(true); }
    };
    const refreshSettings = async () => {
      try {
        const response = await fetch(`${API}/settings`, { cache: 'no-store' });
        if (response.ok && active) {
          const data = await response.json();
          if (data) setSettings(data);
        }
      } catch (_) {}
      finally { if (active) setSettingsLoaded(true); }
    };
    const refreshAll = () => { refreshProducts(); refreshSettings(); };
    refreshAll();
    const timer = window.setInterval(refreshAll, 4000);
    const onVisibility = () => { if (!document.hidden) refreshAll(); };
    window.addEventListener('focus', refreshAll);
    document.addEventListener('visibilitychange', onVisibility);
    let channel;
    try {
      channel = new BroadcastChannel(CATALOG_CHANNEL);
      channel.onmessage = refreshAll;
    } catch (_) {}
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener('focus', refreshAll);
      document.removeEventListener('visibilitychange', onVisibility);
      if (channel) channel.close();
    };
  }, []);

  useEffect(() => {
    try { window.localStorage.setItem('sli-benshi-cart', JSON.stringify(cart)); } catch {}
  }, [cart]);

  useEffect(() => {
    if (!menuOpen) return undefined;
    const onKeyDown = event => {
      if (event.key === 'Escape') setMenuOpen(false);
    };
    const onPointerDown = event => {
      if (!navRef.current?.contains(event.target)) setMenuOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [menuOpen]);

  const total = calculateCartSubtotal(cart);
  const cartCount = cart.reduce((s, i) => s + i.qty, 0);

  function addToCart(p, size = '', quantity = 1) {
    setCart(c => c.find(x => x.id === p.id && x.size === size) ? c.map(x => x.id === p.id && x.size === size ? { ...x, qty: x.qty + quantity } : x) : [...c, { ...p, size, qty: quantity }]);
    setCartOpen(true);
  }

  function buyNow(p, size = '', quantity = 1) {
    setCart([{ ...p, size, qty: quantity }]);
    setCartOpen(false);
    setRoute({ kind: 'checkout' });
    window.history.pushState({}, '', '/checkout');
    window.scrollTo({ top: 0 });
  }

  function setCartSize(id, previousSize, nextSize) {
    setCart(current => {
      const next = current.map(item => item.id === id && (item.size || '') === previousSize ? { ...item, size: nextSize } : item);
      const merged = [];
      next.forEach(item => { const found = merged.find(entry => entry.id === item.id && (entry.size || '') === (item.size || '')); if (found) found.qty += item.qty; else merged.push(item); });
      return merged;
    });
  }

  function removeCartItem(id, size) {
    setCart(current => current.filter(item => item.id !== id || (item.size || '') !== size));
  }

  function orderCart() {
    setCartOpen(false);
    setRoute({ kind: 'checkout' });
    window.history.pushState({}, '', '/checkout');
    window.scrollTo({ top: 0 });
  }

  function navigate(t) {
    setTab(t);
    setRoute({ kind: 'section', section: t });
    window.history.pushState({}, '', t === 'store' ? '/' : `/#${t}`);
    setMenuOpen(false);
    window.scrollTo({ top: 0 });
  }

  function openProduct(product) {
    setRoute({ kind: 'product', productId: String(product.id) });
    window.history.pushState({}, '', `/product/${encodeURIComponent(product.id)}`);
    window.scrollTo({ top: 0 });
  }

  function viewCartProduct(product) {
    setCartOpen(false);
    openProduct(product);
  }

  if (!settingsLoaded) {
    return (
      <div className="app dark">
        <main className="offline-screen">
          <div className="offline-card offline-loading">
            <p>CHECKING STORE STATUS...</p>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className={`app ${dark ? 'dark' : 'light'}${route.kind === 'product' ? ' product-route' : ''}${settings.siteOffline ? ' site-offline' : ''}`}>
      {!settings.siteOffline && <video
          className={`site-background-video is-visible${scrolled ? ' is-blurred' : ''}`}
          key={dark ? 'dark-background' : 'light-background'}
          src={dark ? darkBackgroundUrl : lightBackgroundUrl}
          autoPlay
          muted
          loop
          playsInline
          preload="metadata"
          aria-hidden="true"
          tabIndex={-1}
        />}
      {!settings.siteOffline && intro && <Intro onDone={() => setIntro(false)} />}

      {/* NAV */}
      {!settings.siteOffline && <header ref={navRef} className={`nav${scrolled ? ' is-scrolled' : ''}`}>
        <button className="brand" onClick={() => navigate('store')} aria-label="SLI-BENSHII home">
          <img src={logoUrl} alt="SLI-BENSHII" className="brand-logo" />
        </button>

        <div className={`nav-menu${menuOpen ? ' is-open' : ''}`}>
          <button
            className={`menu-toggle${menuOpen ? ' open' : ''}`}
            type="button"
            aria-label={menuOpen ? 'Close site navigation' : 'Open site navigation'}
            aria-expanded={menuOpen}
            aria-controls="site-navigation"
            onClick={() => setMenuOpen(open => !open)}
          >
            <span /><span /><span />
          </button>
          <nav id="site-navigation" className="nav-desktop" aria-label="Main">
            {MENU_PAGES.map(p => (
              <button key={p.id} className={tab === p.id ? 'active' : ''} onClick={() => navigate(p.id)}>
                {p.label}
              </button>
            ))}
          </nav>
        </div>

        <div className="nav-actions">
          <button className="theme" onClick={() => setDark(d => !d)} aria-label="Toggle theme">{dark ? (<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v3M12 18.5v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2.5 12h3M18.5 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/></svg>) : (<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" stroke="none"><path d="M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5z"/></svg>)}</button>
          <button className="cart-button" onClick={() => setCartOpen(true)}>
            <b>{cartCount}</b>
          </button>
        </div>
      </header>}

      {/* STORE */}
      {route.kind === 'section' && tab === 'store' && !settings.siteOffline && (
        <main>
          <div className="hero-shell" aria-hidden="true" />
          <section className="section" id="store-grid">
            {settings.storeOffline ? (
              <>
                <div className="section-head">
                  <h2>SLI-STORE</h2>
                </div>
                <div className="empty-state">
                  <strong>STORE IS OFFLINE</strong>
                  <span>The SLI-Store is temporarily paused.<br />New drops are coming - check back soon.</span>
                </div>
              </>
            ) : (
              <>
                <div className="section-head">
                  <h2>SLI-STORE</h2>
                  <span>{products.length} items</span>
                </div>
                {products.length
                  ? <div className="product-grid">{products.map(p => <ProductCard key={p.id} product={p} onAdd={addToCart} onOpen={openProduct} />)}</div>
                  : (
                    <div className="empty-state">
                      <strong>NO ITEMS PUBLISHED YET</strong>
                      <span>Store products will appear here after an admin upload.</span>
                    </div>
                  )}
              </>
            )}
          </section>
        </main>
      )}

      {/* LEAGUE */}
      {route.kind === 'section' && tab === 'league' && !settings.siteOffline && <LeaguePage onAdd={addToCart} onBuy={buyNow} offline={settings.leagueOffline} />}

      {route.kind === 'product' && !settings.siteOffline && (() => {
        const product = products.find(item => String(item.id) === route.productId);
        if (!productsLoaded) return <main className="empty-state product-route-empty"><strong>LOADING ITEM</strong></main>;
        if (!product) return <main className="empty-state product-route-empty"><strong>PRODUCT NOT FOUND</strong><button type="button" onClick={() => navigate('store')}>BACK TO STORE</button></main>;
        return <ProductDetails product={product} onAdd={addToCart} onBuy={buyNow} onBack={() => navigate('store')} />;
      })()}


      {route.kind === 'checkout' && !settings.siteOffline && <CheckoutPage items={cart} total={calculateCartSubtotal(cart)} onBack={() => navigate('store')} onOrderPlaced={() => setCart([])} />}

      {/* OFFLINE - WHOLE SITE */}
      {settings.siteOffline && (
        <main className="offline-screen">
          <div className="offline-video-frame" aria-hidden="true">
            <video
              key={dark ? 'dark-offline-background' : 'light-offline-background'}
              src={dark ? darkBackgroundUrl : lightBackgroundUrl}
              autoPlay
              muted
              loop
              playsInline
              preload="metadata"
            />
          </div>
          <div className="offline-card">
            <p className="offline-message">The store will reopen for the next drop.</p>
            <ReopeningCountdown reopeningAt={settings.reopeningAt} />
            {settings.reopeningAt && !Number.isNaN(new Date(settings.reopeningAt).getTime()) && (
              <p className="reopening-estimate">
                Estimated reopening <strong>{new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(settings.reopeningAt))}</strong>
              </p>
            )}
            {settings.reopeningSubscriptionEnabled ? (
              <ReopeningNotificationForm emailNotificationsEnabled={settings.emailNotificationsEnabled} />
            ) : (
              <p className="notification-unavailable">Email sign-ups are temporarily unavailable. Please check back soon.</p>
            )}
          </div>
        </main>
      )}

      {/* FOOTER */}
      {!settings.siteOffline && <SiteFooter tab={tab} onNavigate={navigate} />}

      {/* CART */}
      {cartOpen && !settings.siteOffline && <Cart items={cart} total={total} onClose={() => setCartOpen(false)} onCheckout={orderCart} onSetSize={setCartSize} onViewProduct={viewCartProduct} onRemoveItem={removeCartItem} />}

    </div>
  );
}

createRoot(document.getElementById('root')).render(<App />);
