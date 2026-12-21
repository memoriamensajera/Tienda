// Pinta las reseñas de resenas.json en .reviews-grid (index.html y giftcard.html).
(function () {
  var grid = document.querySelector('.reviews-grid');
  if (!grid) return;

  var CHECK = '<svg viewBox="0 0 24 24" fill="currentColor" aria-label="Compra verificada" role="img"><circle cx="12" cy="12" r="10"/><path d="M7.5 12.5l3 3 6-6.5" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  function esc(t) {
    return String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function tarjeta(r) {
    var foto = '';
    if (r.foto) {
      var base = 'assets/img/w/' + esc(r.foto) + '-';
      var srcset = [480, 800, 1080].map(function (t, i) { return base + t + '.webp ' + r.anchos[i] + 'w'; }).join(', ');
      foto = '<img class="review-photo" src="' + base + '800.webp" srcset="' + srcset + '" sizes="(min-width:861px) 25vw, 50vw" alt="Álbum de fotos personalizado de ' + esc(r.nombre) + '" width="' + r.ancho + '" height="' + r.alto + '" loading="lazy">';
    }
    return '<figure class="review-card">' + foto +
      '<figcaption class="review-body">' +
      '<p class="review-name">' + esc(r.nombre) + ' ' + CHECK + '</p>' +
      '<p class="review-date">' + esc(r.fecha) + '</p>' +
      '<p class="review-stars" role="img" aria-label="' + r.estrellas + ' de 5 estrellas">' + '★'.repeat(r.estrellas) + '☆'.repeat(5 - r.estrellas) + '</p>' +
      '<p class="review-text">' + esc(r.texto).replace(/\n/g, '<br>') + '</p>' +
      '</figcaption></figure>';
  }

  fetch('resenas.json', { cache: 'no-cache' })
    .then(function (res) { if (!res.ok) throw new Error(res.status); return res.json(); })
    .then(function (lista) { grid.innerHTML = lista.map(tarjeta).join(''); })
    .catch(function () { var s = grid.closest('.reviews'); if (s) s.hidden = true; });
})();
