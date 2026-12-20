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
