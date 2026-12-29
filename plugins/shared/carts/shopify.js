({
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
  })
