/* Dibuja la giftcard en un canvas (mismo diseño que la tarjeta del correo) y la devuelve como PNG.
   dibujarGiftcard({ para, albumes, codigo, vence, icono }) -> Promise<HTMLCanvasElement> */
(function () {
  'use strict';
  const W = 1712, H = 1080; // proporción de tarjeta de crédito (85,6 × 54 mm), a buena resolución
  const AZUL = '#3B62C4';
  const COLORES = ['#AEE0F9', '#F4C0D1', '#A8DDB9'];

  function cargarImagen(src) {
    return new Promise((ok, mal) => { const i = new Image(); i.onload = () => ok(i); i.onerror = mal; i.src = src; });
  }
  function svgAlbumes(n) {
    const xs = { 1: [21], 2: [11, 31], 3: [3, 21, 39] }[n] || [21], g = { 1: [0], 2: [-6, 6], 3: [-8, 0, 8] }[n] || [0];
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 40" width="640" height="400">' + xs.map((x, i) =>
      '<g transform="rotate(' + g[i] + ' ' + (x + 11) + ' 20)"><rect x="' + x + '" y="4" width="22" height="32" rx="2.5" fill="' + COLORES[i] + '" stroke="#3B62C4" stroke-opacity=".35"/><rect x="' + (x + 6) + '" y="12" width="10" height="13" rx="1" fill="#fff"/></g>').join('') + '</svg>';
  }
  function redondeado(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  // Achica la letra hasta que el texto quepa en el ancho.
  function ajustar(ctx, texto, fuente, tam, ancho) {
    let t = tam;
    do { ctx.font = fuente.replace('{t}', t); t -= 2; } while (ctx.measureText(texto).width > ancho && t > 10);
    return t + 2;
  }
  function conEspaciado(ctx, texto, x, y, esp) {
    if ('letterSpacing' in ctx) { ctx.letterSpacing = esp + 'px'; ctx.fillText(texto, x, y); ctx.letterSpacing = '0px'; return; }
    ctx.fillText(texto, x, y);
  }

  window.dibujarGiftcard = async function (d) {
    const n = Math.max(1, Math.min(3, Number(d.albumes) || 1));
    try {
      await Promise.all([
        document.fonts.load('italic 90px "Instrument Serif"'), document.fonts.load('150px "Instrument Serif"'),
        document.fonts.load('700 60px Montserrat'), document.fonts.load('500 46px Inter'), document.fonts.load('700 46px Inter'),
      ]);
    } catch (e) {}
    const [icono, albumes] = await Promise.all([
      cargarImagen(d.icono || 'assets/img/simbolo.png'),
      cargarImagen('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svgAlbumes(n))),
    ]);
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const ctx = c.getContext('2d');
    // Fondo azul con esquinas redondeadas y el círculo claro arriba a la derecha.
    redondeado(ctx, 0, 0, W, H, 64);
    ctx.save(); ctx.clip();
    ctx.fillStyle = AZUL; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(174,224,249,.18)';
    ctx.beginPath(); ctx.arc(1386, 206, 530, 0, Math.PI * 2); ctx.fill();
    ctx.restore();

    const PX = 111, PT = 100, PB = 100;
    // Álbumes (arriba a la derecha) con sombra.
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,.28)'; ctx.shadowBlur = 28; ctx.shadowOffsetY = 12;
    const aw = 445, ah = aw * 400 / 640;
    ctx.drawImage(albumes, W - 103 - aw, 110, aw, ah);
    ctx.restore();

    // Ícono + "Para Juan"
    const iw = 120, ih = iw * icono.height / icono.width;
    ctx.drawImage(icono, PX, PT, iw, ih);
    ctx.fillStyle = 'rgba(255,255,255,.95)';
    ctx.textBaseline = 'middle';
    ajustar(ctx, 'Para ' + d.para, 'italic {t}px "Instrument Serif", Georgia, serif', 90, W - PX - iw - 51 - 600);
    ctx.fillText('Para ' + (d.para || 'ti'), PX + iw + 51, PT + ih / 2 + 4);

    // Pie: código y vencimiento
    ctx.textBaseline = 'alphabetic';
    const pieY = H - PB;
    ctx.font = '700 54px Montserrat, Arial, sans-serif';
    const cod = String(d.codigo || 'XX-XXXX-XXXX');
    const esp = 3;
    const cw = ctx.measureText(cod).width + esp * cod.length;
    const bh = 104, bw = cw + 76;
    ctx.save();
    ctx.setLineDash([16, 11]); ctx.lineWidth = 4.5; ctx.strokeStyle = 'rgba(255,255,255,.75)';
    redondeado(ctx, PX, pieY - bh, bw, bh, 22); ctx.stroke();
    ctx.restore();
    ctx.fillStyle = '#fff';
    conEspaciado(ctx, cod, PX + 38, pieY - bh / 2 + 19, esp);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#DDF0FD';
    ctx.font = '500 44px Inter, Arial, sans-serif';
    ctx.fillText('Válida hasta el', W - PX, pieY - 58);
    ctx.fillStyle = '#fff';
    ctx.font = '700 46px Inter, Arial, sans-serif';
    ctx.fillText(d.vence || '', W - PX, pieY - 4);
    ctx.textAlign = 'left';

    // Bloque central: título (2 líneas) + "Vale por..." centrado entre el ícono y el pie.
    const ancho = W - PX * 2;
    const l1 = n > 1 ? n + ' Álbumes con' : 'Un Álbum con', l2 = 'Tus Recuerdos Favoritos';
    const tt = Math.min(ajustar(ctx, l2, '{t}px "Instrument Serif", Georgia, serif', 150, ancho * 0.8), 150);
    const vale = ('Vale por ' + (n === 1 ? '1 álbum' : n + ' álbumes') + ' de 40 fotos ').toUpperCase(), extra = '+ ENVÍO GRATIS';
    const vt = ajustar(ctx, vale + extra, '700 {t}px Montserrat, Arial, sans-serif', 60, ancho);
    const bloque = tt * 1.04 * 2 + 70 + vt;
    const arriba = PT + ih, abajo = pieY - bh;
    let y = arriba + (abajo - arriba - bloque) / 2 + tt * 0.86;
    ctx.fillStyle = '#fff';
    ctx.font = tt + 'px "Instrument Serif", Georgia, serif';
    ctx.fillText(l1, PX, y);
    y += tt * 1.04;
    ctx.fillText(l2, PX, y);
    y += 70 + vt * 0.9;
    ctx.font = '700 ' + vt + 'px Montserrat, Arial, sans-serif';
    ctx.fillStyle = '#DDF0FD';
    ctx.fillText(vale, PX, y);
    ctx.fillStyle = '#C7EDD9';
    ctx.fillText(extra, PX + ctx.measureText(vale).width, y);
    return c;
  };
})();

/* Imagen para compartir: la tarjeta arriba y, debajo, un QR que abre la tienda con la giftcard ya aplicada.
   Necesita qrcode.js (qrcode-generator, MIT). dibujarGiftcardConQr(d) -> Promise<HTMLCanvasElement> */
(function () {
  'use strict';
  function redondeado(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  function lineas(ctx, texto, ancho) {
    const out = []; let linea = '';
    texto.split(' ').forEach((p) => {
      const prueba = linea ? linea + ' ' + p : p;
      if (ctx.measureText(prueba).width > ancho && linea) { out.push(linea); linea = p; } else linea = prueba;
    });
    if (linea) out.push(linea);
    return out;
  }
  window.dibujarGiftcardConQr = async function (d) {
    const tarjeta = await window.dibujarGiftcard(d);
    const M = 56, W = tarjeta.width + M * 2;
    const QR = 400, PANEL = QR + 2 * 56;
    const H = M + tarjeta.height + 40 + PANEL + M;
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#EAF4FC'; ctx.fillRect(0, 0, W, H);
    ctx.save(); ctx.shadowColor = 'rgba(20,40,90,.18)'; ctx.shadowBlur = 40; ctx.shadowOffsetY = 14;
    ctx.drawImage(tarjeta, M, M);
    ctx.restore();
    // Panel blanco con el QR
    const py = M + tarjeta.height + 40;
    ctx.fillStyle = '#ffffff';
    redondeado(ctx, M, py, tarjeta.width, PANEL, 48); ctx.fill();
    const url = 'https://memoriamensajera.cl/#giftcard=' + d.codigo;
    const q = window.qrcode(0, 'M'); q.addData(url); q.make();
    const n = q.getModuleCount(), cel = Math.floor(QR / n), lado = cel * n;
    const qx = M + 56 + (QR - lado) / 2, qy = py + 56 + (QR - lado) / 2;
    ctx.fillStyle = '#242424';
    for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) if (q.isDark(r, k)) ctx.fillRect(qx + k * cel, qy + r * cel, cel, cel);
    // Textos
    const tx = M + 56 + QR + 64, ancho = M + tarjeta.width - 64 - tx;
    ctx.fillStyle = '#242424';
    ctx.font = '84px "Instrument Serif", Georgia, serif';
    let y = py + 150;
    lineas(ctx, 'Escanea para armar tu álbum', ancho).forEach((l) => { ctx.fillText(l, tx, y); y += 88; });
    y += 18;
    ctx.fillStyle = '#5b6b86';
    ctx.font = '500 40px Inter, Arial, sans-serif';
    lineas(ctx, 'La giftcard se aplica sola. También puedes entrar a memoriamensajera.cl y escribir el código al pagar.', ancho).forEach((l) => { ctx.fillText(l, tx, y); y += 54; });
    return c;
  };
})();

/* Imagen vertical para compartir: saludo, mensaje, la tarjeta y abajo el QR con las instrucciones.
   d = { para, de, albumes, codigo, vence, mensaje, firma, icono } -> Promise<HTMLCanvasElement> */
(function () {
  'use strict';
  const W = 1200, H = 2600, AZUL = '#3B62C4', TINTA = '#343A99';
  function redondeado(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  function lineas(ctx, texto, ancho) {
    const out = [];
    String(texto || '').split(/\n/).forEach((par) => {
      let l = '';
      par.split(' ').forEach((p) => { const t = l ? l + ' ' + p : p; if (ctx.measureText(t).width > ancho && l) { out.push(l); l = p; } else l = t; });
      if (l) out.push(l);
    });
    return out;
  }
  const cargar = (src) => new Promise((ok, mal) => { const i = new Image(); i.onload = () => ok(i); i.onerror = mal; i.src = src; });

  window.dibujarGiftcardVertical = async function (d) {
    const n = Math.max(1, Math.min(3, Number(d.albumes) || 1));
    const tarjeta = await window.dibujarGiftcard(d);
    try { await Promise.all(['italic 64px "Instrument Serif"', '700 40px Poppins', '500 40px Inter', '600 40px Inter', '700 30px Montserrat', '600 40px "Zilla Slab"', 'italic 600 58px "Zilla Slab"'].map((f) => document.fonts.load(f))); } catch (e) {}
    const icono = await cargar(d.icono || 'assets/img/simbolo.png');
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const ctx = c.getContext('2d');

    // Fondo celeste
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#EAF4FC'); g.addColorStop(0.45, '#D6EFFC'); g.addColorStop(1, '#AEE0F9');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);

    // Barra de arriba (delgada, azul): ícono + MemoriaMensajera.cl
    const BAR = 84;
    ctx.fillStyle = AZUL; ctx.fillRect(0, 0, W, BAR);
    ctx.font = '600 36px "Zilla Slab", Georgia, serif';
    const marca = 'MemoriaMensajera.cl', mw = ctx.measureText(marca).width, iw = 50, ih = iw * icono.height / icono.width;
    const mx = (W - (iw + 16 + mw)) / 2;
    ctx.drawImage(icono, mx, (BAR - ih) / 2, iw, ih);
    ctx.fillStyle = '#fff'; ctx.textBaseline = 'middle'; ctx.fillText(marca, mx + iw + 16, BAR / 2 + 2); ctx.textBaseline = 'alphabetic';

    // Saludo, centrado entre la barra y la tarjeta
    const M = 90, ZONA = 360;
    ctx.fillStyle = TINTA; ctx.textAlign = 'center';
    ctx.font = 'italic 600 58px "Zilla Slab", Georgia, serif';
    const regalo = (n > 1 ? n + ' álbumes' : 'un álbum');
    const saludo = '¡Hola ' + (d.para || '') + '! ' + (d.de ? d.de + ' te regaló ' : 'Te regalaron ') + regalo + ' para imprimir tus fotos favoritas.';
    const ls = lineas(ctx, saludo, W - 2 * M - 40).slice(0, 3);
    const LH = 74, alto = ls.length * LH;
    let y = BAR + (ZONA - alto) / 2 + LH * 0.72;
    ls.forEach((l) => { ctx.fillText(l, W / 2, y); y += LH; });
    y = BAR + ZONA;

    // Tarjeta
    const tw = W - 2 * M, th = tw * tarjeta.height / tarjeta.width;
    ctx.save(); ctx.shadowColor = 'rgba(20,40,90,.25)'; ctx.shadowBlur = 36; ctx.shadowOffsetY = 14;
    ctx.drawImage(tarjeta, M, y, tw, th); ctx.restore();
    y += th + 44;

    // Caja de abajo: QR + "Vale por..." y, debajo, cómo usarla (su alto se ajusta al texto)
    const QR = 260;
    const q = window.qrcode(0, 'M'); q.addData('https://memoriamensajera.cl/#giftcard=' + d.codigo); q.make();
    const m = q.getModuleCount(), cel = Math.floor(QR / m), lado = cel * m;
    const BX = M, BW = W - 2 * M, P = 54;
    const qx = BX + P + 18, tx = qx + lado + 80, tancho = BX + BW - P - tx;
    ctx.font = '700 44px Poppins, Arial, sans-serif';
    const lv = lineas(ctx, 'Vale por ' + (n > 1 ? n + ' álbumes' : '1 álbum') + ' de 40 fotos', tancho);
    const altoFila = Math.max(lado + 36, 52 + 26 + lv.length * 54);
    const instr = [
      ['600', 'Escanea el QR para armar tu álbum con la giftcard ya aplicada.'],
      ['500', 'O escribe el código ' + d.codigo + ' en «Cupón» al pagar en memoriamensajera.cl.'],
    ];
    ctx.font = '500 36px Inter, Arial, sans-serif';
    const li = instr.map(([peso, t]) => { ctx.font = peso + ' 36px Inter, Arial, sans-serif'; return [peso, lineas(ctx, t, BW - 2 * P)]; });
    const altoInstr = li.reduce((s2, x) => s2 + x[1].length * 50, 0) + 20;
    const by = y, bh = P + altoFila + 44 + altoInstr + P - 10;
    const Hfin = by + bh + 120;
    // Grilla verde detrás de la mitad de abajo de la caja
    const GY = by + bh / 2;
    ctx.fillStyle = '#006052'; ctx.fillRect(0, GY, W, Hfin - GY);
    ctx.strokeStyle = '#8FD3F5'; ctx.lineWidth = 5;
    for (let x = 60; x < W; x += 150) { ctx.beginPath(); ctx.moveTo(x, GY); ctx.lineTo(x, Hfin); ctx.stroke(); }
    for (let yy = GY + 75; yy < Hfin; yy += 150) { ctx.beginPath(); ctx.moveTo(0, yy); ctx.lineTo(W, yy); ctx.stroke(); }
    ctx.fillStyle = '#F5FAFE'; ctx.strokeStyle = '#AEE0F9'; ctx.lineWidth = 4;
    redondeado(ctx, BX, by, BW, bh, 30); ctx.fill(); ctx.stroke();
    // Fila: QR + pastilla + "Vale por..."
    const fy = by + P;
    const qy = fy + (altoFila - lado) / 2;
    ctx.fillStyle = '#fff'; redondeado(ctx, qx - 18, qy - 18, lado + 36, lado + 36, 18); ctx.fill();
    ctx.fillStyle = '#242424';
    for (let r = 0; r < m; r++) for (let k = 0; k < m; k++) if (q.isDark(r, k)) ctx.fillRect(qx + k * cel, qy + r * cel, cel, cel);
    let ty = fy + (altoFila - (52 + 26 + lv.length * 54)) / 2 + 40;
    ctx.textAlign = 'left';
    const pill = 'ENVÍO GRATIS'; ctx.font = '700 28px Montserrat, Arial, sans-serif';
    const pw = ctx.measureText(pill).width + 44;
    ctx.fillStyle = '#F4C0D1'; redondeado(ctx, tx, ty - 38, pw, 52, 26); ctx.fill();
    ctx.fillStyle = '#A3195B'; ctx.fillText(pill, tx + 22, ty - 2);
    ty += 26 + 54;
    ctx.fillStyle = AZUL; ctx.font = '700 44px Poppins, Arial, sans-serif';
    lv.forEach((l) => { ctx.fillText(l, tx, ty); ty += 54; });
    // Línea divisoria y cómo usarla (texto grande, a todo el ancho)
    let iy = fy + altoFila + 22;
    ctx.strokeStyle = '#D6E6F5'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(BX + P, iy); ctx.lineTo(BX + BW - P, iy); ctx.stroke();
    iy += 22 + 36;
    li.forEach(([peso, ls]) => {
      ctx.font = peso + ' 36px Inter, Arial, sans-serif';
      ctx.fillStyle = peso === '600' ? '#26407f' : '#3d4a6b';
      ls.forEach((l) => { ctx.fillText(l, BX + P, iy); iy += 50; });
      iy += 20;
    });
    // Recorta al alto real
    const out = document.createElement('canvas'); out.width = W; out.height = Hfin;
    out.getContext('2d').drawImage(c, 0, 0);
    return out;
  };
})();
