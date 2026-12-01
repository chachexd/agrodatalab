"""
Series diarias derivadas de la base de datos para las visualizaciones web.

* :func:`serie_diaria` — humedad, temperatura y nivel de alerta por día,
  en formato compacto para el tapiz de la portada.
* :func:`gradiente_humedad` — la misma serie reducida a un degradado CSS,
  usado como "hilo" de identidad bajo la cabecera de todas las páginas.

Las escalas de color deben coincidir con las de ``static/js/agro.js``.
"""

from __future__ import annotations

from django.core.cache import cache
from django.db.models import Avg, Count, Q
from django.db.models.functions import TruncDate

from .models import Alert, EnviroProRecord

CLAVE_CACHE = "enviropro:serie_diaria:v1"
SEGUNDOS_CACHE = 600

# (valor, (r, g, b)) — de suelo seco (ocre pálido) a suelo húmedo (azul profundo).
ESCALA_HUMEDAD = [
    (0, (234, 223, 192)),
    (6, (217, 181, 102)),
    (12, (165, 154, 78)),
    (20, (95, 138, 90)),
    (28, (46, 115, 105)),
    (36, (31, 87, 112)),
    (45, (27, 58, 92)),
]


def _mezclar(escala, valor):
    if valor <= escala[0][0]:
        return escala[0][1]
    for (v0, c0), (v1, c1) in zip(escala, escala[1:]):
        if valor <= v1:
            t = (valor - v0) / (v1 - v0)
            return tuple(round(a + (b - a) * t) for a, b in zip(c0, c1))
    return escala[-1][1]


def _hex(rgb):
    return "#%02x%02x%02x" % rgb


def serie_diaria():
    """Devuelve ``{"d": fechas, "h": humedad, "t": temperatura, "a": nivel}``.

    ``a`` vale 2 si ese día hubo alguna alerta crítica, 1 si hubo avisos y 0
    en otro caso (las informativas no se marcan). Funciona tanto si la BBDD
    guarda lecturas horarias como diarias, porque agrupa por fecha.
    """
    datos = cache.get(CLAVE_CACHE)
    if datos is not None:
        return datos

    filas = (
        EnviroProRecord.objects.annotate(dia=TruncDate("fecha_hora"))
        .values("dia")
        .annotate(h=Avg("humedad_media"), t=Avg("temp_suelo_media"))
        .order_by("dia")
    )
    alertas = (
        Alert.objects.exclude(nivel=Alert.Nivel.INFO)
        .annotate(dia=TruncDate("fecha_hora"))
        .values("dia")
        .annotate(criticas=Count("id", filter=Q(nivel=Alert.Nivel.CRITICO)))
    )
    nivel_por_dia = {a["dia"]: 2 if a["criticas"] else 1 for a in alertas}

    datos = {"d": [], "h": [], "t": [], "a": []}
    for f in filas:
        if f["dia"] is None:
            continue
        datos["d"].append(f["dia"].isoformat())
        datos["h"].append(round(f["h"], 1) if f["h"] is not None else None)
        datos["t"].append(round(f["t"], 1) if f["t"] is not None else None)
        datos["a"].append(nivel_por_dia.get(f["dia"], 0))

    cache.set(CLAVE_CACHE, datos, SEGUNDOS_CACHE)
    return datos


def gradiente_humedad(tramos=96):
    """Degradado CSS horizontal con la humedad media de toda la serie."""
    valores = [v for v in serie_diaria()["h"] if v is not None]
    if len(valores) < 2:
        return ""
    tramos = min(tramos, len(valores))
    paradas = []
    for i in range(tramos):
        ini = i * len(valores) // tramos
        fin = max(ini + 1, (i + 1) * len(valores) // tramos)
        media = sum(valores[ini:fin]) / (fin - ini)
        pos = round(i / (tramos - 1) * 100, 2)
        paradas.append(f"{_hex(_mezclar(ESCALA_HUMEDAD, media))} {pos}%")
    return "linear-gradient(90deg, " + ", ".join(paradas) + ")"
