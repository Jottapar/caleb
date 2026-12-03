def in_use_message(accion: str, nombre: str, fichas: list[str], pronombre: str) -> str:
    """El mensaje de algo que no se puede desactivar o eliminar porque una o varias fichas
    tecnicas lo llevan. Sin tildes, a proposito.

    `accion` es "desactivar" o "eliminar"; `nombre`, lo que se intento cambiar; `fichas`, los
    nombres (ya ordenados) de las fichas que lo usan; `pronombre`, "lo" para un insumo y "la"
    para una ficha. Ejemplo: "No se puede eliminar Gel porque la ficha tecnica Corte lo esta
    utilizando".
    """
    if len(fichas) == 1:
        return (
            f"No se puede {accion} {nombre} porque la ficha tecnica "
            f"{fichas[0]} {pronombre} esta utilizando"
        )
    return (
        f"No se puede {accion} {nombre} porque las fichas tecnicas "
        f"{', '.join(fichas)} {pronombre} estan utilizando"
    )
