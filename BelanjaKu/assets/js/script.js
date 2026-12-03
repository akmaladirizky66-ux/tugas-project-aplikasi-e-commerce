'use strict';

const CART_KEY = 'belanjaku-cart';
const API_BASE_URL = (document.body.dataset.apiBase || 'http://localhost:3000/api').replace(/\/+$/, '');
const productsByName = new Map();
const productsById = new Map();
let backendReady = false;
let shippingFee = 12000;

const PRODUCT_PRICES = new Map([
  ['baby fabric shoes', 179000],
  ["men's hoodies t-shirt", 199000],
  ["men's hoodie t-shirt", 199000],
  ["girls t-shirt", 99000],
  ['woolen hat for men', 89000],
  ['relaxed short full sleeve t-shirt', 149000],
  ['girls pnk embro design top', 179000],
  ['black floral wrap midi skirt', 229000],
  ['pure garment dyed cotton shirt', 199000],
  ['men yarn fleece full-zip jacket', 349000],
  ['mens winter leathers jackets', 599000],
  ['better basics french terry sweatshorts', 129000],
  ['air trekking shoes - white', 399000],
  ['boot with suede detail', 429000],
  ["men's leather formal wear shoes", 499000],
  ["casual men's brown shoes", 349000],
  ['pocket watch leather pouch', 299000],
  ['silver deer heart necklace', 249000],
  ['titan 100 ml womens perfume', 199000],
  ["men's leather reversible belt", 129000],
  ['platinum zircon classic ring', 299000],
  ['smart watche vital plus', 599000],
  ['shampoo conditioner packs', 89000],
  ['rose gold peacock earrings', 179000],
  ['shampoo, conditioner & facewash packs', 109000],
  ['rose gold diamonds earring', 349000],
  ['womens party wear shoes', 379000],
  ['trekking & running shoes - black', 429000]
]);

const formatPrice = (value) => new Intl.NumberFormat('id-ID', {
  style: 'currency',
  currency: 'IDR',
  maximumFractionDigits: 0
}).format(value);

const normalizeProductName = (name) => String(name || '').trim().toLowerCase().replace(/\s+/g, ' ');

const setBackendStatus = (message) => {
  const status = document.querySelector('[data-api-status]');
  if (status) status.textContent = message;
};

const setCheckoutMessage = (message, state = 'error') => {
  const orderMessage = document.querySelector('#checkout-message');
  if (orderMessage) {
    orderMessage.textContent = message;
    orderMessage.dataset.state = state;
  }
};

const setCheckoutButtonState = () => {
  const submitButton = document.querySelector('#checkout-form button[type="submit"]');
  if (!submitButton) return;

  const cart = getCart();
  submitButton.disabled = !backendReady || !cart.length || cart.some((item) => {
    const product = productsById.get(item.productId);
    return !product || item.quantity > product.stock || item.quantity > 100;
  });
};

const getCartIssue = (cart) => {
  if (cart.some((item) => !productsById.has(item.productId))) {
    return 'Some items are no longer available. Remove them before placing your order.';
  }

  const unavailableItem = cart.find((item) => {
    const product = productsById.get(item.productId);
    return item.quantity > product.stock || item.quantity > 100;
  });
  if (unavailableItem) {
    const product = productsById.get(unavailableItem.productId);
    return `Not enough stock for ${product.name}. Remove it or try again later.`;
  }

  return '';
};

const applyBackendProducts = () => {
  document.querySelectorAll('.showcase').forEach((card) => {
    const title = card.querySelector('.showcase-title')?.textContent;
    const product = productsByName.get(normalizeProductName(title));
    if (!product) return;

    card.dataset.productId = product.id;
    const priceElement = card.querySelector('.price');
    if (priceElement) priceElement.textContent = formatPrice(product.price);

    const originalPriceElement = card.querySelector('del');
    if (originalPriceElement) {
      originalPriceElement.textContent = formatPrice(Math.ceil(product.price * 1.15 / 1000) * 1000);
    }
  });

  document.querySelectorAll('.add-cart-btn').forEach((button) => {
    const card = button.closest('.showcase');
    const product = card ? productsById.get(card.dataset.productId) : null;
    button.disabled = !product || product.stock < 1;
    button.title = product ? (product.stock < 1 ? 'Out of stock' : '') : 'Product is not available in the backend catalog';
  });
};

const reconcileCartWithCatalog = () => {
  const cart = getCart().map((item) => {
    if (!item || typeof item !== 'object') return null;
    const product = productsById.get(item.productId) || productsByName.get(normalizeProductName(item.name));
    const quantity = Number.parseInt(item.quantity, 10);

    if (!product) {
      return { ...item, productId: null, quantity: Number.isSafeInteger(quantity) && quantity > 0 ? quantity : 1 };
    }

    return {
      productId: product.id,
      name: product.name,
      price: product.price,
      quantity: Number.isSafeInteger(quantity) && quantity > 0 ? quantity : 1
    };
  }).filter(Boolean);

  saveCart(cart);
  return cart;
};

const loadBackendCatalog = async () => {
  try {
    const [productsResponse, configResponse] = await Promise.all([
      fetch(`${API_BASE_URL}/products?limit=50`),
      fetch(`${API_BASE_URL}/checkout/config`)
    ]);
    const [productsPayload, configPayload] = await Promise.all([
      productsResponse.json(),
      configResponse.json()
    ]);

    if (!productsResponse.ok) throw new Error(productsPayload.error || 'Could not load products.');
    if (!configResponse.ok) throw new Error(configPayload.error || 'Could not load checkout settings.');
    if (!Array.isArray(productsPayload.data)) throw new Error('The product API returned an invalid response.');
    if (!Number.isSafeInteger(configPayload.shippingFee) || configPayload.shippingFee < 0) {
      throw new Error('The checkout API returned an invalid shipping fee.');
    }

    productsByName.clear();
    productsById.clear();
    productsPayload.data.forEach((product) => {
      productsByName.set(normalizeProductName(product.name), product);
      productsById.set(product.id, product);
    });

    shippingFee = configPayload.shippingFee;
    backendReady = true;
    applyBackendProducts();
    const cart = reconcileCartWithCatalog();
    updateCartCounters();
    setCheckoutButtonState();
    setBackendStatus('');

    if (document.body.dataset.page === 'checkout') {
      renderCheckoutPage();
      const cartIssue = getCartIssue(cart);
      setCheckoutMessage(cartIssue, cartIssue ? 'error' : 'info');
    }
  } catch (error) {
    backendReady = false;
    console.error('Could not connect to the BelanjaKu backend:', error);
    setBackendStatus('Backend is not connected. Start the API server to load products and place orders.');
    document.querySelectorAll('.add-cart-btn').forEach((button) => {
      button.disabled = true;
      button.title = 'Start the backend API before adding products to the cart';
    });
    setCheckoutButtonState();
    if (document.body.dataset.page === 'checkout') {
      setCheckoutMessage('Backend is not connected. Your cart is saved; start the API server to place this order.');
    }
  }
};

const updateDisplayedCurrency = function () {
  document.querySelectorAll('.showcase').forEach((product) => {
    const title = product.querySelector('.showcase-title')?.textContent?.trim().toLowerCase().replace(/\s+/g, ' ');
    const category = product.querySelector('.showcase-category')?.textContent?.trim().toLowerCase() || '';
    const priceElement = product.querySelector('.price');
    if (!priceElement) return;

    const price = PRODUCT_PRICES.get(title) || getCategoryPrice(title || '', category);
    priceElement.textContent = formatPrice(price);

    const originalPriceElement = product.querySelector('del');
    if (originalPriceElement) {
      originalPriceElement.textContent = formatPrice(Math.ceil(price * 1.15 / 1000) * 1000);
    }
  });
};

const getCategoryPrice = function (title, category) {
  const product = `${title} ${category}`;

  if (/smart watch|smartwatche/.test(product)) return 599000;
  if (/jacket|coat/.test(product)) return /leather/.test(product) ? 599000 : 349000;
  if (/shoe|shoes|boot/.test(product)) return /leather/.test(product) ? 499000 : 399000;
  if (/jewel|earring|necklace|ring/.test(product)) return 249000;
  if (/watch/.test(product)) return 299000;
  if (/perfume/.test(product)) return 199000;
  if (/shampoo|cosmetic/.test(product)) return 89000;
  if (/shirt|t-shirt|top|short|skirt|clothes/.test(product)) return 149000;
  if (/belt|accessor/.test(product)) return 129000;
  if (/leather/.test(product)) return 299000;

  return 149000;
};

const getCart = function () {
  try {
    const storedCart = JSON.parse(localStorage.getItem(CART_KEY));
    return Array.isArray(storedCart)
      ? storedCart.filter((item) => item && typeof item === 'object' && !Array.isArray(item))
      : [];
  } catch (error) {
    return [];
  }
};

const saveCart = function (cart) {
  localStorage.setItem(CART_KEY, JSON.stringify(cart));
};

const updateCartCounters = function () {
  const cart = getCart();
  const totalItems = cart.reduce((total, item) => total + Number(item.quantity || 1), 0);

  document.querySelectorAll('.count').forEach((counter) => {
    counter.textContent = totalItems;
  });
};

const addItemToCart = function (product) {
  const cart = getCart();
  const existingItem = cart.find((item) => item.productId === product.id);

  if (existingItem) {
    existingItem.quantity += 1;
  } else {
    cart.push({
      productId: product.id,
      name: product.name,
      price: Number(product.price),
      quantity: 1
    });
  }

  saveCart(cart);
  updateCartCounters();

  const toast = document.querySelector('[data-toast]');
  if (toast) {
    const toastTitle = toast.querySelector('.toast-title');
    if (toastTitle) {
      toastTitle.textContent = product.name;
    }

    const toastMessage = toast.querySelector('.toast-message');
    if (toastMessage) {
      toastMessage.textContent = 'Added to your cart';
    }

    toast.classList.remove('closed');
  }
};

const renderCheckoutPage = function () {
  const cart = getCart();
  const checkoutItems = document.querySelector('#checkout-items');
  const subtotalElement = document.querySelector('#checkout-subtotal');
  const shippingElement = document.querySelector('#checkout-shipping');
  const totalElement = document.querySelector('#checkout-total');

  if (!checkoutItems || !subtotalElement || !shippingElement || !totalElement) {
    return;
  }

  if (!cart.length) {
    checkoutItems.replaceChildren();
    const emptyMessage = document.createElement('li');
    emptyMessage.className = 'checkout-empty';
    emptyMessage.textContent = 'Your cart is empty.';
    checkoutItems.append(emptyMessage);
    subtotalElement.textContent = formatPrice(0);
    shippingElement.textContent = formatPrice(0);
    totalElement.textContent = formatPrice(0);
    setCheckoutButtonState();
    return;
  }

  let subtotal = 0;
  checkoutItems.replaceChildren();
  cart.forEach((item, index) => {
    const itemTotal = item.price * item.quantity;
    subtotal += itemTotal;
    const product = productsById.get(item.productId);
    const listItem = document.createElement('li');
    listItem.className = 'checkout-item';
    const detail = document.createElement('div');
    const name = document.createElement('span');
    name.className = 'checkout-name';
    name.textContent = item.name || 'Unavailable product';
    const meta = document.createElement('span');
    meta.className = 'checkout-meta';
    meta.textContent = !product
      ? 'Product is unavailable'
      : item.quantity > product.stock
        ? `Only ${product.stock} in stock`
        : `Qty: ${item.quantity}`;
    const total = document.createElement('strong');
    total.textContent = formatPrice(itemTotal);
    const removeButton = document.createElement('button');
    removeButton.type = 'button';
    removeButton.className = 'checkout-remove';
    removeButton.textContent = 'Remove';
    removeButton.setAttribute('aria-label', `Remove ${item.name || 'unavailable product'}`);
    removeButton.addEventListener('click', () => {
      const currentCart = getCart();
      currentCart.splice(index, 1);
      saveCart(currentCart);
      updateCartCounters();
      renderCheckoutPage();
      const cartIssue = backendReady ? getCartIssue(currentCart) : '';
      setCheckoutMessage(cartIssue, cartIssue ? 'error' : 'info');
    });
    detail.append(name, meta);
    listItem.append(detail, total, removeButton);
    checkoutItems.append(listItem);
  });

  const shipping = subtotal > 0 ? shippingFee : 0;
  const total = subtotal + shipping;

  subtotalElement.textContent = formatPrice(subtotal);
  shippingElement.textContent = formatPrice(shipping);
  totalElement.textContent = formatPrice(total);
  setCheckoutButtonState();
};

const setupCheckoutForm = function () {
  const form = document.querySelector('#checkout-form');
  if (!form) return;

  form.addEventListener('submit', async function (event) {
    event.preventDefault();

    if (!backendReady) {
      setCheckoutMessage('Backend is not connected. Start the API server and try again.');
      return;
    }

    const cart = reconcileCartWithCatalog();
    const cartIssue = backendReady ? getCartIssue(cart) : 'Backend is not connected.';
    if (!cart.length || cartIssue) {
      setCheckoutMessage(cartIssue || 'Your cart is empty.');
      setCheckoutButtonState();
      return;
    }

    const submitButton = form.querySelector('button[type="submit"]');
    submitButton.disabled = true;
    setCheckoutMessage('Submitting your order...', 'info');

    try {
      const formData = new FormData(form);
      const response = await fetch(`${API_BASE_URL}/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customer: {
            name: formData.get('customer-name'),
            email: formData.get('email'),
            address: formData.get('address'),
            city: formData.get('city'),
            postalCode: formData.get('postal-code'),
            paymentMethod: formData.get('payment')
          },
          items: cart.map((item) => ({ productId: item.productId, quantity: item.quantity }))
        })
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'The order could not be submitted.');

      localStorage.removeItem(CART_KEY);
      updateCartCounters();
      renderCheckoutPage();
      setCheckoutMessage(`Order received. Reference: ${payload.data.id}. Total: ${formatPrice(payload.data.total)}.`, 'success');
      form.reset();
    } catch (error) {
      console.error('Could not submit the order:', error);
      setCheckoutMessage(error.message || 'The order could not be submitted. Your cart is saved.');
    } finally {
      setCheckoutButtonState();
    }
  });
};

const setupAddToCartButtons = function () {
  document.querySelectorAll('.add-cart-btn').forEach((button) => {
    button.addEventListener('click', function () {
      const productCard = this.closest('.showcase');
      const product = productCard ? productsById.get(productCard.dataset.productId) : null;
      if (!backendReady || !product) {
        setBackendStatus('This product is unavailable until the backend API is connected.');
        return;
      }
      addItemToCart(product);
    });
  });
};

const setupProductImageToggle = function () {
  document.querySelectorAll('.showcase').forEach((card) => {
    const actionButtons = card.querySelectorAll('.btn-action');
    const firstButton = actionButtons[0];
    const hoverImage = card.querySelector('.product-img.hover');

    if (!firstButton || !hoverImage) return;

    firstButton.addEventListener('click', function () {
      card.classList.toggle('image-swapped');
    });
  });
};

const setupModal = function () {
  const modal = document.querySelector('[data-modal]');
  const modalCloseBtn = document.querySelector('[data-modal-close]');
  const modalCloseOverlay = document.querySelector('[data-modal-overlay]');

  if (!modal || !modalCloseBtn || !modalCloseOverlay) return;

  const modalCloseFunc = function () { modal.classList.add('closed'); };

  modalCloseOverlay.addEventListener('click', modalCloseFunc);
  modalCloseBtn.addEventListener('click', modalCloseFunc);
};

const setupToast = function () {
  const notificationToast = document.querySelector('[data-toast]');
  const toastCloseBtn = document.querySelector('[data-toast-close]');

  if (!notificationToast || !toastCloseBtn) return;

  toastCloseBtn.addEventListener('click', function () {
    notificationToast.classList.add('closed');
  });
};

const setupMobileMenu = function () {
  const mobileMenuOpenBtn = document.querySelectorAll('[data-mobile-menu-open-btn]');
  const mobileMenu = document.querySelectorAll('[data-mobile-menu]');
  const mobileMenuCloseBtn = document.querySelectorAll('[data-mobile-menu-close-btn]');
  const overlay = document.querySelector('[data-overlay]');

  if (!mobileMenuOpenBtn.length || !mobileMenu.length || !mobileMenuCloseBtn.length) return;

  for (let i = 0; i < mobileMenuOpenBtn.length; i++) {
    const mobileMenuCloseFunc = function () {
      mobileMenu[i].classList.remove('active');
      if (overlay) overlay.classList.remove('active');
    };

    mobileMenuOpenBtn[i].addEventListener('click', function () {
      mobileMenu[i].classList.add('active');
      if (overlay) overlay.classList.add('active');
    });

    mobileMenuCloseBtn[i].addEventListener('click', mobileMenuCloseFunc);
    if (overlay) overlay.addEventListener('click', mobileMenuCloseFunc);
  }
};

const setupAccordion = function () {
  const accordionBtn = document.querySelectorAll('[data-accordion-btn]');
  const accordion = document.querySelectorAll('[data-accordion]');

  if (!accordionBtn.length || !accordion.length) return;

  for (let i = 0; i < accordionBtn.length; i++) {
    accordionBtn[i].addEventListener('click', function () {
      const clickedBtn = this.nextElementSibling.classList.contains('active');

      for (let i = 0; i < accordion.length; i++) {
        if (clickedBtn) break;

        if (accordion[i].classList.contains('active')) {
          accordion[i].classList.remove('active');
          accordionBtn[i].classList.remove('active');
        }
      }

      this.nextElementSibling.classList.toggle('active');
      this.classList.toggle('active');
    });
  }
};

const init = function () {
  setupModal();
  setupToast();
  setupMobileMenu();
  setupAccordion();
  setupAddToCartButtons();
  setupProductImageToggle();
  updateDisplayedCurrency();
  updateCartCounters();

  if (document.body.dataset.page === 'checkout') {
    renderCheckoutPage();
    setupCheckoutForm();
  }

  loadBackendCatalog();
};

init();