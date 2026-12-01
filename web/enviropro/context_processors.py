"""Procesadores de contexto de la app ``enviropro``."""

from datetime import date

from django.db import DatabaseError

from .serie import gradiente_humedad, serie_diaria


def hilo_de_datos(request):
    """Expone la humedad de toda la serie como degradado CSS.

    * ``hilo_gradiente`` — horizontal, para la línea bajo la cabecera.
    * ``hilo_vertical`` — de arriba (inicio) a abajo (final), para el
      "testigo" de suelo de las páginas de acceso.
    * ``serie_inicio`` / ``serie_fin`` — fechas extremas de la serie.

    Si la base de datos aún no está migrada o poblada, devuelve valores
    vacíos y las plantillas usan el color de marca.
    """
    try:
        gradiente = gradiente_humedad()
        fechas = serie_diaria()["d"]
    except DatabaseError:
        gradiente, fechas = "", []
    return {
        "hilo_gradiente": gradiente,
        "hilo_vertical": gradiente.replace("90deg", "180deg", 1),
        "serie_inicio": date.fromisoformat(fechas[0]) if fechas else None,
        "serie_fin": date.fromisoformat(fechas[-1]) if fechas else None,
    }
