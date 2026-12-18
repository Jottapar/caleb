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


# La cantidad escrita en presentaciones: cuantas veces viene el contenido del producto («12 x
# Shampoo 250 ml»). No esta en la lista de unidades: solo la aceptan la linea de compra y la
# cantidad inicial de un producto (decisiones del 2026-12-12 y del 2026-12-17).
PRESENTATION = "presentacion"


def fits_item_unit(unidad: str, item_unidad: str) -> bool:
    """True si una cantidad escrita en `unidad` se puede pasar a la unidad del producto: viene en
    presentaciones o en una unidad de su misma familia ("presentacion" o "g" para una harina en kg)."""
    return unidad == PRESENTATION or same_family(unidad, item_unidad)


def to_item_unit(cantidad: Decimal, unidad: str, item_unidad: str, contenido: Decimal) -> Decimal:
    """La cantidad en la unidad del producto: 12 presentaciones de un shampoo de 250 ml son
    3.000 ml; 50 kg de una harina en g son 50.000 g.

    Quien la llama ya valido la unidad con `fits_item_unit`.
    """
    if unidad == PRESENTATION:
        return cantidad * contenido
    return convert(cantidad, unidad, item_unidad)


def from_item_unit(cantidad: Decimal, unidad: str, item_unidad: str, contenido: Decimal) -> Decimal:
    """Lo contrario de `to_item_unit`: una cantidad en la unidad del producto, dicha en `unidad`.
    2.880 ml de un shampoo de 240 ml son 12 presentaciones; 100 m son 2 rollos de 50 m.

    No redondea: quien la llama redondea el resultado que muestra.
    """
    return cantidad / to_item_unit(Decimal(1), unidad, item_unidad, contenido)
