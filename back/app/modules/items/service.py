from decimal import ROUND_HALF_UP, Decimal
from uuid import uuid4

from sqlalchemy import case, func
from sqlmodel import Session, select

from app.core.codes import next_code
from app.core.errors import BusinessError, NotFoundError
from app.core.images import TIPO_POR_EXTENSION, delete_unused_file, prepare_image, slug
from app.core.mixins import utc_now
from app.core.storage import Storage
from app.core.units import UNITS
from app.modules.companies.models import Company
from app.modules.items.models import CUATRO_DECIMALES, InventoryMovement, Item
from app.modules.items.schemas import ItemRead, ItemUpdate, StockMovementLine
from app.modules.taxes.models import Tax
from app.modules.technical_sheets.models import TechnicalSheet, TechnicalSheetItemLine


def _validate_item(nombre: str, se_vende: bool, es_insumo: bool) -> None:
    if not nombre.strip():
        raise BusinessError("El nombre del producto es obligatorio")
    if not se_vende and not es_insumo:
        raise BusinessError("El producto debe venderse, ser insumo, o las dos cosas")


def _validate_content(contenido: Decimal | None) -> None:
    # Se guarda con 4 decimales: lo que redondeado quede en 0 (0,00001) tambien se rechaza, porque
    # el costo de una unidad dividiria por cero. Al editar puede llegar null.
    if contenido is None or contenido.quantize(CUATRO_DECIMALES, rounding=ROUND_HALF_UP) <= 0:
        raise BusinessError("El contenido debe ser mayor a cero")


def _validate_unit(unidad: str) -> None:
    if unidad not in UNITS:
        raise BusinessError(f"La unidad «{unidad}» no está en la lista de unidades")


def _validate_tax(session: Session, impuesto_id: int, empresa_id: int) -> None:
    tax = session.exec(
        select(Tax).where(Tax.id == impuesto_id, Tax.empresa_id == empresa_id)
    ).first()
    if not tax:
        raise BusinessError(f"Impuesto invalido: {impuesto_id}")


def _generate_code(session: Session, empresa_id: int) -> str:
    return next_code(session, Item, empresa_id, "P")


def _validate_code(
    session: Session, codigo: str, empresa_id: int, excluding_item_id: int | None = None
) -> None:
    # Al editar, el producto no cuenta contra si mismo: dejar su mismo codigo no es un duplicado.
    query = select(Item).where(Item.codigo == codigo, Item.empresa_id == empresa_id)
    if excluding_item_id is not None:
        query = query.where(Item.id != excluding_item_id)
    # Sin el filtro de eliminados: el codigo de un soft eliminado sigue reservado (historia 3h)
    existing = session.exec(query).first()
    if existing and existing.deleted_at is not None:
        raise BusinessError(
            f"Ya existe un producto con el código {codigo}, pero está eliminado. "
            "Restáuralo desde «Restaurar productos»"
        )
    if existing:
        raise BusinessError(f"Ya existe un producto con el codigo {codigo}")


def _names_of_sheets_using(session: Session, item: Item, solo_activas: bool) -> list[str]:
    """Los nombres (ordenados) de las fichas tecnicas que llevan este insumo.

    `solo_activas` en True cuenta solo las activas (lo que bloquea desactivar); en False, todas
    (lo que bloquea eliminar: las fichas todavia no tienen borrado logico, historia 7d).
    """
    consulta = (
        select(TechnicalSheet.nombre)
        .join(TechnicalSheetItemLine, TechnicalSheetItemLine.ficha_tecnica_id == TechnicalSheet.id)
        .where(
            TechnicalSheetItemLine.item_id == item.id,
            TechnicalSheet.empresa_id == item.empresa_id,
        )
        .order_by(TechnicalSheet.nombre)
    )
    if solo_activas:
        consulta = consulta.where(TechnicalSheet.activo)
    return list(session.exec(consulta).all())


def _validate_not_used_by_active_sheets(session: Session, item: Item) -> None:
    """Un insumo que una ficha tecnica activa necesita no se puede desactivar."""
    nombres = _names_of_sheets_using(session, item, solo_activas=True)
    if not nombres:
        return
    if len(nombres) == 1:
        raise BusinessError(
            f"No se puede desactivar {item.nombre} porque la ficha tecnica "
            f"{nombres[0]} lo esta utilizando"
        )
    raise BusinessError(
        f"No se puede desactivar {item.nombre} porque las fichas tecnicas "
        f"{', '.join(nombres)} lo estan utilizando"
    )


def _validate_not_used_by_any_sheet(session: Session, item: Item) -> None:
    """Un insumo que una ficha tecnica usa, activa o inactiva, no se puede eliminar."""
    nombres = _names_of_sheets_using(session, item, solo_activas=False)
    if not nombres:
        return
    if len(nombres) == 1:
        raise BusinessError(
            f"No se puede eliminar {item.nombre} porque la ficha tecnica "
            f"{nombres[0]} lo esta utilizando"
        )
    raise BusinessError(
        f"No se puede eliminar {item.nombre} porque las fichas tecnicas "
        f"{', '.join(nombres)} lo estan utilizando"
    )


def get_stock(session: Session, item_id: int) -> Decimal:
    signo = case((InventoryMovement.tipo == "salida", -1), else_=1)
    total = session.exec(
        select(func.sum(InventoryMovement.cantidad * signo)).where(
            InventoryMovement.item_id == item_id
        )
    ).one()
    return total if total is not None else Decimal(0)


def _with_stock(session: Session, item: Item) -> ItemRead:
    return ItemRead(
        **item.model_dump(),
        costo_unidad=item.costo_unidad_redondeado,
        existencias=get_stock(session, item.id),
    )


def create_item(
    session: Session,
    empresa_id: int,
    nombre: str,
    impuesto_id: int,
    contenido: Decimal,
    codigo: str | None = None,
    unidad: str = "und",
    costo: Decimal = Decimal(0),
    precio_venta: Decimal = Decimal(0),
    se_vende: bool = True,
    es_insumo: bool = False,
    cantidad_inicial: Decimal = Decimal(0),
) -> ItemRead:
    _validate_item(nombre, se_vende, es_insumo)
    _validate_content(contenido)
    _validate_unit(unidad)
    _validate_tax(session, impuesto_id, empresa_id)

    if codigo:
        _validate_code(session, codigo, empresa_id)
    else:
        codigo = _generate_code(session, empresa_id)

    item = Item(
        empresa_id=empresa_id,
        codigo=codigo,
        nombre=nombre,
        unidad=unidad,
        contenido=contenido,
        costo=costo,
        precio_venta=precio_venta,
        impuesto_id=impuesto_id,
        se_vende=se_vende,
        es_insumo=es_insumo,
    )
    session.add(item)
    session.flush()

    if cantidad_inicial > 0:
        session.add(
            InventoryMovement(
                empresa_id=empresa_id,
                item_id=item.id,
                tipo="entrada",
                cantidad=cantidad_inicial,
                costo_unitario=item.costo_unidad_redondeado,
                origen="ajuste_manual",
                origen_id=item.id,
            )
        )

    session.commit()
    session.refresh(item)
    return _with_stock(session, item)


def active_items():
    """El `select` de productos que NO estan eliminados. Es el unico filtro de borrado logico:
    listar, buscar por id, vender en un recibo y agregar un insumo a una ficha parten de aqui, asi
    ninguna consulta se acuerda del filtro a mano. El historial (recibos, fichas ya guardadas) no
    lo usa: sigue viendo todo."""
    return select(Item).where(Item.deleted_at.is_(None))


def deleted_items():
    """El espejo de `active_items()`: el `select` de los productos soft eliminados."""
    return select(Item).where(Item.deleted_at.is_not(None))


def list_deleted_items(session: Session, empresa_id: int) -> list[ItemRead]:
    """Los productos soft eliminados de la empresa, para ofrecer restaurarlos."""
    items = session.exec(deleted_items().where(Item.empresa_id == empresa_id)).all()
    return [_with_stock(session, item) for item in items]


def list_items(session: Session, empresa_id: int) -> list[ItemRead]:
    items = session.exec(active_items().where(Item.empresa_id == empresa_id)).all()
    return [_with_stock(session, item) for item in items]


def get_by_id(session: Session, item_id: int, empresa_id: int) -> Item:
    item = session.exec(
        active_items().where(Item.id == item_id, Item.empresa_id == empresa_id)
    ).first()
    if not item:
        raise NotFoundError("Producto", item_id)
    return item


def update_item(session: Session, item_id: int, data: ItemUpdate, empresa_id: int) -> ItemRead:
    item = get_by_id(session, item_id, empresa_id)
    cambios = data.model_dump(exclude_unset=True)
    # Se valida con los valores que quedarian despues del cambio: lo enviado, o lo que ya tenia.
    _validate_item(
        cambios.get("nombre", item.nombre),
        cambios.get("se_vende", item.se_vende),
        cambios.get("es_insumo", item.es_insumo),
    )
    if "codigo" in cambios:
        codigo = cambios["codigo"].strip()
        if not codigo:
            raise BusinessError("El codigo del producto es obligatorio")
        _validate_code(session, codigo, empresa_id, excluding_item_id=item.id)
        cambios["codigo"] = codigo
    if "contenido" in cambios:
        _validate_content(cambios["contenido"])
    if "impuesto_id" in cambios:
        _validate_tax(session, cambios["impuesto_id"], empresa_id)
    # Solo importa cuando se desactiva un producto que hoy esta activo
    if cambios.get("activo") is False and item.activo:
        _validate_not_used_by_active_sheets(session, item)

    item.sqlmodel_update(cambios)
    session.add(item)
    session.commit()
    session.refresh(item)
    return _with_stock(session, item)


def add_stock(session: Session, item_id: int, empresa_id: int, cantidad: Decimal) -> ItemRead:
    if cantidad <= 0:
        raise BusinessError("La cantidad a agregar debe ser mayor a cero")

    item = get_by_id(session, item_id, empresa_id)
    session.add(
        InventoryMovement(
            empresa_id=empresa_id,
            item_id=item.id,
            tipo="entrada",
            cantidad=cantidad,
            costo_unitario=item.costo_unidad_redondeado,
            origen="ajuste_manual",
            origen_id=item.id,
        )
    )
    session.commit()
    session.refresh(item)
    return _with_stock(session, item)


def add_stock_bulk(
    session: Session, empresa_id: int, lineas: list[StockMovementLine]
) -> list[ItemRead]:
    items = []
    for linea in lineas:
        if linea.cantidad <= 0:
            raise BusinessError("La cantidad a agregar debe ser mayor a cero")
        items.append(get_by_id(session, linea.item_id, empresa_id))

    for linea, item in zip(lineas, items):
        session.add(
            InventoryMovement(
                empresa_id=empresa_id,
                item_id=item.id,
                tipo="entrada",
                cantidad=linea.cantidad,
                costo_unitario=item.costo_unidad_redondeado,
                origen="ajuste_manual",
                origen_id=item.id,
            )
        )

    session.commit()
    resultado = []
    for item in items:
        session.refresh(item)
        resultado.append(_with_stock(session, item))
    return resultado


def delete_item(session: Session, item_id: int, empresa_id: int) -> None:
    item = get_by_id(session, item_id, empresa_id)
    _validate_not_used_by_any_sheet(session, item)
    # Borrado logico: la fila se queda (los recibos y los movimientos la siguen apuntando) y solo se
    # marca la fecha. El autor lo llena la auditoria.
    item.deleted_at = utc_now()
    session.add(item)
    session.commit()


def restore_item(session: Session, item_id: int, empresa_id: int) -> ItemRead:
    """Devuelve un producto soft eliminado a la lista. No toca `activo`, la imagen ni las existencias."""
    # Se busca solo entre los soft eliminados de la empresa: uno que no lo esta, o es de otra
    # empresa, da "no encontrado".
    item = session.exec(
        deleted_items().where(Item.id == item_id, Item.empresa_id == empresa_id)
    ).first()
    if not item:
        raise NotFoundError("Producto", item_id)
    item.deleted_at = None
    item.deleted_by_id = None
    session.add(item)
    session.commit()
    session.refresh(item)
    return _with_stock(session, item)


def save_image(
    session: Session,
    storage: Storage,
    item_id: int,
    empresa_id: int,
    contenido: bytes,
    content_type: str,
) -> None:
    """Guarda `contenido` (achicado) como la imagen del producto y anota su ruta en `imagen_ruta`.

    La ruta es `empresas/<nombre>-<id>/productos/<id-producto>-<uuid>.<ext>`: el id del producto dice
    de cual es con solo mirar el bucket, y el uuid hace que cada subida tenga una ruta nueva.
    """
    imagen, extension, tipo = prepare_image(
        contenido, content_type, "La imagen", "La imagen debe ser PNG, JPG o WebP"
    )
    item = get_by_id(session, item_id, empresa_id)
    empresa = session.get(Company, empresa_id)
    carpeta = f"{slug(empresa.nombre)}-{empresa_id}"
    ruta = f"empresas/{carpeta}/productos/{item.id}-{uuid4().hex}.{extension}"
    storage.save(ruta, imagen, tipo)
    ruta_anterior = item.imagen_ruta
    item.imagen_ruta = ruta
    session.add(item)
    session.commit()
    # La anterior se borra al final: si algo fallara antes, el producto no se queda sin imagen.
    if ruta_anterior:
        delete_unused_file(storage, ruta_anterior)


def read_image(
    session: Session, storage: Storage, item_id: int, empresa_id: int
) -> tuple[bytes, str]:
    """La imagen del producto: sus bytes y su tipo (`image/png`...). 404 si no tiene."""
    item = get_by_id(session, item_id, empresa_id)
    contenido = storage.read(item.imagen_ruta) if item.imagen_ruta else None
    if contenido is None:
        raise NotFoundError("Imagen")
    return contenido, TIPO_POR_EXTENSION[item.imagen_ruta.rsplit(".", 1)[1]]


def remove_image(session: Session, storage: Storage, item_id: int, empresa_id: int) -> None:
    """Quita la imagen: deja el producto sin imagen (`imagen_ruta` = '') y borra el archivo. Sin imagen, no hace nada."""
    item = get_by_id(session, item_id, empresa_id)
    ruta = item.imagen_ruta
    if not ruta:
        return
    item.imagen_ruta = ""
    session.add(item)
    session.commit()
    delete_unused_file(storage, ruta)
