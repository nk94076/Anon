(() => {
  const define = (name, Class) => customElements.get(name) || customElements.define(name, Class);

  const onScroll = () => document.documentElement.classList.toggle('anon-scrolled', window.scrollY > 40);
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  define('anon-rail', class extends HTMLElement {
    connectedCallback() {
      this.rail = this.querySelector('[data-rail]');
      this.pager = this.querySelector('[data-pager]');
      if (!this.rail || !this.pager) return;
      this.label = this.pager.querySelector('[data-pages]');
      this.buttons = this.pager.querySelectorAll('button');
      this.update = this.update.bind(this);
      this.buttons.forEach((button) =>
        button.addEventListener('click', () =>
          this.rail.scrollBy({ left: Number(button.dataset.step) * this.rail.clientWidth, behavior: 'smooth' })
        )
      );
      this.rail.addEventListener('scroll', this.update, { passive: true });
      this.observer = new ResizeObserver(this.update);
      this.observer.observe(this.rail);
    }

    disconnectedCallback() {
      this.observer?.disconnect();
    }

    update() {
      const { scrollWidth, clientWidth, scrollLeft } = this.rail;
      const overflow = scrollWidth - clientWidth;
      this.pager.hidden = overflow < 8;
      if (this.pager.hidden) return;
      const pages = Math.ceil((scrollWidth - 8) / clientWidth);
      const atEnd = scrollLeft >= overflow - 8;
      const page = atEnd ? pages : Math.min(pages, Math.floor((scrollLeft + 8) / clientWidth) + 1);
      this.label.textContent = `${page} / ${pages}`;
      this.buttons[0].disabled = scrollLeft < 8;
      this.buttons[1].disabled = atEnd;
    }
  });

  define('anon-strip', class extends HTMLElement {
    connectedCallback() {
      requestAnimationFrame(() => {
        const middle = this.children[3];
        if (middle) this.scrollLeft = middle.offsetLeft - this.offsetLeft - (this.clientWidth - middle.offsetWidth) / 2;
      });
    }
  });

  define('anon-quiz', class extends HTMLElement {
    connectedCallback() {
      this.panel = this.querySelector('[data-panel]');
      if (!this.panel) return;
      this.screens = [...this.querySelectorAll('[data-screen]')];
      this.steps = this.screens.filter((screen) => screen.dataset.screen === 'step');
      this.email = this.screen('email');
      this.cards = [...this.querySelectorAll('[data-result]')];
      this.picks = [];
      this.overlay = !this.hasAttribute('data-open') && !window.Shopify?.designMode;
      if (!this.overlay) this.panel.classList.add('is-inline');

      this.addEventListener('click', (event) => this.onClick(event));
      this.addEventListener('keydown', (event) => {
        if (event.key === 'Escape' && this.overlay && !this.panel.hidden) this.close();
      });
      this.email?.querySelector('form').addEventListener('submit', () => {
        const [first] = this.rank();
        const tags = this.email.querySelector('[data-tags]');
        if (first) tags.value = `newsletter, scent-quiz, match-${first}`;
        this.store(JSON.stringify(this.picks));
      });
      this.addEventListener('shopify:block:select', (event) => {
        const step = event.target.closest('[data-screen="step"]');
        if (!step) return;
        this.panel.hidden = false;
        this.show(step);
      });
      this.resume();
    }

    screen(name) {
      return this.screens.find((screen) => screen.dataset.screen === name);
    }

    store(value) {
      try {
        if (value === undefined) {
          const saved = sessionStorage.getItem(this.dataset.key);
          sessionStorage.removeItem(this.dataset.key);
          return saved;
        }
        sessionStorage.setItem(this.dataset.key, value);
      } catch {
        return null;
      }
    }

    // The email form reloads the page, so the answers are kept and the results shown afterwards.
    resume() {
      const failed = this.querySelector('[data-form-error]');
      const sent = new URLSearchParams(window.location.search).get('customer_posted') === 'true';
      if (!failed && !sent) return;
      const saved = this.store();
      if (!saved) return;
      this.picks = JSON.parse(saved);
      if (this.overlay) this.open();
      if (failed) this.show(this.email, true);
      else this.finish();
    }

    onClick({ target }) {
      const hit = (selector) => target.closest(selector);
      if (hit('[data-toggle]')) {
        this.open();
        this.restart();
      } else if (hit('[data-close]')) this.close();
      else if (hit('[data-start]')) this.restart();
      else if (hit('[data-restart]')) this.restart();
      else if (hit('[data-skip]')) this.finish();
      else if (hit('[data-back]')) this.back();
      else if (hit('[data-move]')) this.move(this.at + Number(hit('[data-move]').dataset.move), true);
      else if (hit('[data-dot]')) this.move(Number(hit('[data-dot]').dataset.dot), true);
      else if (hit('[data-answer]')) this.answer(hit('[data-answer]').dataset.answer);
    }

    open() {
      this.opener = document.activeElement;
      this.panel.hidden = false;
      if (!this.overlay) return;
      this.panel.classList.add('is-over');
      document.documentElement.classList.add('anon-locked');
    }

    close() {
      this.panel.hidden = true;
      this.panel.classList.remove('is-over');
      document.documentElement.classList.remove('anon-locked');
      if (typeof removeTrapFocus === 'function') removeTrapFocus();
      this.opener?.focus();
    }

    show(screen, focus) {
      if (!screen) return;
      this.screens.forEach((item) => (item.hidden = item !== screen));
      this.current = screen;
      this.panel.scrollTop = 0;
      if (!focus) return;
      if (this.overlay && typeof trapFocus === 'function') trapFocus(this.panel, screen.querySelector('[tabindex="-1"]'));
      else screen.querySelector('[tabindex="-1"]')?.focus({ preventScroll: true });
      if (!this.overlay && this.getBoundingClientRect().top < 0) this.scrollIntoView();
    }

    restart() {
      this.picks = [];
      this.show(this.steps[0], true);
    }

    answer(handles) {
      this.picks.push(handles.split(',').filter(Boolean));
      const next = this.steps[this.picks.length];
      if (next) this.show(next, true);
      else if (this.email) this.show(this.email, true);
      else this.finish();
    }

    back() {
      if (!this.picks.length) {
        if (this.overlay) this.close();
        else this.show(this.screen('intro') || this.steps[0], true);
        return;
      }
      this.picks.pop();
      this.show(this.steps[this.picks.length], true);
    }

    // Every pick is one point. Products listed first get a little more, which settles ties.
    rank() {
      const score = {};
      this.picks.forEach((products) =>
        products.forEach((handle, index) => (score[handle] = (score[handle] || 0) + 1 + 0.1 / (index + 1)))
      );
      return Object.keys(score)
        .filter((handle) => this.cards.some((card) => card.dataset.result === handle))
        .sort((a, b) => score[b] - score[a])
        .slice(0, Number(this.dataset.limit) || 5);
    }

    finish() {
      this.matches = this.rank().map((handle) => this.cards.find((card) => card.dataset.result === handle));
      this.querySelector('[data-none]').hidden = this.matches.length > 0;
      this.querySelector('[data-more]').hidden = this.matches.length < 2;
      this.querySelector('[data-dots]').innerHTML = this.matches
        .map((_, index) => `<button type="button" data-dot="${index}" aria-label="Match ${index + 1}"></button>`)
        .join('');
      this.move(0);
      this.show(this.screen('results'), true);
    }

    move(index, focus) {
      const total = this.matches.length;
      if (!total) return;
      this.at = (index + total) % total;
      this.cards.forEach((card) => (card.hidden = card !== this.matches[this.at]));
      this.querySelectorAll('[data-dot]').forEach((dot, n) =>
        n === this.at ? dot.setAttribute('aria-current', 'true') : dot.removeAttribute('aria-current')
      );
      if (focus) this.matches[this.at].querySelector('h3').focus({ preventScroll: true });
    }
  });

  define('anon-bundle', class extends HTMLElement {
    connectedCallback() {
      this.items = [];
      this.slots = this.querySelector('[data-slots]');
      this.submit = this.querySelector('[data-submit]');
      this.message = this.querySelector('[data-message]');
      this.tiers = [...this.querySelectorAll('[data-tier]')];
      this.tier = this.tiers[0];
      this.addEventListener('click', ({ target }) => {
        const tier = target.closest('[data-tier]');
        const add = target.closest('[data-add]');
        const remove = target.closest('[data-remove]');
        if (tier) this.tier = tier;
        else if (add && this.items.length < this.size) this.items.push(add);
        else if (remove) this.items.splice(Number(remove.dataset.remove), 1);
        else if (target.closest('[data-submit]')) return this.addToCart();
        else return;
        this.render();
      });
      this.render();
    }

    get size() {
      return Number(this.tier?.dataset.tier) || 2;
    }

    money(cents) {
      const format = this.dataset.moneyFormat || '{{amount}}';
      const text = (decimals, group, point) => {
        const [whole, rest] = (cents / 100).toFixed(decimals).split('.');
        return whole.replace(/\B(?=(\d{3})+(?!\d))/g, group) + (rest ? point + rest : '');
      };
      const amounts = {
        amount: () => text(2, ',', '.'),
        amount_no_decimals: () => text(0, ',', '.'),
        amount_with_comma_separator: () => text(2, '.', ','),
        amount_no_decimals_with_comma_separator: () => text(0, '.', ','),
        amount_with_apostrophe_separator: () => text(2, "'", '.'),
        amount_no_decimals_with_space_separator: () => text(0, ' ', '.'),
        amount_with_space_separator: () => text(2, ' ', ','),
      };
      return format.replace(/<[^>]*>/g, '').replace(/{{\s*(\w+)\s*}}/, (_, key) => (amounts[key] || amounts.amount)());
    }

    render() {
      this.items = this.items.slice(0, this.size);
      this.tiers.forEach((tier) => tier.setAttribute('aria-pressed', String(tier === this.tier)));
      this.slots.replaceChildren(
        ...Array.from({ length: this.size }, (_, index) => {
          const slot = document.createElement('li');
          const item = this.items[index];
          if (!item) {
            slot.className = 'is-empty';
            slot.textContent = `Item ${index + 1}`;
            return slot;
          }
          const picture = item.querySelector('img')?.cloneNode();
          const name = document.createElement('span');
          name.textContent = item.dataset.name;
          const price = document.createElement('small');
          price.textContent = this.money(Number(item.dataset.price));
          name.append(price);
          const remove = document.createElement('button');
          remove.type = 'button';
          remove.dataset.remove = index;
          remove.setAttribute('aria-label', `Remove ${item.dataset.name}`);
          remove.textContent = '×';
          slot.append(...[picture, name, remove].filter(Boolean));
          return slot;
        })
      );
      const full = this.items.reduce((sum, item) => sum + Number(item.dataset.price), 0);
      const ready = this.items.length === this.size;
      const percent = ready ? Number(this.tier?.dataset.percent) || 0 : 0;
      const before = this.querySelector('[data-full]');
      before.hidden = !percent;
      before.textContent = this.money(full);
      this.querySelector('[data-total]').textContent = this.money(Math.round((full * (100 - percent)) / 100));
      this.submit.disabled = !ready;
      this.querySelectorAll('[data-add]').forEach((button) => (button.disabled = ready));
      this.message.hidden = true;
    }

    async post(url, body) {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await response.json();
      if (!response.ok || data.status) throw new Error(data.description || data.message || this.dataset.error);
      return data;
    }

    async addToCart() {
      const drawer = document.querySelector('cart-drawer');
      const sections = drawer ? { sections: ['cart-drawer', 'cart-icon-bubble'], sections_url: window.location.pathname } : {};
      const code = this.tier?.dataset.code;
      const counts = {};
      this.items.forEach(({ dataset }) => (counts[dataset.add] = (counts[dataset.add] || 0) + 1));
      this.submit.disabled = true;
      try {
        let state = await this.post(window.routes.cart_add_url, {
          items: Object.entries(counts).map(([id, quantity]) => ({ id: Number(id), quantity })),
          ...sections,
        });
        if (code) state = await this.post(window.routes.cart_update_url, { discount: code, ...sections });
        this.items = [];
        this.render();
        if (!drawer) return void (window.location = window.routes.cart_url);
        drawer.setActiveElement(this.submit);
        drawer.classList.remove('is-empty');
        drawer.renderContents(state);
      } catch (error) {
        this.submit.disabled = this.items.length !== this.size;
        this.message.textContent = error.message || this.dataset.error;
        this.message.hidden = false;
      }
    }
  });

  define('anon-sticky-buy', class extends HTMLElement {
    connectedCallback() {
      const main = document.querySelector('main product-info .product-form__submit, main .product-form__submit');
      if (!main) return;
      this.select = this.querySelector('select');
      this.select?.addEventListener('change', () => this.price());
      // The large bottom margin counts everything below the screen as visible, so only scrolling past the button shows the bar.
      this.observer = new IntersectionObserver(
        ([entry]) => {
          this.classList.toggle('is-shown', !entry.isIntersecting);
          this.inert = entry.isIntersecting;
        },
        { rootMargin: '0px 0px 100000px 0px' }
      );
      this.observer.observe(main);
      if (this.select && typeof subscribe === 'function') {
        this.unsubscribe = subscribe(PUB_SUB_EVENTS.variantChange, ({ data }) => {
          if (!data.variant) return;
          this.select.value = data.variant.id;
          this.price();
        });
      }
    }

    disconnectedCallback() {
      this.observer?.disconnect();
      this.unsubscribe?.();
    }

    price() {
      this.querySelector('[data-price]:not(option)').textContent = this.select.selectedOptions[0]?.dataset.price || '';
    }
  });

  // Mobile menu: plain accordions, so Dawn's sliding submenu handler must not see these clicks.
  document.addEventListener(
    'click',
    (event) => {
      if (event.target.closest?.('.an-dmenu summary')) event.stopPropagation();
      const link = event.target.closest?.('.an-dmenu a');
      if (link && link.pathname === window.location.pathname && link.hash) link.closest('.menu-drawer-container')?.querySelector('summary').click();
    },
    true
  );
})();
