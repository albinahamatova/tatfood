/* Обычный скрипт без модулей и fetch: работает при открытии index.html. */
(function () {
  'use strict';
  const menu = window.TATFOOD_MENU;
  const byId = new Map(menu.map(item => [item.id, item]));
  const STORAGE_KEY = 'tatfood-cart-v1';
  // Имя получателя без @ и квадратных скобок. Сайт сам не отправляет сообщения.
  const TELEGRAM_USERNAME = 'albi_hamatova';
  const money = value => new Intl.NumberFormat('ru-RU').format(value) + ' ₽';
  const escape = value => String(value).replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const categories = [
    {id:'shawarma',name:'Шаурма',caption:'ХРУСТЯЩИЙ ЛАВАШ / СОЧНОЕ МЯСО'},
    {id:'pizza',name:'Закрытая пицца',caption:'ГОРЯЧАЯ НАЧИНКА / РУМЯНАЯ КОРОЧКА'},
    {id:'pastry',name:'Выпечка',caption:'РОДНОЙ ВКУС / ТАТАРСКИЙ ХАРАКТЕР'},
    {id:'drinks',name:'Напитки',caption:'СОГРЕТЬСЯ ИЛИ ОСВЕЖИТЬСЯ'},
    {id:'addons',name:'Добавки',caption:'СДЕЛАЙ ПО-СВОЕМУ'}
  ];
  const suitable = (addon, product) => ['shawarma','pizza'].includes(product.category) && (addon.addonFor === 'both' || addon.addonFor === product.category);
  const newKey = () => 'line-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2,10);
  let cart = loadCart();
  cart = mergeIdentical(cart);
  let lastFocus = null;
  let toastTimer;

  /* Сохраняем только id, количество и связь с блюдом. Цены всегда берём из меню.
     Любая повреждённая строка сбрасывает всю сохранённую корзину. */
  function loadCart() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw === null) return [];
      const data = JSON.parse(raw);
      if (!Array.isArray(data) || data.length > 500) throw new Error('Некорректная корзина');
      const keys = new Set();
      const rows = data.map(row => {
        if (!row || typeof row !== 'object' || !byId.has(row.id) || !Number.isSafeInteger(row.qty) || row.qty < 1 || row.qty > 9999 || typeof row.key !== 'string' || !/^line-[a-z0-9-]+$/.test(row.key) || keys.has(row.key) || !(row.parentKey === null || typeof row.parentKey === 'string')) throw new Error('Некорректная строка');
        keys.add(row.key);
        return {key:row.key,id:row.id,qty:row.qty,parentKey:row.parentKey};
      });
      for (const row of rows) {
        const item = byId.get(row.id);
        const parent = rows.find(entry => entry.key === row.parentKey);
        if (item.isAddon ? (!parent || byId.get(parent.id).isAddon || !suitable(item,byId.get(parent.id))) : row.parentKey !== null) throw new Error('Некорректная связь');
      }
      const normalized = mergeIdentical(rows);
      if (normalized.some(row => row.qty > 9999)) throw new Error('Количество после объединения превышает предел');
      return normalized;
    } catch (error) {
      try { localStorage.removeItem(STORAGE_KEY); } catch (_) { /* Хранилище может быть запрещено браузером. */ }
      return [];
    }
  }
  function saveCart() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(cart)); }
    catch (_) { showToast('Браузер не разрешил сохранение. Корзина работает до закрытия страницы.'); }
  }
  function showToast(message) {
    const toast = document.getElementById('toast');
    toast.textContent = message;
    toast.classList.add('visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('visible'), 2800);
  }
  /* Состав определяется товаром и количеством каждой добавки на одну порцию.
     Поэтому повторный заказ того же состава увеличивает количество, а не создаёт дубль. */
  function signature(row, rows) {
    return row.id + '|' + rows.filter(child => child.parentKey === row.key)
      .map(child => child.id + ':' + child.qty / row.qty).sort().join('|');
  }
  function mergeIdentical(rows) {
    const result = [], groups = new Map();
    for (const row of rows.filter(entry => entry.parentKey === null)) {
      const children = rows.filter(entry => entry.parentKey === row.key);
      // Старые одинаковые строки добавок также объединяем перед сравнением состава.
      const addons = new Map();
      children.forEach(child => {
        const found = addons.get(child.id);
        if (found) found.qty += child.qty;
        else addons.set(child.id, {...child});
      });
      const clean = [...addons.values()];
      const key = signature(row, clean);
      const existing = groups.get(key);
      if (existing) {
        existing.qty += row.qty;
        clean.forEach(child => { result.find(entry => entry.parentKey === existing.key && entry.id === child.id).qty += child.qty; });
      } else {
        const base = {...row};
        groups.set(key,base);
        result.push(base,...clean);
      }
    }
    return result;
  }
  function renderMenu() {
    document.getElementById('menu-content').innerHTML = categories.map((category,categoryIndex) => {
      const items = menu.filter(item => item.category === category.id);
      return `<section class="menu-category" id="${category.id}" aria-labelledby="title-${category.id}"><div class="category-heading"><span class="category-index">0${categoryIndex+1}</span><h3 id="title-${category.id}">${category.name}<small>${String(items.length).padStart(2,'0')}</small></h3><span class="category-caption">${category.caption}</span></div>${category.id === 'addons' ? '<p class="addon-hint">Выбирайте добавки прямо в карточке шаурмы или пиццы — они добавятся к каждой порции.</p>' : ''}<div class="product-grid">${items.map(item => {
        const addons = menu.filter(addon => addon.isAddon && suitable(addon,item));
        return `<article class="product-card reveal ${item.isAddon ? 'addon-card' : ''}" data-product="${item.id}"><div class="product-image"><img src="${escape(item.image)}" alt="${escape(item.name)}" width="1536" height="1536" loading="${item.photoCell === 0 ? 'eager' : 'lazy'}" decoding="async" class="${Number.isInteger(item.photoCell) ? 'photo-sheet' : 'photo-single'}" style="--photo-left:${(item.photoCell % 2)*-100}%;--photo-top:${Math.floor(item.photoCell / 2)*-100}%">${item.badge ? `<span class="product-tag">${escape(item.badge)}</span>` : ''}</div><div class="product-body"><h4>${escape(item.name)}</h4><p>${escape(item.description)}</p>${addons.length ? `<fieldset class="inline-addons"><legend>Сделать ещё вкуснее</legend>${addons.map(addon => `<label class="addon-choice"><input type="checkbox" value="${addon.id}"><span>${escape(addon.name)}</span><small>${addon.price ? '+' + money(addon.price) : 'бесплатно'}</small></label>`).join('')}</fieldset>` : ''}${item.isAddon ? `<span class="addon-for">${{both:'Для шаурмы и пиццы',shawarma:'Для шаурмы',pizza:'Для закрытой пиццы'}[item.addonFor]}</span><div class="addon-reference-price">${money(item.price)}<small>Выбор в карточке блюда</small></div>` : `<div class="order-price"><strong class="price">${money(item.price)}</strong><span class="price-caption">за 1 шт.</span></div><div class="product-bottom"><div class="menu-qty"><button type="button" data-menu-step="-1" aria-label="Уменьшить количество: ${escape(item.name)}">−</button><input type="number" min="1" max="99" step="1" value="1" inputmode="numeric" aria-label="Количество: ${escape(item.name)}"><button type="button" data-menu-step="1" aria-label="Увеличить количество: ${escape(item.name)}">+</button></div><button class="add-button" data-add="${item.id}">В корзину <span aria-hidden="true">+</span></button></div><span class="in-cart-note" data-in-cart="${item.id}"></span>`}</div></article>`;
      }).join('')}</div></section>`;
    }).join('');
  }
  function cardSelection(card) {
    return [...card.querySelectorAll('.inline-addons input:checked')].map(input => byId.get(input.value));
  }
  function refreshCard(card) {
    const item = byId.get(card.dataset.product);
    if (item.isAddon) return;
    const input = card.querySelector('.menu-qty input');
    const qty = Math.min(99,Math.max(1,parseInt(input.value,10)||1));
    const addons = cardSelection(card);
    card.querySelector('.price').textContent = money((item.price + addons.reduce((sum,addon) => sum+addon.price,0))*qty);
    card.querySelector('.price-caption').textContent = 'за ' + qty + ' шт.' + (addons.length ? ' с добавками' : '');
    card.querySelector('[data-menu-step="-1"]').disabled = qty <= 1;
    card.querySelector('[data-menu-step="1"]').disabled = qty >= 99;
  }
  function rowMarkup(row) {
    const item = byId.get(row.id);
    return `<div class="cart-row" data-row="${row.key}"><div><h3 class="cart-item-name">${escape(item.name)}</h3><p class="unit-price">${money(item.price)} / шт.${item.isAddon ? ' · добавка к блюду' : ''}</p></div><strong class="line-total">${money(item.price*row.qty)}</strong><div class="cart-controls"><div class="qty-control"><button data-action="minus" data-key="${row.key}" aria-label="Уменьшить количество: ${escape(item.name)}">−</button><output aria-label="Количество">${row.qty}</output><button data-action="plus" data-key="${row.key}" aria-label="Увеличить количество: ${escape(item.name)}" ${row.qty >= 9999 ? 'disabled' : ''}>+</button></div><button class="remove-button" data-action="remove" data-key="${row.key}" aria-label="Удалить: ${escape(item.name)}">Удалить</button></div></div>`;
  }
  function renderCart() {
    const total = cart.reduce((sum,row) => sum + byId.get(row.id).price*row.qty,0);
    const count = cart.filter(row => row.parentKey === null).reduce((sum,row) => sum + row.qty,0);
    document.querySelectorAll("[data-in-cart]").forEach(node => {
      const qty = cart.filter(row => row.id === node.dataset.inCart && row.parentKey === null).reduce((sum,row) => sum+row.qty,0);
      node.textContent = qty ? "В корзине: " + qty + " шт." : "";
    });
    document.querySelectorAll('.cart-count').forEach(node => node.textContent = count);
    document.getElementById('mobile-count').textContent = count ? `${count} шт. в корзине` : 'Пока пусто';
    document.getElementById('mobile-total').textContent = money(total);
    document.getElementById('cart-total').textContent = money(total);
    document.getElementById('checkout').disabled = false;
    document.getElementById('cart-feedback').textContent = cart.length ? 'Без онлайн-оплаты. Заказ отправляется вами в Telegram.' : 'Корзина пуста. Добавьте блюда из меню, чтобы оформить заказ.';
    document.getElementById('cart-items').innerHTML = cart.length ? cart.filter(row => row.parentKey === null).map(row => `<div class="cart-group">${rowMarkup(row)}${cart.filter(addon => addon.parentKey === row.key).map(addon => `<div class="linked-addon">${rowMarkup(addon)}</div>`).join('')}</div>`).join('') : '<div class="empty-cart"><span aria-hidden="true">＋</span><strong>ЗДЕСЬ ПОКА ТИХО</strong><p>Выбери что-нибудь горячее.<br>Мы сохраним твой выбор здесь.</p><button class="button primary" data-close-cart>К меню <span aria-hidden="true"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 19 19 5M5 5h14v14"/></svg></span></button></div>';
  }
  function updateCart() { cart = mergeIdentical(cart); renderCart(); saveCart(); }
  function addProduct(id) {
    const item = byId.get(id);
    if (!item || item.isAddon) return;
    const card = document.querySelector(`[data-product="${id}"]`);
    const input = card.querySelector('.menu-qty input');
    const qty = Math.min(99,Math.max(1,parseInt(input.value,10)||1));
    input.value = qty;
    refreshCard(card);
    const base = {key:newKey(),id,qty,parentKey:null};
    const additions = cardSelection(card).map(addon => ({key:newKey(),id:addon.id,qty,parentKey:base.key}));
    const candidate = mergeIdentical([...cart,base,...additions]);
    if (candidate.some(row => row.qty > 9999)) return showToast('Максимум 9999 штук одного состава');
    cart = candidate;
    updateCart();
    showToast(item.name + ' · ' + qty + ' шт. — добавлено');
  }
  function openCart() {
    lastFocus = document.activeElement;
    document.getElementById('cart-overlay').hidden = false;
    document.getElementById('cart-panel').hidden = false;
    document.body.classList.add('locked');
    document.querySelector('[data-close-cart]').focus();
  }
  function closeCart(restoreFocus = true) {
    document.getElementById('cart-overlay').hidden = true;
    document.getElementById('cart-panel').hidden = true;
    document.body.classList.remove('locked');
    if (restoreFocus && lastFocus) lastFocus.focus();
  }
  /* Публичный хук. Его можно заменить своей функцией без изменения корзины.
     Снимок содержит строки, связь с блюдом и текущие данные из menu.js. */
  window.submitOrder = function submitOrder(cart) { return cart; };

  renderMenu();
  renderCart();
  document.querySelectorAll("[data-product]").forEach(refreshCard);
  saveCart();
  document.getElementById('year').textContent = new Date().getFullYear();
  document.addEventListener('click', event => {
    const add = event.target.closest('[data-add]');
    if (add) addProduct(add.dataset.add);
    const step = event.target.closest('[data-menu-step]');
    if (step) {
      const card = step.closest('[data-product]');
      const input = card.querySelector('.menu-qty input');
      input.value = Math.min(99,Math.max(1,(parseInt(input.value,10)||1)+Number(step.dataset.menuStep)));
      refreshCard(card);
    }
    if (event.target.closest('[data-open-cart]')) openCart();
    if (event.target.closest('[data-close-cart]') || event.target.id === 'cart-overlay') closeCart();
    const action = event.target.closest('[data-action]');
    if (action) {
      const row = cart.find(entry => entry.key === action.dataset.key);
      if (!row) return;
      const before = cart.map(entry => ({...entry}));
      const kind = action.dataset.action;
      const oldQty = row.qty;
      const newQty = oldQty + (kind === 'plus' ? 1 : kind === 'minus' ? -1 : 0);
      const children = cart.filter(child => child.parentKey === row.key);
      if (newQty > 9999 || children.some(child => child.qty % oldQty === 0 && child.qty/oldQty*newQty > 9999)) return showToast('Достигнуто максимальное количество');
      row.qty = newQty;
      // Выбранные добавки пересчитываются вместе с количеством блюда.
      if (newQty > 0) children.forEach(child => { if (child.qty % oldQty === 0) child.qty = child.qty/oldQty*newQty; });
      if (kind === 'remove' || row.qty < 1) cart = cart.filter(entry => entry.key !== row.key && entry.parentKey !== row.key);
      if (mergeIdentical(cart).some(entry => entry.qty > 9999)) {
        cart = before;
        showToast('После объединения получится больше 9999 штук. Сначала уменьшите количество.');
        return;
      }
      updateCart();
      /* Рендер заменяет кнопки; возвращаем фокус в ту же строку. */
      const next = document.querySelector(`[data-key="${row.key}"][data-action="${kind}"]:not(:disabled)`);
      (next || document.querySelector('[data-close-cart]')).focus();
    }
    const close = event.target.closest('[data-close-dialog]');
    if (close) close.closest('dialog').close();
  });
  document.getElementById('menu-content').addEventListener('input', event => {
    const card = event.target.closest('[data-product]');
    if (card) refreshCard(card);
  });
  document.getElementById('menu-content').addEventListener('change', event => {
    const card = event.target.closest('[data-product]');
    if (!card) return;
    if (event.target.matches('.menu-qty input')) event.target.value = Math.min(99,Math.max(1,parseInt(event.target.value,10)||1));
    refreshCard(card);
  });
  const orderForm = document.getElementById('order-form');
  const orderStatus = document.getElementById('order-status');
  const nameInput = document.getElementById('customer-name');
  const addressInput = document.getElementById('delivery-address');
  function orderDetails() {
    return {
      name:nameInput.value.trim(),
      fulfillment:orderForm.elements.fulfillment.value,
      address:addressInput.value.trim(),
      comment:document.getElementById('order-comment').value.trim()
    };
  }
  /* Общий текст для Telegram, предпросмотра и копирования. Все цены — из menu.js. */
  function buildOrderText() {
    const details = orderDetails();
    const lines = ['ЗАКАЗ TATFOOD', 'Учебный проект', ''];
    cart.filter(row => row.parentKey === null).forEach((row,index) => {
      const item = byId.get(row.id);
      const addons = cart.filter(child => child.parentKey === row.key);
      lines.push(`${index+1}. ${item.name} — ${row.qty} шт. × ${money(item.price)} = ${money(item.price*row.qty)}`);
      if (!addons.length) lines.push('   Добавки: без добавок');
      addons.forEach(addon => {
        const product = byId.get(addon.id);
        lines.push(`   + ${product.name} — ${addon.qty} шт. × ${money(product.price)} = ${money(product.price*addon.qty)}`);
      });
      const groupSum = item.price*row.qty + addons.reduce((sum,addon) => sum+byId.get(addon.id).price*addon.qty,0);
      lines.push(`   Сумма с добавками: ${money(groupSum)}`, '');
    });
    const total = cart.reduce((sum,row) => sum+byId.get(row.id).price*row.qty,0);
    lines.push('ИТОГО: ' + money(total), '', 'Имя: ' + (details.name || 'не указано'),
      'Способ получения: ' + (details.fulfillment === 'delivery' ? 'Доставка' : 'Самовывоз'));
    if (details.fulfillment === 'delivery') lines.push('Адрес: ' + (details.address || 'не указан'));
    else lines.push('Адрес самовывоза: Казань, ул. Татарстан, д.1');
    lines.push('Комментарий: ' + (details.comment || 'без комментария'));
    return lines.join('\n');
  }
  function updateOrderPreview() {
    const delivery = orderDetails().fulfillment === 'delivery';
    document.getElementById('address-field').hidden = !delivery;
    addressInput.required = delivery;
    addressInput.disabled = !delivery;
    const text = buildOrderText();
    document.getElementById('order-preview').value = text;
    document.getElementById('order-preview-total').textContent = money(cart.reduce((sum,row) => sum+byId.get(row.id).price*row.qty,0));
    const warning = document.getElementById('order-warning');
    warning.hidden = text.length <= 4096;
    warning.textContent = 'Длинный заказ: Telegram может ограничить длину сообщения или ссылки. Скопируйте полный текст и при необходимости отправьте его несколькими сообщениями.';
  }
  function validateOrder() {
    const details = orderDetails();
    const error = document.getElementById('order-error');
    error.hidden = true;
    document.getElementById('name-error').hidden = !!details.name;
    document.getElementById('address-error').hidden = details.fulfillment !== 'delivery' || !!details.address;
    nameInput.setAttribute('aria-invalid',String(!details.name));
    addressInput.setAttribute('aria-invalid',String(details.fulfillment === 'delivery' && !details.address));
    if (!cart.length) {
      error.textContent = 'Корзина пуста. Добавьте хотя бы одно блюдо из меню.';
      error.hidden = false;
      return false;
    }
    if (!details.name) { nameInput.focus(); return false; }
    if (details.fulfillment === 'delivery' && !details.address) { addressInput.focus(); return false; }
    return true;
  }
  document.getElementById('checkout').addEventListener('click', async () => {
    if (!cart.length) {
      document.getElementById('cart-feedback').textContent = 'Корзина пуста. Добавьте хотя бы одно блюдо из меню.';
      showToast('Корзина пуста — сначала выберите блюда');
      return;
    }
    const button = document.getElementById('checkout');
    button.disabled = true;
    try {
      await window.submitOrder(cart.map(row => ({...row,...byId.get(row.id)})));
      closeCart(false);
      updateOrderPreview();
      document.getElementById('order-error').hidden = true;
      document.getElementById('name-error').hidden = true;
      document.getElementById('address-error').hidden = true;
      orderStatus.textContent = 'Откроется Telegram с готовым текстом. Нажмите «Отправить» в Telegram.';
      document.getElementById('checkout-dialog').showModal();
      document.body.classList.add('locked');
    } catch (_) { showToast('Не удалось открыть оформление. Корзина сохранена.'); }
    finally { button.disabled = false; }
  });
  orderForm.addEventListener('input', () => {
    updateOrderPreview();
    if (nameInput.value.trim()) { document.getElementById('name-error').hidden = true; nameInput.setAttribute('aria-invalid','false'); }
    if (addressInput.value.trim()) { document.getElementById('address-error').hidden = true; addressInput.setAttribute('aria-invalid','false'); }
    orderStatus.textContent = 'Откроется Telegram с готовым текстом. Нажмите «Отправить» в Telegram.';
  });
  orderForm.addEventListener('change', updateOrderPreview);
  orderForm.addEventListener('submit', event => {
    event.preventDefault();
    if (!validateOrder()) return;
    updateOrderPreview();
    // Открываем синхронно из клика пользователя: меньше риск блокировки новой вкладки.
    const url = 'https://t.me/' + TELEGRAM_USERNAME + '?text=' + encodeURIComponent(buildOrderText());
    window.open(url,'_blank','noopener,noreferrer');
    orderStatus.textContent = 'Нажмите "Отправить" в Telegram. Если Telegram не открылся, скопируйте заказ кнопкой рядом.';
  });
  document.getElementById('copy-order').addEventListener('click', async () => {
    if (!validateOrder()) return;
    updateOrderPreview();
    const text = buildOrderText();
    let copied = false;
    try {
      if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(text); copied = true; }
    } catch (_) { /* В браузере может быть запрещён доступ к буферу. */ }
    if (!copied) {
      const preview = document.getElementById('order-preview');
      preview.closest('details').open = true;
      preview.focus(); preview.select();
      try { copied = document.execCommand('copy'); } catch (_) { /* Оставляем текст выделенным для ручного копирования. */ }
    }
    orderStatus.textContent = copied ? 'Текст заказа скопирован. Вставьте его в Telegram и нажмите "Отправить".' : 'Автокопирование недоступно. Текст выделен ниже: скопируйте его вручную и вставьте в Telegram.';
  });
  document.querySelectorAll('dialog').forEach(dialog => {
    dialog.addEventListener('close', () => {
      document.body.classList.remove('locked');
      if (dialog.id === 'checkout-dialog' && lastFocus) lastFocus.focus();
    });
    dialog.addEventListener('click', event => {
      const rect = dialog.getBoundingClientRect();
      if (event.target === dialog && (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom)) dialog.close();
    });
  });
  document.addEventListener('keydown', event => {
    const panel = document.getElementById('cart-panel');
    if (panel.hidden || document.querySelector('dialog[open]')) return;
    if (event.key === 'Escape') closeCart();
    if (event.key === 'Tab') {
      const controls = [...panel.querySelectorAll('button:not(:disabled),a[href],select')];
      const first = controls[0], last = controls[controls.length-1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    }
  });
  /* Без IntersectionObserver всё сразу видно; при снижении движения анимация отключена. */
  if ('IntersectionObserver' in window) {
    document.documentElement.classList.add('js-reveal');
    const observer = new IntersectionObserver(entries => entries.forEach(entry => {
      if (entry.isIntersecting) { entry.target.classList.add('visible'); observer.unobserve(entry.target); }
    }), {threshold:.08});
    document.querySelectorAll('.reveal').forEach(node => observer.observe(node));
    // Текущая категория определяется по положению заголовков, в том числе после возврата наверх.
    let categoryFrame = 0;
    function updateActiveCategory() {
      let active = categories[0].id;
      document.querySelectorAll('.menu-category').forEach(section => {
        if (section.getBoundingClientRect().top <= 145) active = section.id;
      });
      document.querySelectorAll('.category-nav a').forEach(link => {
        const selected = link.hash === '#' + active;
        link.classList.toggle('active', selected);
        if (selected) link.setAttribute('aria-current','true');
        else link.removeAttribute('aria-current');
      });
      categoryFrame = 0;
    }
    window.addEventListener('scroll', () => {
      if (!categoryFrame) categoryFrame = requestAnimationFrame(updateActiveCategory);
    }, {passive:true});
    updateActiveCategory();
  }
})();
