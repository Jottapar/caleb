from decimal import ROUND_HALF_UP, Decimal


def round_two_decimals(valor: Decimal) -> Decimal:
    """Redondea a 2 decimales, la mitad hacia arriba (1,005 → 1,01): montos en pesos y porcentajes.

    Se usa solo al final de un calculo, sobre el resultado que se guarda o se muestra.
    """
    return valor.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
