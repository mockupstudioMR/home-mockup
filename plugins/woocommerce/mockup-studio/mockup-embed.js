/*! MockUp Studio room planner. Source: plugins/shared/mockup-embed.js + carts/<platform>.js, joined by scripts/build-plugins.mjs. Edit there. */
(function () {
  'use strict';
  var APP = 'https://home-mockup.lovable.app', PROTOCOL = 1, SOURCE = 'mockup-studio';
  // each shop system's own cart: add(items) → Promise (rejects with a readable reason), cartUrl
  var cart = ({
    url: function (box) { return box.getAttribute('data-cart-url'); },
    // the Store API's nonce comes with every cart answer, so a cached page never carries an old one
    add: function (items, box) {
      var api = box.getAttribute('data-api'), failed = [];
      var at = function (path) { return api + (api.indexOf('?') < 0 ? path : encodeURIComponent(path)); };
      return fetch(at('wc/store/v1/cart'), { credentials: 'same-origin' }).then(function (r) {
        if (!r.ok) throw new Error('The cart could not be opened.');
        var nonce = r.headers.get('Nonce') || '';
        // one after another: WooCommerce keeps the cart in the session, and parallel adds would overwrite each other
        return items.reduce(function (before, i) {
          return before.then(function () {
            return fetch(at('wc/store/v1/cart/add-item'), {
              method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', Nonce: nonce },
              body: JSON.stringify({ id: Number(i.cartId), quantity: i.quantity })
            }).then(function (a) {
              nonce = a.headers.get('Nonce') || nonce;
              if (a.ok) return;
              return a.json().catch(function () { return {}; }).then(function (b) { failed.push(new DOMParser().parseFromString(String(b.message || 'One piece could not be added.'), 'text/html').body.textContent); });
            });
          });
        }, Promise.resolve());
      }).then(function () {
        document.body.dispatchEvent(new CustomEvent('wc-blocks_added_to_cart', { bubbles: true, detail: { preserveCartData: false } }));
        if (window.jQuery) window.jQuery(document.body).trigger('wc_fragment_refresh');
        if (failed.length) throw new Error((failed.length < items.length ? 'The rest is in your cart. ' : '') + failed.join(' '));
      });
    }
  });

  function start(box) {
    var key = box.getAttribute('data-mockup-key') || '';
    if (box.getAttribute('data-mockup-on') || !/^ms_[0-9a-f]{32}$/.test(key)) return;
    box.setAttribute('data-mockup-on', '1');
    var frame = document.createElement('iframe');
    frame.src = APP + '/embed/' + key;
    frame.title = box.getAttribute('data-title') || 'Design your room';
    frame.allow = 'camera; clipboard-write; web-share';
    // the app checks that it stands in this shop by the page's origin (never its full address)
    frame.referrerPolicy = 'origin';
    frame.style.cssText = 'display:block;width:100%;height:calc(100vh - ' + (parseInt(box.getAttribute('data-offset'), 10) || 0) + 'px);min-height:640px;border:0';
    box.appendChild(frame);

    window.addEventListener('message', function (e) {
      if (e.origin !== APP || e.source !== frame.contentWindow || !e.data || e.data.source !== SOURCE || e.data.v !== PROTOCOL) return;
      if (e.data.type === 'open-cart') { window.location.href = cart.url(box); return; }
      if (e.data.type !== 'add-to-cart' || !Array.isArray(e.data.items)) return;
      var id = String(e.data.id);
      var items = e.data.items.slice(0, 100).map(function (i) { return { cartId: String(i.cartId), quantity: Math.min(99, Math.max(1, parseInt(i.quantity, 10) || 1)) }; });
      var reply = function (ok, error) { frame.contentWindow.postMessage({ source: SOURCE, v: PROTOCOL, type: 'cart-result', id: id, ok: ok, error: error }, APP); };
      Promise.resolve().then(function () { return cart.add(items, box); }).then(function () { reply(true); }, function (x) { reply(false, (x && x.message) || 'The cart could not be filled.'); });
    });
  }
  function all() { Array.prototype.forEach.call(document.querySelectorAll('[data-mockup-key]'), start); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', all); else all();
  // Shopify's theme editor adds blocks without a page load
  document.addEventListener('shopify:section:load', all);
})();
