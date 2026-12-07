/**
 * MEMORIA MENSAJERA — Pedidos de álbumes
 * -------------------------------------------------------
 * Recibe cada compra desde el sitio web (index.html), agrega una fila
 * al Sheet, y maneja todos los correos: el aviso interno a David con
 * los datos + links de las fotos y el comprobante, y los avisos al
 * cliente según el estado del pedido.
 *
 * ESTRUCTURA DE COLUMNAS (fila 1). Las columnas se buscan por NOMBRE,
 * así que el orden no importa, pero el texto debe ser EXACTO.
 * Orden recomendado:
 *
 * Fecha | N° Pedido | Estado | Producto | Cantidad | Precio | Envío | Total |
 * Tipo de Entrega | N° de seguimiento | Nombre | Apellido | Correo | Teléfono |
 * Región | Comuna | Dirección | Depto / Block / Torre | Links Fotos |
 * Link Comprobante de pago | Mensaje
 *
 * QUÉ GUARDA CADA COLUMNA NUEVA
 *  - Producto: texto armado con lo que compró. Ej: "Álbum 40 fotos con portada
 *    personalizada + carta + envuelto en papel de regalo".
 *  - Precio:   lo que vale el producto (copias + carta + papel de regalo).
 *  - Envío:    lo que el cliente pagó de envío en la compra. Es 0 si el envío
 *              queda "por pagar al recibir" o si retira en Temuco.
 *  - Total:    lo que el cliente TRANSFIRIÓ = Precio + Envío.
 *  - Tipo de Entrega: uno de estos 4 textos exactos:
 *      "Envío a domicilio, pagar al recibir"
 *      "Envío a domicilio, pagar ahora"
 *      "Retiro en Punto Blue Express"
 *      "Retiro presencial Temuco"
 *  - Mensaje:  el texto de la carta y su firma (vacío si no pidió carta).
 *
 * COLUMNAS QUE YA NO SE USAN: "Pago del envío" y "Notas" (esta última pasa a
 * llamarse "Mensaje"). Si "Mensaje" no existe pero "Notas" sí, el mensaje se
 * guarda en "Notas" para no perderlo. Producto, Precio, Envío y Mensaje son
 * tolerantes: si falta alguna, el pedido igual se guarda y los correos
 * internos siguen trayendo todos los datos.
 *
 * La columna "Estado" debe tener validación de datos (menú desplegable)
 * con estos 5 valores exactos: Verificando, Preparando, Enviado,
 * Recibido, Cancelado.
 *
 * CÓMO DESPLEGARLO:
 * 1. Desde tu Sheet: Extensiones > Apps Script. Pega este archivo
 *    completo (reemplaza el contenido de Código.gs).
 * 2. Implementar > Nueva implementación > tipo "Aplicación web".
 *    - Ejecutar como: Yo (tu cuenta)
 *    - Quién tiene acceso: Cualquier usuario
 *    Copia la URL que te entrega — esa es la que usará el sitio web.
 *    (Si ya tenías una implementación: Implementar > Administrar
 *    implementaciones > lápiz > Versión: "Nueva versión" > Implementar.
 *    Así la URL se mantiene igual.)
 * 3. Activadores (ícono de reloj, en el menú lateral) > Añadir activador:
 *    - Función: onEditCambioEstado
 *    - Evento: Al editar (From spreadsheet > On edit)
 *    Debe ser un trigger INSTALABLE (no el onEdit simple).
 */

// ------------------------------------------------------------------
// CONFIGURACIÓN — edita aquí si cambia algo
// ------------------------------------------------------------------
const NOMBRE_TIENDA = 'Memoria Mensajera';
const CORREO_TIENDA = 'memoriamensajera@gmail.com';
const LOGO_COMPLETO = 'https://raw.githubusercontent.com/memoriamensajera/Tienda/refs/heads/main/assets/img/logo.png'; // logo + ícono
const LOGO_ICONO = 'https://raw.githubusercontent.com/memoriamensajera/Tienda/refs/heads/main/assets/img/simbolo.png'; // solo ícono, para el pie

const COLOR_AZUL = '#3B62C4';
const COLOR_CELESTE = '#AEE0F9';
const COLOR_INK = '#242424';
const COLOR_PAPER = '#FBFAF7';
const COLOR_LINEA = '#E4E1D8';

const SITIO_URL = 'https://memoriamensajera.cl/';
const HOJA_RESENAS = 'Reseñas'; // pestaña donde caen las reseñas (se crea sola)
const REDES = [
  ['Instagram', 'https://www.instagram.com/memoriamensajera'],
  ['Facebook', 'https://www.facebook.com/people/Memoria-Mensajera/61595749122579/'],
  ['TikTok', 'https://www.tiktok.com/@memoriamensajera'],
];
// Cupones: pestaña del Sheet y cupón que se regala al dejar una reseña.
// (Cambia aquí el descuento del cupón de reseña: tipo 'Porcentaje' | 'Monto' | 'Envío gratis'.)
const HOJA_CUPONES = 'Cupones';
const CUPON_RESENA = { tipo: 'Porcentaje', valor: 10, dias: 60 };
// Cupón de bienvenida del pop-up: siempre el mismo código, pero cada correo lo puede usar UNA vez.
const CUPON_BIENVENIDA = { codigo: 'HOLAFOTOS10', tipo: 'Porcentaje', valor: 10 };
const HOJA_SUSCRIPTORES = 'Suscriptores';
const HOJA_USOS = 'Usos cupón'; // una fila por cada vez que un correo usa un cupón "Por correo"
const CUPONES_HEADERS = ['Código', 'Tipo', 'Valor', 'Uso', 'Vence', 'Activo', 'Usos', 'Pedidos', 'Origen', 'Correo', 'Creado'];
const ESTADOS_VALIDOS = ['Verificando', 'Preparando', 'Enviado', 'Recibido', 'Cancelado'];

// Los 4 tipos de entrega (texto exacto que queda en la columna "Tipo de Entrega")
const ENTREGA = {
  DOM_PAGAR: 'Envío a domicilio, pagar al recibir',
  DOM_PAGADO: 'Envío a domicilio, pagar ahora',
  SUCURSAL: 'Retiro en Punto Blue Express',
  RETIRO: 'Retiro presencial Temuco',
};
const DIRECCION_RETIRO = 'Luis Durand 04257, El Carmen, Temuco';

// ------------------------------------------------------------------
// doPost — llega una compra nueva desde el sitio web
// ------------------------------------------------------------------
function doPost(e) {
  let bloqueo = null;
  try {
    const data = JSON.parse(e.postData.contents);

    // Reseña enviada desde /resena.html (no es un pedido nuevo).
    if (data.accion === 'resena') return responderJson(registrarResena(data));
    // El checkout pregunta si un cupón sirve (no gasta el cupón).
    if (data.accion === 'cupon') return responderJson(validarCuponPublico(data));
    // Pop-up de bienvenida: nombre + correo a cambio del cupón.
    if (data.accion === 'suscribir') return responderJson(registrarSuscriptor(data));
    // El sitio avisa que una compra falló a mitad de camino (para contactar al cliente).
    if (data.accion === 'fallo') return responderJson(avisarFallo(data));
    // Carritos (álbum en progreso, retomar y baja de recordatorios): ver sección CARRITOS al final.
    if (data.accion === 'carrito_iniciar') return responderJson(carritoIniciar(data));
    if (data.accion === 'carrito_actualizar') return responderJson(carritoActualizar(data));
    if (data.accion === 'carrito_obtener') return responderJson(carritoObtener(data));
    if (data.accion === 'baja') return responderJson(carritoBaja(data));

    // Un pedido a la vez: así dos compras simultáneas no pisan la misma fila
    // ni gastan dos veces un cupón de un solo uso.
    bloqueo = LockService.getScriptLock();
    bloqueo.waitLock(30000);

    const sheet = hojaPedidos();
    const cols = obtenerColumnas(sheet);
    const fila = sheet.getLastRow() + 1;

    const ahora = new Date();
    const numPedido = generarNumeroPedido(ahora);
    // Las fotos pasan de carritos/ a ventas/N-PEDIDO/ (si falla, quedan los links originales).
    try { data.fotos = moverFotosAVentas(data.fotos, numPedido); } catch (err) { Logger.log('moverFotosAVentas: ' + err); }
    const fotosTexto = formatearFotos(data.fotos);
    const direccionCompleta = [data.direccion, data.depto].filter(Boolean).join(', ');

    // Cupón: se vuelve a validar aquí (el sitio solo lo muestra, nunca decide).
    let cuponRes = null;
    const codigoCupon = normalizarCodigo(data.cupon);
    if (codigoCupon) {
      const c = buscarCupon(codigoCupon);
      const motivo = c ? evaluarCupon(c, data.correo) : 'No existe.';
      cuponRes = { codigo: codigoCupon, cupon: motivo ? null : c, motivo: motivo };
    }
    const pedido = construirDatosPedido(data, cuponRes);

    // Escribe un dato solo si esa columna existe en el Sheet.
    // Los textos libres se guardan como TEXTO PLANO (así un "=..." escrito por
    // alguien nunca se interpreta como fórmula).
    const poner = function (col, valor) {
      if (col) sheet.getRange(fila, col).setValue(sinFormula(valor));
    };
    const ponerTexto = function (col, valor) {
      if (col) sheet.getRange(fila, col).setNumberFormat('@').setValue(sinFormula(valor));
    };

    // Fecha + hora del pedido
    sheet.getRange(fila, cols.fecha).setValue(ahora).setNumberFormat('dd-MM-yyyy HH:mm');
    poner(cols.pedido, numPedido);
    poner(cols.estado, 'Verificando');
    ponerTexto(cols.producto, pedido.producto);
    poner(cols.cantidad, pedido.cantidad);
    poner(cols.precio, pedido.precio);
    poner(cols.envio, pedido.envio);
    poner(cols.total, pedido.total);
    poner(cols.tipoEntrega, pedido.tipoEntrega);
    ponerTexto(cols.nombre, data.nombre || '');
    ponerTexto(cols.apellido, data.apellido || '');
    poner(cols.correo, data.correo || '');
    poner(cols.telefono, data.telefono || '');
    poner(cols.region, data.region || '');
    ponerTexto(cols.comuna, data.comuna || '');
    ponerTexto(cols.direccion, data.direccion || '');
    ponerTexto(cols.depto, data.depto || '');
    poner(cols.fotos, fotosTexto);
    poner(cols.comprobante, data.comprobanteUrl || '');
    ponerTexto(cols.mensaje, pedido.mensaje);
    if (pedido.cuponTexto) {
      ponerTexto(cols.cupon, pedido.cuponTexto);
      poner(cols.descuento, pedido.descuento);
    }
    if (cuponRes && cuponRes.cupon) registrarUsoCupon(cuponRes.cupon, numPedido, data.correo);

    SpreadsheetApp.flush();
    bloqueo.releaseLock();
    bloqueo = null;

    // El carrito de esta persona pasa a "Comprado" (corta los recordatorios).
    try { marcarCarritoComprado(data.token, data.correo, numPedido); } catch (carritoErr) { Logger.log('No pude marcar el carrito como comprado: ' + carritoErr); }

    // Envío seguro de correos (envuelto en try-catch para no reventar la compra si MailApp falla)
    try {
      enviarCorreoInterno(numPedido, data, direccionCompleta, pedido);
      enviarCorreoCliente(data.correo, data.nombre, 'Verificando', {
        numPedido: numPedido,
        producto: pedido.producto,
        cantidad: pedido.cantidad,
        precio: pedido.precio,
        envio: pedido.envio,
        costoEnvioRef: pedido.costoEnvioRef,
        total: pedido.total,
        cupon: pedido.cuponTexto,
        descuento: pedido.descuento,
        tipoEntrega: pedido.tipoEntrega,
        cartaMensaje: pedido.cartaMensaje,
        cartaFirma: pedido.cartaFirma,
        numFotos: pedido.numFotos,
      });
    } catch (mailErr) {
      Logger.log('⚠️ Los datos se guardaron pero falló el envío del correo: ' + mailErr);
      try { MailApp.sendEmail(CORREO_TIENDA, '⚠️ Pedido guardado pero NO se enviaron los correos (' + numPedido + ')', 'Revisa la hoja de pedidos y escríbele al cliente: ' + (data.correo || '') + '\nError: ' + mailErr); } catch (e2) {}
    }

    Logger.log('✅ Pedido ' + numPedido + ' guardado en fila ' + fila);

    return ContentService
      .createTextOutput(JSON.stringify({ ok: true, numPedido: numPedido }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    Logger.log('❌ Error en doPost: ' + err);
    return ContentService
      .createTextOutput(JSON.stringify({ ok: false, error: String(err) }))
      .setMimeType(ContentService.MimeType.JSON);
  } finally {
    if (bloqueo) bloqueo.releaseLock();
  }
}

// ------------------------------------------------------------------
// Reseñas (formulario /resena.html)
// ------------------------------------------------------------------
// Un texto que empieza con = + - @ nunca debe ejecutarse como fórmula.
function sinFormula(v) {
  return (typeof v === 'string' && /^[=+\-@]/.test(v)) ? "'" + v : v;
}

function responderJson(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

// La hoja de pedidos es la primera que no sea la de reseñas
// (así nunca se confunde aunque tengas abierta la pestaña "Reseñas").
function hojaPedidos() {
  const hojas = SpreadsheetApp.getActiveSpreadsheet().getSheets();
  for (let i = 0; i < hojas.length; i++) {
    if (hojas[i].getName() !== HOJA_RESENAS) return hojas[i];
  }
  return hojas[0];
}

function hojaResenas() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let hoja = ss.getSheetByName(HOJA_RESENAS);
  if (!hoja) {
    hoja = ss.insertSheet(HOJA_RESENAS);
    const headers = ['Fecha', 'N° Pedido', 'Nombre', 'Estrellas', 'Comentario', 'Foto', 'Correo', 'Publicar'];
    hoja.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
    hoja.setFrozenRows(1);
  }
  return hoja;
}

function registrarResena(data) {
  const pedido = String(data.pedido || '').trim();
  if (!/^\d{6}-\d{4}-\d$/.test(pedido)) return { ok: false, error: 'pedido inválido' };

  const estrellas = Math.round(Number(data.estrellas));
  if (!(estrellas >= 1 && estrellas <= 5)) return { ok: false, error: 'estrellas inválidas' };

  // El pedido tiene que existir de verdad.
  const hojaP = hojaPedidos();
  const cols = obtenerColumnas(hojaP);
  const ultima = hojaP.getLastRow();
  if (ultima < 2) return { ok: false, error: 'pedido no encontrado' };
  const codigos = hojaP.getRange(2, cols.pedido, ultima - 1, 1).getValues();
  let filaPedido = 0;
  for (let i = 0; i < codigos.length; i++) {
    if (String(codigos[i][0]).trim() === pedido) { filaPedido = i + 2; break; }
  }
  if (!filaPedido) return { ok: false, error: 'pedido no encontrado' };

  // Una reseña por pedido: si ya existe, se responde OK sin duplicar.
  const hoja = hojaResenas();
  const filas = hoja.getLastRow();
  if (filas >= 2) {
    const ya = hoja.getRange(2, 2, filas - 1, 1).getValues();
    for (let i = 0; i < ya.length; i++) {
      if (String(ya[i][0]).trim() === pedido) {
        const previo = cuponDeResena(pedido, '', '');
        return { ok: true, duplicada: true, cupon: { codigo: previo.codigo, descripcion: previo.descripcion } };
      }
    }
  }

  const limpiar = function (v, max) { return String(v || '').replace(/\s+/g, ' ').trim().slice(0, max); };
  const comentario = String(data.comentario || '').trim().slice(0, 600);
  const correo = cols.correo ? String(hojaP.getRange(filaPedido, cols.correo).getValue() || '') : '';
  let nombre = limpiar(data.nombre, 40);
  if (!nombre && cols.nombre) nombre = String(hojaP.getRange(filaPedido, cols.nombre).getValue() || '').trim().split(/\s+/)[0];
  // Solo se acepta una foto alojada en imgbb o en nuestro R2.
  const foto = /^https:\/\/(i\.ibb\.co|memoria-fotos-r2\.memoriamensajera\.workers\.dev)\/[^\s]+$/.test(String(data.foto || '')) ? String(data.foto) : '';
  if (!foto) return { ok: false, error: 'falta la foto' };

  const fila = filas + 1;
  hoja.getRange(fila, 1).setValue(new Date()).setNumberFormat('dd-MM-yyyy HH:mm');
  hoja.getRange(fila, 2).setNumberFormat('@').setValue(pedido);
  hoja.getRange(fila, 3).setNumberFormat('@').setValue(sinFormula(nombre));
  hoja.getRange(fila, 4).setValue(estrellas);
  hoja.getRange(fila, 5).setNumberFormat('@').setValue(sinFormula(comentario));
  hoja.getRange(fila, 6).setNumberFormat('@').setValue(foto);
  hoja.getRange(fila, 7).setValue(sinFormula(correo));
  hoja.getRange(fila, 8).insertCheckboxes(); // márcalo cuando decidas publicarla

  try {
    MailApp.sendEmail({
      to: CORREO_TIENDA,
      subject: 'Nueva reseña ' + '★'.repeat(estrellas) + ' — ' + pedido,
      htmlBody: '<p><b>' + escaparHtml(nombre || 'Cliente') + '</b> (' + pedido + ') dejó ' + estrellas + ' de 5 estrellas.</p>' +
        (comentario ? '<p>' + conSaltos(escaparHtml(comentario)) + '</p>' : '') +
        (foto ? '<p><a href="' + foto + '">Ver foto</a></p>' : ''),
      name: NOMBRE_TIENDA,
    });
  } catch (err) { Logger.log('Aviso de reseña no enviado: ' + err); }

  // Regalo por la reseña: cupón de un solo uso, por pantalla y por correo.
  let cupon = null;
  try {
    const c = cuponDeResena(pedido, correo, nombre);
    cupon = { codigo: c.codigo, descripcion: c.descripcion };
    if (c.nuevo) enviarCorreoCupon(correo, nombre, c);
  } catch (err) { Logger.log('Cupón de reseña no creado: ' + err); }

  return { ok: true, cupon: cupon };
}

// ------------------------------------------------------------------
// Cupones (pestaña "Cupones")
//   Para crear uno a mano: escribe una fila nueva con Código, Tipo, Valor y Uso.
//   Tipo: Porcentaje (% sobre el álbum) | Monto ($ sobre el álbum) | Envío gratis
//   Uso: Único (se gasta una vez) | Ilimitado (genérico, lo puede usar cualquiera)
//        | Por correo (mismo código para todos, pero cada correo lo usa solo una vez)
//   Vence y Activo son opcionales (Activo vacío = activo; desmárcalo para apagarlo).
// ------------------------------------------------------------------
function hojaCupones() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let hoja = ss.getSheetByName(HOJA_CUPONES);
  if (!hoja) {
    hoja = ss.insertSheet(HOJA_CUPONES);
    hoja.getRange(1, 1, 1, CUPONES_HEADERS.length).setValues([CUPONES_HEADERS]).setFontWeight('bold');
    hoja.setFrozenRows(1);
    // Fila de ejemplo apagada (Activo = falso) para que veas cómo se llena.
    hoja.getRange(2, 1, 1, CUPONES_HEADERS.length).setValues([['EJEMPLO10', 'Porcentaje', 10, 'Ilimitado', '', false, 0, '', 'Manual (ejemplo apagado)', '', new Date()]]);
    try {
      hoja.getRange(2, 6, 500, 1).insertCheckboxes();
      hoja.getRange(2, 2, 500, 1).setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(['Porcentaje', 'Monto', 'Envío gratis'], true).build());
      hoja.getRange(2, 4, 500, 1).setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(['Único', 'Ilimitado', 'Por correo'], true).build());
    } catch (err) { Logger.log('Cupones: no pude poner los desplegables: ' + err); }
  }
  return hoja;
}

function normalizarCodigo(c) {
  return String(c || '').toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 40);
}

function tipoCupon(t) {
  const x = String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  if (x.indexOf('porc') !== -1 || x === '%') return 'Porcentaje';
  if (x.indexOf('monto') !== -1 || x.indexOf('fijo') !== -1 || x === '$') return 'Monto';
  if (x.indexOf('env') !== -1) return 'Envío gratis';
  return '';
}

function buscarCupon(codigo, yaIntentado) {
  if (!codigo) return null;
  const hoja = hojaCupones();
  // El cupón del pop-up se crea solo la primera vez que alguien lo necesita.
  if (!yaIntentado && codigo === CUPON_BIENVENIDA.codigo && !cuponExiste(hoja, codigo)) {
    crearCuponBienvenida(hoja);
    return buscarCupon(codigo, true);
  }
  const n = hoja.getLastRow();
  if (n < 2) return null;
  const v = hoja.getRange(2, 1, n - 1, CUPONES_HEADERS.length).getValues();
  for (let i = 0; i < v.length; i++) {
    if (normalizarCodigo(v[i][0]) !== codigo) continue;
    const f = v[i];
    const uso = String(f[3] || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    const activoTxt = String(f[5]).trim().toLowerCase();
    return {
      hoja: hoja, fila: i + 2, codigo: codigo,
      tipo: tipoCupon(f[1]),
      valor: Number(String(f[2]).replace('%', '').replace(',', '.')) || 0,
      unico: uso.indexOf('unic') !== -1 || uso === '1',
      porCorreo: uso.indexOf('correo') !== -1,
      vence: (Object.prototype.toString.call(f[4]) === '[object Date]' && !isNaN(f[4].getTime())) ? f[4] : null,
      activo: !(f[5] === false || activoTxt === 'false' || activoTxt === 'no' || activoTxt === '0'),
      usos: Number(f[6]) || 0,
      pedidos: String(f[7] || ''),
    };
  }
  return null;
}

function cuponExiste(hoja, codigo) {
  const n = hoja.getLastRow();
  if (n < 2) return false;
  const v = hoja.getRange(2, 1, n - 1, 1).getValues();
  for (let i = 0; i < v.length; i++) if (normalizarCodigo(v[i][0]) === codigo) return true;
  return false;
}

function crearCuponBienvenida(hoja) {
  const fila = hoja.getLastRow() + 1;
  hoja.getRange(fila, 1).setNumberFormat('@').setValue(CUPON_BIENVENIDA.codigo);
  hoja.getRange(fila, 2).setValue(CUPON_BIENVENIDA.tipo);
  hoja.getRange(fila, 3).setValue(CUPON_BIENVENIDA.valor);
  hoja.getRange(fila, 4).setValue('Por correo');
  hoja.getRange(fila, 6).insertCheckboxes();
  hoja.getRange(fila, 6).setValue(true);
  hoja.getRange(fila, 7).setValue(0);
  hoja.getRange(fila, 9).setNumberFormat('@').setValue('Pop-up de bienvenida');
  hoja.getRange(fila, 11).setValue(new Date()).setNumberFormat('dd-MM-yyyy HH:mm');
  SpreadsheetApp.flush();
}

// Un mismo correo escrito distinto (mayúsculas, puntos o +algo en Gmail) cuenta como el mismo.
function normalizarCorreo(c) {
  let x = String(c || '').trim().toLowerCase();
  const m = x.match(/^([^@\s]+)@([^@\s]+)$/);
  if (!m) return x;
  let usuario = m[1], dominio = m[2];
  if (dominio === 'gmail.com' || dominio === 'googlemail.com') {
    dominio = 'gmail.com';
    usuario = usuario.split('+')[0].replace(/\./g, '');
  }
  return usuario + '@' + dominio;
}

function hojaUsos() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let hoja = ss.getSheetByName(HOJA_USOS);
  if (!hoja) {
    hoja = ss.insertSheet(HOJA_USOS);
    hoja.getRange(1, 1, 1, 4).setValues([['Código', 'Correo', 'Pedido', 'Fecha']]).setFontWeight('bold');
    hoja.setFrozenRows(1);
  }
  return hoja;
}

function correoYaUsoCupon(codigo, correo) {
  const clave = normalizarCorreo(correo);
  if (!clave) return false;
  const hoja = hojaUsos();
  const n = hoja.getLastRow();
  if (n < 2) return false;
  const v = hoja.getRange(2, 1, n - 1, 2).getValues();
  for (let i = 0; i < v.length; i++) {
    if (normalizarCodigo(v[i][0]) === codigo && normalizarCorreo(v[i][1]) === clave) return true;
  }
  return false;
}

// Devuelve '' si el cupón sirve, o el motivo si no.
function evaluarCupon(c, correo) {
  if (!c.activo) return 'Este cupón no está activo.';
  if (c.vence && new Date().getTime() > c.vence.getTime() + 24 * 3600 * 1000) return 'Este cupón ya venció.';
  if (c.unico && c.usos >= 1) return 'Este cupón ya fue usado.';
  if (c.porCorreo && correo && correoYaUsoCupon(c.codigo, correo)) return 'Este cupón ya fue usado con tu correo.';
  if (!c.tipo) return 'Este cupón no está disponible.';
  if (c.tipo !== 'Envío gratis' && !(c.valor > 0)) return 'Este cupón no está disponible.';
  if (c.tipo === 'Porcentaje' && c.valor > 100) return 'Este cupón no está disponible.';
  return '';
}

function descripcionCupon(c) {
  if (c.tipo === 'Porcentaje') return c.valor + '% de descuento en tu álbum';
  if (c.tipo === 'Monto') return formatearMonto(c.valor) + ' de descuento en tu álbum';
  return 'Envío gratis';
}

// Descuento sobre el álbum (copias) y/o sobre el envío. El resto (carta, papel) no se descuenta.
function calcularDescuento(c, subtotal, costoEnvio, esRetiro) {
  const sub = Math.max(0, Number(subtotal) || 0);
  if (c.tipo === 'Porcentaje') return { album: Math.floor(sub * c.valor / 100), envio: 0 };
  if (c.tipo === 'Monto') return { album: Math.min(Math.floor(c.valor), sub), envio: 0 };
  if (c.tipo === 'Envío gratis') return { album: 0, envio: esRetiro ? 0 : Math.max(0, Number(costoEnvio) || 0) };
  return { album: 0, envio: 0 };
}

// Pregunta del checkout: ¿sirve este cupón? (no lo gasta)
function validarCuponPublico(data) {
  const codigo = normalizarCodigo(data.codigo);
  if (!codigo) return { ok: false, error: 'Escribe tu cupón.' };
  const c = buscarCupon(codigo);
  if (!c) return { ok: false, error: 'No encontramos ese cupón. Revisa que esté bien escrito.' };
  const motivo = evaluarCupon(c, data.correo);
  if (motivo) return { ok: false, error: motivo };
  return { ok: true, codigo: c.codigo, tipo: c.tipo, valor: c.valor, descripcion: descripcionCupon(c) };
}

// Se llama dentro del bloqueo de doPost, cuando el pedido ya quedó guardado.
function registrarUsoCupon(c, numPedido, correo) {
  if (c.porCorreo && correo) {
    const u = hojaUsos();
    const f = u.getLastRow() + 1;
    u.getRange(f, 1).setNumberFormat('@').setValue(c.codigo);
    u.getRange(f, 2).setNumberFormat('@').setValue(normalizarCorreo(correo));
    u.getRange(f, 3).setNumberFormat('@').setValue(numPedido);
    u.getRange(f, 4).setValue(new Date()).setNumberFormat('dd-MM-yyyy HH:mm');
  }
  c.hoja.getRange(c.fila, 7).setValue(c.usos + 1);
  c.hoja.getRange(c.fila, 8).setNumberFormat('@').setValue((c.pedidos ? c.pedidos + ', ' : '') + numPedido);
}

// Cupón de un solo uso que se regala al dejar una reseña (uno por pedido).
function cuponDeResena(pedido, correo, nombre) {
  const bloqueo = LockService.getScriptLock();
  bloqueo.waitLock(30000);
  try {
    const hoja = hojaCupones();
    const n = hoja.getLastRow();
    const origen = 'Reseña ' + pedido;
    const existentes = n >= 2 ? hoja.getRange(2, 1, n - 1, CUPONES_HEADERS.length).getValues() : [];
    let codigo = '';
    for (let i = 0; i < existentes.length; i++) {
      if (String(existentes[i][8]) === origen) {
        const c = buscarCupon(normalizarCodigo(existentes[i][0]));
        return { codigo: c.codigo, descripcion: descripcionCupon(c), vence: c.vence, nuevo: false };
      }
    }
    const letras = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const usados = existentes.map(function (f) { return normalizarCodigo(f[0]); });
    do {
      codigo = 'GRACIAS-';
      for (let k = 0; k < 5; k++) codigo += letras.charAt(Math.floor(Math.random() * letras.length));
    } while (usados.indexOf(codigo) !== -1);

    const vence = new Date(Date.now() + CUPON_RESENA.dias * 24 * 3600 * 1000);
    const fila = n + 1;
    hoja.getRange(fila, 1).setNumberFormat('@').setValue(codigo);
    hoja.getRange(fila, 2).setValue(CUPON_RESENA.tipo);
    hoja.getRange(fila, 3).setValue(CUPON_RESENA.valor);
    hoja.getRange(fila, 4).setValue('Único');
    hoja.getRange(fila, 5).setValue(vence).setNumberFormat('dd-MM-yyyy');
    hoja.getRange(fila, 6).insertCheckboxes();
    hoja.getRange(fila, 6).setValue(true);
    hoja.getRange(fila, 7).setValue(0);
    hoja.getRange(fila, 9).setNumberFormat('@').setValue(origen);
    hoja.getRange(fila, 10).setValue(sinFormula(correo || ''));
    hoja.getRange(fila, 11).setValue(new Date()).setNumberFormat('dd-MM-yyyy HH:mm');
    SpreadsheetApp.flush();
    const c = buscarCupon(codigo);
    return { codigo: codigo, descripcion: descripcionCupon(c), vence: vence, nuevo: true };
  } finally {
    bloqueo.releaseLock();
  }
}

function enviarCorreoCupon(correo, nombre, cupon) {
  if (!correo) return;
  const primer = String(nombre || '').trim().split(/\s+/)[0];
  const saludo = primer ? '¡Gracias, ' + escaparHtml(primer) + '!' : '¡Muchas gracias!';
  const tz = Session.getScriptTimeZone();
  const venceTxt = cupon.vence ? Utilities.formatDate(cupon.vence, tz, 'dd-MM-yyyy') : '';
  const p = function (t) { return '<p style="margin:0 0 16px;font-size:14px;line-height:1.7;color:' + COLOR_INK + ';">' + t + '</p>'; };
  const cuerpo =
    p('Recibimos tu reseña y tu foto, y nos hicieron el día. Como agradecimiento, te regalamos un cupón para tu próxima compra:') +
    '<div style="text-align:center;margin:6px 0 20px;padding:18px;border:1.5px dashed ' + COLOR_AZUL + ';border-radius:12px;background:#F4F8FD;">' +
    '<p style="margin:0 0 6px;font-size:12px;font-weight:700;letter-spacing:.4px;text-transform:uppercase;color:#9a9a9a;">Tu cupón</p>' +
    '<p style="margin:0 0 6px;font-family:Georgia,serif;font-size:30px;letter-spacing:1px;color:' + COLOR_AZUL + ';">' + escaparHtml(cupon.codigo) + '</p>' +
    '<p style="margin:0;font-size:14px;color:' + COLOR_INK + ';">' + escaparHtml(cupon.descripcion) + '</p>' +
    '<p style="margin:6px 0 0;font-size:12px;color:#9a9a9a;">Un solo uso' + (venceTxt ? ' · válido hasta el ' + venceTxt : '') + '</p>' +
    '</div>' +
    '<p style="margin:0 0 6px;text-align:center;"><a href="' + SITIO_URL + '?cupon=' + encodeURIComponent(cupon.codigo) + '" style="display:inline-block;background:' + COLOR_AZUL + ';color:#ffffff;text-decoration:none;font-size:15px;font-weight:700;padding:13px 26px;border-radius:10px;">Usar mi cupón</a></p>';
  MailApp.sendEmail({
    to: correo,
    subject: 'Tu cupón de agradecimiento — ' + NOMBRE_TIENDA,
    htmlBody: construirPlantillaCorreo(saludo, cuerpo),
    name: NOMBRE_TIENDA,
  });
}

// ------------------------------------------------------------------
// Pop-up de bienvenida (nombre + correo → cupón HOLAFOTOS10)
// ------------------------------------------------------------------
function registrarSuscriptor(data) {
  const correo = String(data.correo || '').trim().toLowerCase().slice(0, 120);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(correo)) return { ok: false, error: 'Escribe un correo válido.' };
  const nombre = String(data.nombre || '').replace(/\s+/g, ' ').trim().slice(0, 40);

  const respuesta = { ok: true, cupon: CUPON_BIENVENIDA.codigo, descripcion: CUPON_BIENVENIDA.valor + '% de descuento en tu primera compra' };

  const bloqueo = LockService.getScriptLock();
  bloqueo.waitLock(30000);
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    let hoja = ss.getSheetByName(HOJA_SUSCRIPTORES);
    if (!hoja) {
      hoja = ss.insertSheet(HOJA_SUSCRIPTORES);
      hoja.getRange(1, 1, 1, 4).setValues([['Fecha', 'Nombre', 'Correo', 'Origen']]).setFontWeight('bold');
      hoja.setFrozenRows(1);
    }
    const clave = normalizarCorreo(correo);
    const n = hoja.getLastRow();
    if (n >= 2) {
      const ya = hoja.getRange(2, 3, n - 1, 1).getValues();
      for (let i = 0; i < ya.length; i++) {
        if (normalizarCorreo(ya[i][0]) === clave) return respuesta; // ya estaba: mismo cupón, sin otro correo
      }
    }
    const f = n + 1;
    hoja.getRange(f, 1).setValue(new Date()).setNumberFormat('dd-MM-yyyy HH:mm');
    hoja.getRange(f, 2).setNumberFormat('@').setValue(sinFormula(nombre));
    hoja.getRange(f, 3).setNumberFormat('@').setValue(sinFormula(correo));
    hoja.getRange(f, 4).setValue('Pop-up de bienvenida');
    buscarCupon(CUPON_BIENVENIDA.codigo); // se asegura de que el cupón exista
  } finally {
    bloqueo.releaseLock();
  }

  try { enviarCorreoBienvenida(correo, nombre); } catch (err) { Logger.log('Correo de bienvenida no enviado: ' + err); }
  return respuesta;
}

function enviarCorreoBienvenida(correo, nombre) {
  const primer = String(nombre || '').trim().split(/\s+/)[0];
  const saludo = primer ? '¡Hola, ' + escaparHtml(primer) + '!' : '¡Hola!';
  const p = function (t) { return '<p style="margin:0 0 16px;font-size:14px;line-height:1.7;color:' + COLOR_INK + ';">' + t + '</p>'; };
  const cuerpo =
    p('Gracias por unirte. Aquí está tu descuento para armar tu primer álbum de fotos:') +
    '<div style="text-align:center;margin:6px 0 20px;padding:18px;border:1.5px dashed ' + COLOR_AZUL + ';border-radius:12px;background:#F4F8FD;">' +
    '<p style="margin:0 0 6px;font-size:12px;font-weight:700;letter-spacing:.4px;text-transform:uppercase;color:#9a9a9a;">Tu cupón</p>' +
    '<p style="margin:0 0 6px;font-family:Georgia,serif;font-size:30px;letter-spacing:1px;color:' + COLOR_AZUL + ';">' + CUPON_BIENVENIDA.codigo + '</p>' +
    '<p style="margin:0;font-size:14px;color:' + COLOR_INK + ';">' + CUPON_BIENVENIDA.valor + '% de descuento en tu primera compra</p>' +
    '<p style="margin:6px 0 0;font-size:12px;color:#9a9a9a;">Una vez por correo</p>' +
    '</div>' +
    '<p style="margin:0 0 6px;text-align:center;"><a href="' + SITIO_URL + '?cupon=' + CUPON_BIENVENIDA.codigo + '" style="display:inline-block;background:' + COLOR_AZUL + ';color:#ffffff;text-decoration:none;font-size:15px;font-weight:700;padding:13px 26px;border-radius:10px;">Armar mi álbum</a></p>';
  MailApp.sendEmail({
    to: correo,
    subject: 'Tu 10% de descuento — ' + NOMBRE_TIENDA,
    htmlBody: construirPlantillaCorreo(saludo, cuerpo),
    name: NOMBRE_TIENDA,
  });
}

// ------------------------------------------------------------------
// onEdit (INSTALABLE) — tú cambias el desplegable "Estado" a mano
// ------------------------------------------------------------------
function onEditCambioEstado(e) {
  if (!e || !e.range) return;

  const sheet = e.range.getSheet();
  const fila = e.range.getRow();
  if (sheet.getName() === HOJA_RESENAS) return; // la pestaña de reseñas no manda correos
  if (sheet.getName() === HOJA_CARRITOS) return; // la de carritos tampoco
  if (fila === 1) return; // ignorar edición de headers

  const cols = obtenerColumnas(sheet);
  if (e.range.getColumn() !== cols.estado) return; // solo nos importa la columna Estado

  const nuevoEstado = String(e.range.getValue() || '').trim();
  const estadoAnterior = e.oldValue ? String(e.oldValue).trim() : '';

  if (!nuevoEstado || nuevoEstado === estadoAnterior) return; // sin cambio real
  if (ESTADOS_VALIDOS.indexOf(nuevoEstado) === -1) return; // valor raro, ignorar
  if (nuevoEstado === 'Verificando') return; // ese correo ya se manda en doPost

  const valores = sheet.getRange(fila, 1, 1, sheet.getLastColumn()).getValues()[0];
  // Lee una columna solo si existe (las nuevas son tolerantes).
  const leer = function (clave) { return cols[clave] ? valores[cols[clave] - 1] : ''; };

  const correo = leer('correo');
  const nombre = leer('nombre');
  if (!correo) return;

  enviarCorreoCliente(correo, nombre, nuevoEstado, {
    numPedido: leer('pedido'),
    seguimiento: leer('seguimiento'),
    producto: leer('producto'),
    cantidad: leer('cantidad'),
    precio: leer('precio'),
    envio: leer('envio'),
    total: leer('total'),
    cupon: leer('cupon'),
    descuento: leer('descuento'),
    tipoEntrega: leer('tipoEntrega'),
    numFotos: contarFotosTexto(leer('fotos')),
  });

  Logger.log('✅ Correo de estado "' + nuevoEstado + '" enviado a ' + correo);
}

// ------------------------------------------------------------------
// Columnas — busca los índices según los headers de la fila 1
// ------------------------------------------------------------------
function obtenerColumnas(sheet) {
  const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0]
    .map(function (h) { return String(h).trim(); });

  // Obligatorias: sin ellas el script no puede guardar bien un pedido.
  const definicion = [
    ['fecha', 'Fecha'],
    ['pedido', 'N° Pedido'],
    ['estado', 'Estado'],
    ['seguimiento', 'N° de seguimiento'],
    ['nombre', 'Nombre'],
    ['apellido', 'Apellido'],
    ['correo', 'Correo'],
    ['telefono', 'Teléfono'],
    ['tipoEntrega', 'Tipo de Entrega'],
    ['region', 'Región'],
    ['comuna', 'Comuna'],
    ['direccion', 'Dirección'],
    ['depto', 'Depto / Block / Torre'],
    ['cantidad', 'Cantidad'],
    ['total', 'Total'],
    ['fotos', 'Links Fotos'],
    ['comprobante', 'Link Comprobante de pago'],
  ];

  const cols = {};
  const faltantes = [];
  definicion.forEach(function (par) {
    const clave = par[0];
    const textoEsperado = par[1];
    const indice = headers.indexOf(textoEsperado) + 1;
    cols[clave] = indice;
    if (!indice) faltantes.push(textoEsperado);
  });

  if (faltantes.length) {
    throw new Error(
      'No encontré estos encabezados exactos en la fila 1: "' + faltantes.join('", "') + '". ' +
      'Los headers que SÍ encontré en tu Sheet son: "' + headers.join('", "') + '".'
    );
  }

  // Tolerantes (0 = no existe): el pedido se guarda igual y se avisa en el registro.
  cols.producto = headers.indexOf('Producto') + 1;
  cols.precio = headers.indexOf('Precio') + 1;
  cols.envio = headers.indexOf('Envío') + 1;
  cols.mensaje = (headers.indexOf('Mensaje') + 1) || (headers.indexOf('Notas') + 1);
  cols.cupon = headers.indexOf('Cupón') + 1;
  cols.descuento = headers.indexOf('Descuento') + 1;

  const sinColumna = [];
  if (!cols.producto) sinColumna.push('Producto');
  if (!cols.precio) sinColumna.push('Precio');
  if (!cols.envio) sinColumna.push('Envío');
  if (!cols.mensaje) sinColumna.push('Mensaje');
  if (!cols.cupon) sinColumna.push('Cupón');
  if (!cols.descuento) sinColumna.push('Descuento');
  if (sinColumna.length) {
    Logger.log('⚠️ Faltan estas columnas en el Sheet (no se guardan, pero sí llegan al correo interno): ' + sinColumna.join(', '));
  }

  return cols;
}

// ------------------------------------------------------------------
// Datos del pedido — convierte lo que manda el sitio en lo que se guarda
// ------------------------------------------------------------------
function construirDatosPedido(data, cuponRes) {
  // Tipo de entrega: el sitio manda 'Retiro' | 'Envío a domicilio' | 'Envío a sucursal'
  // y si el envío va pagado en la transferencia (envioPagado).
  const tipoSitio = String(data.tipoEntrega || 'Envío a domicilio');
  const esRetiro = tipoSitio === 'Retiro';

  const cantidad = Number(data.cantidad || 1);
  const totalSitio = Number(data.total || 0);

  // Con el sitio antiguo no venía "subtotal": todo el total era el producto.
  const subtotal = (data.subtotal !== undefined && data.subtotal !== null) ? Number(data.subtotal) : totalSitio;
  const tieneCarta = data.carta === true;
  const tieneRegalo = data.papelRegalo === true;
  const precioCarta = tieneCarta ? Number(data.precioCarta || 0) : 0;
  const precioRegalo = tieneRegalo ? Number(data.precioRegalo || 0) : 0;
  const costoRef = esRetiro ? 0 : Number(data.costoEnvio || 0);

  // Cupón (ya validado en doPost). El descuento lo calcula SIEMPRE el servidor.
  const alertas = [];
  let descAlbum = 0, descEnvio = 0, envioGratis = false, cuponTexto = '';
  if (cuponRes) {
    if (cuponRes.cupon) {
      const d = calcularDescuento(cuponRes.cupon, subtotal, costoRef, esRetiro);
      descAlbum = d.album;
      descEnvio = d.envio;
      envioGratis = cuponRes.cupon.tipo === 'Envío gratis' && !esRetiro;
      cuponTexto = cuponRes.codigo;
      if (cuponRes.cupon.tipo === 'Envío gratis' && esRetiro) {
        alertas.push('El cupón ' + cuponRes.codigo + ' es de envío gratis pero el pedido es con retiro: no se descontó nada.');
      }
    } else {
      cuponTexto = cuponRes.codigo + ' (NO VÁLIDO)';
      alertas.push('El cliente usó el cupón ' + cuponRes.codigo + ' pero NO era válido (' + cuponRes.motivo + '). No se aplicó el descuento: revisa lo que transfirió.');
    }
  }

  // Tipo de entrega. Con envío gratis por cupón el envío va "pagado" (lo pagas tú a Blue Express).
  let tipoEntrega;
  if (esRetiro) tipoEntrega = ENTREGA.RETIRO;
  else if (tipoSitio === 'Envío a sucursal') tipoEntrega = ENTREGA.SUCURSAL;
  else tipoEntrega = (data.envioPagado === true || envioGratis) ? ENTREGA.DOM_PAGADO : ENTREGA.DOM_PAGAR;

  const precio = subtotal + precioCarta + precioRegalo;
  const enviaPagado = (data.envioPagado === true) || envioGratis;
  const envio = (enviaPagado && !esRetiro) ? costoRef : 0;
  const descuento = descAlbum + descEnvio;
  const totalCalculado = precio + envio - descuento;
  const total = totalSitio || totalCalculado;
  if (totalSitio && totalSitio !== totalCalculado) {
    Logger.log('⚠️ El total del sitio (' + totalSitio + ') no coincide con el calculado (' + totalCalculado + '). Se guarda el del sitio.');
    alertas.push('El total que mandó el sitio (' + formatearMonto(totalSitio) + ') no coincide con el calculado (' + formatearMonto(totalCalculado) + '). Se guardó el del sitio: revisa la transferencia.');
  }
  if (envioGratis) {
    alertas.push('ENVÍO GRATIS por cupón ' + cuponRes.codigo + ': despáchalo con el envío PAGADO por ti (valor ref. ' + formatearMonto(costoRef) + ').');
  }

  const numFotos = contarFotosObjeto(data.fotos) || 40;
  const producto = 'Álbum ' + numFotos + ' fotos con portada personalizada' +
    (tieneCarta ? ' + carta' : '') +
    (tieneRegalo ? ' + envuelto en papel de regalo' : '');

  const cartaMensaje = tieneCarta ? String(data.cartaMensaje || '').trim() : '';
  const cartaFirma = tieneCarta ? String(data.cartaFirma || '').trim() : '';
  let mensaje = cartaMensaje;
  if (cartaMensaje && cartaFirma) mensaje += '\n\nFirma: ' + cartaFirma;
  else if (!cartaMensaje && cartaFirma) mensaje = 'Firma: ' + cartaFirma;

  return {
    producto: producto,
    cantidad: cantidad,
    precio: precio,
    envio: envio,
    costoEnvioRef: Number(data.costoEnvio || 0), // referencia (aprox.) para los "por pagar"
    total: total,
    tipoEntrega: tipoEntrega,
    regalo: tieneRegalo,
    tieneCarta: tieneCarta,
    cartaMensaje: cartaMensaje,
    cartaFirma: cartaFirma,
    mensaje: mensaje,
    numFotos: numFotos,
    descuento: descuento,
    cuponTexto: cuponTexto,
    envioGratis: envioGratis,
    alertas: alertas,
  };
}

// Clasifica el texto de "Tipo de Entrega". Reconoce los 4 textos nuevos y también
// los valores antiguos de pedidos viejos ('Retiro', 'Envío a domicilio', 'Envío a sucursal').
function modoEntrega(texto) {
  const t = String(texto || '').toLowerCase();
  if (t.indexOf('punto blue') !== -1 || t.indexOf('sucursal') !== -1) return 'sucursal';
  if (t.indexOf('temuco') !== -1 || t === 'retiro') return 'retiro';
  if (t.indexOf('pagar ahora') !== -1) return 'domicilio_pagado';
  return 'domicilio_pagar'; // "Envío a domicilio, pagar al recibir" y el antiguo "Envío a domicilio"
}

// Cómo se paga el envío, en palabras.
function descripcionEnvio(modo, envio, costoRef) {
  if (modo === 'retiro') return 'Gratis (retiro en Temuco)';
  if (Number(envio) > 0) return formatearMonto(envio) + ' (pagado en la compra)';
  return 'Por pagar al recibir' + (Number(costoRef) > 0 ? ' (aprox. ' + formatearMonto(costoRef) + ')' : '');
}

// ------------------------------------------------------------------
// Helpers de datos
// ------------------------------------------------------------------
function generarNumeroPedido(fecha) {
  const tz = Session.getScriptTimeZone();
  // Formato: AAMMDD-HHMM-X (ej: 260925-0050-7)
  const fechaTexto = Utilities.formatDate(fecha, tz, 'yyMMdd-HHmm');
  const extra = Math.floor(Math.random() * 10);
  return fechaTexto + '-' + extra;
}

function formatearFotos(fotos) {
  if (!fotos) return '';
  return Object.keys(fotos)
    .map(function (k) { return k + ': ' + fotos[k]; })
    .join('\n');
}

function formatearMonto(valor) {
  const n = Number(valor || 0);
  return '$' + n.toLocaleString('es-CL');
}

// Escapa texto de usuario antes de meterlo en HTML (los mensajes de la carta son texto libre).
function escaparHtml(texto) {
  return String(texto === undefined || texto === null ? '' : texto)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function conSaltos(texto) {
  return escaparHtml(texto).replace(/\r?\n/g, '<br>');
}

// ------------------------------------------------------------------
// Correo interno (a David) — todos los datos + links, apenas hay compra
// ------------------------------------------------------------------
function enviarCorreoInterno(numPedido, data, direccionCompleta, pedido) {
  const modo = modoEntrega(pedido.tipoEntrega);

  const filaDireccion = [
    'Dirección del cliente',
    [direccionCompleta, data.comuna, data.region].filter(Boolean).join(', '),
  ];

  const filas = [
    ['Nombre', (data.nombre || '') + ' ' + (data.apellido || '')],
    ['Correo', data.correo || ''],
    ['Teléfono', data.telefono || ''],
    ['Producto', pedido.producto],
    ['Cantidad', pedido.cantidad],
    ['Precio', formatearMonto(pedido.precio)],
    ['Envío', descripcionEnvio(modo, pedido.envio, pedido.costoEnvioRef)],
    pedido.cuponTexto ? ['Cupón', pedido.cuponTexto + (pedido.descuento ? ' (−' + formatearMonto(pedido.descuento) + ')' : '')] : null,
    ['Total transferido', formatearMonto(pedido.total)],
    ['Tipo de entrega', pedido.tipoEntrega],
    filaDireccion,
  ];

  const filasHtml = filas.filter(Boolean).map(function (par) {
    return '<tr>' +
      '<td style="padding:4px 14px 4px 0;font-size:13px;color:#5b6b86;white-space:nowrap;vertical-align:top;">' + par[0] + '</td>' +
      '<td style="padding:4px 0;font-size:13px;color:' + COLOR_INK + ';font-weight:600;">' + escaparHtml(par[1]) + '</td>' +
      '</tr>';
  }).join('');

  // Lo que hay que preparar aparte del álbum
  const avisos = [];
  (pedido.alertas || []).forEach(function (t) {
    avisos.push('<p style="margin:0 0 8px;font-size:13px;font-weight:700;color:#C43B3B;">⚠️ ' + escaparHtml(t) + '</p>');
  });
  if (pedido.regalo) {
    avisos.push('<p style="margin:0 0 6px;font-size:14px;font-weight:700;color:' + COLOR_INK + ';">🎁 Envolver en papel de regalo</p>');
  }
  if (pedido.cartaMensaje || pedido.cartaFirma) {
    avisos.push(
      '<p style="margin:10px 0 6px;font-size:14px;font-weight:700;color:' + COLOR_INK + ';">✉️ Carta personalizada</p>' +
      '<div style="border:1px solid ' + COLOR_LINEA + ';border-radius:8px;padding:12px 14px;background:#F5FAFE;font-size:14px;line-height:1.6;color:' + COLOR_INK + ';">' +
      conSaltos(pedido.cartaMensaje) +
      (pedido.cartaFirma ? '<p style="margin:12px 0 0;font-family:Georgia,serif;font-style:italic;font-size:16px;">' + escaparHtml(pedido.cartaFirma) + '</p>' : '') +
      '</div>' +
      '<p style="margin:6px 0 0;font-size:12px;color:#9a9a9a;">El .py adjunto la guarda también como CARTA.txt.</p>'
    );
  }
  const avisosHtml = avisos.length
    ? '<div style="margin:0 0 22px;padding:14px;border:1px solid ' + COLOR_CELESTE + ';border-radius:10px;background:#ffffff;">' +
      '<p style="margin:0 0 10px;font-size:12px;font-weight:700;color:' + COLOR_AZUL + ';text-transform:uppercase;letter-spacing:.3px;">Para preparar</p>' +
      avisos.join('') + '</div>'
    : '';

  const fotos = data.fotos || {};
  const fotosHtml = Object.keys(fotos).map(function (k) {
    return '<tr>' +
      '<td style="padding:3px 14px 3px 0;font-size:13px;color:#5b6b86;white-space:nowrap;">' + escaparHtml(k) + '</td>' +
      '<td style="padding:3px 0;font-size:13px;"><a href="' + escaparHtml(fotos[k]) + '" style="color:' + COLOR_AZUL + ';">Ver foto →</a></td>' +
      '</tr>';
  }).join('');

  const comprobanteHtml = data.comprobanteUrl
    ? '<p style="margin:22px 0 8px;font-size:13px;font-weight:700;color:' + COLOR_AZUL + ';text-transform:uppercase;letter-spacing:.3px;">Comprobante de pago</p>' +
      '<a href="' + escaparHtml(data.comprobanteUrl) + '"><img src="' + escaparHtml(data.comprobanteUrl) + '" width="600" style="width:100%;max-width:600px;height:auto;border:1px solid ' + COLOR_LINEA + ';border-radius:8px;display:block;"></a>'
    : '<p style="margin:22px 0 0;font-size:14px;color:#C43B3B;font-weight:700;">⚠️ No llegó un comprobante de pago con este pedido.</p>';

  const cuerpo =
    '<p style="margin:0 0 18px;font-size:14px;line-height:1.6;color:' + COLOR_INK + ';">Nueva compra recibida — pedido <b>' + numPedido + '</b>.</p>' +
    '<table style="border-collapse:collapse;margin-bottom:20px;">' + filasHtml + '</table>' +
    avisosHtml +
    '<p style="margin:0 0 10px;font-size:14px;line-height:1.6;color:' + COLOR_INK + ';">Descarga el archivo <b>.py</b> adjunto y ejecútalo: arma la carpeta del pedido, baja todas las fotos y el comprobante, y genera el sobre listo para imprimir.</p>' +
    '<p style="margin:0 0 8px;font-size:13px;font-weight:700;color:' + COLOR_AZUL + ';text-transform:uppercase;letter-spacing:.3px;">Fotos del álbum</p>' +
    '<table style="border-collapse:collapse;">' + fotosHtml + '</table>' +
    comprobanteHtml;

  const scriptPy = construirScriptPedido(numPedido, data, direccionCompleta, pedido);
  const adjunto = Utilities.newBlob(scriptPy, 'text/x-python', 'pedido_' + numPedido + '.py');

  MailApp.sendEmail({
    to: CORREO_TIENDA,
    subject: 'Nueva compra — ' + numPedido + ' (' + (data.nombre || '') + ' ' + (data.apellido || '') + ')',
    htmlBody: construirPlantillaCorreo('Nueva compra 🎉', cuerpo),
    name: NOMBRE_TIENDA,
    attachments: [adjunto],
  });
}

function construirScriptPedido(numPedido, data, direccionCompleta, pedido) {
  const tz = Session.getScriptTimeZone();
  const fecha = Utilities.formatDate(new Date(), tz, 'dd-MM-yyyy');
  const nombreCompleto = ((data.nombre || '') + ' ' + (data.apellido || '')).trim();
  const modo = modoEntrega(pedido.tipoEntrega);

  const valores = {
    '__NUM_PEDIDO__': numPedido,
    '__FECHA__': fecha,
    '__NOMBRE_COMPLETO__': JSON.stringify(String(nombreCompleto)),
    '__TIPO_ENTREGA__': JSON.stringify(String(pedido.tipoEntrega)),
    '__DIRECCION__': JSON.stringify(String(data.direccion || '')),
    '__DEPTO__': JSON.stringify(String(data.depto || '')),
    '__COMUNA__': JSON.stringify(String(data.comuna || '')),
    '__REGION__': JSON.stringify(String(data.region || '')),
    '__CORREO__': JSON.stringify(String(data.correo || '')),
    '__TELEFONO__': JSON.stringify(String(data.telefono || '')),
    '__CANTIDAD__': JSON.stringify(String(String(pedido.cantidad))),
    '__PRODUCTO_JSON__': JSON.stringify(pedido.producto),
    '__PRECIO__': JSON.stringify(String(formatearMonto(pedido.precio))),
    '__ENVIO__': JSON.stringify(String(descripcionEnvio(modo, pedido.envio, pedido.costoEnvioRef))),
    '__TOTAL__': JSON.stringify(String(formatearMonto(pedido.total))),
    '__REGALO__': pedido.regalo ? 'True' : 'False',
    '__MENSAJE_JSON__': JSON.stringify(pedido.cartaMensaje),
    '__FIRMA_JSON__': JSON.stringify(pedido.cartaFirma),
    '__COMPROBANTE_URL__': JSON.stringify(String(data.comprobanteUrl || '')),
    '__FOTOS_DICT__': JSON.stringify(data.fotos || {}, null, 4),
  };

  let script = PLANTILLA_PEDIDO_PY;
  // Una sola pasada: lo que escribe un cliente nunca se vuelve a reemplazar.
  script = script.replace(/__[A-Z_]+?__/g, function (m) {
    return Object.prototype.hasOwnProperty.call(valores, m) ? valores[m] : m;
  });
  return script;
}

// ------------------------------------------------------------------
// Correos al cliente, uno por cada estado del pedido
// ------------------------------------------------------------------
function enviarCorreoCliente(correo, nombre, estado, extra) {
  if (!correo) return;
  extra = extra || {};

  const numFotos = extra.numFotos || 40;
  const resumenProducto = 'álbum de ' + numFotos + ' fotos con portada personalizada';

  const contenido = contenidoPorEstado(estado, nombre, extra, resumenProducto);
  if (!contenido) return;

  // En el correo de entrega no se repite el resumen del pedido: la reseña es lo importante.
  const cuerpoConResumen = contenido.cuerpo + (estado === 'Recibido' ? '' : construirResumenPedido(extra, resumenProducto));

  MailApp.sendEmail({
    to: correo,
    subject: contenido.asunto,
    htmlBody: construirPlantillaCorreo(contenido.saludo, cuerpoConResumen),
    name: NOMBRE_TIENDA,
  });
}

function contarFotosObjeto(fotosObj) {
  return Object.keys(fotosObj || {}).filter(function (k) { return /^Foto \d+/i.test(k); }).length;
}

function contarFotosTexto(texto) {
  if (!texto) return 0;
  return String(texto).split('\n').filter(function (linea) { return /^Foto \d+/i.test(linea.trim()); }).length;
}

function construirResumenPedido(extra, resumenProducto) {
  const tipoEntrega = extra.tipoEntrega || ENTREGA.DOM_PAGAR;
  const modo = modoEntrega(tipoEntrega);
  const linea = function (texto) {
    return '<p style="margin:0 0 3px;font-size:13px;color:' + COLOR_INK + ';">' + texto + '</p>';
  };

  // Pedidos antiguos no tenían la columna Producto: se arma el texto de siempre.
  const producto = String(extra.producto || '').trim() || resumenProducto;
  const productoCapitalizado = producto.charAt(0).toUpperCase() + producto.slice(1);

  const filas = [linea(escaparHtml(productoCapitalizado)), linea('Cantidad: ' + (extra.cantidad || 1))];

  if (Number(extra.precio) > 0) filas.push(linea('Precio: ' + formatearMonto(extra.precio)));

  if (modo === 'retiro') {
    filas.push(linea('Retiro en tienda (' + DIRECCION_RETIRO + ')'));
  } else {
    filas.push(linea('Entrega: ' + escaparHtml(tipoEntrega)));
    filas.push(linea('Envío: ' + descripcionEnvio(modo, extra.envio, extra.costoEnvioRef)));
  }

  const cuponLimpio = String(extra.cupon || '').replace(/\s*\(NO VÁLIDO\)\s*$/, '');
  if (cuponLimpio && Number(extra.descuento) > 0 && String(extra.cupon).indexOf('NO VÁLIDO') === -1) {
    filas.push(linea('Cupón ' + escaparHtml(cuponLimpio) + ': −' + formatearMonto(extra.descuento)));
  }

  return '' +
    '<div style="margin-top:22px;padding-top:16px;border-top:1px solid ' + COLOR_LINEA + ';">' +
    '<p style="margin:0 0 8px;font-size:11px;font-weight:700;color:#9a9a9a;text-transform:uppercase;letter-spacing:.4px;">Resumen de tu pedido</p>' +
    filas.join('') +
    '<p style="margin:0 0 10px;font-size:13px;color:' + COLOR_INK + ';"><b>Total transferido: ' + formatearMonto(extra.total) + '</b></p>' +
    '<p style="margin:0;font-size:12px;color:#9a9a9a;">N° de pedido: ' + escaparHtml(extra.numPedido) + '</p>' +
    '</div>';
}

function contenidoPorEstado(estado, nombre, extra, resumenProducto) {
  const primerNombre = String(nombre || '').trim().split(/\s+/)[0] || '';
  const saludo = primerNombre ? ('¡Hola, ' + escaparHtml(primerNombre) + '!') : '¡Hola!';
  const p = function (texto) {
    return '<p style="margin:0 0 16px;font-size:14px;line-height:1.7;color:' + COLOR_INK + ';">' + texto + '</p>';
  };
  const modo = modoEntrega(extra.tipoEntrega);

  switch (estado) {
    case 'Verificando': {
      const avisoRetiro = (modo === 'retiro')
        ? p('Elegiste <b>retiro en tienda</b>: cuando tu álbum esté listo nos pondremos en contacto contigo por <b>WhatsApp</b> (o, en su defecto, por correo) para coordinar el día y la hora del retiro.')
        : '';
      const avisoPorPagar = (modo === 'domicilio_pagar')
        ? p('Recuerda que tu envío es <b>por pagar</b>: lo pagas directamente a Blue Express cuando recibas tu álbum.')
        : '';
      const avisoCarta = extra.cartaMensaje
        ? p('Esta es la <b>carta</b> que vamos a incluir:') +
          '<div style="margin:0 0 16px;border:1px solid ' + COLOR_LINEA + ';border-radius:8px;padding:12px 14px;background:#F5FAFE;font-size:14px;line-height:1.6;color:' + COLOR_INK + ';">' +
          conSaltos(extra.cartaMensaje) +
          (extra.cartaFirma ? '<p style="margin:12px 0 0;font-family:Georgia,serif;font-style:italic;font-size:16px;">' + escaparHtml(extra.cartaFirma) + '</p>' : '') +
          '</div>'
        : '';
      return {
        asunto: 'Recibimos tu pedido — ' + NOMBRE_TIENDA,
        saludo: saludo,
        cuerpo:
          p('Recibimos tu pedido de tu <b>' + resumenProducto + '</b> y estamos comprobando tu transferencia.') +
          p('Este proceso lo hacemos a mano, así que puede tardar un poco. Pronto vas a tener noticias nuestras.') +
          avisoCarta +
          avisoRetiro +
          avisoPorPagar,
      };
    }

    case 'Preparando':
      return {
        asunto: '¡Comenzamos a armar tu álbum! — ' + NOMBRE_TIENDA,
        saludo: saludo,
        cuerpo:
          p('Tu pago fue verificado. Ya comenzamos a trabajar en tu <b>' + resumenProducto + '</b>.'),
      };

    case 'Enviado': {
      if (modo === 'retiro') {
        return {
          asunto: 'Tu álbum está listo — ' + NOMBRE_TIENDA,
          saludo: saludo,
          cuerpo:
            p('¡Tu <b>' + resumenProducto + '</b> ya está listo!') +
            p('Pronto nos pondremos en contacto contigo por <b>WhatsApp</b> (o, en su defecto, por correo) para coordinar el día y la hora en que podamos hacerte entrega de tu álbum.') +
            p('El retiro se hace en <b>Luis Durand 04257 (El Carmen), Temuco</b>.'),
        };
      }
      // El número va como enlace explícito a Blue Express; si no, el correo lo toma por un teléfono (tel:...).
      let seguimientoHtml = '';
      if (extra.seguimiento) {
        const nSeguimiento = String(extra.seguimiento).replace(/\s+/g, '');
        const urlSeguimiento = 'https://www.blue.cl/enviar/seguimiento?n_seguimiento=' + encodeURIComponent(nSeguimiento);
        seguimientoHtml =
          p('Tu número de seguimiento es: <a href="' + urlSeguimiento + '" style="color:' + COLOR_AZUL + ';font-weight:700;">' + escaparHtml(nSeguimiento) + '</a>') +
          '<p style="margin:0 0 16px;"><a href="' + urlSeguimiento + '" style="display:inline-block;background:' + COLOR_AZUL + ';color:#ffffff;text-decoration:none;font-size:14px;font-weight:700;padding:11px 20px;border-radius:8px;">Seguir mi envío</a></p>';
      }
      const destinoTxt = modo === 'sucursal' ? 'al punto Blue Express más cercano a tu dirección' : 'hacia ti';
      const recordatorioPorPagar = (modo === 'domicilio_pagar')
        ? p('Recuerda que el envío es <b>por pagar</b>: lo pagas a Blue Express al recibir tu álbum.')
        : '';
      return {
        asunto: 'Tu álbum está en camino — ' + NOMBRE_TIENDA,
        saludo: saludo,
        cuerpo:
          p('Tu <b>' + resumenProducto + '</b> ya está listo y va en camino ' + destinoTxt + '.') +
          seguimientoHtml +
          recordatorioPorPagar,
      };
    }

    case 'Recibido': {
      const base = SITIO_URL + 'resena.html?pedido=' + encodeURIComponent(String(extra.numPedido || ''));
      const boton = function (texto, url, principal) {
        return '<a href="' + url + '" style="display:inline-block;' +
          (principal ? 'background:' + COLOR_AZUL + ';color:#ffffff;' : 'background:#ffffff;color:' + COLOR_AZUL + ';border:1.5px solid ' + COLOR_AZUL + ';') +
          'text-decoration:none;font-size:15px;font-weight:700;padding:13px 26px;border-radius:10px;">' + texto + '</a>';
      };
      // Cinco estrellas: cada una lleva a la reseña con esa nota ya marcada.
      const estrellas = [1, 2, 3, 4, 5].map(function (n) {
        return '<a href="' + base + '&e=' + n + '" style="text-decoration:none;color:#F2B01E;font-size:34px;line-height:1;padding:0 3px;">&#9733;</a>';
      }).join('');
      const redes = REDES.map(function (r) {
        return '<a href="' + r[1] + '" style="color:' + COLOR_AZUL + ';font-weight:700;text-decoration:none;">' + r[0] + '</a>';
      }).join(' &nbsp;&middot;&nbsp; ');
      const serif = 'font-family:Georgia,\'Times New Roman\',serif;';
      return {
        asunto: '¡Tu álbum ya está en tus manos! — ' + NOMBRE_TIENDA,
        saludo: saludo,
        cuerpo:
          '<img src="' + SITIO_URL + 'assets/img/email-resena.jpg" alt="Álbum de fotos Memoria Mensajera" width="500" style="display:block;width:100%;max-width:500px;height:auto;border:0;border-radius:10px;margin:0 0 22px;">' +
          '<p style="margin:0 0 12px;' + serif + 'font-size:26px;line-height:1.25;color:' + COLOR_INK + ';text-align:center;">¿Qué tal quedó tu álbum?</p>' +
          p('Esperamos que haya sacado más de una sonrisa. Para un emprendimiento pequeño como el nuestro, <b>tu opinión y una foto de tu álbum nos ayudan muchísimo</b> a seguir creciendo. Y como agradecimiento, <b>te regalamos un cupón de descuento</b> para tu próxima compra.') +
          '<p style="margin:6px 0 4px;text-align:center;font-size:12px;font-weight:700;letter-spacing:.4px;text-transform:uppercase;color:#9a9a9a;">Toca una estrella</p>' +
          '<p style="margin:0 0 20px;text-align:center;">' + estrellas + '</p>' +
          '<p style="margin:0 0 6px;text-align:center;">' + boton('Dejar mi reseña y mi foto', base, true) + '</p>' +
          '<p style="margin:0 0 4px;text-align:center;font-size:12px;color:#9a9a9a;">Toma 2 minutos</p>' +
          '<div style="margin-top:26px;padding-top:22px;border-top:1px solid ' + COLOR_LINEA + ';text-align:center;">' +
          '<p style="margin:0 0 14px;' + serif + 'font-size:20px;color:' + COLOR_INK + ';">¿Conoces a alguien que merezca un recuerdo así?</p>' +
          '<p style="margin:0 0 18px;">' + boton('Regalar otro álbum', SITIO_URL, false) + '</p>' +
          '<p style="margin:0;font-size:13px;color:' + COLOR_INK + ';">Síguenos y comparte tu álbum: ' + redes + '</p>' +
          '</div>',
      };
    }

    case 'Cancelado':
      return {
        asunto: 'Tu pedido fue cancelado — ' + NOMBRE_TIENDA,
        saludo: saludo,
        cuerpo:
          p('Tu pedido de tu <b>' + resumenProducto + '</b> fue cancelado.') +
          p('Si crees que esto es un error o tienes alguna duda, escríbenos — con gusto te ayudamos.'),
      };

    default:
      return null;
  }
}

// ------------------------------------------------------------------
// Plantilla HTML común
// ------------------------------------------------------------------
function construirPlantillaCorreo(saludoHtml, cuerpoHtml) {
  return '' +
    '<!DOCTYPE html>' +
    '<html lang="es"><head><meta charset="UTF-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1.0"></head>' +
    '<body style="margin:0;padding:0;background-color:' + COLOR_PAPER + ';font-family:Arial,Helvetica,sans-serif;">' +
    '<table width="100%" cellpadding="0" cellspacing="0" style="background-color:' + COLOR_PAPER + ';padding:36px 0;">' +
    '<tr><td align="center" style="padding:0 20px;">' +
    '<table width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;">' +

    '<tr><td style="text-align:center;padding-bottom:22px;">' +
    '<img src="' + LOGO_COMPLETO + '" alt="' + NOMBRE_TIENDA + '" width="180" style="display:inline-block;width:180px;height:auto;border:0;">' +
    '</td></tr>' +

    '<tr><td>' +
    '<table width="100%" cellpadding="0" cellspacing="0" style="background-color:#ffffff;border:1px solid ' + COLOR_LINEA + ';border-radius:12px;overflow:hidden;">' +

    '<tr><td style="background-color:' + COLOR_CELESTE + ';padding:18px 30px;">' +
    '<p style="margin:0;font-family:Georgia,\'Times New Roman\',serif;font-style:italic;font-size:24px;font-weight:400;color:#1f3a66;">' + saludoHtml + '</p>' +
    '</td></tr>' +

    '<tr><td style="padding:26px 30px 30px;">' +
    cuerpoHtml +
    '</td></tr>' +

    '</table>' +
    '</td></tr>' +

    '<tr><td style="text-align:center;padding-top:26px;">' +
    '<img src="' + LOGO_ICONO + '" alt="" width="26" style="display:inline-block;width:26px;height:auto;opacity:.85;margin-bottom:10px;">' +
    '<p style="margin:0;font-family:Arial,sans-serif;font-size:10.5px;line-height:1.6;color:#9a9a9a;">' +
    '¿Dudas o consultas? Escríbenos a <a href="mailto:' + CORREO_TIENDA + '" style="color:#9a9a9a;">' + CORREO_TIENDA + '</a>' +
    '</p>' +
    '</td></tr>' +

    '</table>' +
    '</td></tr>' +
    '</table>' +
    '</body></html>';
}

// ------------------------------------------------------------------
// PLANTILLA del script de Python que se adjunta en cada compra.
// ------------------------------------------------------------------
const PLANTILLA_PEDIDO_PY = `"""
Memoria Mensajera — Pedido __NUM_PEDIDO__
-----------------------------------------------------------------------
Este archivo se generó solo, con los datos de un pedido puntual.

QUÉ HACE AL EJECUTARLO:
  1. Crea una carpeta con el nombre del pedido, al lado de este archivo.
  2. Descarga adentro la portada + las 40 fotos del álbum (EN PARALELO).
  3. Genera la imagen del sobre (carta 300dpi) lista para imprimir.
  4. Si el pedido trae carta personalizada, la guarda en CARTA.txt.
  5. Si alguna imagen falla, te avisa y permite reintentar con Enter.

USO:
    python pedido___NUM_PEDIDO__.py

Requisito:
    pip install pillow
"""

import os
import threading
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from PIL import Image, ImageDraw, ImageFont

DESCARGAS_EN_PARALELO = 8
TIMEOUT_SEGUNDOS = 20
REINTENTOS = 2

NUM_PEDIDO = "__NUM_PEDIDO__"
FECHA = "__FECHA__"

NOMBRE_COMPLETO = __NOMBRE_COMPLETO__
TIPO_ENTREGA = __TIPO_ENTREGA__
DIRECCION = __DIRECCION__
DEPTO = __DEPTO__
COMUNA = __COMUNA__
REGION = __REGION__

CORREO = __CORREO__
TELEFONO = __TELEFONO__
CANTIDAD = __CANTIDAD__
PRODUCTO = __PRODUCTO_JSON__
PRECIO = __PRECIO__
ENVIO = __ENVIO__
TOTAL = __TOTAL__
PAPEL_DE_REGALO = __REGALO__
MENSAJE_CARTA = __MENSAJE_JSON__
FIRMA_CARTA = __FIRMA_JSON__

COMPROBANTE_URL = __COMPROBANTE_URL__
FOTOS = __FOTOS_DICT__

DPI = 300
CM_A_PX = DPI / 2.54
PT_A_PX = DPI / 72

PAGINA_ANCHO_CM = 21.59
PAGINA_ALTO_CM = 27.94

CAJA_ANCHO_CM = 3.3
CAJA_ALTO_CM = 9.78
CENTRO_X_CM = 15.33
CENTRO_Y_CM = 8.9

AJUSTE_X_PX = 245 + 73 - 149 - 6
AJUSTE_Y_PX = 570 + 6 - 111 + 111 + 110 - 110

TITULO_PT = 25
LINEA_PT = 14
LEADING_ZILLA_PT = 15.5
GAP_TITULO_PT = 6

COLOR_TEXTO = (56, 60, 149)
MOSTRAR_RECUADRO = False
COLOR_RECUADRO = (255, 230, 120)

CARPETA_SCRIPT = os.path.dirname(os.path.abspath(__file__))
CARPETA_FUENTES = os.path.join(CARPETA_SCRIPT, "fuentes")

FUENTES_URLS = {
    "InstrumentSerif-Italic.ttf": "https://raw.githubusercontent.com/google/fonts/main/ofl/instrumentserif/InstrumentSerif-Italic.ttf",
    "ZillaSlab-Medium.ttf": "https://raw.githubusercontent.com/google/fonts/main/ofl/zillaslab/ZillaSlab-Medium.ttf",
}

def limpiar_nombre(texto):
    prohibidos = '<>:"/\\\\|?*'
    limpio = "".join("-" if c in prohibidos else c for c in str(texto))
    return limpio.strip()

def asegurar_fuentes():
    os.makedirs(CARPETA_FUENTES, exist_ok=True)
    rutas = {}
    for nombre_archivo, url in FUENTES_URLS.items():
        ruta = os.path.join(CARPETA_FUENTES, nombre_archivo)
        if not os.path.exists(ruta):
            print(f"  Descargando fuente {nombre_archivo}...")
            urllib.request.urlretrieve(url, ruta)
        rutas[nombre_archivo] = ruta
    return rutas

def descargar(url, destino):
    if not str(url).startswith("https://"):
        return False
    if os.path.exists(destino):
        return True
    for intento in range(REINTENTOS + 1):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
            with urllib.request.urlopen(req, timeout=TIMEOUT_SEGUNDOS) as r:
                datos = r.read()
            if not datos:
                raise ValueError("respuesta vacía")
            with open(destino, "wb") as f:
                f.write(datos)
            return True
        except Exception:
            if intento == REINTENTOS:
                return False

def mostrar_barra(completadas, total, ancho=30):
    frac = completadas / total if total else 1
    llenos = round(ancho * frac)
    barra = "█" * llenos + "░" * (ancho - llenos)
    print(f"\\r  [{barra}] {completadas}/{total} ({frac*100:.0f}%)", end="", flush=True)

def descargar_en_paralelo(items, carpeta):
    total = len(items)
    completadas = 0
    fallidas = []
    lock = threading.Lock()

    def tarea(item):
        nonlocal completadas
        nombre_archivo, url = item
        ok = descargar(url, os.path.join(carpeta, nombre_archivo))
        with lock:
            completadas += 1
            mostrar_barra(completadas, total)
        return nombre_archivo, url, ok

    mostrar_barra(0, total)
    with ThreadPoolExecutor(max_workers=DESCARGAS_EN_PARALELO) as executor:
        for nombre_archivo, url, ok in executor.map(tarea, items):
            if not ok:
                fallidas.append((nombre_archivo, url))
    print()
    return fallidas

def generar_sobre(carpeta):
    fuentes = asegurar_fuentes()

    ancho_px = round(PAGINA_ANCHO_CM * CM_A_PX)
    alto_px = round(PAGINA_ALTO_CM * CM_A_PX)

    centro_x_px = CENTRO_X_CM * CM_A_PX + AJUSTE_X_PX
    centro_y_px = CENTRO_Y_CM * CM_A_PX + AJUSTE_Y_PX

    titulo_px = TITULO_PT * PT_A_PX
    linea_px = LINEA_PT * PT_A_PX
    leading_zilla_px = LEADING_ZILLA_PT * PT_A_PX
    gap_titulo_px = GAP_TITULO_PT * PT_A_PX

    font_titulo = ImageFont.truetype(fuentes["InstrumentSerif-Italic.ttf"], round(titulo_px))
    font_linea = ImageFont.truetype(fuentes["ZillaSlab-Medium.ttf"], round(linea_px))

    lineas_zilla = [NOMBRE_COMPLETO, DIRECCION]
    if DEPTO:
        lineas_zilla.append(DEPTO)
    lineas_zilla.append(f"{COMUNA}, {REGION} - Chile.")

    altura_total = titulo_px + gap_titulo_px + (len(lineas_zilla) - 1) * leading_zilla_px + linea_px

    aux_ancho = round(CAJA_ALTO_CM * CM_A_PX)
    aux_alto = round(CAJA_ANCHO_CM * CM_A_PX)
    aux = Image.new("RGBA", (aux_ancho, aux_alto), (255, 255, 255, 0))
    draw = ImageDraw.Draw(aux)

    cursor_y = (aux_alto - altura_total) / 2
    inicio_x = 0

    draw.text((inicio_x, cursor_y), "Enviar a", font=font_titulo, fill=COLOR_TEXTO)
    cursor_y += titulo_px + gap_titulo_px

    for texto in lineas_zilla:
        draw.text((inicio_x, cursor_y), texto, font=font_linea, fill=COLOR_TEXTO)
        cursor_y += leading_zilla_px

    rotado = aux.rotate(90, expand=True)

    pagina = Image.new("RGB", (ancho_px, alto_px), (255, 255, 255))

    if MOSTRAR_RECUADRO:
        caja_ancho_px = CAJA_ANCHO_CM * CM_A_PX
        caja_alto_px = CAJA_ALTO_CM * CM_A_PX
        draw_pagina = ImageDraw.Draw(pagina)
        draw_pagina.rectangle(
            [
                round(centro_x_px - caja_ancho_px / 2),
                round(centro_y_px - caja_alto_px / 2),
                round(centro_x_px + caja_ancho_px / 2),
                round(centro_y_px + caja_alto_px / 2),
            ],
            fill=COLOR_RECUADRO,
        )

    px = round(centro_x_px - rotado.width / 2)
    py = round(centro_y_px - rotado.height / 2)
    pagina.paste(rotado, (px, py), rotado)

    ruta_salida = os.path.join(carpeta, "SOBRE.png")
    pagina.save(ruta_salida, dpi=(DPI, DPI))
    return ruta_salida

def main():
    nombre_carpeta = limpiar_nombre(f"{FECHA}_{NOMBRE_COMPLETO}_{NUM_PEDIDO}")
    carpeta = os.path.join(CARPETA_SCRIPT, nombre_carpeta)
    os.makedirs(carpeta, exist_ok=True)

    print(f"Pedido {NUM_PEDIDO} — {NOMBRE_COMPLETO}")
    print(f"Carpeta: {carpeta}\\n")

    items = []
    contador_foto = 0
    for etiqueta, url in FOTOS.items():
        if etiqueta.strip().lower() == "portada":
            items.append(("Portada.jpg", url))
        else:
            contador_foto += 1
            items.append((f"foto ({contador_foto}).jpg", url))

    if COMPROBANTE_URL:
        items.append(("Comprobante.jpg", COMPROBANTE_URL))

    if MENSAJE_CARTA or FIRMA_CARTA:
        ruta_carta = os.path.join(carpeta, "CARTA.txt")
        with open(ruta_carta, "w", encoding="utf-8") as f:
            f.write(MENSAJE_CARTA)
            if FIRMA_CARTA:
                f.write("\\n\\nFirma: " + FIRMA_CARTA)
            f.write("\\n")
        print(f"Carta personalizada guardada en {ruta_carta}\\n")

    print(f"Descargando {len(items)} imágenes (portada + {contador_foto} fotos + comprobante)...")
    fallidas = descargar_en_paralelo(items, carpeta)
    print()

    print("Generando el sobre...")
    ruta_sobre = generar_sobre(carpeta)
    print(f"  {ruta_sobre}\\n")

    intento = 1
    while fallidas:
        nombres_fallidos = ", ".join(nombre for nombre, _ in fallidas)
        print(f"  ! No se pudieron descargar {len(fallidas)}: {nombres_fallidos}")
        if intento >= 3:
            print("    Te recomendamos revisar los links disponibles en el Excel para que las descargues a mano.")
            input("\\nPresiona Enter para volver a intentar descargar las imágenes faltantes...")
        else:
            print("    (a veces es un corte de conexión pasajero)")
            input("\\nPresiona Enter para volver a intentar descargar las imágenes faltantes...")
        print()
        print(f"Reintentando {len(fallidas)} imagen(es)...")
        fallidas = descargar_en_paralelo(fallidas, carpeta)
        print()
        intento += 1

    print("=" * 55)
    print("TODO LISTO")
    print(f"Datos de contacto: {CORREO} / {TELEFONO}")
    print(f"Producto: {PRODUCTO}")
    print(f"Tipo de entrega: {TIPO_ENTREGA}")
    direccion_completa = ", ".join(x for x in [DIRECCION, DEPTO, COMUNA, REGION] if x)
    print(f"Dirección del cliente: {direccion_completa}")
    print(f"Cantidad: {CANTIDAD}  —  Precio: {PRECIO}  —  Envío: {ENVIO}  —  Total transferido: {TOTAL}")
    if PAPEL_DE_REGALO:
        print("*** ENVOLVER EN PAPEL DE REGALO ***")
    if MENSAJE_CARTA or FIRMA_CARTA:
        print("*** INCLUYE CARTA PERSONALIZADA (ver CARTA.txt) ***")
    print("=" * 55)
    input("\\nPresiona Enter para cerrar...")

if __name__ == "__main__":
    main()
`;

// ------------------------------------------------------------------
// avisarFallo — el cliente intentó pagar y algo falló (fotos, comprobante, envío).
// Te llega un correo con sus datos para que lo contactes.
// ------------------------------------------------------------------
function avisarFallo(d) {
  const t = function (v) { return String(v || '').slice(0, 300); };
  const cuerpo =
    'Alguien intentó comprar y NO se completó el pedido.\n\n' +
    'Nombre: ' + t(d.nombre) + ' ' + t(d.apellido) + '\n' +
    'Correo: ' + t(d.correo) + '\n' +
    'Teléfono: ' + t(d.telefono) + '\n' +
    'Cantidad: ' + t(d.cantidad) + '\n' +
    'Total: ' + t(d.total) + '\n' +
    'Fotos subidas: ' + t(d.fotosSubidas) + '\n' +
    'Error: ' + t(d.error) + '\n' +
    'Dispositivo: ' + t(d.dispositivo) + '\n\n' +
    'Escríbele para que reintente (o que te mande las fotos por WhatsApp).';
  MailApp.sendEmail(CORREO_TIENDA, '⚠️ Compra fallida: ' + t(d.nombre) + ' ' + t(d.correo), cuerpo);
  return { ok: true };
}


// ==================================================================
// CARRITOS — álbumes en progreso
// ------------------------------------------------------------------
// Apenas la persona deja nombre y correo en el sitio se crea una fila en la
// pestaña "Carritos" (se crea sola). Cada carrito tiene un TOKEN secreto (32
// caracteres al azar): quien tiene el link con el token puede retomar el álbum.
//
// Estados: Comenzó → Fotos subidas → Portada elegida → En pago → Comprado
//          (o Vencido si pasan 72 horas sin comprar).
// La columna "Baja" se llena cuando la persona pide no recibir más correos.
// Los correos de recordatorio los manda procesarCarritos() (trigger cada 10 min).
// Para instalar ese trigger ejecuta UNA vez: instalarTriggerCarritos
// ==================================================================
const HOJA_CARRITOS = 'Carritos';
const PRECIO_ALBUM = 9990; // mantenerlo igual al precio del sitio (PRODUCT.priceFinal)
const CARRITO_VIDA_HORAS = 72; // pasado este tiempo desde que se creó, el carrito vence
const CARRITO_ESTADOS_SITIO = ['Comenzó', 'Fotos subidas', 'Portada elegida', 'En pago']; // los que puede poner el sitio
const CARRITO_ESTADOS_ACTIVOS = CARRITO_ESTADOS_SITIO;
const CARRITO_HORA_DESDE = 8;   // los recordatorios solo salen entre estas horas (hora del script)
const CARRITO_HORA_HASTA = 22;
const CARRITO_CUOTA_MINIMA = 20; // si quedan menos correos que esto en el día, no se mandan recordatorios
const CARRITO_COLS = [
  ['token', 'Token'],
  ['creado', 'Creado'],
  ['actividad', 'Última actividad'],
  ['nombre', 'Nombre'],
  ['correo', 'Correo'],
  ['estado', 'Estado'],
  ['numFotos', 'N° fotos'],
  ['portada', 'Portada (N° de foto)'],
  ['copias', 'Copias'],
  ['carta', 'Carta'],
  ['mensaje', 'Mensaje carta'],
  ['firma', 'Firma'],
  ['regalo', 'Papel de regalo'],
  ['cupon', 'Cupón'],
  ['fotos', 'Fotos (JSON)'],
  ['link', 'Link para retomar'],
  ['mail1', 'Correo 1 (30 min)'],
  ['mail2', 'Correo 2 (2 h)'],
  ['mail3', 'Correo 3 (24 h)'],
  ['baja', 'Baja'],
  ['pedido', 'N° Pedido'],
];

function hojaCarritos() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let hoja = ss.getSheetByName(HOJA_CARRITOS);
  if (!hoja) {
    hoja = ss.insertSheet(HOJA_CARRITOS);
    const h = CARRITO_COLS.map(function (c) { return c[1]; });
    hoja.getRange(1, 1, 1, h.length).setValues([h]).setFontWeight('bold');
    hoja.setFrozenRows(1);
  }
  return hoja;
}

// Índices de columna por clave. Si falta algún encabezado, se agrega al final.
function colsCarritos(hoja) {
  let ultima = hoja.getLastColumn();
  let headers = hoja.getRange(1, 1, 1, ultima).getValues()[0].map(function (x) { return String(x).trim(); });
  const cols = {};
  CARRITO_COLS.forEach(function (par) {
    let i = headers.indexOf(par[1]) + 1;
    if (!i) {
      ultima += 1;
      hoja.getRange(1, ultima).setValue(par[1]).setFontWeight('bold');
      headers.push(par[1]);
      i = ultima;
    }
    cols[par[0]] = i;
  });
  cols._total = hoja.getLastColumn();
  return cols;
}

function carritoTokenValido(t) { return /^[a-f0-9]{32}$/.test(String(t || '')); }
function carritoCorreoValido(c) { return /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(String(c || '')); }
function carritoUrlValida(u) { return typeof u === 'string' && /^https:\/\/[^\s"'<>]{4,400}$/.test(u); }
function carritoFecha(v) { return (Object.prototype.toString.call(v) === '[object Date]' && !isNaN(v.getTime())) ? v : null; }

function buscarFilaCarrito(hoja, cols, token) {
  if (!carritoTokenValido(token)) return 0;
  const n = hoja.getLastRow();
  if (n < 2) return 0;
  const v = hoja.getRange(2, cols.token, n - 1, 1).getValues();
  for (let i = 0; i < v.length; i++) if (String(v[i][0]) === token) return i + 2;
  return 0;
}

function leerFilaCarrito(hoja, cols, fila) {
  return hoja.getRange(fila, 1, 1, cols._total).getValues()[0];
}

function escribirFilaCarrito(hoja, cols, fila, arr) {
  hoja.getRange(fila, 1, 1, cols._total).setValues([arr]);
}

function carritoDatosFotos(texto) {
  try {
    const o = JSON.parse(String(texto || ''));
    return {
      fotos: Array.isArray(o.fotos) ? o.fotos.filter(carritoUrlValida) : [],
      portadaIndex: Number(o.portadaIndex) || 0,
      portadaUrl: carritoUrlValida(o.portadaUrl) ? o.portadaUrl : '',
    };
  } catch (e) {
    return { fotos: [], portadaIndex: 0, portadaUrl: '' };
  }
}

function carritoVencidoPorTiempo(creado, estado, ahora) {
  if (estado === 'Comprado') return false;
  const c = carritoFecha(creado);
  return !!c && (ahora.getTime() - c.getTime()) > CARRITO_VIDA_HORAS * 3600 * 1000;
}

function linkRetomarCarrito(token, conCupon) {
  return SITIO_URL + '?retomar=' + token + (conCupon ? '&cupon=' + CUPON_BIENVENIDA.codigo : '');
}
function linkBajaCarrito(token) { return SITIO_URL + 'baja?t=' + token; }

// ------------------------------------------------------------------
// carrito_iniciar — la persona dejó nombre y correo. Devuelve su token.
// ------------------------------------------------------------------
function carritoIniciar(data) {
  const correo = String(data.correo || '').trim().toLowerCase().slice(0, 120);
  if (!carritoCorreoValido(correo)) return { ok: false, error: 'Escribe un correo válido.' };
  const nombre = String(data.nombre || '').replace(/\s+/g, ' ').trim().slice(0, 40);
  if (nombre.length < 2) return { ok: false, error: 'Escribe tu nombre.' };

  const bloqueo = LockService.getScriptLock();
  bloqueo.waitLock(30000);
  try {
    const hoja = hojaCarritos();
    const cols = colsCarritos(hoja);
    const ahora = new Date();

    let fila = buscarFilaCarrito(hoja, cols, String(data.token || ''));
    if (fila) {
      const arr = leerFilaCarrito(hoja, cols, fila);
      const estado = String(arr[cols.estado - 1]);
      const vencido = estado === 'Vencido' || carritoVencidoPorTiempo(arr[cols.creado - 1], estado, ahora);
      if (estado !== 'Comprado' && !vencido) {
        // Mismo carrito: solo se actualizan los datos de contacto.
        arr[cols.nombre - 1] = sinFormula(nombre);
        arr[cols.correo - 1] = sinFormula(correo);
        arr[cols.actividad - 1] = ahora;
        escribirFilaCarrito(hoja, cols, fila, arr);
        return { ok: true, token: String(data.token), nuevo: false };
      }
    }

    // Carrito nuevo (primera vez, o el anterior ya se compró / venció).
    const token = Utilities.getUuid().replace(/-/g, '').toLowerCase();
    fila = hoja.getLastRow() + 1;
    const arr = [];
    for (let i = 0; i < cols._total; i++) arr.push('');
    arr[cols.token - 1] = token;
    arr[cols.creado - 1] = ahora;
    arr[cols.actividad - 1] = ahora;
    arr[cols.nombre - 1] = sinFormula(nombre);
    arr[cols.correo - 1] = sinFormula(correo);
    arr[cols.estado - 1] = 'Comenzó';
    arr[cols.numFotos - 1] = 0;
    arr[cols.copias - 1] = 1;
    arr[cols.carta - 1] = 'No';
    arr[cols.regalo - 1] = 'No';
    arr[cols.link - 1] = linkRetomarCarrito(token, false);
    // Todo como texto plano, y fechas con formato legible.
    ['token', 'nombre', 'correo', 'mensaje', 'firma', 'fotos', 'link'].forEach(function (k) {
      hoja.getRange(fila, cols[k]).setNumberFormat('@');
    });
    ['creado', 'actividad', 'mail1', 'mail2', 'mail3', 'baja'].forEach(function (k) {
      hoja.getRange(fila, cols[k]).setNumberFormat('dd-MM-yyyy HH:mm');
    });
    escribirFilaCarrito(hoja, cols, fila, arr);
    return { ok: true, token: token, nuevo: true };
  } finally {
    bloqueo.releaseLock();
  }
}

// ------------------------------------------------------------------
// carrito_actualizar — el sitio manda el avance (fotos, portada, extras, estado)
// ------------------------------------------------------------------
function carritoActualizar(data) {
  const bloqueo = LockService.getScriptLock();
  bloqueo.waitLock(30000);
  try {
    const hoja = hojaCarritos();
    const cols = colsCarritos(hoja);
    const fila = buscarFilaCarrito(hoja, cols, String(data.token || ''));
    if (!fila) return { ok: false, codigo: 'no_existe', error: 'Carrito no encontrado.' };
    const arr = leerFilaCarrito(hoja, cols, fila);
    const ahora = new Date();
    const estadoActual = String(arr[cols.estado - 1]);

    if (estadoActual === 'Comprado') return { ok: true, comprado: true };
    if (estadoActual === 'Vencido' || carritoVencidoPorTiempo(arr[cols.creado - 1], estadoActual, ahora)) {
      return { ok: true, vencido: true };
    }

    if (data.estado && CARRITO_ESTADOS_SITIO.indexOf(String(data.estado)) !== -1) {
      arr[cols.estado - 1] = String(data.estado);
    }

    const previo = carritoDatosFotos(arr[cols.fotos - 1]);
    let cambioFotos = false;
    if (Array.isArray(data.fotos)) {
      previo.fotos = data.fotos.filter(carritoUrlValida).slice(0, 60);
      cambioFotos = true;
    }
    if (data.portadaIndex !== undefined) { previo.portadaIndex = Math.max(0, Math.min(60, Math.floor(Number(data.portadaIndex) || 0))); cambioFotos = true; }
    if (data.portadaUrl !== undefined) { previo.portadaUrl = carritoUrlValida(data.portadaUrl) ? data.portadaUrl : ''; cambioFotos = true; }
    if (cambioFotos) {
      arr[cols.fotos - 1] = JSON.stringify(previo);
      arr[cols.numFotos - 1] = previo.fotos.length;
      arr[cols.portada - 1] = previo.portadaIndex || '';
    }

    if (data.copias !== undefined) arr[cols.copias - 1] = Math.max(1, Math.min(10, Math.floor(Number(data.copias) || 1)));
    if (data.carta !== undefined) arr[cols.carta - 1] = data.carta ? 'Sí' : 'No';
    if (data.mensaje !== undefined) arr[cols.mensaje - 1] = sinFormula(String(data.mensaje || '').slice(0, 400));
    if (data.firma !== undefined) arr[cols.firma - 1] = sinFormula(String(data.firma || '').slice(0, 25));
    if (data.regalo !== undefined) arr[cols.regalo - 1] = data.regalo ? 'Sí' : 'No';
    if (data.cupon !== undefined) arr[cols.cupon - 1] = normalizarCodigo(data.cupon);
    arr[cols.actividad - 1] = ahora;

    escribirFilaCarrito(hoja, cols, fila, arr);
    return { ok: true };
  } finally {
    bloqueo.releaseLock();
  }
}

// ------------------------------------------------------------------
// carrito_obtener — la persona vuelve con su token (link del correo o su navegador)
// ------------------------------------------------------------------
function carritoObtener(data) {
  const hoja = hojaCarritos();
  const cols = colsCarritos(hoja);
  const fila = buscarFilaCarrito(hoja, cols, String(data.token || ''));
  if (!fila) return { ok: false, codigo: 'no_existe', error: 'No encontramos ese álbum.' };
  const arr = leerFilaCarrito(hoja, cols, fila);
  const estado = String(arr[cols.estado - 1]);
  const ahora = new Date();
  const comprado = estado === 'Comprado';
  const vencido = !comprado && (estado === 'Vencido' || carritoVencidoPorTiempo(arr[cols.creado - 1], estado, ahora));
  const fotos = carritoDatosFotos(arr[cols.fotos - 1]);

  const res = {
    ok: true,
    estado: estado,
    comprado: comprado,
    vencido: vencido,
    nombre: String(arr[cols.nombre - 1] || ''),
    correo: String(arr[cols.correo - 1] || ''),
    copias: Number(arr[cols.copias - 1]) || 1,
    carta: String(arr[cols.carta - 1]) === 'Sí',
    mensaje: String(arr[cols.mensaje - 1] || ''),
    firma: String(arr[cols.firma - 1] || ''),
    regalo: String(arr[cols.regalo - 1]) === 'Sí',
    fotos: [],
    portadaIndex: 0,
    portadaUrl: '',
  };
  // Las fotos solo se entregan mientras el carrito siga vigente.
  if (!comprado && !vencido) {
    res.fotos = fotos.fotos;
    res.portadaIndex = fotos.portadaIndex;
    res.portadaUrl = fotos.portadaUrl;
  }
  return res;
}

// ------------------------------------------------------------------
// Compra hecha: el carrito pasa a "Comprado" y se cortan los recordatorios.
// Se llama DESPUÉS de soltar el bloqueo de doPost.
// ------------------------------------------------------------------
function marcarCarritoComprado(token, correo, numPedido) {
  const bloqueo = LockService.getScriptLock();
  bloqueo.waitLock(30000);
  try {
    const hoja = hojaCarritos();
    const cols = colsCarritos(hoja);
    let fila = buscarFilaCarrito(hoja, cols, String(token || ''));
    if (!fila && correo) {
      // Sin token: el carrito más reciente de ese correo que no esté comprado.
      const clave = normalizarCorreo(correo);
      const n = hoja.getLastRow();
      if (n >= 2) {
        const v = hoja.getRange(2, 1, n - 1, cols._total).getValues();
        for (let i = v.length - 1; i >= 0; i--) {
          if (normalizarCorreo(v[i][cols.correo - 1]) === clave && String(v[i][cols.estado - 1]) !== 'Comprado') { fila = i + 2; break; }
        }
      }
    }
    if (!fila) return false;
    hoja.getRange(fila, cols.estado).setValue('Comprado');
    hoja.getRange(fila, cols.pedido).setNumberFormat('@').setValue(String(numPedido || ''));
    hoja.getRange(fila, cols.actividad).setValue(new Date()).setNumberFormat('dd-MM-yyyy HH:mm');
    return true;
  } finally {
    bloqueo.releaseLock();
  }
}

// ------------------------------------------------------------------
// Baja — la persona no quiere más recordatorios. Se MARCA (no se borra) para
// no volver a escribirle, en todos los carritos de ese correo.
// ------------------------------------------------------------------
function carritoBaja(data) {
  const bloqueo = LockService.getScriptLock();
  bloqueo.waitLock(30000);
  try {
    const hoja = hojaCarritos();
    const cols = colsCarritos(hoja);
    const fila = buscarFilaCarrito(hoja, cols, String(data.token || ''));
    if (!fila) return { ok: false, error: 'Este enlace no es válido.' };
    const clave = normalizarCorreo(hoja.getRange(fila, cols.correo).getValue());
    const n = hoja.getLastRow();
    const v = hoja.getRange(2, 1, n - 1, cols._total).getValues();
    const ahora = new Date();
    for (let i = 0; i < v.length; i++) {
      if (normalizarCorreo(v[i][cols.correo - 1]) === clave && !carritoFecha(v[i][cols.baja - 1])) {
        hoja.getRange(i + 2, cols.baja).setValue(ahora).setNumberFormat('dd-MM-yyyy HH:mm');
      }
    }
    return { ok: true };
  } finally {
    bloqueo.releaseLock();
  }
}

// ------------------------------------------------------------------
// Trigger: cada 10 minutos revisa los carritos.
//  - Pasadas 72 h sin comprar: estado "Vencido" (y se borra la lista de fotos).
//  - Recordatorios: 30 min, 2 h y 24 h después de la última actividad.
//    Solo al carrito más reciente de cada correo, nunca a quien se dio de baja
//    ni a quien ya compró. Solo entre las 8:00 y las 22:00.
// ------------------------------------------------------------------
function procesarCarritos() {
  const bloqueo = LockService.getScriptLock();
  if (!bloqueo.tryLock(25000)) return;
  const pendientes = []; // correos a enviar (se mandan después de soltar el bloqueo)
  try {
    const hoja = hojaCarritos();
    const n = hoja.getLastRow();
    if (n < 2) return;
    const cols = colsCarritos(hoja);
    const v = hoja.getRange(2, 1, n - 1, cols._total).getValues();
    const ahora = new Date();
    const tz = Session.getScriptTimeZone();
    const hora = Number(Utilities.formatDate(ahora, tz, 'H'));
    const enHorario = hora >= CARRITO_HORA_DESDE && hora < CARRITO_HORA_HASTA;

    // El carrito "principal" de cada correo es el más reciente; y quién se dio de baja.
    const principal = {};
    const bajas = {};
    for (let i = 0; i < v.length; i++) {
      const c = normalizarCorreo(v[i][cols.correo - 1]);
      if (!c) continue;
      if (carritoFecha(v[i][cols.baja - 1])) bajas[c] = true;
      const cr = carritoFecha(v[i][cols.creado - 1]);
      const t = cr ? cr.getTime() : 0;
      if (!(c in principal) || t >= principal[c].t) principal[c] = { i: i, t: t };
    }

    let cuota = 100;
    try { cuota = MailApp.getRemainingDailyQuota(); } catch (e) {}

    for (let i = 0; i < v.length; i++) {
      const f = i + 2;
      const estado = String(v[i][cols.estado - 1]);
      if (estado === 'Comprado' || estado === 'Vencido') continue;

      // 1) Vencimiento
      if (carritoVencidoPorTiempo(v[i][cols.creado - 1], estado, ahora)) {
        hoja.getRange(f, cols.estado).setValue('Vencido');
        hoja.getRange(f, cols.fotos).setValue('');
        continue;
      }

      // 2) Recordatorios
      if (CARRITO_ESTADOS_ACTIVOS.indexOf(estado) === -1) continue;
      const correo = String(v[i][cols.correo - 1] || '').trim();
      const c = normalizarCorreo(correo);
      if (!carritoCorreoValido(correo) || bajas[c] || !principal[c] || principal[c].i !== i) continue;
      if (!enHorario || cuota <= CARRITO_CUOTA_MINIMA) continue;

      const act = carritoFecha(v[i][cols.actividad - 1]);
      if (!act) continue;
      const minInactivo = (ahora.getTime() - act.getTime()) / 60000;
      const m1 = carritoFecha(v[i][cols.mail1 - 1]);
      const m2 = carritoFecha(v[i][cols.mail2 - 1]);
      const m3 = carritoFecha(v[i][cols.mail3 - 1]);
      const minDesde = function (d) { return (ahora.getTime() - d.getTime()) / 60000; };

      let cual = 0;
      if (!m1 && minInactivo >= 30) cual = 1;
      else if (m1 && !m2 && minInactivo >= 120 && minDesde(m1) >= 60) cual = 2;
      else if (m2 && !m3 && minInactivo >= 1440 && minDesde(m2) >= 720) cual = 3;
      if (!cual) continue;

      // Se marca ANTES de enviar: si algo falla, nunca se manda dos veces.
      const colMail = cual === 1 ? cols.mail1 : (cual === 2 ? cols.mail2 : cols.mail3);
      hoja.getRange(f, colMail).setValue(ahora).setNumberFormat('dd-MM-yyyy HH:mm');
      cuota--;
      pendientes.push({
        cual: cual,
        token: String(v[i][cols.token - 1]),
        nombre: String(v[i][cols.nombre - 1] || ''),
        correo: correo,
        numFotos: Number(v[i][cols.numFotos - 1]) || 0,
        copias: Number(v[i][cols.copias - 1]) || 1,
        creado: carritoFecha(v[i][cols.creado - 1]),
      });
    }
    SpreadsheetApp.flush();
  } finally {
    bloqueo.releaseLock();
  }

  pendientes.forEach(function (p) {
    try { enviarCorreoCarrito(p); } catch (err) { Logger.log('Recordatorio ' + p.cual + ' no enviado a ' + p.correo + ': ' + err); }
  });
}

// Se ejecuta UNA vez a mano desde el editor (menú: elegir esta función > Ejecutar).
function instalarTriggerCarritos() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'procesarCarritos') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('procesarCarritos').timeBased().everyMinutes(10).create();
  Logger.log('✅ Trigger instalado: procesarCarritos cada 10 minutos.');
}

// ------------------------------------------------------------------
// Correos de recordatorio
// ------------------------------------------------------------------
function enviarCorreoCarrito(p) {
  const primer = String(p.nombre || '').trim().split(/\s+/)[0];
  const saludo = primer ? '¡Hola, ' + escaparHtml(primer) + '!' : '¡Hola!';
  const tienefotos = p.numFotos > 0;
  const parrafo = function (t) { return '<p style="margin:0 0 16px;font-size:14px;line-height:1.7;color:' + COLOR_INK + ';">' + t + '</p>'; };
  const boton = function (texto, url) {
    return '<p style="margin:6px 0 6px;text-align:center;"><a href="' + url + '" style="display:inline-block;background:' + COLOR_AZUL + ';color:#ffffff;text-decoration:none;font-size:15px;font-weight:700;padding:13px 26px;border-radius:10px;">' + texto + '</a></p>';
  };

  // ¿Le queda el cupón de bienvenida? (una vez por correo)
  let cuponDisponible = true;
  try { cuponDisponible = !correoYaUsoCupon(CUPON_BIENVENIDA.codigo, p.correo); } catch (e) {}
  const subtotal = PRECIO_ALBUM * p.copias;
  const descuento = calcularDescuento({ tipo: CUPON_BIENVENIDA.tipo, valor: CUPON_BIENVENIDA.valor }, subtotal, 0, false).album;
  const precioConCupon = subtotal - descuento;

  const cajaCupon =
    '<div style="text-align:center;margin:6px 0 20px;padding:18px;border:1.5px dashed ' + COLOR_AZUL + ';border-radius:12px;background:#F4F8FD;">' +
    '<p style="margin:0 0 6px;font-size:12px;font-weight:700;letter-spacing:.4px;text-transform:uppercase;color:#9a9a9a;">Tu cupón</p>' +
    '<p style="margin:0 0 6px;font-family:Georgia,serif;font-size:30px;letter-spacing:1px;color:' + COLOR_AZUL + ';">' + CUPON_BIENVENIDA.codigo + '</p>' +
    '<p style="margin:0;font-size:14px;color:' + COLOR_INK + ';">' + CUPON_BIENVENIDA.valor + '% de descuento en tu álbum</p>' +
    '<p style="margin:10px 0 0;font-size:15px;color:' + COLOR_INK + ';">' +
    '<span style="text-decoration:line-through;color:#9a9a9a;">' + formatearMonto(subtotal) + '</span> ' +
    '<b style="color:' + COLOR_AZUL + ';font-size:20px;">' + formatearMonto(precioConCupon) + '</b></p>' +
    '<p style="margin:6px 0 0;font-size:12px;color:#9a9a9a;">Se aplica solo al abrir el enlace. Los extras y el envío se suman aparte.</p>' +
    '</div>';

  let asunto, cuerpo;
  if (p.cual === 1) {
    asunto = 'Tu álbum de fotos te está esperando';
    cuerpo =
      parrafo(tienefotos
        ? 'Dejaste tu álbum a medio camino. Tus fotos siguen guardadas: puedes seguir justo donde lo dejaste.'
        : 'Dejaste tu álbum a medio camino. Armarlo toma solo unos minutos y puedes seguir cuando quieras.') +
      boton(tienefotos ? 'Continuar mi álbum' : 'Armar mi álbum', linkRetomarCarrito(p.token, false));
  } else if (p.cual === 2) {
    asunto = cuponDisponible ? 'Tu álbum con 10% de descuento' : 'Tu álbum sigue esperándote';
    cuerpo =
      parrafo(cuponDisponible
        ? 'Para que termines tu álbum, te recordamos que tienes un descuento:'
        : 'Tu álbum sigue guardado y listo para que lo termines:') +
      (cuponDisponible ? cajaCupon : '') +
      boton(tienefotos ? 'Terminar mi álbum' : 'Armar mi álbum', linkRetomarCarrito(p.token, cuponDisponible));
  } else {
    const tz = Session.getScriptTimeZone();
    const vence = p.creado ? new Date(p.creado.getTime() + CARRITO_VIDA_HORAS * 3600 * 1000) : null;
    const venceTxt = vence ? Utilities.formatDate(vence, tz, 'dd-MM-yyyy') : '';
    asunto = venceTxt ? 'Tus fotos se guardan hasta el ' + venceTxt : 'Último aviso por tu álbum';
    cuerpo =
      parrafo(tienefotos
        ? 'Tus fotos siguen guardadas' + (venceTxt ? ' hasta el <b>' + venceTxt + '</b>' : ' por poco tiempo') + '. Después las eliminamos y habría que subirlas de nuevo.'
        : 'Tu álbum sigue disponible por poco tiempo.') +
      (cuponDisponible ? parrafo('Y todavía puedes usar tu cupón <b>' + CUPON_BIENVENIDA.codigo + '</b> (' + CUPON_BIENVENIDA.valor + '% de descuento): ahora tu álbum queda en <b>' + formatearMonto(precioConCupon) + '</b>.') : '') +
      boton(tienefotos ? 'Terminar mi álbum' : 'Armar mi álbum', linkRetomarCarrito(p.token, cuponDisponible));
  }

  cuerpo += '<p style="margin:22px 0 0;font-size:11px;line-height:1.6;color:#9a9a9a;text-align:center;">' +
    '¿No quieres más recordatorios? <a href="' + linkBajaCarrito(p.token) + '" style="color:#9a9a9a;">Darme de baja</a></p>';

  MailApp.sendEmail({
    to: p.correo,
    subject: asunto,
    htmlBody: construirPlantillaCorreo(saludo, cuerpo),
    name: NOMBRE_TIENDA,
  });
}


// ------------------------------------------------------------------
// Fotos: pasar de carritos/ a ventas/N-PEDIDO/ en R2
// ------------------------------------------------------------------
// Requiere la propiedad del script CLAVE_FOTOS (Configuración del proyecto >
// Propiedades de la secuencia de comandos), igual al secreto CLAVE del Worker.
// No se escribe aquí para que no quede en el repositorio.
const WORKER_FOTOS_URL = 'https://memoria-fotos-r2.memoriamensajera.workers.dev/';

function moverFotosAVentas(fotos, numPedido) {
  if (!fotos || typeof fotos !== 'object') return fotos;
  const clave = PropertiesService.getScriptProperties().getProperty('CLAVE_FOTOS');
  if (!clave) return fotos; // sin clave configurada: se deja todo como estaba

  const unicas = [];
  Object.keys(fotos).forEach(function (k) {
    const u = String(fotos[k] || '');
    if (u.indexOf(WORKER_FOTOS_URL) === 0 && unicas.indexOf(u) === -1) unicas.push(u);
  });

  const nuevo = {};
  for (let i = 0; i < unicas.length; i += 20) {
    const lote = unicas.slice(i, i + 20);
    let urls = [];
    try {
      const res = UrlFetchApp.fetch(WORKER_FOTOS_URL + 'confirmar', {
        method: 'post',
        contentType: 'application/json',
        headers: { 'X-Clave': clave },
        payload: JSON.stringify({ pedido: String(numPedido).replace(/[^A-Za-z0-9_-]/g, '-'), urls: lote }),
        muteHttpExceptions: true,
      });
      const r = JSON.parse(res.getContentText());
      if (r && r.ok && Array.isArray(r.urls)) urls = r.urls;
    } catch (err) { Logger.log('confirmar lote: ' + err); }
    lote.forEach(function (u, j) { if (urls[j]) nuevo[u] = urls[j]; });
  }

  const salida = {};
  Object.keys(fotos).forEach(function (k) { salida[k] = nuevo[fotos[k]] || fotos[k]; });
  return salida;
}
