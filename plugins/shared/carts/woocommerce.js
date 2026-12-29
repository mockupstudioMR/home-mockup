({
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
  })
