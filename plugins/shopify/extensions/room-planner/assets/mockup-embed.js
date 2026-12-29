/*! MockUp Studio room planner. Source: plugins/shared/mockup-embed.js + carts/<platform>.js, joined by scripts/build-plugins.mjs. Edit there. */
(function () {
  'use strict';
  var APP = 'https://home-mockup.lovable.app', PROTOCOL = 1, SOURCE = 'mockup-studio';
  // each shop system's own cart: add(items) → Promise (rejects with a readable reason), cartUrl
  var cart = ({
    root: function () { return (window.Shopify && window.Shopify.routes && window.Shopify.routes.root) || '/'; },
    url: function () { return this.root() + 'cart'; },
    add: function (items) {
      return fetch(this.root() + 'cart/add.js', {
        method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ items: items.map(function (i) { return { id: Number(i.cartId), quantity: i.quantity }; }) })
      }).then(function (r) {
        if (r.ok) return;
        return r.json().catch(function () { return {}; }).then(function (b) { throw new Error(b.description || 'The cart could not be filled.'); });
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
