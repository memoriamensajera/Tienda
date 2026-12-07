// Worker memoria-fotos-r2
// Carpetas dentro del bucket:
//   carritos/TOKEN/...      fotos de álbumes en armado (se borran solas con una regla de ciclo de vida)
//   ventas/N-PEDIDO/...     fotos de pedidos comprados (permanentes)
//   pedidos/ y fijo/        como antes (comprobantes de pago y archivos fijos del sitio)
// Secretos necesarios (Settings > Variables and Secrets > Secret):
//   CLAVE        la usa el Apps Script para /confirmar
//   CLAVE_ADMIN  la usa la página admin.html para listar y borrar fotos (cualquier origen; la protege la clave)

const ORIGENES = ['https://memoriamensajera.cl', 'https://www.memoriamensajera.cl'];
const TIPOS = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp',
  'image/heic': 'heic', 'image/heif': 'heif',
};
const MAX_BYTES = 15 * 1024 * 1024;
const MAX_POR_LOTE = 20; // cada foto usa 2 operaciones de R2 (leer y escribir); el plan gratis permite 50 por llamada

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origen = request.headers.get('Origin') || '';
    const cors = {
      'Access-Control-Allow-Origin': ORIGENES.includes(origen) ? origen : ORIGENES[0],
      'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, X-Clave-Admin',
      'Vary': 'Origin',
    };
    const error = (mensaje, status) =>
      Response.json({ success: false, error: { message: mensaje } }, { status, headers: cors });

    // El panel de administración se puede abrir desde cualquier lugar (incluso un archivo descargado):
    // la protección es la clave, no el origen.
    const esAdmin = url.pathname === '/admin/listar' || url.pathname === '/admin/borrar';
    const corsAdmin = { ...cors, 'Access-Control-Allow-Origin': '*' };

    if (request.method === 'OPTIONS') return new Response(null, { headers: esAdmin ? corsAdmin : cors });

    // Ver o descargar una foto
    if (request.method === 'GET') {
      const archivo = await env.FOTOS.get(decodeURIComponent(url.pathname.slice(1)));
      if (!archivo) return new Response('No encontrada', { status: 404 });
      return new Response(archivo.body, {
        headers: {
          'Content-Type': archivo.httpMetadata?.contentType || 'image/jpeg',
          'X-Content-Type-Options': 'nosniff',
        },
      });
    }

    if (request.method !== 'POST') return error('Método no permitido', 405);

    // Pasar fotos de carritos/ a ventas/ (solo lo llama el Apps Script, con la clave)
    if (url.pathname === '/confirmar') {
      const clave = request.headers.get('X-Clave') || '';
      if (!env.CLAVE || clave !== env.CLAVE) return Response.json({ ok: false, error: 'No autorizado' }, { status: 403 });
      try {
        const body = await request.json();
        const pedido = String(body.pedido || '');
        if (!/^[A-Za-z0-9_-]{1,40}$/.test(pedido)) return Response.json({ ok: false, error: 'Pedido inválido' }, { status: 400 });
        const urls = Array.isArray(body.urls) ? body.urls.slice(0, MAX_POR_LOTE) : [];
        const resultado = [];
        for (const u of urls) {
          let nueva = null;
          try {
            const original = new URL(String(u));
            const clave = decodeURIComponent(original.pathname.slice(1));
            if (original.origin === url.origin && /^(carritos|pedidos)\/[A-Za-z0-9_\-\/.]+$/.test(clave) && !clave.includes('..')) {
              const nombre = clave.split('/').pop();
              const destino = `ventas/${pedido}/${nombre}`;
              const obj = await env.FOTOS.get(clave);
              if (obj) {
                await env.FOTOS.put(destino, obj.body, { httpMetadata: obj.httpMetadata });
                nueva = `${url.origin}/${destino}`;
              }
            }
          } catch (e) { nueva = null; }
          resultado.push(nueva); // null = no se pudo mover (el Apps Script deja el link original)
        }
        return Response.json({ ok: true, urls: resultado });
      } catch (e) {
        return Response.json({ ok: false, error: 'Solicitud inválida' }, { status: 400 });
      }
    }

    // Administración (página admin.html): listar y borrar. Requiere origen del sitio + CLAVE_ADMIN.
    if (esAdmin) {
      const errorAdmin = (m, st) => Response.json({ success: false, error: { message: m } }, { status: st, headers: corsAdmin });
      const claveAdmin = request.headers.get('X-Clave-Admin') || '';
      if (!env.CLAVE_ADMIN || claveAdmin !== env.CLAVE_ADMIN) return errorAdmin('Clave incorrecta', 403);
      try {
        const body = await request.json();
        if (url.pathname === '/admin/listar') {
          const lista = await env.FOTOS.list({ limit: 1000, cursor: body.cursor || undefined });
          return Response.json({
            ok: true,
            objetos: lista.objects.map((o) => ({ k: o.key, s: o.size, t: o.uploaded })),
            cursor: lista.truncated ? lista.cursor : null,
          }, { headers: corsAdmin });
        }
        // borrar: nunca toca fijo/ (imágenes del sitio)
        const pedidas = Array.isArray(body.claves) ? body.claves.slice(0, 500) : [];
        const validas = pedidas.filter((c) =>
          typeof c === 'string' && /^(carritos|ventas|pedidos)\/[A-Za-z0-9_\-\/.]+$/.test(c) && !c.includes('..'));
        if (validas.length > 0) await env.FOTOS.delete(validas);
        return Response.json({ ok: true, borradas: validas.length, ignoradas: pedidas.length - validas.length }, { headers: corsAdmin });
      } catch (e) {
        return errorAdmin('Solicitud inválida', 400);
      }
    }

    // Subir una foto
    if (!ORIGENES.includes(origen)) return error('Origen no permitido', 403);

    try {
      const form = await request.formData();
      const imagen = form.get('image');
      if (!imagen || typeof imagen === 'string') return error('Falta la imagen', 400);
      const ext = TIPOS[imagen.type];
      if (!ext) return error('Tipo de archivo no permitido', 400);
      if (imagen.size > MAX_BYTES) return error('Imagen muy pesada', 400);

      const token = String(form.get('token') || '');
      let carpeta;
      if (/^[a-f0-9]{32}$/.test(token)) {
        carpeta = `carritos/${token}`;           // álbum en armado
      } else {
        const vence = Number(form.get('expiration') || 0);
        carpeta = vence > 0 && vence <= 604800 ? 'pedidos' : 'fijo'; // como antes
      }
      const clave = `${carpeta}/${crypto.randomUUID()}.${ext}`;

      await env.FOTOS.put(clave, imagen.stream(), { httpMetadata: { contentType: imagen.type } });

      return Response.json({ success: true, data: { url: `${url.origin}/${clave}` } }, { headers: cors });
    } catch (e) {
      return error('No se pudo guardar la imagen', 500);
    }
  },
};
