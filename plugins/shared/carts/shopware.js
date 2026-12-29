({
    url: function (box) { return box.getAttribute('data-cart-url'); },
    add: function (items, box) {
      return fetch(box.getAttribute('data-add-url'), {
        method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
        body: JSON.stringify({ items: items })
      }).then(function (r) { return r.json().catch(function () { return {}; }); }).then(function (b) {
        if (!b.ok) throw new Error(b.error || 'The cart could not be filled.');
      });
    }
  })
