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

  var ALTO_MAXIMO = 900; // alto visible (px) antes de tocar "Ver más"

  function mostrar(lista) {
    // Columnas repartidas de izquierda a derecha y luego hacia abajo.
    var angosta = window.matchMedia('(max-width:860px)');
    var media = window.matchMedia('(max-width:1000px)');
    function pintar() {
      var n = angosta.matches ? 2 : media.matches ? 3 : 4;
      var cols = [];
      for (var c = 0; c < n; c++) cols.push('');
      lista.forEach(function (r, i) { cols[i % n] += tarjeta(r); });
      grid.innerHTML = cols.map(function (h) { return '<div class="reviews-col">' + h + '</div>'; }).join('');
    }
    angosta.addEventListener('change', pintar);
    media.addEventListener('change', pintar);

    var fondo = getComputedStyle(document.body).backgroundColor;
    var estilo = document.createElement('style');
    estilo.textContent = '.reviews .reviews-grid{columns:auto;display:flex;align-items:flex-start;gap:18px}.reviews-col{flex:1;min-width:0}@media (max-width:860px){.reviews .reviews-grid{gap:10px}}.reviews-corte{position:relative;overflow:hidden}.reviews-corte::after{content:"";position:absolute;left:0;right:0;bottom:0;height:220px;pointer-events:none;background:linear-gradient(transparent,' + fondo + ')}';
    document.head.appendChild(estilo);

    var boton = document.createElement('button');
    boton.type = 'button';
    boton.textContent = 'Ver más reseñas';
    boton.style.cssText = 'display:block;margin:12px auto 0;padding:13px 28px;border:1.5px solid var(--blue-deep);border-radius:10px;background:#fff;color:var(--blue-deep);font:700 15px Inter,sans-serif;cursor:pointer;';
    function mas() {
      visibles += POR_TANDA;
      pintar();
      if (visibles >= lista.length) boton.remove();
    }
    var caja = document.createElement('div');
    grid.before(caja);
    caja.appendChild(grid);
    caja.after(boton);
    pintar();

    if (grid.offsetHeight <= ALTO_MAXIMO) { boton.remove(); return; }
    caja.className = 'reviews-corte';
    caja.style.maxHeight = ALTO_MAXIMO + 'px';
    boton.addEventListener('click', function () {
      caja.className = '';
      caja.style.maxHeight = '';
      boton.remove();
    });
  }

  fetch('resenas.json', { cache: 'no-cache' })
    .then(function (res) { if (!res.ok) throw new Error(res.status); return res.json(); })
    .then(mostrar)
    .catch(function () { var s = grid.closest('.reviews'); if (s) s.hidden = true; });
})();
