import re
from decimal import Decimal

from app.core.errors import BusinessError

# Algo, una arroba, algo, un punto y algo, sin espacios: `nombre@dominio.com`.
# No intenta ser perfecto (eso solo lo confirma enviar un correo); atrapa los errores de tecleo.
EMAIL_FORMAT = re.compile(r"[^@\s]+@[^@\s]+\.[^@\s]+")
# [0-9] y no \d: \d tambien acepta digitos de otros alfabetos, como "٣".
DIGITS_ONLY = re.compile(r"[0-9]+")


def validate_no_thousands_separator(monto: Decimal) -> None:
    """Rechaza un monto escrito con puntos de miles, como "20.000".

    El exponente de un Decimal dice cuantos decimales se escribieron: 1000.005 y 20.000 tienen -3.
    Se rechaza aunque sean ceros: "20.000" casi siempre quiso decir veinte mil, no veinte pesos.
    """
    if monto.as_tuple().exponent < -2:
        raise BusinessError("Escribe el monto sin puntos de miles, por ejemplo 20000")
