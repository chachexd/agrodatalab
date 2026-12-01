"""Filtros de plantilla para presentar los datos de forma legible."""

from django import template

register = template.Library()

NOMBRES_ALERTA = {
    "bateria_baja": "Batería baja",
    "caida_brusca_humedad": "Caída brusca de humedad",
    "subida_brusca_humedad": "Subida brusca de humedad",
    "hueco_temporal": "Hueco en los datos",
    "humedad_baja_sensor": "Humedad baja en un sensor",
    "panel_solar_diurno_bajo": "Panel solar bajo de día",
    "sensor_bloqueado": "Sensor bloqueado",
    "sequedad_relativa": "Sequedad relativa",
    "temp_alta_relativa": "Temperatura alta relativa",
    "temp_incoherente": "Temperatura incoherente",
}


@register.filter
def legible(valor):
    """``"sensor_bloqueado"`` → ``"Sensor bloqueado"``."""
    if not valor:
        return ""
    valor = str(valor)
    return NOMBRES_ALERTA.get(valor, valor.replace("_", " ").capitalize())


@register.filter
def miles(valor):
    """Entero con separador de miles español: ``20284`` → ``"20.284"``."""
    try:
        return f"{int(valor):,}".replace(",", ".")
    except (TypeError, ValueError):
        return valor
