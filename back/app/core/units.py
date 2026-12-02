from decimal import Decimal
from typing import NamedTuple


class Unit(NamedTuple):
    # Solo se convierte entre unidades de la misma familia: no hay harina en litros
    family: str
    # Cuanto vale esta unidad en la mas pequena de su familia (1 kg = 1.000.000 mg)
    value: Decimal


# Lista fija de unidades de medida (reglas en "02. Reglas del Negocio", «Unidades de medida»).
# No es una tabla: las conversiones son fisicas, iguales para todas las empresas, y nadie las edita.
UNITS: dict[str, Unit] = {
    "mg": Unit("peso", Decimal("1")),
    "g": Unit("peso", Decimal("1000")),
    "kg": Unit("peso", Decimal("1000000")),
    # La libra colombiana, de 500 g (no la internacional de 453,6 g)
    "lb": Unit("peso", Decimal("500000")),
    "ml": Unit("volumen", Decimal("1")),
    "l": Unit("volumen", Decimal("1000")),
    "cm": Unit("longitud", Decimal("1")),
    "m": Unit("longitud", Decimal("100")),
    "und": Unit("unidad", Decimal("1")),
}


def same_family(unidad: str, otra: str) -> bool:
    """True si las dos unidades estan en la lista y son de la misma familia ("g" y "kg")."""
    if unidad not in UNITS or otra not in UNITS:
        return False
    return UNITS[unidad].family == UNITS[otra].family


def convert(cantidad: Decimal, de: str, a: str) -> Decimal:
    """Pasa una cantidad de una unidad a otra de su misma familia: 250 g → 0.25 kg.

    No redondea: el redondeo se hace solo al final, sobre el resultado que se muestra o se guarda.
    Quien la llama ya valido que las dos unidades son de la misma familia.
    """
    return cantidad * UNITS[de].value / UNITS[a].value
