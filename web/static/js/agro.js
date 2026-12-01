/* AgroDataLab EnviroPro — interacción de la interfaz.
 *
 *  - Menú móvil y avisos descartables.
 *  - Tapiz de datos de la portada (una franja por día, color = humedad o temperatura).
 *  - Gráficas de líneas SVG con lectura al pasar el cursor.
 *  - Visor de gráficas del análisis con transición desde la miniatura.
 *  - Zona de subida de CSV.
 *
 * Las escalas de color coinciden con enviropro/serie.py y estilos.css.
 */
(function () {
  "use strict";

  var reducir = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var fmtFecha = new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "long", year: "numeric" });
  var fmtFechaCorta = new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "short" });
  var fmtMes = new Intl.DateTimeFormat("es-ES", { month: "short" });

  function num(v, dec) {
    if (v === null || v === undefined || isNaN(v)) return "–";
    return Number(v).toLocaleString("es-ES", { minimumFractionDigits: dec, maximumFractionDigits: dec });
  }
  function leerJSON(id) {
    var el = document.getElementById(id);
    return el ? JSON.parse(el.textContent) : null;
  }
  function fechaISO(s) {
    // "2024-01-01" o "2024-01-01T16:00:00+00:00": se interpreta como fecha local.
    var p = s.slice(0, 10).split("-");
    return new Date(+p[0], +p[1] - 1, +p[2]);
  }

  /* ---------------------------------------------------------------- Escalas */
  var ESCALA_HUMEDAD = [
    [0, [234, 223, 192]], [6, [217, 181, 102]], [12, [165, 154, 78]], [20, [95, 138, 90]],
    [28, [46, 115, 105]], [36, [31, 87, 112]], [45, [27, 58, 92]]
  ];
  var ESCALA_TEMPERATURA = [
    [-5, [43, 76, 126]], [3, [94, 143, 184]], [10, [191, 211, 200]], [18, [231, 198, 107]],
    [26, [217, 138, 58]], [36, [168, 50, 42]]
  ];
  function mezclar(escala, v) {
    if (v === null || v === undefined) return null;
    if (v <= escala[0][0]) return escala[0][1];
    for (var i = 1; i < escala.length; i++) {
      if (v <= escala[i][0]) {
        var a = escala[i - 1], b = escala[i], t = (v - a[0]) / (b[0] - a[0]);
        return [0, 1, 2].map(function (k) { return a[1][k] + (b[1][k] - a[1][k]) * t; });
      }
    }
    return escala[escala.length - 1][1];
  }
  function gradienteCSS(escala) {
    var min = escala[0][0], max = escala[escala.length - 1][0];
    return "linear-gradient(90deg," + escala.map(function (p) {
      return "rgb(" + p[1].join(",") + ") " + ((p[0] - min) / (max - min) * 100).toFixed(1) + "%";
    }).join(",") + ")";
  }

  /* ---------------------------------------------------------------- Menú */
  function iniciarMenu() {
    var boton = document.querySelector(".menu-boton");
    var menu = document.getElementById("menu");
    if (!boton || !menu) return;
    function cerrar() { menu.classList.remove("abierto"); boton.setAttribute("aria-expanded", "false"); }
    boton.addEventListener("click", function () {
      var abierto = menu.classList.toggle("abierto");
      boton.setAttribute("aria-expanded", abierto ? "true" : "false");
    });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape") cerrar(); });
    document.addEventListener("click", function (e) {
      if (!menu.contains(e.target) && !boton.contains(e.target)) cerrar();
    });
  }

  function iniciarAvisos() {
    document.querySelectorAll(".aviso-msg button").forEach(function (b) {
      b.addEventListener("click", function () { b.closest(".aviso-msg").remove(); });
    });
  }

  /* ---------------------------------------------------------------- Tapiz */
  function iniciarTapiz(raiz) {
    var datos = leerJSON(raiz.dataset.fuente);
    if (!datos || !datos.d.length) { raiz.hidden = true; return; }

    var n = datos.d.length;
    var lienzo = raiz.querySelector(".tapiz__lienzo");
    var canvas = lienzo.querySelector("canvas");
    var ctx = canvas.getContext("2d");
    var marcas = raiz.querySelector(".tapiz__marcas canvas");
    var ctxM = marcas.getContext("2d");
    var cursor = raiz.querySelector(".tapiz__cursor");
    var ejes = raiz.querySelector(".tapiz__ejes");
    var leyenda = raiz.querySelector(".leyenda__barra");
    var leyMin = raiz.querySelector("[data-ley-min]");
    var leyMax = raiz.querySelector("[data-ley-max]");
    var out = {
      fecha: raiz.querySelector("[data-l-fecha]"),
      dia: raiz.querySelector("[data-l-dia]"),
      h: raiz.querySelector("[data-l-h]"),
      t: raiz.querySelector("[data-l-t]"),
      a: raiz.querySelector("[data-l-a]")
    };

    var colores = {
      h: datos.h.map(function (v) { return mezclar(ESCALA_HUMEDAD, v); }),
      t: datos.t.map(function (v) { return mezclar(ESCALA_TEMPERATURA, v); })
    };
    var desde = "h", hacia = "h", mezcla = 1, progreso = reducir ? 1 : 0;
    var seleccionado = n - 1, activo = false;
    var ancho = 0, alto = 0;

    function dimensionar() {
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      ancho = lienzo.clientWidth; alto = lienzo.clientHeight;
      canvas.width = Math.round(ancho * dpr); canvas.height = Math.round(alto * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      var mw = marcas.parentNode.clientWidth, mh = marcas.parentNode.clientHeight;
      marcas.width = Math.round(mw * dpr); marcas.height = Math.round(mh * dpr);
      ctxM.setTransform(dpr, 0, 0, dpr, 0, 0);
      pintarEjes();
      pintar();
      pintarMarcas();
      moverCursor();
    }

    function pintar() {
      ctx.clearRect(0, 0, ancho, alto);
      var paso = ancho / n;
      var visibles = Math.ceil(n * progreso);
      for (var i = 0; i < visibles; i++) {
        var a = colores[desde][i], b = colores[hacia][i];
        if (!a || !b) {
          ctx.fillStyle = "rgba(28,38,32,0.06)";
        } else {
          ctx.fillStyle = "rgb(" + Math.round(a[0] + (b[0] - a[0]) * mezcla) + "," +
            Math.round(a[1] + (b[1] - a[1]) * mezcla) + "," + Math.round(a[2] + (b[2] - a[2]) * mezcla) + ")";
        }
        // +0.6 evita costuras entre franjas al escalar.
        ctx.fillRect(Math.floor(i * paso), 0, Math.ceil(paso) + 0.6, alto);
      }
      if (progreso < 1) {
        // Cabezal de barrido: una línea de luz que avanza al dibujar.
        var x = visibles * paso;
        var g = ctx.createLinearGradient(x - 60, 0, x, 0);
        g.addColorStop(0, "rgba(251,251,248,0)");
        g.addColorStop(1, "rgba(251,251,248,0.85)");
        ctx.fillStyle = g;
        ctx.fillRect(x - 60, 0, 60, alto);
      }
    }

    function pintarMarcas() {
      var w = marcas.parentNode.clientWidth, h = marcas.parentNode.clientHeight;
      ctxM.clearRect(0, 0, w, h);
      var paso = w / n, visibles = Math.ceil(n * progreso);
      for (var i = 0; i < visibles; i++) {
        if (!datos.a[i]) continue;
        ctxM.fillStyle = datos.a[i] === 2 ? "#b3261e" : "#b7791f";
        var hh = datos.a[i] === 2 ? h : h * 0.55;
        ctxM.fillRect(Math.floor(i * paso), 0, Math.max(1.4, paso), hh);
      }
    }

    function pintarEjes() {
      ejes.innerHTML = "";
      var inicio = fechaISO(datos.d[0]);
      var fin = fechaISO(datos.d[n - 1]);
      var total = (fin - inicio) / 864e5 + 1;
      var conMeses = ancho > 640;
      var f = new Date(inicio.getFullYear(), inicio.getMonth() + 1, 1);
      while (f <= fin) {
        var esAnio = f.getMonth() === 0;
        if (esAnio || (conMeses && f.getMonth() % 3 === 0)) {
          var s = document.createElement("span");
          s.textContent = esAnio ? f.getFullYear() : fmtMes.format(f).replace(".", "");
          if (esAnio) s.className = "anio";
          s.style.left = ((f - inicio) / 864e5 / total * 100) + "%";
          ejes.appendChild(s);
        }
        f = new Date(f.getFullYear(), f.getMonth() + 1, 1);
      }
      // Si la serie empieza el 1 de enero, marca también ese año.
      if (inicio.getMonth() === 0 && inicio.getDate() === 1) {
        var s0 = document.createElement("span");
        s0.className = "anio"; s0.textContent = inicio.getFullYear(); s0.style.left = "0%";
        ejes.insertBefore(s0, ejes.firstChild);
      }
    }

    function actualizarLectura() {
      var i = seleccionado;
      out.fecha.textContent = fmtFecha.format(fechaISO(datos.d[i]));
      out.dia.textContent = i === n - 1 && !activo ? "Última lectura" : "Día " + (i + 1).toLocaleString("es-ES") + " de " + n.toLocaleString("es-ES");
      out.h.textContent = num(datos.h[i], 1);
      out.t.textContent = num(datos.t[i], 1);
      var a = datos.a[i];
      out.a.innerHTML = a === 2 ? '<span class="nivel nivel--critico">Alerta crítica ese día</span>'
        : a === 1 ? '<span class="nivel nivel--aviso">Aviso ese día</span>' : "";
    }

    function moverCursor() {
      cursor.style.transform = "translateX(" + ((seleccionado + 0.5) * ancho / n) + "px)";
    }

    function seleccionar(i) {
      seleccionado = Math.max(0, Math.min(n - 1, i));
      moverCursor();
      actualizarLectura();
    }

    function desdePuntero(e) {
      var r = lienzo.getBoundingClientRect();
      seleccionar(Math.floor((e.clientX - r.left) / r.width * n));
    }
    lienzo.addEventListener("pointermove", function (e) { activo = true; raiz.classList.add("activo"); desdePuntero(e); });
    lienzo.addEventListener("pointerdown", function (e) { activo = true; raiz.classList.add("activo"); desdePuntero(e); });
    lienzo.addEventListener("pointerleave", function (e) {
      if (e.pointerType === "touch" || document.activeElement === lienzo) return;
      activo = false; raiz.classList.remove("activo"); seleccionar(n - 1);
    });
    lienzo.addEventListener("focus", function () { activo = true; raiz.classList.add("activo"); actualizarLectura(); });
    lienzo.addEventListener("blur", function () { activo = false; raiz.classList.remove("activo"); seleccionar(n - 1); });
    lienzo.addEventListener("keydown", function (e) {
      var salto = e.shiftKey ? 30 : 1;
      if (e.key === "ArrowRight") seleccionar(seleccionado + salto);
      else if (e.key === "ArrowLeft") seleccionar(seleccionado - salto);
      else if (e.key === "Home") seleccionar(0);
      else if (e.key === "End") seleccionar(n - 1);
      else return;
      e.preventDefault();
    });

    // Selector humedad / temperatura
    var selector = raiz.querySelector(".selector");
    var pastilla = selector.querySelector(".selector__pastilla");
    var botones = selector.querySelectorAll("button");
    function colocarPastilla(btn) {
      pastilla.style.width = btn.offsetWidth + "px";
      pastilla.style.transform = "translateX(" + (btn.offsetLeft - 3) + "px)";
    }
    function ajustarLeyenda(modo) {
      var escala = modo === "h" ? ESCALA_HUMEDAD : ESCALA_TEMPERATURA;
      leyenda.style.background = gradienteCSS(escala);
      leyMin.textContent = modo === "h" ? "0 % seco" : "−5 °C frío";
      leyMax.textContent = modo === "h" ? "45 % húmedo" : "36 °C cálido";
      raiz.querySelector(".tapiz__lienzo").setAttribute("aria-label", modo === "h"
        ? "Humedad media diaria del suelo, una franja por día. Usa las flechas para recorrer las fechas."
        : "Temperatura media diaria del suelo, una franja por día. Usa las flechas para recorrer las fechas.");
    }
    botones.forEach(function (btn) {
      btn.addEventListener("click", function () {
        var modo = btn.dataset.modo;
        if (modo === hacia) return;
        botones.forEach(function (b) { b.setAttribute("aria-pressed", b === btn ? "true" : "false"); });
        colocarPastilla(btn);
        ajustarLeyenda(modo);
        desde = hacia; hacia = modo; mezcla = 0;
        if (reducir) { mezcla = 1; pintar(); return; }
        var t0 = performance.now();
        (function paso(t) {
          var k = Math.min(1, (t - t0) / 650);
          mezcla = 1 - Math.pow(1 - k, 3);
          pintar();
          if (k < 1) requestAnimationFrame(paso);
        })(t0);
      });
    });

    ajustarLeyenda("h");
    actualizarLectura();
    dimensionar();
    colocarPastilla(selector.querySelector('[aria-pressed="true"]'));
    if ("ResizeObserver" in window) new ResizeObserver(dimensionar).observe(lienzo);
    else window.addEventListener("resize", dimensionar);

    // Barrido inicial: el único movimiento automático de la página.
    if (!reducir) {
      var t0 = performance.now();
      (function barrer(t) {
        var k = Math.min(1, (t - t0) / 1700);
        progreso = 1 - Math.pow(1 - k, 2.4);
        pintar(); pintarMarcas();
        if (k < 1) requestAnimationFrame(barrer);
      })(t0);
    }
  }

  /* ---------------------------------------------------------------- Gráfica de líneas */
  var SVGNS = "http://www.w3.org/2000/svg";
  function svg(tag, attrs, padre) {
    var el = document.createElementNS(SVGNS, tag);
    for (var k in attrs) el.setAttribute(k, attrs[k]);
    if (padre) padre.appendChild(el);
    return el;
  }
  function pasoBonito(rango, objetivo) {
    var bruto = rango / objetivo, mag = Math.pow(10, Math.floor(Math.log10(bruto)));
    var r = bruto / mag;
    return (r < 1.5 ? 1 : r < 3 ? 2 : r < 7 ? 5 : 10) * mag;
  }

  function iniciarGrafico(raiz) {
    var datos = leerJSON(raiz.dataset.fuente);
    var cfg = JSON.parse(raiz.dataset.config);
    var cont = raiz.querySelector(".grafico__lienzo");
    var lectura = raiz.querySelector(".grafico__lectura");
    if (!datos || datos.length < 2) {
      cont.innerHTML = '<p class="texto-suave" style="padding:2rem 0">Aún no hay lecturas suficientes para dibujar la gráfica.</p>';
      return;
    }
    var fechas = datos.map(function (d) { return fechaISO(d.d); });

    // Lectura: un bloque por serie
    lectura.innerHTML = "";
    var celdas = cfg.lineas.map(function (l) {
      var div = document.createElement("div");
      div.innerHTML = '<span><i style="background:' + l.color + '"></i>' + l.nombre + "</span><strong>–</strong>";
      lectura.appendChild(div);
      return div.querySelector("strong");
    });
    var celdaFecha = document.createElement("div");
    celdaFecha.innerHTML = "<span>Fecha</span><strong>–</strong>";
    lectura.insertBefore(celdaFecha, lectura.firstChild);
    celdaFecha = celdaFecha.querySelector("strong");

    function valores() {
      var v = [];
      datos.forEach(function (d) {
        cfg.lineas.forEach(function (l) { if (d[l.clave] != null) v.push(d[l.clave]); });
        if (cfg.banda) cfg.banda.forEach(function (k) { if (d[k] != null) v.push(d[k]); });
      });
      return v;
    }

    function dibujar() {
      cont.innerHTML = "";
      var W = cont.clientWidth, H = cont.clientHeight;
      var m = { t: 12, r: 12, b: 28, l: 44 };
      var w = W - m.l - m.r, h = H - m.t - m.b;
      var vs = valores();
      var vmin = Math.min.apply(null, vs), vmax = Math.max.apply(null, vs);
      if (cfg.desdeCero) vmin = Math.min(0, vmin);
      var paso = pasoBonito(vmax - vmin || 1, h < 260 ? 4 : 5);
      vmin = Math.floor(vmin / paso) * paso; vmax = Math.ceil(vmax / paso) * paso;
      var x = function (i) { return m.l + i / (datos.length - 1) * w; };
      var y = function (v) { return m.t + h - (v - vmin) / (vmax - vmin) * h; };

      var s = svg("svg", { viewBox: "0 0 " + W + " " + H, role: "img", "aria-label": cfg.descripcion }, cont);
      var defs = svg("defs", {}, s);

      // Rejilla y eje Y
      for (var v = vmin; v <= vmax + 1e-9; v += paso) {
        svg("line", { x1: m.l, x2: W - m.r, y1: y(v), y2: y(v), "class": v === vmin ? "eje" : "rejilla" }, s);
        var t = svg("text", { x: m.l - 10, y: y(v) + 4, "text-anchor": "end" }, s);
        t.textContent = num(v, paso < 1 ? 1 : 0);
      }
      // Eje X: unas pocas fechas
      var marcasX = Math.max(2, Math.min(6, Math.floor(w / 120)));
      for (var k = 0; k <= marcasX; k++) {
        var i = Math.round(k / marcasX * (datos.length - 1));
        var tx = svg("text", { x: x(i), y: H - 6, "text-anchor": k === 0 ? "start" : k === marcasX ? "end" : "middle" }, s);
        tx.textContent = fmtFechaCorta.format(fechas[i]).replace(".", "");
      }

      // Banda min–max
      if (cfg.banda) {
        var arriba = [], abajo = [];
        datos.forEach(function (d, i) {
          if (d[cfg.banda[0]] == null || d[cfg.banda[1]] == null) return;
          arriba.push(x(i).toFixed(1) + "," + y(d[cfg.banda[1]]).toFixed(1));
          abajo.unshift(x(i).toFixed(1) + "," + y(d[cfg.banda[0]]).toFixed(1));
        });
        svg("polygon", { points: arriba.concat(abajo).join(" "), fill: cfg.lineas[0].color, opacity: 0.13 }, s);
      }

      // Líneas (con relleno suave bajo la primera)
      cfg.lineas.forEach(function (l, idx) {
        var pts = [];
        datos.forEach(function (d, i) { if (d[l.clave] != null) pts.push([x(i), y(d[l.clave])]); });
        var dPath = pts.map(function (p, j) { return (j ? "L" : "M") + p[0].toFixed(1) + "," + p[1].toFixed(1); }).join("");
        if (idx === 0 && !cfg.banda) {
          var gid = "g" + Math.random().toString(36).slice(2);
          var lg = svg("linearGradient", { id: gid, x1: 0, x2: 0, y1: 0, y2: 1 }, defs);
          svg("stop", { offset: "0", "stop-color": l.color, "stop-opacity": 0.22 }, lg);
          svg("stop", { offset: "1", "stop-color": l.color, "stop-opacity": 0 }, lg);
          svg("path", { d: dPath + "L" + pts[pts.length - 1][0] + "," + (m.t + h) + "L" + pts[0][0] + "," + (m.t + h) + "Z", fill: "url(#" + gid + ")" }, s);
        }
        svg("path", { d: dPath, fill: "none", stroke: l.color, "stroke-width": 2, "stroke-linejoin": "round", "stroke-linecap": "round" }, s);
      });

      // Interacción
      var guia = svg("line", { y1: m.t, y2: m.t + h, "class": "guia", opacity: 0 }, s);
      var puntos = cfg.lineas.map(function (l) {
        return svg("circle", { r: 4.5, fill: "#fbfbf8", stroke: l.color, "stroke-width": 2, opacity: 0 }, s);
      });
      function mostrar(i) {
        var d = datos[i];
        celdaFecha.textContent = fmtFecha.format(fechas[i]);
        cfg.lineas.forEach(function (l, k) {
          celdas[k].textContent = num(d[l.clave], cfg.decimales) + " " + cfg.unidad;
          if (d[l.clave] != null) {
            puntos[k].setAttribute("cx", x(i)); puntos[k].setAttribute("cy", y(d[l.clave])); puntos[k].setAttribute("opacity", 1);
          } else puntos[k].setAttribute("opacity", 0);
        });
        guia.setAttribute("x1", x(i)); guia.setAttribute("x2", x(i)); guia.setAttribute("opacity", 1);
      }
      function ocultar() {
        guia.setAttribute("opacity", 0);
        puntos.forEach(function (p) { p.setAttribute("opacity", 0); });
        mostrarUltimo();
      }
      function mostrarUltimo() {
        var d = datos[datos.length - 1];
        celdaFecha.textContent = fmtFecha.format(fechas[fechas.length - 1]);
        cfg.lineas.forEach(function (l, k) { celdas[k].textContent = num(d[l.clave], cfg.decimales) + " " + cfg.unidad; });
      }
      s.addEventListener("pointermove", function (e) {
        var r = s.getBoundingClientRect();
        var px = (e.clientX - r.left) / r.width * W;
        mostrar(Math.max(0, Math.min(datos.length - 1, Math.round((px - m.l) / w * (datos.length - 1)))));
      });
      s.addEventListener("pointerleave", ocultar);
      mostrarUltimo();
    }

    dibujar();
    if ("ResizeObserver" in window) {
      var ultimo = cont.clientWidth;
      new ResizeObserver(function () {
        if (Math.abs(cont.clientWidth - ultimo) > 2) { ultimo = cont.clientWidth; dibujar(); }
      }).observe(cont);
    }
  }

  /* ---------------------------------------------------------------- Visor de gráficas */
  function iniciarVisor() {
    var visor = document.getElementById("visor");
    if (!visor) return;
    var img = visor.querySelector("img");
    var titulo = visor.querySelector("[data-visor-titulo]");
    var origen = null;
    var vt = !!document.startViewTransition && !reducir;

    function abrir(btn) {
      origen = btn.querySelector("img");
      function mostrar() {
        img.src = origen.src; img.alt = origen.alt; titulo.textContent = btn.dataset.titulo;
        visor.showModal();
      }
      if (!vt) return mostrar();
      origen.style.viewTransitionName = "ampliada";
      document.startViewTransition(function () {
        origen.style.viewTransitionName = "";
        img.style.viewTransitionName = "ampliada";
        mostrar();
      });
    }
    function cerrar() {
      if (!vt || !origen) return visor.close();
      document.startViewTransition(function () {
        img.style.viewTransitionName = "";
        origen.style.viewTransitionName = "ampliada";
        visor.close();
      }).finished.then(function () { origen.style.viewTransitionName = ""; });
    }
    document.querySelectorAll("[data-ampliar]").forEach(function (btn) {
      btn.addEventListener("click", function () { abrir(btn); });
    });
    visor.addEventListener("cancel", function (e) { e.preventDefault(); cerrar(); });
    visor.addEventListener("click", function (e) {
      if (e.target === visor || e.target.closest("[data-visor-cerrar]")) cerrar();
    });
  }

  /* ---------------------------------------------------------------- Subida de CSV */
  function iniciarSubida() {
    document.querySelectorAll(".subida").forEach(function (zona) {
      var input = zona.querySelector('input[type="file"]');
      var nombre = zona.querySelector("[data-subida-nombre]");
      if (!input) return;
      input.addEventListener("change", function () {
        if (input.files.length) nombre.textContent = input.files[0].name;
      });
      ["dragenter", "dragover"].forEach(function (ev) {
        zona.addEventListener(ev, function () { zona.classList.add("encima"); });
      });
      ["dragleave", "drop"].forEach(function (ev) {
        zona.addEventListener(ev, function () { zona.classList.remove("encima"); });
      });
    });
  }

  function iniciar() {
    iniciarMenu();
    iniciarAvisos();
    document.querySelectorAll("[data-tapiz]").forEach(iniciarTapiz);
    document.querySelectorAll("[data-grafico]").forEach(iniciarGrafico);
    iniciarVisor();
    iniciarSubida();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", iniciar);
  else iniciar();
})();
